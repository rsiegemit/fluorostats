"""API routes: the analysis catalog, jobs (with a live event stream), manifest
validation and saving, and reading a finished run's outputs."""

from __future__ import annotations

import asyncio
import importlib
import csv
import json
import os
import re
import time
import unicodedata
import tempfile
import zipfile
from pathlib import Path, PurePath
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel

from ..colors import OKABE
from ..gui_defaults import APP_NAME
from ..manifest import resolve_paths
from ..report import RUN_RECORD  # what makes a folder a run
from ..table_io import clean_header, number, read_rows
from .catalog import Analysis, catalog
from .commands import COMMAND_KINDS, PATH_SETTINGS, SECOND_INPUTS, Command, commands
from .commands import variant_problem
from .dataguard import (
    SAVE_REMEDY,
    data_holder,
    dataset_roots,
    guard,
    guard_new_outputs,
    input_folders,
    inside,
    manifest_paths,
    real,
    run_data_folders,
    stack_folders,
)
from .jobs import (
    FINAL,
    GROUPED_KINDS,
    MANIFEST_KINDS,
    SPEC_FILE,
    Job,
    Kind,
    option_args,
    rerun_spec,
)
from .preview import preview_fields
from .refusals import RefusalRoute
from .security import confine, within

router = APIRouter(prefix="/api", tags=["analyses"], route_class=RefusalRoute)


@router.get("/analyses", response_model=list[Analysis])
def get_analyses() -> list[Analysis]:
    return [a.model_copy(update={"preview_fields": preview_fields(a.id)}) for a in catalog()]


@router.get("/commands", response_model=list[Command])
def get_commands() -> list[Command]:
    return commands()


class Swatch(BaseModel):
    name: str
    hex: str


@router.get("/palette", response_model=list[Swatch])
def get_palette() -> list[Swatch]:
    """The colour-blind-safe colours (Okabe-Ito) a condition can be given."""
    return [Swatch(name=n, hex=h) for n, h in OKABE.items() if n != "lgrey"]


# --- manifests ---------------------------------------------------------------


def _driver(kind: str) -> Any:
    """The batch driver module that reads ``kind`` manifests."""
    if kind not in MANIFEST_KINDS:
        raise HTTPException(400, f"{kind} takes a folder, not a manifest")
    return importlib.import_module(f"..{kind}_batch", __package__)


def check_manifest(kind: str, manifest: dict[str, Any]) -> tuple[dict | None, list[str]]:
    """The manifest as the batch driver reads it (defaults filled, paths resolved) and
    every problem the driver finds in it (None and the problems when it would not run). A
    manifest sent here has no folder of its own to resolve a relative path against (the check
    and the run would each use another), so every stack and blank is named by its whole path."""
    mod = _driver(kind)
    relative = [p for p in manifest_paths(manifest) if not Path(p).expanduser().is_absolute()]
    if relative:
        return None, [
            f"“{p}” is not a whole path: name each stack and blank by its full path"
            for p in relative
        ]
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "manifest.json"
        p.write_text(json.dumps(manifest), encoding="utf-8")
        try:
            return mod.load_manifest(p), []
        except ValueError as e:
            lines = str(e).split("\n  - ")
            return None, (lines[1:] if len(lines) > 1 else lines)


def blank_problems(kind: str, loaded: dict) -> list[str]:
    """Every blank of a driver-read depth manifest that the run would refuse
    (`depth_batch.load_blanks`, which reads them), so the run is refused before it
    starts with each problem pinned to its condition; empty for kinds the catalog
    does not check against blanks (`blank_check`)."""
    if not any(a.id == kind and a.blank_check for a in catalog()):
        return []
    try:
        _driver(kind).load_blanks(loaded["groups"], loaded)
    except ValueError as e:
        return str(e).split("\n  - ")[1:]
    return []


def confine_manifest(loaded: dict, allowed: tuple[Path, ...]) -> None:
    """HTTP 403 naming the first stack or blank of a driver-read manifest that lies
    outside ``allowed`` (a job must read only what the GUI may)."""
    for group in loaded["groups"]:
        background = group.get("background") or []
        blanks = [background] if isinstance(background, str) else list(background)
        for path in [*(st["path"] for st in group["stacks"]), *blanks]:
            try:
                confine(path, allowed)
            except HTTPException as e:
                raise HTTPException(
                    e.status_code, f"group {group['name']!r}: {path}: {e.detail}"
                ) from e


class ManifestIn(BaseModel):
    kind: Kind
    manifest: dict[str, Any]


class Problems(BaseModel):
    ok: bool
    problems: list[str]


@router.post("/manifests/validate", response_model=Problems)
def validate_manifest(request: Request, body: ManifestIn) -> Problems:
    """Every problem for which `submit_job` would refuse the run, so it shows before Run."""
    loaded, problems = check_manifest(body.kind, body.manifest)
    if loaded is not None:
        try:
            confine_manifest(loaded, request.app.state.settings.readable)
            problems = blank_problems(body.kind, loaded)
        except HTTPException as e:
            problems = [str(e.detail)]
    return Problems(ok=not problems, problems=problems)


class SaveIn(ManifestIn):
    path: str
    # the folder the user agreed, in a dialog that named it, to save into although the
    # experiment reads its stacks from there (`dataguard`)
    confirm_output: str | None = None


class DataFolder(BaseModel):
    folder: str | None  # the folder that is data: the one asked about, or the one it lies in
    holds: str | None  # what makes it data, in words ("the conditions “Ctrl” and “Drug”")


@router.get("/data-folder", response_model=DataFolder)
def get_data_folder(request: Request, path: str) -> DataFolder:
    """Whether a run kept in the folder at ``path`` would ask first (`dataguard`), and why: the
    folder chooser says so before the user picks it."""
    s = request.app.state.settings
    folder = real(confine(path, s.readable))
    if inside(folder, real(s.workdir)):
        return DataFolder(folder=None, holds=None)
    found = data_holder(folder / "run", s.readable)
    return DataFolder(folder=str(found[0]) if found else None, holds=found[1] if found else None)


@router.post("/manifests/save")
def save_manifest(request: Request, body: SaveIn) -> dict[str, str]:
    s = request.app.state.settings
    p = confine(body.path, s.readable)
    if p.suffix.lower() != ".json":
        raise HTTPException(400, "a manifest is saved as a .json file")
    data = stack_folders(manifest_paths(body.manifest))
    guard(p.parent, data, s.workdir, body.confirm_output, SAVE_REMEDY, s.readable)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(body.manifest, indent=2), encoding="utf-8")
    return {"path": str(p)}


@router.get("/manifests/load")
def load_manifest(request: Request, path: str) -> dict[str, Any]:
    p = confine(path, request.app.state.settings.readable)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("groups"), list):
            data = resolve_paths(data, p)  # relative paths name files beside the manifest
    except (OSError, ValueError) as e:
        raise HTTPException(422, f"cannot read {p.name}: {e}") from e
    return {"path": str(p), "manifest": data}


# --- jobs --------------------------------------------------------------------


class JobIn(BaseModel):
    kind: Kind
    label: str = ""
    output_dir: str | None = None
    # the output folder the user agreed, in a dialog that named it, to write although the
    # run reads its data from there (`dataguard`); any other output there is refused
    confirm_output: str | None = None
    manifest: dict[str, Any] | None = None
    input_dir: str | None = None
    input_file: str | None = None  # the table or stack of a table or stack command
    variant: str | None = None  # the figure kind of ``figure``
    params: dict[str, Any] = {}
    # give back an earlier job with the same kind, input, settings and output folder
    # (queued, running or finished), e.g. a sample-size plan opened again
    reuse: bool = False
    # an experiment's possible extra fields counted as samples, and its left-out stacks
    flagged: list[str] = []
    left_out: list[str] = []
    # those of ``left_out`` left out because they cannot be read or measured: the run's
    # record says it is incomplete
    skipped: list[str] = []
    # why each stack of ``left_out`` was left out, by path ("left out by you", "could not be
    # read: …"): the run's record says it
    left_out_why: dict[str, str] = {}
    # a depth run's AUC windows fitted to its shallowest counted stack, this deep (µm)
    windows_fitted_um: float | None = None
    # a folder analysis run on an experiment's conditions (quant3d/quant2d --conditions):
    # its groups as a manifest's (name, stacks [{path}], control, color)
    groups: list[dict[str, Any]] | None = None
    # the folder the experiment was filled from: the run's dataset when it holds every
    # stack, though they all lie in one condition's folder (r15 Live/Dead R15-11)
    dataset: str | None = None


def _command_spec(request: Request, body: JobIn) -> dict[str, Any]:
    """The job spec of a table or stack command: its input confined to the roots,
    its kind and settings checked."""
    if not body.input_file:
        raise HTTPException(400, f"a {body.kind} job needs a table or stack")
    source = confine(body.input_file, request.app.state.settings.readable)
    if not source.exists():
        raise HTTPException(404, f"{source} does not exist")
    params = {**body.params, **_second_inputs(request, body)}
    problem = variant_problem(body.kind, body.variant)
    try:
        if problem:
            raise ValueError(problem)
        option_args(body.kind, params)
        if body.kind == "validate" and not params.get("batch"):
            _refuse_intensity([source, Path(params["truth"])])
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return {"input": str(source), "variant": body.variant, "params": params}


def _second_inputs(request: Request, body: JobIn) -> dict[str, str]:
    """A command's second input files (`SECOND_INPUTS`), each confined to the roots."""
    out = {}
    for name in SECOND_INPUTS.get(body.kind, ()):
        value = body.params.get(name)
        if not isinstance(value, str) or not value:
            raise HTTPException(400, f"a {body.kind} job needs {name}, a file")
        path = confine(value, request.app.state.settings.readable)
        if not path.exists():
            raise HTTPException(404, f"{path} does not exist")
        out[name] = str(path)
    for name in PATH_SETTINGS.get(body.kind, ()):
        value = body.params.get(name)
        if isinstance(value, str) and value:
            path = confine(value, request.app.state.settings.readable)
            if not path.exists():
                raise HTTPException(404, f"{path} does not exist")
            out[name] = str(path)
    return out


def _path_settings(kind: str) -> tuple[str, ...]:
    """A command's settings that name a file or folder it reads."""
    return (*SECOND_INPUTS.get(kind, ()), *PATH_SETTINGS.get(kind, ()))


def _refuse_intensity(paths: list[Path]) -> None:
    """ValueError naming the first of ``paths`` that is an intensity image, not labels
    (`validate.looks_like_intensity`): scoring one would count every bright patch as an
    object. A file the command cannot read is left to it to refuse."""
    from .. import validate
    from ..cli_methods import load_labels

    for path in paths:
        try:
            labels = load_labels(path)
        except ValueError:
            continue
        if validate.looks_like_intensity(labels):
            raise ValueError(
                f"{path.name} is an intensity image, not labels: choose a label image "
                "(0 = background, each object its own number) or a mask. To score "
                f"{APP_NAME}'s own objects, run the analysis with “Save the objects as "
                "label images” and score the run."
            )


def _in_folder(path: Path, folder: Path, given: str | None) -> bool:
    """Whether ``path`` is a file the run finds under ``folder`` (as confined) or ``given``
    (the folder as the user named it): by where it sits, so a link inside the folder to a
    file elsewhere is one of its stacks, as the command finds it."""
    sits = Path(os.path.abspath(path))
    folders = [folder, Path(os.path.abspath(given))] if given else [folder]
    return any(sits.is_relative_to(f) for f in folders) or path.resolve().is_relative_to(folder)


def _folder_groups(
    body: JobIn, folder: Path, readable: tuple[Path, ...] | None = None
) -> list[dict[str, Any]]:
    """An experiment's groups for a folder analysis that takes them (``--conditions``):
    each a name and its stacks, every stack a file in the analysed ``folder`` (a link there
    included, when the file it reaches may be read: `confine`)."""
    if body.kind not in GROUPED_KINDS:
        raise HTTPException(422, f"{body.kind} does not take an experiment's conditions")
    groups = body.groups or []
    for g in groups:
        stacks = g.get("stacks")
        if not isinstance(g.get("name"), str) or not isinstance(stacks, list) or not stacks:
            raise HTTPException(422, "every condition needs a name and at least one stack")
        for st in stacks:
            path = Path(str(st.get("path", ""))) if isinstance(st, dict) else Path()
            if not _in_folder(path, folder, body.input_dir) or not path.exists():
                raise HTTPException(422, f"{path.name or path} is not a stack in {folder.name}")
            if readable is not None:
                confine(path, readable)  # the file a link reaches, too
    if not groups:
        raise HTTPException(422, "the experiment has no conditions with stacks")
    return groups


@router.post("/jobs", response_model=Job, status_code=201)
def submit_job(request: Request, body: JobIn) -> Job:
    s = request.app.state.settings
    out = confine(body.output_dir, s.readable) if body.output_dir else None
    if body.kind in COMMAND_KINDS:
        spec: dict[str, Any] = _command_spec(request, body)
        read = [spec["input"], *(spec["params"].get(n) for n in _path_settings(body.kind))]
        files = [r for r in read if isinstance(r, str)]
        data = input_folders(files) + run_data_folders(files)  # and the run's own data
    elif body.kind in MANIFEST_KINDS:
        if body.manifest is None:
            raise HTTPException(400, f"a {body.kind} job needs a manifest")
        loaded, problems = check_manifest(body.kind, body.manifest)
        if loaded is None:
            raise HTTPException(422, {"problems": problems})
        confine_manifest(loaded, s.readable)
        problems = blank_problems(body.kind, loaded)
        if problems:
            raise HTTPException(422, {"problems": problems})
        try:
            option_args(body.kind, body.params)  # the job options, e.g. --workers
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        spec = {"manifest": body.manifest, "params": body.params}
        data = stack_folders(manifest_paths(loaded))
    else:
        if not body.input_dir:
            raise HTTPException(400, f"a {body.kind} job needs an input folder")
        folder = confine(body.input_dir, s.readable)
        if not folder.is_dir():
            raise HTTPException(404, f"{folder} is not a folder")
        try:
            option_args(body.kind, body.params)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        spec = {"input_dir": str(folder), "params": body.params}
        if body.groups is not None:
            spec["groups"] = _folder_groups(body, folder, s.readable)
        data = [folder]
    data += dataset_roots(data, s.browsable, tuple(s.granted))  # a one-condition dataset's too
    # what the data guard asks about is the very folder written (`free_output`), as for a
    # re-run; agreeing to the folder asked for agrees to the one written for it
    written = request.app.state.jobs.free_output(out) if out else None
    agreed = body.confirm_output
    if out and agreed and real(agreed) == real(out):
        agreed = str(written)
    guard(written, data, s.workdir, agreed, roots=s.readable)
    label = body.label or body.kind
    notes = {
        "flagged": body.flagged,
        "left_out": body.left_out,
        "skipped": body.skipped,
        "left_out_why": body.left_out_why,
        "windows_fitted_um": body.windows_fitted_um,
        "dataset": body.dataset,
    }
    return request.app.state.jobs.submit(body.kind, spec, out, label, reuse=body.reuse, notes=notes)


@router.get("/jobs", response_model=list[Job])
def list_jobs(request: Request) -> list[Job]:
    return request.app.state.jobs.list()


def _job(request: Request, job_id: str) -> Job:
    job = request.app.state.jobs.get(job_id)
    if job is None:
        raise HTTPException(404, f"no job {job_id}")
    return job


@router.get("/jobs/{job_id}", response_model=Job)
def get_job(request: Request, job_id: str) -> Job:
    return _job(request, job_id)


class Skipped(BaseModel):
    condition: str
    file: str  # the file's name, as failures.csv names it


class RerunIn(BaseModel):
    skip: list[Skipped]
    # settings changed for the new run (a folder run's, e.g. {"save_labels": true})
    settings: dict[str, Any] = {}
    # where the folder the run read is now, when it moved (`repeats.relocated`)
    input_dir: str | None = None
    # the new folder the user agreed, in a dialog that named it, to write among their data
    # (`dataguard.guard_new_outputs`: agreeing to the run's own folder never covers it)
    confirm_output: list[str] = []
    # write the new run among FluoroStats's runs instead of beside the run
    in_runs: bool = False


# why a stack the run is repeated without was left out
RERUN_WHY = "could not be measured in the run it repeats"


def moved_inputs(
    kind: str, spec: dict[str, Any], readable: tuple[Path, ...], input_dir: str | None
) -> dict:
    """A job's ``spec`` with what it read inside a folder since moved read from
    ``input_dir`` (`repeats.relocated`); HTTP 409 ``inputs_moved`` naming that folder
    when it is gone and ``input_dir`` is not given, so the user says where it is now
    (r13 walk-2 M1); ValueError when files are still missing there."""
    from .repeats import MissingInput, relocated

    try:
        if kind in MANIFEST_KINDS:
            return {**spec, "manifest": relocated(spec["manifest"], readable, input_dir)}
        return relocated(spec, readable, input_dir)
    except MissingInput as e:
        detail = {"reason": "inputs_moved", "message": str(e), "folder": str(e.folder)}
        raise HTTPException(409, detail) from e


@router.post("/jobs/{job_id}/rerun", response_model=Job, status_code=201)
def rerun_job(request: Request, job_id: str, body: RerunIn) -> Job:
    """Run ``job_id`` again without the stacks it could not measure (``skip``): the same
    analysis and settings, beside its folder, the stacks left out recorded as such, read
    from where the folder it read is now (`moved_inputs`)."""
    job = _job(request, job_id)
    jobs = request.app.state.jobs
    readable = request.app.state.settings.readable
    try:
        spec = json.loads((jobs.dir(job_id) / SPEC_FILE).read_text(encoding="utf-8"))
        spec = moved_inputs(job.kind, spec, readable, body.input_dir)
        skipped = [(s.condition, s.file) for s in body.skip]
        again, gone = rerun_spec(job.kind, spec, skipped, body.settings)
    except OSError as e:
        raise HTTPException(
            422, "this run's settings were not kept, so it cannot be run again"
        ) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    out = Path(job.output_dir)
    requested = (
        None if out.parent == jobs.dir(job_id) else out
    )  # FluoroStats' own folder: a new one
    if requested is not None:
        requested = None if body.in_runs else jobs.free_output(requested)
        settings = request.app.state.settings
        guard_new_outputs([requested], again, settings, body.confirm_output)
    notes = {
        "flagged": job.flagged,
        "left_out": [*job.left_out, *gone],
        "skipped": [*job.skipped, *gone],
        "left_out_why": {**job.left_out_why, **dict.fromkeys(gone, RERUN_WHY)},
        "dataset": job.source,
    }
    return jobs.submit(job.kind, again, requested, job.label, notes=notes)


@router.post("/jobs/{job_id}/cancel", response_model=Job)
def cancel_job(request: Request, job_id: str) -> Job:
    _job(request, job_id)
    return request.app.state.jobs.cancel(job_id)


@router.get("/jobs/{job_id}/log")
def get_log(request: Request, job_id: str, offset: int = 0) -> dict[str, Any]:
    _job(request, job_id)
    text, end = request.app.state.jobs.log(job_id, offset)
    return {"text": text, "offset": end}


#: Seconds a job's event stream may stay silent before it sends a comment line: a job
#: waiting in the queue says nothing for minutes, and WebKit drops a request that has
#: sent no bytes for 60 s ("The request timed out").
EVENTS_HEARTBEAT_S = 15.0


@router.get("/jobs/{job_id}/events")
async def job_events(request: Request, job_id: str, interval: float = Query(0.25, ge=0.1, le=5)):
    """Server-sent events: ``log`` (new console text) and ``job`` (state), until the
    job ends; a comment line every `EVENTS_HEARTBEAT_S` when nothing else was sent. The
    jobs' lock and the log file are waited on in a worker thread, never the event loop."""
    await run_in_threadpool(_job, request, job_id)
    jobs = request.app.state.jobs

    async def stream():
        offset, last, sent = 0, None, time.monotonic()
        while True:
            # state before log: a job is final only after its last line is written,
            # so the log read after a final state is complete
            job = await run_in_threadpool(jobs.get, job_id)
            text, offset = await run_in_threadpool(jobs.log, job_id, offset)
            state = job.model_dump_json()
            said = bool(text) or state != last
            if text:
                yield f"event: log\ndata: {json.dumps(text)}\n\n"
            if state != last:
                yield f"event: job\ndata: {state}\n\n"
                last = state
            if not said and time.monotonic() - sent >= EVENTS_HEARTBEAT_S:
                yield ": still here\n\n"
                said = True
            if said:
                sent = time.monotonic()
            if job.status in FINAL:
                return
            await asyncio.sleep(interval)
            if await request.is_disconnected():  # pragma: no cover — browser went away
                return

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )


# --- results -----------------------------------------------------------------

_KINDS = {
    ".csv": "table",
    ".tsv": "table",
    ".png": "image",
    ".jpg": "image",
    ".pdf": "pdf",
    ".svg": "vector",
    ".obj": "mesh",
    ".stl": "mesh",
    ".json": "record",
    ".txt": "text",
}


class RunFile(BaseModel):
    name: str
    path: str
    kind: str
    size: int


class Run(BaseModel):
    path: str
    tool: str | None
    config: dict[str, Any] | None
    files: list[RunFile]
    truncated: bool = False  # more files, or deeper folders, than are listed
    warning: str | None = None  # run_config.json could not be read
    # the record names no analysis (written before records did): ``tool`` was read from its tables
    tool_inferred: bool = False


# A quant run's per-file table, by the measure only that analysis writes (an older record names no tool).
_QUANT_BY_COLUMN = {"volume_fraction": "quant3d", "area_fraction": "quant2d"}


def inferred_tool(folder: Path) -> str | None:
    """The analysis that wrote a run folder whose record does not name it: the one whose
    per-sample table is there (`Analysis.outputs`), the 3D and 2D quant analyses (both
    per_file.csv) told apart by the measure in its header; None when no table says."""
    found = [a.id for a in catalog() if (folder / a.outputs.get("per_sample", "\0")).is_file()]
    if len(found) == 1:
        return found[0]
    try:
        with (folder / "per_file.csv").open(encoding="utf-8", newline="") as f:
            header = next(csv.reader(f), [])
    except (OSError, UnicodeDecodeError):
        return None
    tools = {_QUANT_BY_COLUMN[c] for c in header if c in _QUANT_BY_COLUMN}
    return tools.pop() if len(tools) == 1 else None


RUN_MAX_DEPTH = 3  # sub-folder levels listed below a run folder
RUN_MAX_FILES = 2000


def run_files(folder: Path) -> tuple[list[RunFile], bool]:
    """A run folder's visible files, in path order, at most `RUN_MAX_DEPTH` folders
    down and `RUN_MAX_FILES` in all; and whether any were left out."""
    files: list[RunFile] = []
    truncated = False
    for here, dirs, names in os.walk(folder):
        rel = Path(here).relative_to(folder)
        # a sub-folder holding its own record is another run (a side run written inside
        # this one): never part of this run's files
        dirs[:] = sorted(
            d for d in dirs if not d.startswith(".") and not (Path(here) / d / RUN_RECORD).is_file()
        )
        if dirs and len(rel.parts) >= RUN_MAX_DEPTH:
            truncated, dirs[:] = True, []
        for name in sorted(n for n in names if not n.startswith(".")):
            f = Path(here) / name
            try:
                size = f.stat().st_size
            except OSError:  # e.g. a dangling link
                continue
            if len(files) >= RUN_MAX_FILES:
                return files, True
            kind = _KINDS.get(f.suffix.lower(), "other")
            files.append(RunFile(name=str(rel / name), path=str(f), kind=kind, size=size))
    return files, truncated


@router.get("/run", response_model=Run)
def get_run(request: Request, path: str) -> Run:
    """A finished run: its ``run_config.json`` and files. 404 for a folder that is not
    a run; a record that cannot be read gives ``config: null`` and a ``warning``. A
    folder with no record whose tables say which analysis wrote them (`inferred_tool`:
    results from before runs kept one) opens from those tables, its settings unknown."""
    folder = confine(path, request.app.state.settings.readable)
    record = folder / RUN_RECORD
    if not record.is_file():
        return _unrecorded_run(folder)
    config, warning = None, None
    try:
        config = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        warning = f"{RUN_RECORD} cannot be read: {e}"
    if config is not None and not isinstance(config, dict):
        config, warning = None, f"{RUN_RECORD} does not hold a run record"
    files, truncated = run_files(folder)
    tool = (config or {}).get("tool")
    inferred = config is not None and not tool and (tool := inferred_tool(folder)) is not None
    return Run(
        path=str(folder),
        tool=tool,
        # every view reads the analysis from the record: an inferred one is put there (the file stays as it is)
        config={**config, "tool": tool} if inferred and config is not None else config,
        files=files,
        truncated=truncated,
        warning=warning,
        tool_inferred=inferred,
    )


def _unrecorded_run(folder: Path) -> Run:
    """A results folder without its record, read from its tables; 404 when they do not
    say which analysis wrote them."""
    tool = inferred_tool(folder)
    if tool is None:
        raise HTTPException(404, f"{folder} is not a run folder (no {RUN_RECORD})")
    files, truncated = run_files(folder)
    warning = (
        f"This folder has no {RUN_RECORD}: its analysis was read from its tables, and the "
        "settings and version that made them are unknown."
    )
    return Run(
        path=str(folder),
        tool=tool,
        config={"tool": tool},
        files=files,
        truncated=truncated,
        warning=warning,
        tool_inferred=True,
    )


@router.get("/run/zip")
def get_run_zip(request: Request, path: str, name: str = "") -> StreamingResponse:
    """Every file a run folder lists (`run_files`), as one .zip download named ``name``
    (the file name the interface's save sheet proposes) or else after the run
    (`zip_name`), its files in a folder of that name less ".zip": one name for the file and
    its folder, never the "output" every run in the app's runs folder is kept in."""
    folder = confine(path, request.app.state.settings.readable)
    if not (folder / RUN_RECORD).is_file() and inferred_tool(folder) is None:
        raise HTTPException(404, f"{folder} is not a run folder (no {RUN_RECORD})")
    files, _ = run_files(folder)
    name = _UNSAFE.sub("-", name.removesuffix(".zip").strip())
    if not name.strip("."):
        name = zip_name(folder, request.app.state.jobs.list())
    spool = tempfile.SpooledTemporaryFile(max_size=64 * 2**20)
    with zipfile.ZipFile(spool, "w", zipfile.ZIP_DEFLATED) as archive:
        for f in files:
            # what /raw refuses (a link out of the readable folders) is never zipped either
            if within(Path(os.path.realpath(f.path)), request.app.state.settings.readable):
                archive.write(f.path, arcname=str(Path(name) / f.name))
    spool.seek(0)

    def chunks():
        with spool:
            while block := spool.read(2**20):
                yield block

    headers = {"Content-Disposition": attachment(f"{name}.zip")}
    return StreamingResponse(chunks(), media_type="application/zip", headers=headers)


# characters no file system takes in a name; ": " reads as " - " in a file name
_UNSAFE = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def zip_name(folder: Path, jobs: list[Job]) -> str:
    """A run's .zip name: the job's own name and the day it ran ("Compare groups - Per
    stack 2026-12-09"), or the folder's name for a run no job here wrote."""
    job = next((j for j in jobs if Path(j.output_dir) == folder), None)
    if job is None:
        return folder.name
    day = time.strftime("%Y-%m-%d", time.localtime(job.created))
    label = _UNSAFE.sub("-", job.label.strip().replace(": ", " - ").replace(" / ", " - "))
    return f"{label} {day}"


def attachment(filename: str) -> str:
    """A Content-Disposition naming a download: plain for an ASCII name, else an ASCII
    stand-in and the real name (RFC 6266), which every browser and webview prefers."""
    plain = filename.replace("–", "-").replace("—", "-")
    ascii_ = unicodedata.normalize("NFKD", plain).encode("ascii", "ignore").decode("ascii")
    head = f'attachment; filename="{ascii_}"'
    return head if ascii_ == filename else f"{head}; filename*=UTF-8''{quote(filename)}"


class Table(BaseModel):
    columns: list[str]
    rows: list[list[Any]]
    truncated: bool
    total: int  # data rows in the file, of which ``rows`` are the first


# Columns that name things (a condition, a stack, a file) are text exactly as written,
# even when every value reads as a number: "1e-3", "007" and "1.50" are names, not 0.001,
# 7 and 1.5. Measures (every other column) are numbers.
_LABEL_COLUMNS = re.compile(
    r"(condition|group|stack|file|filename|sample|label|name|path|role|note|channel_used"
    r"|(condition|group|stack|sample)_[ab]|.*_(name|label|file|path|note))",
    re.IGNORECASE,
)


def _numeric(rows: list[list[str]], i: int, decimal: str) -> bool:
    """Whether column ``i`` is a measure: every filled cell of it, in every row, a number
    (`table_io.number`), as `table_io.read_table` decides; a column holding any other
    text is names, its numeric-looking cells ("007") kept as written."""
    filled = [r[i] for r in rows if i < len(r) and r[i].strip()]
    return all(number(v, decimal) is not None for v in filled)


def _cell(v: str, decimal: str = ".") -> Any:
    f = number(v, decimal)  # as the table commands read it (`table_io.number`)
    if f is None:
        return v
    return f if f == f else None  # NaN -> None


@router.get("/run/table", response_model=Table)
def get_table(request: Request, path: str, max_rows: int = Query(5000, ge=0)) -> Table:
    """A table's first ``max_rows`` rows (0: every row, which charts draw), and how many
    it holds: a run's, or one written elsewhere (a sample sheet beside the stacks), however
    its values are separated and its decimals written (`table_io`), its columns named as
    the table commands name them; an .xlsx's first sheet when openpyxl is installed."""
    p = confine(path, request.app.state.settings.readable)
    if p.suffix.lower() not in TABLE_SUFFIXES:
        raise HTTPException(400, "only .csv, .tsv, .txt and .xlsx tables can be read")
    if not p.is_file():
        raise HTTPException(404, f"{p} is not a file")
    try:
        return _read_table(p, max_rows)
    except (OSError, ValueError, csv.Error, ImportError) as e:  # UnicodeDecodeError is a ValueError
        raise HTTPException(422, f"cannot read {p.name}: {e}") from e


# The table files the GUI reads: runs write .csv; a sample sheet may be any of these.
TABLE_SUFFIXES = (".csv", ".tsv", ".txt", ".xlsx")


def _xlsx_rows(p: Path) -> list[list[str]]:
    """The first sheet of an .xlsx as text cells (empty cells ""); ImportError without openpyxl."""
    try:
        import openpyxl
    except ImportError as e:
        raise ImportError("reading .xlsx needs openpyxl; save the sheet as .csv") from e
    book = openpyxl.load_workbook(p, read_only=True, data_only=True)
    try:
        return [
            ["" if v is None else str(v) for v in r]
            for r in book.worksheets[0].iter_rows(values_only=True)
        ]
    finally:
        book.close()


def _read_table(p: Path, max_rows: int) -> Table:
    decimal = "."
    if p.suffix.lower() == ".xlsx":
        lines = _xlsx_rows(p)
        columns, raw = (clean_header(lines[0]), lines[1:]) if lines else ([], [])
    else:
        columns, raw, fmt = read_rows(p)
        decimal = fmt.decimal
    shown = raw if not max_rows else raw[:max_rows]
    text = [
        bool(_LABEL_COLUMNS.fullmatch(c.strip())) or not _numeric(raw, i, decimal)
        for i, c in enumerate(columns)
    ]
    rows = [
        [v if i < len(text) and text[i] else _cell(v, decimal) for i, v in enumerate(r)]
        for r in shown
    ]
    return Table(columns=columns, rows=rows, truncated=len(rows) < len(raw), total=len(raw))


@router.get("/raw")
def get_raw(request: Request, path: str, download: bool = False, name: str | None = None):
    """The file at ``path``; with ``download``, saved as ``name`` (the interface's name for
    it, "<run> — Per stack.csv"), else as the file's own name: a browser takes the
    header's name over the link's (r15 quant walk N-L1)."""
    p = confine(path, request.app.state.settings.readable)
    if not p.is_file():
        raise HTTPException(404, f"{p} is not a file")
    saved = PurePath(name).name if name else p.name  # a name, never a path
    return FileResponse(p, filename=saved if download else None)


__all__ = ["check_manifest", "confine_manifest", "router", "run_files"]

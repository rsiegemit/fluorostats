"""API routes: the analysis catalog and jobs (with a live event stream). A manifest's
checks and files are `manifests`'; a finished run's outputs are read by `results`."""

from __future__ import annotations

import asyncio
import json
import os
import time
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .. import fit_defaults, validate
from ..cli_methods import load_labels
from ..colors import OKABE
from ..gui_defaults import APP_NAME
from .catalog import Analysis, catalog
from .commands import (
    COMMAND_KINDS,
    PATH_SETTINGS,
    SECOND_INPUTS,
    Command,
    commands,
    variant_problem,
)
from .dataguard import (
    dataset_roots,
    guard,
    guard_new_outputs,
    input_folders,
    manifest_paths,
    real,
    run_data_folders,
    stack_folders,
)
from .job_spec import title_of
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
from .manifests import blank_problems, check_manifest, confine_manifest
from .preview import preview_fields
from .refusals import RefusalRoute
from .relocate import MissingInput, relocated
from .results import inferred_tool, run_files
from .security import confine

router = APIRouter(prefix="/api", tags=["analyses"], route_class=RefusalRoute)


@router.get("/analyses", response_model=list[Analysis])
def get_analyses() -> list[Analysis]:
    return [a.model_copy(update={"preview_fields": preview_fields(a.id)}) for a in catalog()]


class StackLayout(BaseModel):
    shape: list[int] = Field(min_length=4, max_length=4)  # (C, Z, Y, X)
    voxel_size_um: list[float] = Field(min_length=3, max_length=3)  # (z, y, x)


class FitIn(BaseModel):
    values: dict[str, Any]
    stacks: list[StackLayout]
    given: list[str] = []  # the settings the user set: kept as set


class FitOut(BaseModel):
    values: dict[str, Any]
    # with AUC windows: each stack's depth of its last reference slice, by the values' n_surface
    reference_um: list[float]


@router.post("/fit", response_model=FitOut)
def post_fit(body: FitIn) -> FitOut:
    """An analysis's settings with the defaults that suit one scale of stack fitted to these
    stacks (`fit_defaults.fitted`), as the command line fits them."""
    if not body.stacks:  # never the values handed back as if fitted: the interface holds Run
        raise HTTPException(422, "there is no stack to fit the defaults to")
    layouts = [(s.shape, s.voxel_size_um) for s in body.stacks]
    n = fit_defaults.n_surface(body.values)
    reference = [fit_defaults.reference_depth_um(lay, n) for lay in layouts]
    return FitOut(
        values=fit_defaults.fitted(body.values, layouts, body.given),
        reference_um=reference if fit_defaults.WINDOWS in body.values else [],
    )


# The folder holding the package's vocabulary files (dyes.json, blank_words.json,
# condition_colors.json).
PACKAGE_DIR = Path(__file__).parents[1]


@router.get("/vocabulary")
def get_vocabulary() -> dict[str, Any]:
    """The package's vocabularies, read from its files on every request, so an edit to
    any reaches the interface without a rebuild: ``dyes`` (dyes.json, channel names read
    as dyes), ``blank_words`` (blank_words.json, file names that may mark a blank),
    ``units`` (units.json, the units and words of a condition's name), ``measures``
    (measures.json, each output column's label, unit and help) and ``condition_colors``
    (condition_colors.json, the palette the board and the figures draw from)."""
    return {
        key: json.loads((PACKAGE_DIR / f"{key}.json").read_text(encoding="utf-8"))
        for key in ("dyes", "blank_words", "units", "measures", "condition_colors")
    }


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
        raise HTTPException(400, f"{title_of(body.kind)} needs a table or stack to read.")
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
            raise HTTPException(400, f"{title_of(body.kind)} needs an experiment file.")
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
            raise HTTPException(400, f"{title_of(body.kind)} needs a folder to read.")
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
    # where the folder the run read is now, when it moved (`relocate.relocated`)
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
    ``input_dir`` (`relocate.relocated`); HTTP 409 ``inputs_moved`` naming that folder
    when it is gone and ``input_dir`` is not given, so the user says where it is now
    (r13 walk-2 M1); ValueError when files are still missing there."""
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


__all__ = [
    "blank_problems",
    "check_manifest",
    "confine_manifest",
    "inferred_tool",
    "router",
    "run_files",
]

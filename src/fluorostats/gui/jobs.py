"""Background analyses: the fluorostats command line, run in a subprocess.

A job is one CLI command (``quant3d``, ``quant2d``, ``depth``, ``viability`` or
``domains``; or a table or stack command, `commands.COMMAND_KINDS`) with the same
arguments a user would type, so a GUI run writes exactly the outputs and
``run_config.json`` of a command-line run. Jobs queue
(``max_jobs`` at once), stream their console output, report progress from the
batch drivers' per-stack lines, and can be cancelled. Each job keeps its manifest,
log and record in ``<workdir>/jobs/<id>/``.

Jobs never pass ``--overwrite``: a requested output folder that already holds
files (or is another pending job's) is replaced by a free sibling (``<name> 2``,
``<name> 3``, …), recorded in `Job.output_dir`, so two runs never share a folder.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any, Literal

import click
from pydantic import BaseModel

from .. import parallel
from ..cli import cli, quant_inputs
from ..cli_paths import get_condition
from ..gui_defaults import APP_NAME
from ..manifest import READING_FIELDS, names_time_points
from ..report import (
    LABELS_DIR,
    RUN_RECORD,
    STACK_LINE,
    record_left_out_why,
    record_skipped,
    record_windows_fitted,
)
from ..validate_batch import label_files, prediction_root
from .catalog import catalog
from .commands import COMMAND_KINDS, SECOND_INPUTS
from .dataguard import manifest_paths

Kind = Literal[
    "quant3d", "quant2d", "depth", "viability", "domains",
    "stats", "power", "figure", "project", "render", "agreement", "validate", "join",
]  # fmt: skip
Status = Literal["queued", "running", "succeeded", "failed", "cancelled", "interrupted"]
FINAL: tuple[Status, ...] = ("succeeded", "failed", "cancelled", "interrupted")
# the analyses that read an experiment's manifest, and the folder analyses that can run on an
# experiment's conditions (their --conditions), by what the catalog says each reads
MANIFEST_KINDS = tuple(a.id for a in catalog() if a.input == "manifest")
GROUPED_KINDS = tuple(a.id for a in catalog() if a.input == "folder")
SPEC_FILE = "spec.json"  # what a job ran, kept in its folder
MANIFEST_FILE = "manifest.json"  # the manifest an analysis of one ran, kept beside it
JOB_ID = re.compile(r"[\w-]+")  # a job's id: one plain name, its folder's (`JobManager.dir`)
KILL_AFTER = 10.0  # seconds a cancelled job has to stop before it is killed
# why a run failed when it ended on a Python traceback (an error inside FluoroStats, not a
# problem with the data or settings, which the CLI states on an "Error:" line)
TRACEBACK_LINE = "Traceback (most recent call last):"
INTERNAL_ERROR = (
    f"{APP_NAME} stopped on an error of its own, not one in your data or settings. "
    "Run it again; if it fails again, report it with the log"
)
# matplotlib's notice when it indexes the system's fonts (once per cache folder): about
# the app's start, not the run, so it is kept out of the run's log
FONT_CACHE_NOTICE = "Matplotlib is building the font cache"


def job_env(base: Mapping[str, str]) -> dict[str, str]:
    """An analysis's environment: the user's (exception CFG-3: nothing here reads it), with
    the folder holding this server's own fluorostats first on PYTHONPATH, so a job runs the
    code the server runs, never another installed copy. A frozen engine carries its own."""
    env = {**base, "PYTHONUNBUFFERED": "1", "MPLBACKEND": "Agg"}
    if not getattr(sys, "frozen", False):
        own = str(Path(__file__).resolve().parents[2])
        env["PYTHONPATH"] = os.pathsep.join(p for p in (own, base.get("PYTHONPATH")) if p)
    return env


_SIGKILL = getattr(signal, "SIGKILL", signal.SIGTERM)  # Windows has no SIGKILL


class Job(BaseModel):
    id: str
    kind: Kind
    label: str
    status: Status = "queued"
    created: float
    started: float | None = None
    finished: float | None = None
    returncode: int | None = None
    output_dir: str  # the folder the run writes (may differ from the one requested)
    total: int | None = None  # stacks to analyse, when known
    done: int = 0
    # processes the stacks are analysed in side by side, when known (as the run will
    # choose them, `parallel.resolve_workers`): how long is left depends on it
    workers: int | None = None
    error: str | None = None
    # the run recorded itself (run_config.json): a failed one may still have results
    record: bool = False
    # it saved its objects as label images (`--save-labels`): another run can be scored
    # against it
    labels: bool = False
    # what it read: a manifest's data folder, a folder analysis's folder, a command's file
    source: str | None = None
    # the run whose outputs a table or stack command read (a side run of that run)
    parent: str | None = None
    # what it ran (kind, input, settings, output asked for): a job sent with ``reuse``
    # and the same key is this one (`JobManager.submit`)
    key: str | None = None
    # what an experiment records beyond its manifest: possible extra fields it still
    # counted as samples (by label), and the stacks the user left out (by path)
    flagged: list[str] = []
    left_out: list[str] = []
    # the stacks left out because they could not be measured (by path, among
    # ``left_out``): the run's record then says it is incomplete
    skipped: list[str] = []
    # why each stack of ``left_out`` was left out (by path): "left out by you", "could not
    # be read: …"; its record says so once it has run. Empty for a job from before.
    left_out_why: dict[str, str] = {}
    # a depth run's AUC windows fitted to its shallowest counted stack, this deep (µm):
    # its record says so once it has run, for its Methods
    windows_fitted_um: float | None = None
    # a run repeated at another value of one setting (its manifest's ``sweep``:
    # setting, value, and the output folder of the run it repeats)
    sweep: dict[str, Any] | None = None
    # the job this one waits for (a repeat's score waits for the repeat): it starts once
    # that one has ended, and is cancelled with it when that one did not finish
    after: str | None = None


def job_key(kind: str, spec: dict[str, Any], output_dir: Path | None) -> str:
    """A job's identity: its kind, spec and requested output folder, settings in any order."""
    text = json.dumps([kind, spec, str(output_dir) if output_dir else None], sort_keys=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:32]


def cli_args(kind: Kind, job_dir: Path, output_dir: Path, spec: dict[str, Any]) -> list[str]:
    """The command-line arguments of a job (after ``fluorostats``)."""
    params = spec.get("params", {})
    if kind in MANIFEST_KINDS:  # the manifest, and the job options (--workers)
        manifest = job_dir / MANIFEST_FILE
        # the folder it writes, so the run's record names it (resolved.output_dir), and how
        # it reads its files, so the experiment file runs again as it ran (r14 ood N2)
        reading = {k: _reading_value(k, params[k]) for k in READING_FIELDS if k in params}
        if names_time_points(spec["manifest"]):  # each stack names its time point: no other reading
            reading.pop("time_points", None)
        kept = {**spec["manifest"], **reading, "output_dir": str(output_dir)}
        manifest.write_text(json.dumps(kept, indent=2), encoding="utf-8")
        return [kind, str(manifest), "--output", str(output_dir), *option_args(kind, params)]
    if kind in COMMAND_KINDS:  # [figure KIND] INPUT [SECOND INPUT]: a table, stack or labels
        args = [kind, *([spec["variant"]] if spec.get("variant") else []), str(spec["input"])]
        args += [str(params[name]) for name in SECOND_INPUTS.get(kind, ())]
        return [*args, "--output", str(output_dir), *option_args(kind, params)]
    args = [kind, "--input", str(spec["input_dir"]), "--output", str(output_dir)]
    if spec.get("groups"):  # an experiment's conditions, kept beside the job's log
        conditions = job_dir / "conditions.json"
        conditions.write_text(json.dumps({"groups": spec["groups"]}, indent=2), encoding="utf-8")
        args += ["--conditions", str(conditions)]
    return args + option_args(kind, spec.get("params", {}))


def _reading_value(name: str, value: Any) -> Any:
    """A reading setting as its manifest field holds it: a size as a number (the form
    sends text), a choice (a time-lapse's, the planes') as it is."""
    return float(value) if name.endswith("_um") else value


def rerun_spec(
    kind: str,
    spec: dict[str, Any],
    skip: list[tuple[str, str]],
    settings: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """``spec`` again without the stacks ``skip`` names, each by its (condition, file
    name) as failures.csv does, and the paths left out: dropped from a manifest's or an
    experiment's groups, or added to a folder run's --leave-out; a folder run's
    ``settings`` changed as given (e.g. saving its objects). ValueError when one names no
    stack of the run, none would be left, or settings are given for a manifest run."""
    if settings and kind in MANIFEST_KINDS:
        raise ValueError("this run's settings cannot be changed when it is run again")
    out, gone = _without(kind, spec, skip)
    if settings:
        out = {**out, "params": {**out.get("params", {}), **settings}}
    return out, gone


def _without(
    kind: str, spec: dict[str, Any], skip: list[tuple[str, str]]
) -> tuple[dict[str, Any], list[str]]:
    """`rerun_spec` without its settings: ``spec`` less the stacks ``skip`` names."""
    wanted = set(skip)
    if kind in MANIFEST_KINDS or spec.get("groups"):
        holder = copy.deepcopy(spec["manifest"] if kind in MANIFEST_KINDS else spec)
        gone = []
        for g in holder["groups"]:
            hit = [st for st in g["stacks"] if (g["name"], Path(st["path"]).name) in wanted]
            gone += [str(st["path"]) for st in hit]
            g["stacks"] = [st for st in g["stacks"] if st not in hit]
        holder["groups"] = [g for g in holder["groups"] if g["stacks"]]
        out = {**spec, "manifest": holder} if kind in MANIFEST_KINDS else holder
        groups = holder["groups"]
    else:
        params = spec.get("params", {})
        before = list(params.get("leave_out") or [])
        mode = params.get("condition_from", "parent")
        found = quant_inputs(kind, Path(spec["input_dir"]), before)
        gone = [str(f) for f in found if (get_condition(f, mode), f.name) in wanted]
        out = {**spec, "params": {**params, "leave_out": [*before, *gone]}}
        groups = [found] if len(found) > len(gone) else []
    if len(gone) < len(wanted):
        raise ValueError("a file to leave out is not one of the run's stacks")
    if not groups:
        raise ValueError("leaving these out would leave no stack to run")
    return out, gone


def unique_output_dir(requested: Path, taken: set[str]) -> Path:
    """``requested`` when it is free, else its first free sibling ``<name> 2``,
    ``<name> 3``, …; free means absent or an empty folder, and not in ``taken``."""

    def free(p: Path) -> bool:
        return str(p) not in taken and (not p.exists() or (p.is_dir() and not any(p.iterdir())))

    n, out = 2, requested
    while not free(out):
        out = requested.with_name(f"{requested.name} {n}")
        n += 1
    return out


def option_args(kind: str, params: dict[str, Any]) -> list[str]:
    """Click options for the GUI's settings of a folder, table or stack command
    (switches that the catalog shows inverted, e.g. "Save overlay images" for
    ``--no-overlays``, flip back; a list is repeated for a repeatable option and
    spread over a several-value one). ValueError for a setting the command does not
    have or a value of the wrong shape."""
    inverted = {p.name for a in catalog() if a.id == kind for p in a.params if p.invert}
    every = cli.commands[kind].params
    unknown = sorted(set(params) - {p.name for p in every})
    if unknown:
        raise ValueError(f"{kind} has no setting(s) {', '.join(unknown)}")
    out: list[str] = []
    for p in every:  # the input, output folder and --overwrite are the GUI's own
        if p.name in params and isinstance(p, click.Option) and p.name not in OWN_OPTIONS:
            out += _option(p, params[p.name], p.name in inverted)
    return out


OWN_OPTIONS = ("input_dir", "output_dir", "overwrite")


def _option(p: click.Option, v: Any, inverted: bool) -> list[str]:
    """The arguments of one option's value (none for an unset one)."""
    if p.is_flag:
        on = (not v) if inverted else bool(v)
        if p.secondary_opts:
            return [p.opts[0] if on else p.secondary_opts[0]]
        return [p.opts[0]] if on else []
    if v is None or v == "" or v == []:
        return []
    if p.multiple and isinstance(v, list) and all(map(_single, v)):
        return [a for x in v for a in (p.opts[0], str(x))]
    if p.nargs > 1 and isinstance(v, list) and len(v) == p.nargs and all(map(_single, v)):
        return [p.opts[0], *map(str, v)]
    if p.multiple or p.nargs > 1:
        shape = "a list of values" if p.multiple else f"{p.nargs} values"
        raise ValueError(f"setting {p.name} must be {shape}, got {v!r}")
    if not _single(v):
        raise ValueError(f"setting {p.name} must be a single value")
    _check_range(p, v)
    return [p.opts[0], str(v)]


def _check_range(p: click.Option, v: Any) -> None:
    """Refuse a number outside the option's range (open ends included), or a value the
    option's own check refuses (e.g. ``--workers``, ``--tile-grid``), before a job
    starts, with click's own words; any other value is left to the command."""
    try:
        if isinstance(p.type, (click.IntRange, click.FloatRange)):
            p.type.convert(v, p, None)
        if p.callback is not None:
            p.callback(click.Context(click.Command(None)), p, str(v))
    except click.BadParameter as e:
        raise ValueError(f"setting {p.name}: {e.message}") from None


def _single(v: Any) -> bool:
    return isinstance(v, (str, int, float)) and not isinstance(v, bool)


def job_source(kind: Kind, spec: dict[str, Any]) -> str | None:
    """What a job reads, for naming it: the deepest folder holding every stack and
    blank of a manifest, a folder analysis's folder, or a command's input file."""
    if kind in COMMAND_KINDS:
        return str(spec["input"])
    if kind not in MANIFEST_KINDS:
        return str(spec["input_dir"])
    paths = [p for p in manifest_paths(spec["manifest"]) if p]
    return os.path.commonpath([os.path.dirname(p) for p in paths]) if paths else None


def count_stacks(kind: Kind, spec: dict[str, Any]) -> int | None:
    """The stacks a run analyses: a manifest's, or the files a folder analysis reads
    (`cli.quant_inputs`; an experiment's extra fields there are recorded, not measured);
    None for a command or a folder that cannot be read."""
    if kind in MANIFEST_KINDS:
        return sum(len(g.get("stacks", [])) for g in spec["manifest"].get("groups", []))
    if spec.get("groups"):
        stacks = [st for g in spec["groups"] for st in g.get("stacks", [])]
        return sum(1 for st in stacks if st.get("role") != "aux")
    if kind == "validate" and spec.get("params", {}).get("batch"):
        # the images it scores, each a line as it is scored: at most these
        return len(label_files(prediction_root(Path(spec["input"]))))
    if kind in GROUPED_KINDS:
        try:
            params = spec.get("params", {})
            gone = params.get("leave_out") or []
            mode = params.get("label_images") or "beside"
            return len(quant_inputs(kind, Path(spec["input_dir"]), gone, mode))
        except OSError:  # the run itself says what is wrong with the folder
            return None
    return None


def count_workers(kind: Kind, spec: dict[str, Any]) -> int | None:
    """The processes a manifest run analyses its stacks in, chosen as the run will
    (its ``workers`` setting, ``auto`` by default); None for other jobs."""
    if kind not in MANIFEST_KINDS:
        return None
    groups = spec["manifest"].get("groups", [])
    paths = [Path(st["path"]) for g in groups for st in g.get("stacks", []) if "path" in st]
    requested = spec.get("params", {}).get("workers", parallel.AUTO)
    try:
        return parallel.resolve_workers(requested, paths)
    except (OSError, ValueError):  # an unreadable stack or setting: the run itself says so
        return None


def _reusable(job: Job) -> bool:
    """Whether a job can stand in for a new one: queued, running, or succeeded with its
    output still on disk."""
    if job.status == "succeeded":
        return Path(job.output_dir).is_dir()
    return job.status in ("queued", "running")


class JobManager:
    """Queue and run jobs; every state change is saved to the job's ``job.json``."""

    def __init__(self, workdir: Path, max_jobs: int = 1, python: str = sys.executable):
        self.root = workdir / "jobs"
        self.root.mkdir(parents=True, exist_ok=True)
        self.max_jobs = max_jobs
        self.python = python
        self._jobs: dict[str, Job] = {}
        self._args: dict[str, list[str]] = {}
        self._procs: dict[str, subprocess.Popen] = {}
        self._lock = threading.RLock()
        self._load()

    def _load(self) -> None:
        """Earlier jobs from disk; one that was running when the server stopped is interrupted."""
        for f in sorted(self.root.glob("*/job.json")):
            try:
                job = Job.model_validate_json(f.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if job.status not in FINAL:
                job = job.model_copy(update={"status": "interrupted", "finished": time.time()})
                f.write_text(job.model_dump_json(indent=2), encoding="utf-8")
            if job.source is None:  # a run from before jobs named their source
                job = job.model_copy(update={"source": _manifest_source(job, f.parent)})
            self._jobs[job.id] = job

    def dir(self, job_id: str) -> Path:
        """Job ``job_id``'s folder; ValueError for an id that is no plain name ("../x"), so
        an id a request gives never names a path outside the jobs folder."""
        if not JOB_ID.fullmatch(job_id):
            raise ValueError(f"no job {job_id}")
        return self.root / job_id

    def free_output(self, requested: Path, taken: Iterable[Path] = ()) -> Path:
        """The folder `submit` writes for ``requested`` now (`unique_output_dir`), not one of
        ``taken`` either: what the data guard asks about is the very folder written."""
        with self._lock:
            pending = {j.output_dir for j in self._jobs.values() if j.status not in FINAL}
        return unique_output_dir(requested, pending | {str(t) for t in taken})

    def submit(
        self,
        kind: Kind,
        spec: dict[str, Any],
        output_dir: Path | None,
        label: str,
        reuse: bool = False,
        notes: dict[str, Any] | None = None,
        after: str | None = None,
    ) -> Job:
        """Queue a job writing to ``output_dir`` (or a free sibling of it; default
        ``<job dir>/output``). With ``reuse``, an earlier job with the same kind, spec
        and output folder that is queued, running or finished with its output still on
        disk is given back instead. ``notes``: the ``flagged`` and ``left_out`` stacks an
        experiment records (and why each was left out). ``after``: the job it waits for (`Job.after`)."""
        key = job_key(kind, spec, output_dir)
        if reuse:
            with self._lock:
                same = [j for j in self._jobs.values() if j.key == key and _reusable(j)]
            if same:
                return max(same, key=lambda j: j.created)
        job_id = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
        job_dir = self.dir(job_id)
        job_dir.mkdir(parents=True)
        # what it ran, so it can be run again without some of its stacks (`rerun_spec`);
        # ``args``: its settings as the command takes them, as its run_config.json says
        # them (a switch the interface shows inverted, e.g. no_skeleton, flipped back)
        kept = {**spec, "args": option_args(kind, spec.get("params", {}))}
        (job_dir / SPEC_FILE).write_text(json.dumps(kept, indent=2), encoding="utf-8")
        # what reads the stacks (their headers, on a network share for seconds) is done
        # before the lock, which every request asking for a job waits on
        source = job_source(kind, spec)
        # the folder the experiment was filled from names the run when it holds what it reads
        held = (notes or {}).get("dataset")
        if held and source and Path(source).is_relative_to(held):
            source = str(held)
        # what a waiting job reads is not written yet: counted when it starts
        total = None if after else count_stacks(kind, spec)
        workers = count_workers(kind, spec)
        with self._lock:
            if output_dir is None:
                out = job_dir / "output"
            else:
                pending = {j.output_dir for j in self._jobs.values() if j.status not in FINAL}
                out = unique_output_dir(output_dir, pending)
            job = Job(
                id=job_id,
                kind=kind,
                label=label,
                created=time.time(),
                output_dir=str(out),
                total=total,
                workers=workers,
                source=source,
                parent=self._parent_of(source) if kind in COMMAND_KINDS else None,
                key=key,
                flagged=(notes or {}).get("flagged", []),
                left_out=(notes or {}).get("left_out", []),
                skipped=(notes or {}).get("skipped", []),
                left_out_why=(notes or {}).get("left_out_why", {}),
                windows_fitted_um=(notes or {}).get("windows_fitted_um"),
                sweep=(spec.get("manifest", {}) if kind in MANIFEST_KINDS else spec).get("sweep"),
                after=after,
            )
            self._args[job_id] = cli_args(kind, job_dir, out, spec)
            self._save(job)
        self._schedule()
        return self._jobs[job_id]

    def _parent_of(self, source: str | None) -> str | None:
        """The newest run whose output folder holds ``source``, if any."""
        holders = [
            j
            for j in self._jobs.values()
            if source and Path(source).is_relative_to(Path(j.output_dir))
        ]
        return max(holders, key=lambda j: j.created).id if holders else None

    def list(self) -> list[Job]:
        with self._lock:
            return sorted(self._jobs.values(), key=lambda j: j.created, reverse=True)

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return self._jobs.get(job_id)

    def held(self, job: Job) -> dict[str, Any]:
        """What ``job`` ran: the manifest an analysis of one kept, else its spec. OSError or
        ValueError when it is gone or cannot be read."""
        kept = MANIFEST_FILE if job.kind in MANIFEST_KINDS else SPEC_FILE
        return json.loads((self.dir(job.id) / kept).read_text(encoding="utf-8"))

    def log(self, job_id: str, offset: int = 0) -> tuple[str, int]:
        """Console output from byte ``offset``; returns the text and the new offset."""
        f = self.dir(job_id) / "log.txt"
        offset = max(0, offset)
        if not f.exists():
            return "", offset
        with open(f, "rb") as fh:
            fh.seek(offset)
            data = fh.read()
        return data.decode("utf-8", errors="replace"), offset + len(data)

    def cancel(self, job_id: str) -> Job | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None or job.status in FINAL:
                return job
            proc = self._procs.get(job_id)
            if proc is None:  # still queued
                self._save(job.model_copy(update={"status": "cancelled", "finished": time.time()}))
            else:  # it keeps its slot until the process has exited (`_finish`)
                self._save(job.model_copy(update={"status": "cancelled"}))
                _terminate(proc)
                timer = threading.Timer(KILL_AFTER, _kill, args=(proc,))
                timer.daemon = True
                timer.start()
        self._schedule()
        return self._jobs[job_id]

    def wait(self, job_id: str, timeout: float = 600.0) -> Job:
        """Block until a job ends (tests and scripted use)."""
        end = time.time() + timeout
        while time.time() < end:
            job = self.get(job_id)
            if job is not None and job.status in FINAL and job_id not in self._procs:
                return job
            time.sleep(0.05)
        raise TimeoutError(f"job {job_id} still running after {timeout} s")

    def _save(self, job: Job) -> None:
        self._jobs[job.id] = job
        (self.dir(job.id) / "job.json").write_text(job.model_dump_json(indent=2), encoding="utf-8")

    def _schedule(self) -> None:
        """Start queued jobs, oldest first, while a slot is free. Every job with a
        process (a cancelled one too, until it has exited) occupies a slot. A job
        waiting for another (`Job.after`) starts once that one has ended, and is
        cancelled when that one was cancelled or interrupted (or is gone)."""
        with self._lock:
            queued = sorted(
                (j for j in self._jobs.values() if j.status == "queued"), key=lambda j: j.created
            )
            for job in queued:
                first = self._jobs.get(job.after) if job.after else None
                if job.after and (first is None or first.status in ("cancelled", "interrupted")):
                    error = "the run it waited for did not finish"
                    self._save(
                        job.model_copy(
                            update={"status": "cancelled", "finished": time.time(), "error": error}
                        )
                    )
                    continue
                if first is not None and (first.status not in FINAL or first.id in self._procs):
                    continue
                if len(self._procs) >= self.max_jobs:
                    break
                self._start(job)

    def _start(self, job: Job) -> None:
        """Start a job's process; one that cannot start (no interpreter, no log, no
        command) fails with the reason, and never stays queued to break later schedules."""
        args = self._args.pop(job.id, None)
        proc = None
        try:
            if args is None:
                raise ValueError("its command was lost")
            cmd = [
                self.python,
                "-c",
                "from fluorostats.cli import cli; cli(prog_name='fluorostats')",
                *args,
            ]
            env = job_env(os.environ)
            proc = subprocess.Popen(
                cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, **_GROUP
            )
            log = open(self.dir(job.id) / "log.txt", "wb")
        except Exception as e:  # e.g. the interpreter is gone, or the log cannot be written
            if proc is not None:
                _terminate(proc, _SIGKILL)
                proc.wait()
            error = f"could not start the analysis: {e}"
            self._save(
                job.model_copy(update={"status": "failed", "finished": time.time(), "error": error})
            )
            return
        self._procs[job.id] = proc
        total = job.total if job.total is not None or not job.after else self._count(job)
        self._save(
            job.model_copy(update={"status": "running", "started": time.time(), "total": total})
        )
        threading.Thread(target=self._pump, args=(job.id, proc, log), daemon=True).start()

    def _count(self, job: Job) -> int | None:
        """The stacks a waiting job reads, now that the job it waited for wrote them."""
        try:
            spec = json.loads((self.dir(job.id) / SPEC_FILE).read_text(encoding="utf-8"))
            return count_stacks(job.kind, spec)
        except (OSError, ValueError):  # the command itself says what is wrong
            return None

    def _pump(self, job_id: str, proc: subprocess.Popen, log) -> None:
        """Follow a job to its end: whatever goes wrong here, its final state is
        recorded and its slot freed."""
        error = None
        try:
            error = self._follow(job_id, proc, log)
        except Exception as e:
            # exception ERR-2: whatever breaks the follow (e.g. a full disk), the job must
            # end recorded with the reason and its slot freed, never hang as "running"
            error = f"the GUI lost track of the analysis: {e}"
            _terminate(proc, _SIGKILL)
        finally:
            log.close()
            self._finish(job_id, proc.wait(), error)

    def _follow(self, job_id: str, proc: subprocess.Popen, log) -> str | None:
        """Copy output to the log and count analysed stacks; the CLI's last error."""
        assert proc.stdout is not None
        last_error = None
        crashed = False
        for raw in iter(proc.stdout.readline, b""):
            line = raw.decode("utf-8", errors="replace")
            if line.startswith(FONT_CACHE_NOTICE):
                continue
            log.write(raw)
            log.flush()
            crashed = crashed or line.startswith(TRACEBACK_LINE)
            if line.startswith("Error:"):
                last_error = line[len("Error:") :].strip()
            elif last_error is not None and line.startswith("  ") and line.strip():
                # the error's own lines (each file a quant run could not measure, and why)
                last_error += "\n" + line.strip()
            if STACK_LINE.match(line):  # report.print_stack_line, once per analysed stack
                with self._lock:
                    job = self._jobs[job_id]
                    # drivers also print per-stack summaries in this shape after the
                    # stacks are analysed (depth's λ lines): never count past the total
                    if job.total is None or job.done < job.total:
                        self._save(job.model_copy(update={"done": job.done + 1}))
        return last_error or (INTERNAL_ERROR if crashed else None)

    def _finish(self, job_id: str, code: int, error: str | None) -> None:
        """Record how a job ended (a run that completed counts as succeeded even when
        a cancel arrived as it exited) and free its slot."""
        with self._lock:
            job = self._jobs[job_id]
            status: Status = (
                "succeeded"
                if code == 0
                else ("cancelled" if job.status == "cancelled" else "failed")
            )
            error = None if status != "failed" else (error or f"exited with status {code}")
            out = Path(job.output_dir)
            if status == "succeeded" and job.skipped:  # the record says what it left out
                record_skipped(out, job.skipped)
            if status == "succeeded":  # the depth its windows were fitted to, why stacks left
                record_windows_fitted(out, job.windows_fitted_um)
                record_left_out_why(out, job.left_out_why)
            self._save(
                job.model_copy(
                    update={
                        "status": status,
                        "finished": time.time(),
                        "returncode": code,
                        "error": error,
                        "record": (out / RUN_RECORD).is_file(),
                        "labels": (out / LABELS_DIR).is_dir(),
                    }
                )
            )
            self._procs.pop(job_id, None)
        self._schedule()


def _manifest_source(job: Job, job_dir: Path) -> str | None:
    """The source of an earlier manifest run, from the manifest it kept; None for
    any other run or a manifest that cannot be read."""
    f = job_dir / MANIFEST_FILE
    if job.kind not in MANIFEST_KINDS or not f.is_file():
        return None
    try:
        return job_source(job.kind, {"manifest": json.loads(f.read_text(encoding="utf-8"))})
    except (OSError, ValueError, TypeError, AttributeError, KeyError):
        return None


# each job leads its own process group, so cancelling stops everything it started
_GROUP: dict[str, Any] = (
    {"creationflags": getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)}
    if os.name == "nt"
    else {"start_new_session": True}
)


def _terminate(proc: subprocess.Popen, sig: int = signal.SIGTERM) -> None:
    """Stop a job's whole process group (the CLI and anything it started)."""
    if os.name == "nt":  # pragma: no cover — Windows only
        proc.terminate()  # TerminateProcess: already forceful
        return
    try:
        os.killpg(proc.pid, sig)
    except (ProcessLookupError, PermissionError):  # pragma: no cover — already gone
        pass


def _kill(proc: subprocess.Popen) -> None:
    """Kill a cancelled job's process group that did not stop when asked."""
    if proc.poll() is None:
        _terminate(proc, _SIGKILL)


__all__ = [
    "FINAL",
    "KILL_AFTER",
    "Job",
    "JobManager",
    "Kind",
    "cli_args",
    "count_workers",
    "option_args",
    "unique_output_dir",
]

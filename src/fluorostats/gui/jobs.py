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

import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Iterable
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel

from .. import backend
from ..gui_defaults import APP_NAME
from ..report import (
    LABELS_DIR,
    RUN_RECORD,
    STACK_LINE,
    record_left_out_why,
    record_skipped,
    record_windows_fitted,
)
from ..run_record import read_record
from .commands import COMMAND_KINDS
from .device import chosen_device
from .job_spec import (  # re-exported: callers import these from here
    GROUPED_KINDS,
    MANIFEST_FILE,
    MANIFEST_KINDS,
    OWN_OPTIONS,
    Kind,
    cli_args,
    count_stacks,
    count_workers,
    job_env,
    job_key,
    job_source,
    option_args,
    rerun_spec,
    unique_output_dir,
)

Status = Literal["queued", "running", "succeeded", "failed", "cancelled", "interrupted"]
FINAL: tuple[Status, ...] = ("succeeded", "failed", "cancelled", "interrupted")
SPEC_FILE = "spec.json"  # what a job ran, kept in its folder
JOB_ID = re.compile(r"[\w-]+")  # a job's id: one plain name, its folder's (`JobManager.dir`)
KILL_AFTER = 10.0  # seconds a cancelled job has to stop before it is killed
# why a run failed when it ended on a Python traceback (an error inside FluoroStats, not a
# problem with the data or settings, which the CLI states on an "Error:" line)
TRACEBACK_LINE = "Traceback (most recent call last):"
INTERNAL_ERROR = (
    f"{APP_NAME} stopped on an error of its own, not one in your data or settings. "
    "Run it again. If it fails again, report it with the log."
)
# matplotlib's notice when it indexes the system's fonts (once per cache folder): about
# the app's start, not the run, so it is kept out of the run's log
FONT_CACHE_NOTICE = "Matplotlib is building the font cache"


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
    # the images a folder run's record says it measured (a container once per image it
    # holds, as `files_read.files` lists them), once it has run: its lists count these, not
    # the files `total` counts
    measured: int | None = None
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

    def cancel(self, job_id: str, closing: bool = False) -> Job | None:
        """Stop job ``job_id``: ``cancelled`` when the user stops it, ``interrupted`` when the
        app is ``closing`` (the run says so after a restart, never "you stopped it")."""
        status: Status = "interrupted" if closing else "cancelled"
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None or job.status in FINAL:
                return job
            proc = self._procs.get(job_id)
            if proc is None:  # still queued
                self._save(job.model_copy(update={"status": status, "finished": time.time()}))
            else:  # it keeps its slot until the process has exited (`_finish`)
                self._save(job.model_copy(update={"status": status}))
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
        cancelled when that one was cancelled (or is gone), interrupted with it when the app
        closed on it."""
        with self._lock:
            queued = sorted(
                (j for j in self._jobs.values() if j.status == "queued"), key=lambda j: j.created
            )
            for job in queued:
                first = self._jobs.get(job.after) if job.after else None
                if job.after and (first is None or first.status in ("cancelled", "interrupted")):
                    # the app closing stopped the run it waited for: interrupted with it
                    closed = first is not None and first.status == "interrupted"
                    status: Status = "interrupted" if closed else "cancelled"
                    error = None if closed else "the run it waited for did not finish"
                    self._save(
                        job.model_copy(
                            update={"status": status, "finished": time.time(), "error": error}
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
            # the device chosen in Settings, which the analysis's --device reads
            env = {**job_env(os.environ), backend.DEVICE_ENV: chosen_device(self.root.parent)}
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
            error = f"{APP_NAME} lost track of the analysis: {e}"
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
                else (job.status if job.status in ("cancelled", "interrupted") else "failed")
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
                        "measured": _measured(out) if status == "succeeded" else None,
                    }
                )
            )
            self._procs.pop(job_id, None)
        self._schedule()


def _measured(out: Path) -> int | None:
    """The images a folder run's record lists as read, as its Methods counts them (files
    left out before the run were never read, so no part of them); None for a run whose
    record lists no files."""
    try:
        read = read_record(out)["files_read"]["files"]
    except (ValueError, KeyError, TypeError):
        return None
    return len(read)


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
    """Stop a job's whole process group (the CLI and anything it started), never once
    the job has been reaped: its pid, and so its group id, may then be another process's."""
    if os.name == "nt":  # pragma: no cover — Windows only
        proc.terminate()  # TerminateProcess: already forceful
        return
    if proc.returncode is not None:  # reaped (until then the pid stays the job's)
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
    "GROUPED_KINDS",
    "Job",
    "JobManager",
    "KILL_AFTER",
    "Kind",
    "MANIFEST_FILE",
    "MANIFEST_KINDS",
    "OWN_OPTIONS",
    "cli_args",
    "count_stacks",
    "count_workers",
    "job_env",
    "job_key",
    "job_source",
    "option_args",
    "rerun_spec",
    "unique_output_dir",
]

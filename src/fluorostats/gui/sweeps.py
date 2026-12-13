"""Setting sweeps: a finished run repeated at other values of one setting (a number,
or a choice such as the threshold method) or, for a folder analysis, on other folders,
and the sweep read back as one table.

A sweep reuses the analysis: each value is an ordinary run of the parent's own
manifest (or a folder analysis's own command) with that one setting changed,
recorded with ``sweep: {setting, value, parent}`` (`manifest.sweep_problems`;
``parent`` is the parent run's output folder). A run that was scored against a
ground truth can have each repeat scored the same way once it has finished
(`Job.after`); on another folder, against that folder's own ground truth.
`sweep_summary` only reads what those runs wrote: each main measure's mean per
condition (the run's tested metrics, from its per-sample table), the contrasts it
already computed (Cliff's δ and q), Spearman's ρ along the conditions' order
(`stats_trend.spearman_trend`), its p corrected over the measures
(Benjamini–Hochberg), per value, and each scored run's scores over all its images. A
λ beyond the depths sampled (right-censored) is counted apart, never in a mean.
"""

from __future__ import annotations

import functools
import hashlib
import json
import math
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Literal

import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import report, stats
from ..cli_methods import BATCH_TABLES
from ..depth_contrasts import AUC_METRIC, LAMBDA_METRIC
from ..manifest import ROLE_PRIMARY
from ..table_stats import depths_differ
from ..natural_order import natural_sorted
from .. import stats_trend
from ..stats_trend import (
    SPEARMAN_BATCH_MAX_WORK,
    SPEARMAN_MAX_WORK,
    SPEARMAN_PERMUTATION,
    spearman_trend,
)
from ..validate_batch import ALL_IMAGES
from .catalog import Analysis, catalog
from .commands import commands
from .dataguard import guard_new_outputs
from .forms import Param
from .jobs import GROUPED_KINDS, MANIFEST_KINDS, SPEC_FILE, Job, Kind
from .security import confine

router = APIRouter(prefix="/api", tags=["sweeps"])

NUMERIC = ("number", "integer")
CHOICE = "choice"
# a folder analysis's folder: the same analysis, with the same settings, on other folders
FOLDER = "input_dir"
FOLDER_PARAM = Param(
    name=FOLDER,
    label="Folder",
    help="The same analysis, with the same settings, on other folders.",
    kind="folder",
)
# choices that regroup the samples or choose what is read: never a setting runs are compared over
NOT_SWEPT = ("condition_from", "time_points")
MAX_VALUES = 12  # values one sweep may start
SCORES = BATCH_TABLES[0]  # a scored run's means over all its images
# where, in the app's work folder, each finished value's exact trend count is kept (`_kept_trend`)
TREND_CACHE = Path("cache") / "sweep-trends"
SCORED = "scores"  # a repeat's score is written beside it, as the GUI writes a run's
# one series, when each folder of a folder sweep is one condition named after itself
ALL_SAMPLES = "All samples"
# a run that counted a time-lapse's time points as samples (`cli_measure.each_time_point`)
TIME_POINTS = "time_points_as_samples"
# a time point's mark in a sample's name ("s1.tif [t 3]"): the file is the name without it
TIME_POINT_MARK = re.compile(r"\s*\[t \d+\]$")
# why such a run's sweep reads no test (as the board says it, `findings.pseudoReplicated`)
PSEUDO_REPLICATED = (
    "its time points were counted as samples, but they are repeated measures of one file"
)

Value = float | str


class SweepIn(BaseModel):
    setting: str
    values: list[float | str]
    # score each repeat as the run itself was last scored (`score_spec`)
    score: bool = False
    # where the folder the run read is now, when it moved (`repeats.relocated`)
    input_dir: str | None = None
    # the repeats' new folders the user agreed, in a dialog that named them, to write among
    # their data (`dataguard.guard_new_outputs`: agreeing to the run's own never covers them)
    confirm_output: list[str] = []
    # write the repeats among FluoroStats's runs instead of beside the run
    in_runs: bool = False


class SweepRun(BaseModel):
    # the setting's value; a choice's or a folder's place in `Sweep.names`
    value: float
    path: str
    job: str | None = None
    status: str  # a job's status; "succeeded" for a run read from its folder
    parent: bool = False
    # the setting's value itself (a number, a choice, a folder): a missing one is run again by it
    setting_value: float | str | None = None
    score: str | None = None  # the status of its latest score, when it was scored
    # why a failed run is not read as a value of the sweep (it stopped before its tables
    # were whole); None for every run that is read
    reason: str | None = None


class Mean(BaseModel):
    value: float
    measure: str
    condition: str
    mean: float | None
    sem: float | None
    n: int
    censored: int = 0  # samples whose value lies beyond the depths sampled (right-censored λ)


class SweepContrast(BaseModel):
    value: float
    measure: str
    group_a: str
    group_b: str
    cliffs_delta: float | None
    p: float | None
    q: float | None


class SweepOmnibus(BaseModel):
    """One measure's Kruskal–Wallis test across all conditions at one value, as the run
    wrote it (omnibus.csv, three or more conditions)."""

    value: float
    measure: str
    h: float | None
    p: float | None
    q: float | None
    p_bound: bool = False


class Trend(BaseModel):
    value: float
    measure: str
    rho: float | None
    p: float | None
    q: float | None = None  # p corrected over the run's measures at this value (BH)
    n: int
    method: str | None = None  # how its p was found (exact, t approximation, …)
    reason: str | None = None  # why no trend is read, as the run's own tests say it


class Score(BaseModel):
    """One score of one run over all its images (validation_summary.csv), with its
    bootstrap 95% interval."""

    value: float
    measure: str
    mean: float | None
    ci_low: float | None
    ci_high: float | None
    n: int


class Sweep(BaseModel):
    tool: str
    setting: str
    label: str
    unit: str | None
    parent: str
    # what was varied: a number setting, a choice, or the folder read
    kind: Literal["number", "choice", "folder"] = "number"
    # a choice's or folder's name at each place (`SweepRun.value`); none for numbers
    names: list[str] = []
    conditions: list[str]
    measures: list[str]
    # those of ``measures`` the run tested in a family of their own (its secondary or
    # switched-on measures): shown apart, under "Tested separately"
    separate: list[str] = []
    runs: list[SweepRun]
    means: list[Mean]
    contrasts: list[SweepContrast]
    trends: list[Trend]
    # each value's Kruskal–Wallis tests, from its run's omnibus.csv (three or more conditions)
    omnibus: list[SweepOmnibus] = []
    scores: list[Score] = []
    # why no test or trend of the sweep is read (time points counted as samples), and the
    # independent files behind each condition then
    untested: str | None = None
    files: dict[str, int] = {}
    # a value's exact trend count is still being made: its trend is read from random
    # arrangements meanwhile, labelled so, and the sweep is to be read again
    pending: bool = False


class SummaryIn(BaseModel):
    path: str
    # the conditions in the order a trend runs along (the GUI's ordered series)
    order: list[str] | None = None


def _analysis(kind: str) -> Analysis:
    return next(a for a in catalog() if a.id == kind)


def swept(p: Param) -> bool:
    """Whether a run can be repeated at other values of ``p``: a number, a choice
    that changes how the samples are measured, or a switch the catalog marks (`Param.sweep`)."""
    return (
        p.kind in NUMERIC
        or (p.kind == CHOICE and p.name not in NOT_SWEPT)
        or (p.kind == "boolean" and p.sweep)
    )


# a switch, swept as the choice of its two states (the GUI's `sweepModel.SWITCH` too)
SWITCH = ["off", "on"]


def _as_choice(p: Param) -> Param:
    """A swept switch as a choice of `SWITCH`, so that it is repeated, named and read as
    any choice is; any other setting as it is."""
    if p.kind != "boolean":
        return p
    return p.model_copy(update={"kind": CHOICE, "choices": SWITCH, "choice_labels": {"off": "off", "on": "on"}})  # fmt: skip


def sweep_param(kind: str, setting: str) -> Param:
    """The setting ``setting`` of analysis ``kind`` a run can be repeated at (a folder
    analysis's folder too; a switch as a choice, `_as_choice`); ValueError otherwise."""
    if kind not in MANIFEST_KINDS and kind not in GROUPED_KINDS:
        raise ValueError("only an analysis of conditions can be repeated")
    if setting == FOLDER and kind in GROUPED_KINDS:
        return FOLDER_PARAM
    found = [p for p in _analysis(kind).params if p.name == setting and swept(p)]
    if not found:
        raise ValueError(f"{setting} is not a setting this analysis can be repeated at")
    return _as_choice(found[0])


def setting_value(manifest: dict, param: Param) -> Any:
    """``param``'s value in ``manifest`` (inside its group object when it has one), else its
    default; a swept switch's as its state's name (`SWITCH`)."""
    holder = manifest.get(param.group, {}) if param.group else manifest
    v = holder.get(param.name, param.default) if isinstance(holder, dict) else param.default
    return SWITCH[bool(v)] if param.choices == SWITCH else v


def with_value(manifest: dict, param: Param, value: Value, parent: str) -> dict:
    """``manifest`` at ``value`` of ``param``, recorded as a repeat of ``parent``; a swept
    switch's state written as the switch (true or false), and recorded by its name."""
    v: Value = int(value) if param.kind == "integer" else value
    held: Value | bool = value == SWITCH[1] if param.choices == SWITCH else v
    m = {k: x for k, x in manifest.items() if k not in ("output_dir", "sweep")}
    if param.group:
        m[param.group] = {**(m.get(param.group) or {}), param.name: held}
    else:
        m[param.name] = held
    return {**m, "sweep": {"setting": param.name, "value": v, "parent": parent}}


def check_value(param: Param, value: Value) -> str | None:
    """Why ``value`` is outside what ``param`` accepts, or None."""
    if param.kind == CHOICE:
        known = isinstance(value, str) and value in (param.choices or [])
        return None if known else f"{value} is not a choice of {param.label.lower()}"
    if isinstance(value, str):
        return f"“{value}” is not a number"
    if not math.isfinite(value) or (param.kind == "integer" and value != int(value)):
        return f"{value:g} is not a valid {param.label.lower()}"
    lo, hi = param.lowest, param.highest
    if lo is not None and (value < lo or (param.lowest_open and value == lo)):
        return f"{value:g} is below what {param.label.lower()} accepts"
    if hi is not None and (value > hi or (param.highest_open and value == hi)):
        return f"{value:g} is above what {param.label.lower()} accepts"
    return None


# Settings a value of which the run's stacks may not hold: a count of slices, bounded by the
# shallowest stack's; a width in pixels, by the narrowest stack's.
SLICES_BOUNDED = frozenset({"n_surface"})
SIZE_BOUNDED = SLICES_BOUNDED | {"downsample_xy", "sigma", "bg_radius"}


def smallest_sizes(kind: str, held: dict) -> tuple[int, int] | None:
    """The fewest slices and fewest pixels across among the stacks the run read (its
    manifest's, its conditions', or its folder's), from their headers; None when none
    can be read so (`fio.read_volume_layout`)."""
    from .. import io as fio
    from ..cli import quant_inputs
    from .dataguard import manifest_paths

    paths = [Path(p) for p in manifest_paths(held)]
    if not paths and isinstance(held.get("input_dir"), str) and kind in GROUPED_KINDS:
        params = held.get("params") or {}
        paths = quant_inputs(kind, Path(held["input_dir"]), params.get("leave_out") or [])
    shapes = []
    for p in paths:
        try:
            shapes.append(fio.read_volume_layout(p)[0])
        except NotImplementedError:
            continue
        except fio.READ_ERRORS:
            continue
    if not shapes:
        return None
    return min(int(s[1]) for s in shapes), min(min(int(s[2]), int(s[3])) for s in shapes)


def fits_stacks(param: Param, value: Value, fewest: tuple[int, int] | None) -> str | None:
    """Why ``value`` of ``param`` (`SIZE_BOUNDED`) is more than the run's stacks hold
    (``fewest``: their fewest slices and pixels across, `smallest_sizes`), in words; else None."""
    if fewest is None or isinstance(value, str):
        return None
    slices, across = fewest
    if param.name in SLICES_BOUNDED and value >= slices:
        return (
            f"{value:g} is {'more than' if value > slices else 'every one of'} the {slices} "
            f"slices of the shallowest stack, so no slice would be left below them: "
            f"{param.label.lower()} can be at most {slices - 1} here"
        )
    if param.name not in SLICES_BOUNDED and value >= across:
        return (
            f"{value:g} is not less than the narrowest stack, {across} pixels across: "
            f"{param.label.lower()} must be smaller than that here"
        )
    return None


def value_name(value: Value) -> str:
    """A value as a folder name has it: 1.3, li."""
    return value if isinstance(value, str) else f"{value:g}"


def shown_value(param: Param, value: Value) -> str:
    """A value as the GUI names it: 1.3, the choice's label, the folder's name."""
    if param.kind == "folder":
        return Path(str(value)).name
    if isinstance(value, str):
        return (param.choice_labels or {}).get(value, value)
    return value_name(value)


def _folders(request: Request, values: list[Value]) -> list[Value]:
    """The folders of a folder sweep, each confined to the folders the GUI may read."""
    out: list[Value] = []
    for v in values:
        folder = confine(str(v), request.app.state.settings.readable)
        if not folder.is_dir():
            raise HTTPException(422, f"{folder.name} is not a folder")
        out.append(str(folder))
    return out


# why a run on an experiment's own choice of stacks cannot be repeated on other folders
NOT_WHOLE = (
    "its conditions were chosen in the experiment, not read from one folder's sub-folders, "
    "so it cannot be repeated on other folders"
)


def whole_folder(kind: str, held: dict) -> bool:
    """Whether a folder analysis (its job's settings ``held``) measured its folder as the
    folder analysis reads it: with no experiment's conditions, or with conditions that are
    exactly the folder's own (each condition the stacks its sub-folder holds, under its
    name, none left out but by --leave-out). Such a run is repeated on another folder as
    the folder analysis."""
    groups = held.get("groups")
    if not groups:
        return True
    from ..cli import quant_inputs
    from ..cli_paths import get_condition

    params = held.get("params") or {}
    try:
        found = quant_inputs(
            kind,
            Path(held["input_dir"]),
            params.get("leave_out") or [],
            params.get("label_images") or "beside",
        )
    except (OSError, KeyError):
        return False
    mode = params.get("condition_from") or "parent"
    own: dict[str, set[Path]] = {}
    for f in found:
        own.setdefault(get_condition(f, mode), set()).add(f.resolve())
    chosen = {
        str(g.get("name")): {Path(st["path"]).resolve() for st in g.get("stacks", [])}
        for g in groups
    }
    return own == chosen


def repeat_folder(out: Path, param: Param, value: Value) -> Path:
    """The folder a repeat writes, beside the run's own and named after it with the
    setting and value in words, as its job is titled: ``run · Brighter than
    surroundings by 1.3``, ``run · Signal threshold Otsu (most images)``, ``run · c25``
    (a folder sweep's folder). A path separator in a label is never one in the name."""
    shown = shown_value(param, value)
    added = shown if param.kind == "folder" else f"{param.label} {shown}"
    return out.with_name(f"{out.name} · " + re.sub(r"[/:\\]", "-", added))


def latest_score(jobs: list[Job], folder: str, done: bool = False) -> Job | None:
    """The newest score (a validate job) of the run in ``folder``; with ``done``, the
    newest that succeeded."""
    scores = [
        j
        for j in jobs
        if j.kind == "validate" and j.source == folder and (j.status == "succeeded" or not done)
    ]
    return max(scores, key=lambda j: j.created) if scores else None


def score_spec(held: dict, run_out: str, before: str | None, now: str | None) -> dict:
    """A score's spec (``held``, the run's own score) for the repeat writing
    ``run_out``, without a comparison with another segmentation. A repeat on another
    folder (``now`` for ``before``) is scored against that folder's ground truth: the
    folder itself, or the same place inside it, when the truth was the run's folder or
    inside it; the sibling named as the folder, when the truth was a folder named as
    the run's. ValueError when it cannot be known or is not there."""
    params = {k: v for k, v in (held.get("params") or {}).items() if k != "against"}
    if before and now and Path(before) != Path(now):
        truth, old, new = Path(str(params.get("truth"))), Path(before), Path(now)
        if truth == old or truth.is_relative_to(old):
            params["truth"] = str(new / truth.relative_to(old))
        elif truth.name == old.name:
            params["truth"] = str(truth.parent / new.name)
        else:
            raise ValueError(
                f"which ground truth goes with {new.name} is not known: the run was scored "
                f"against {truth.name}, which is neither inside {old.name} nor named as it"
            )
        if not Path(params["truth"]).exists():
            raise ValueError(f"{new.name} has no ground truth at {params['truth']}")
    return {"input": run_out, "variant": None, "params": params}


def _score_title() -> str:
    return next(c.title for c in commands() if c.id == "validate")


@router.post("/jobs/{job_id}/sweep", response_model=list[Job], status_code=201)
def start_sweep(request: Request, job_id: str, body: SweepIn) -> list[Job]:
    """Repeat run ``job_id`` at each of ``values`` of one setting (one linked run per
    value; a value the run already has is not run again), each then scored as the run
    was when ``score`` is asked."""
    jobs = request.app.state.jobs
    parent = jobs.get(job_id)
    if parent is None:
        raise HTTPException(404, f"no job {job_id}")
    try:
        sweep_param(parent.kind, body.setting)
        kept = "manifest.json" if parent.kind in MANIFEST_KINDS else SPEC_FILE
        held = json.loads((jobs.dir(job_id) / kept).read_text(encoding="utf-8"))
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except OSError as e:
        raise HTTPException(422, "this run's settings are gone, so it cannot be repeated") from e
    if parent.sweep:
        raise HTTPException(422, IS_REPEAT)
    from .repeats import relocated

    try:  # what it read is still there, or read from where the user says its folder is now
        held = relocated(held, request.app.state.settings.readable, body.input_dir)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    # the stacks the run left out stay out of its repeats, with why, as its record says
    notes = {
        "left_out": parent.left_out,
        "left_out_why": parent.left_out_why,
        "dataset": parent.source,
    }
    return repeat_run(
        request, parent.kind, held, parent.output_dir, parent.label, body, notes=notes
    )


# why a repeat is not repeated itself
IS_REPEAT = "this run is itself a repeat: repeat the run it repeats"


def values_problem(kind: str, held: dict, param: Param, values: list[Value]) -> str | None:
    """Why the run (analysis ``kind``, its manifest or spec ``held``) cannot be repeated at
    ``values`` (new to it) of ``param``: one the setting does not accept or the run's stacks
    cannot hold, or none or too many; None when it can."""
    folder = param.kind == "folder"
    problems = [p for p in (check_value(param, v) for v in values) if p and not folder]
    if not problems and param.name in SIZE_BOUNDED:  # what the run's stacks can hold
        fewest = smallest_sizes(kind, held)
        problems = [p for p in (fits_stacks(param, v, fewest) for v in values) if p]
    if problems:
        return problems[0]
    if not values or len(values) > MAX_VALUES:
        return f"give 1 to {MAX_VALUES} values the run does not have"
    return None


def repeat_run(
    request: Request,
    kind: Kind,
    held: dict,
    parent_out: str,
    parent_label: str,
    body: SweepIn,
    beside: bool = True,
    notes: dict[str, Any] | None = None,
) -> list[Job]:
    """Repeat the run in ``parent_out`` (analysis ``kind``, its manifest or folder spec
    ``held``) at each of ``body``'s values, as `start_sweep` does. Each repeat writes
    beside the run, or with ``beside`` False in its own folder among FluoroStats's runs
    (a folder opened from elsewhere, whose neighbours may be the user's data)."""
    jobs = request.app.state.jobs
    manifests = kind in MANIFEST_KINDS
    try:
        param = sweep_param(kind, body.setting)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    folder = param.kind == "folder"
    if folder and not whole_folder(kind, held):
        raise HTTPException(422, NOT_WHOLE)
    # a manifest run's settings are its manifest's; a folder analysis's (on a folder or the
    # experiment's conditions, --conditions) are its command options, kept with its job
    if folder:
        current, given = held.get("input_dir"), _folders(request, body.values)
    else:
        current, given = (
            setting_value(held if manifests else held.get("params", {}), param),
            body.values,
        )
    values = [v for v in dict.fromkeys(given) if current is None or v != current]
    problem = values_problem(kind, held, param, values)
    if problem:
        raise HTTPException(422, problem)
    out = Path(parent_out)
    scored = latest_score(jobs.list(), parent_out, done=True) if body.score else None
    if body.score and scored is None:
        raise HTTPException(422, "score this run first: its repeats are scored as it was")
    try:
        held_score = (
            json.loads((jobs.dir(scored.id) / SPEC_FILE).read_text(encoding="utf-8"))
            if scored
            else {}
        )
        targets: list[Path | None] = []
        for v in values:  # each the very folder written, not taken by the one before
            free = jobs.free_output(repeat_folder(out, param, v), [t for t in targets if t])
            targets.append(free if beside and not body.in_runs else None)
        for v in values:  # every score checked before any run starts
            if scored:
                score_spec(held_score, "", current if folder else None, str(v) if folder else None)
    except OSError as e:
        raise HTTPException(422, "this run's score settings are gone: score it again") from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    settings = request.app.state.settings  # a repeat on another folder reads that one too
    reads = [Path(str(v)) for v in values] if folder else []
    guard_new_outputs(targets, held, settings, body.confirm_output, reads)
    started = []
    for v, target in zip(values, targets):
        label = f"{parent_label} · {param.label} {shown_value(param, v)}"
        sweep = {"setting": param.name, "value": v, "parent": parent_out}
        spec: dict[str, Any]
        if manifests:
            spec = {"manifest": with_value(held, param, v, parent_out), "params": {}}
        elif folder:  # the folder analysis on that folder: its own subfolders its conditions
            own = {k: x for k, x in held.items() if k != "groups"}
            spec = {**own, "input_dir": v, "sweep": sweep}
        else:
            again = with_value(held.get("params", {}), param, v, parent_out)
            spec = {**held, "params": {k: x for k, x in again.items() if k != "sweep"}}
            spec["sweep"] = again["sweep"]
        job = jobs.submit(kind, spec, target, label, notes=notes)
        started.append(job)
        if scored:
            run_out = Path(job.output_dir)
            spec = score_spec(held_score, str(run_out), current if folder else None, str(v) if folder else None)  # fmt: skip
            to = run_out.with_name(f"{run_out.name}_{SCORED}")
            started.append(jobs.submit("validate", spec, to, f"{_score_title()}: {label}", after=job.id))  # fmt: skip
    return started


class FolderSweep(BaseModel):
    # the folder a folder analysis read, which it can be repeated beside; None otherwise
    folder: str | None
    # why a folder analysis cannot be repeated on other folders
    why: str | None = None
    # why the run cannot be repeated at all now (what it read is gone), and the folder
    # gone, which the user can say where it is now (`repeats.relocated`)
    refused: str | None = None
    missing: str | None = None


@router.get("/jobs/{job_id}/sweep/folder", response_model=FolderSweep)
def folder_sweep(request: Request, job_id: str, input: str | None = None) -> FolderSweep:
    """The folder run ``job_id`` read, when it can be repeated on the folders beside it
    (`whole_folder`), or why it cannot (neither for an analysis of a manifest); and, for
    any run, the folder it read when that is gone (reading ``input`` when given: where it
    is now), so its repeats never start on stacks no longer there."""
    from .repeats import MissingInput, NotInChosen, relocated

    jobs = request.app.state.jobs
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(404, f"no job {job_id}")
    kept = "manifest.json" if job.kind in MANIFEST_KINDS else SPEC_FILE
    try:
        held = json.loads((jobs.dir(job_id) / kept).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return FolderSweep(folder=None, why="this run's settings are gone")
    try:
        held = relocated(held, request.app.state.settings.readable, input)
    except (MissingInput, NotInChosen) as e:
        return FolderSweep(folder=None, refused=str(e), missing=str(e.folder))
    except HTTPException as e:
        return FolderSweep(folder=None, refused=str(e.detail))
    if job.kind not in GROUPED_KINDS:
        return FolderSweep(folder=None)
    if not whole_folder(job.kind, held):
        return FolderSweep(folder=None, why=NOT_WHOLE)
    return FolderSweep(folder=str(held.get(FOLDER)))


# Why a failed run that said no error of its own is not read.
STOPPED = "it stopped on an error before its tables were written"


def _finished(folder: Path) -> bool:
    """Whether the run in ``folder`` wrote its full record: a run that stopped on an
    error leaves the marker of a run under way (`report.mark_output_dir`: its tool and
    status alone), whatever tables it wrote before."""
    try:
        return bool(set(_record(folder)) - {"tool", "status"})
    except ValueError:
        return False


def _record(folder: Path) -> dict:
    try:
        config = json.loads((folder / report.RUN_RECORD).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise ValueError(f"{folder.name} has no readable run record") from e
    if not isinstance(config, dict):
        raise ValueError(f"{folder.name} has no readable run record")
    return config


def _family(jobs: list[Job], folder: Path, sweep: dict | None) -> tuple[str, list[Job]]:
    """The parent folder of the sweep ``folder`` belongs to, and the runs repeating it at
    the same setting: a repeat's own, or for the parent the setting it was last repeated at
    (a run repeated at two settings is two sweeps)."""
    parent = str(sweep["parent"]) if sweep else str(folder)
    family = [j for j in jobs if j.sweep and str(j.sweep.get("parent")) == parent]
    if not family:
        return parent, []
    setting = sweep["setting"] if sweep else max(family, key=lambda j: j.created).sweep["setting"]  # type: ignore[index]
    return parent, [j for j in family if j.sweep["setting"] == setting]  # type: ignore[index]


def _newest(children: list[Job]) -> list[Job]:
    """One repeat per value: the newest, when a value was run again (one that did not
    finish, started once more)."""
    by: dict[str, Job] = {}
    for j in sorted(children, key=lambda j: j.created):
        by[json.dumps(j.sweep["value"])] = j  # type: ignore[index]
    return list(by.values())


def _num(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def measures_of(tool: str, columns: list[str]) -> list[str]:
    """The run's main measures as per-sample columns: its tested metrics, a depth
    run's normalised AUC once per window."""
    out = []
    for m in _analysis(tool).tested_metrics:
        if _analysis(tool).fits_windows and m == AUC_METRIC:  # an AUC per window
            out += [c for c in columns if c.startswith(f"{AUC_METRIC}_")]
        elif m in columns:
            out.append(m)
    return out


def separate_of(folder: Path, tool: str, columns: list[str], main: list[str]) -> list[str]:
    """The run's measures tested in a family of their own (its comparisons table's
    ``secondary`` rows: an analysis's secondary measure, or one switched on for the run),
    as per-sample columns: a conclusion they reverse is shown too (r14 walk-3 R14-1)."""
    f = folder / _analysis(tool).outputs["comparisons"]
    tests = pd.read_csv(f, keep_default_na=False) if f.is_file() else pd.DataFrame()
    rows = tests[tests["family"] == "secondary"] if "family" in tests else tests.iloc[0:0]
    named = [
        f"{r['metric']}_{r['window']}" if r.get("window") else str(r["metric"])
        for r in rows.to_dict("records")
    ]
    return [m for m in dict.fromkeys(named) if m in columns and m not in main]


def _primary(per_sample: pd.DataFrame) -> pd.DataFrame:
    return per_sample[per_sample["role"] == ROLE_PRIMARY] if "role" in per_sample else per_sample


def _samples(per_sample: pd.DataFrame, measure: str) -> pd.DataFrame:
    """The rows a measure is summarised over: primary stacks, accepted λ fits only."""
    rows = _primary(per_sample)
    if measure == LAMBDA_METRIC and "lambda_fit_ok" in rows:
        rows = rows[rows["lambda_fit_ok"] == 1]
    return rows


def _group_column(tool: str) -> str:
    """The per-sample table's condition column: a folder analysis's ``condition``."""
    return "condition" if tool in GROUPED_KINDS else "group"


def _first(r: dict, *names: str) -> Any:
    """The first of ``names`` a comparisons row has: a folder analysis's pvalues.csv
    names them its own way (``condition_a``, ``p_value``)."""
    return next((r[n] for n in names if n in r), None)


def _censored(per_sample: pd.DataFrame, measure: str, condition: str) -> int:
    """The primary samples of ``condition`` whose λ lies beyond the depths sampled."""
    if measure != LAMBDA_METRIC or "lambda_censored" not in per_sample:
        return 0
    rows = _primary(per_sample)
    return int((rows.loc[rows["group"] == condition, "lambda_censored"] == "above").sum())


# Why a full-depth window over stacks of different depths has no trend: the run's own reason.
DEPTHS_DIFFER = "depths differ"


def _depths_differ(rows: pd.DataFrame, measure: str) -> bool:
    """Whether ``measure`` is a full-depth window whose samples in ``rows`` reach
    different depths (`depth_contrasts.depths_alike` on each stack's covered depth and
    z-step): a deeper stack sums more, so its values do not compare and the run tests
    none across them (r13 walk-1 M-d); the one rule a side test applies too
    (`table_stats.depths_differ`)."""
    return depths_differ(rows, measure)


def _per_sample(folder: Path) -> tuple[str, pd.DataFrame]:
    """A run's analysis and its per-sample table."""
    tool = str(_record(folder).get("tool"))
    return tool, pd.read_csv(folder / _analysis(tool).outputs["per_sample"])


def counts_time_points(record: dict) -> bool:
    """Whether a run counted a time-lapse's time points as samples (its notes say so)."""
    notes = record.get("notes")
    return isinstance(notes, list) and any(
        isinstance(n, dict) and n.get("code") == TIME_POINTS for n in notes
    )


def files_per_condition(per_sample: pd.DataFrame, col: str) -> dict[str, int]:
    """The independent files behind each condition's samples: their names without the
    time point ("s1.tif [t 3]" is a time point of s1.tif)."""
    if "file" not in per_sample:
        return {}
    files = per_sample["file"].astype(str).str.replace(TIME_POINT_MARK, "", regex=True)
    counts = files.groupby(per_sample[col].astype(str)).nunique()
    return {str(c): int(n) for c, n in counts.items()}


@functools.lru_cache(maxsize=4096)
def _batch_trend(samples: tuple[tuple[float, ...], ...]) -> dict:
    """A finished run's trend of ``samples`` (each condition's values in order), as the
    batch run counts it (trend.csv's exact count), counted once: the Sweep view reads a
    sweep again while its other repeats run, and an exact count can take seconds. Read
    only: the same dict is returned for the same samples."""
    return spearman_trend([list(v) for v in samples], max_work=SPEARMAN_BATCH_MAX_WORK)


# the exact counts being made in the background (`_kept_trend`), by their cache file,
# one at a time so that a sweep's counts never crowd out the app's other requests
_COUNTING: set[Path] = set()
_COUNTING_LOCK = threading.Lock()
_COUNTER = ThreadPoolExecutor(max_workers=1, thread_name_prefix="sweep-trend")
# said after a trend's method while its exact count is being made
PENDING = "exact count pending"


def _keep(f: Path, t: dict) -> None:
    """Write trend ``t`` to cache file ``f``; an unwritable cache only costs the count."""
    try:
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(t), encoding="utf-8")
    except (OSError, TypeError, ValueError):
        pass


def _count_into(samples: tuple[tuple[float, ...], ...], f: Path) -> None:
    """Make the exact count of ``samples`` (`_batch_trend`) and keep it in ``f``."""
    try:
        _keep(f, _batch_trend(samples))
    finally:
        with _COUNTING_LOCK:
            _COUNTING.discard(f)


def _kept_trend(
    samples: tuple[tuple[float, ...], ...], cache: Path | None, background: bool = False
) -> dict:
    """`_batch_trend`, kept in ``cache`` (a folder of the app's own, never a run's or the
    data's) under a hash of the samples and the count's budget, so a sweep opened again
    after the app restarts is not counted again (corr M7: ~50 s cold for a 7-condition
    sweep). An unreadable or unwritable cache only costs the count. With ``background``
    a count not yet kept is made in the background (r13 corr M7: a first open took
    minutes): meanwhile the trend is a preview's (`SPEARMAN_MAX_WORK`), marked
    ``pending`` when its p came from random arrangements; any other p is the batch
    count's own (an exact count within a preview's budget, or the t approximation)."""
    if cache is None:
        return _batch_trend(samples)
    key = hashlib.sha256(json.dumps([SPEARMAN_BATCH_MAX_WORK, samples]).encode()).hexdigest()
    f = cache / f"{key}.json"
    try:
        return dict(json.loads(f.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        pass
    if not background:
        t = _batch_trend(samples)
        _keep(f, t)
        return t
    quick = spearman_trend([list(v) for v in samples], max_work=SPEARMAN_MAX_WORK)
    if quick.get("p_method") != SPEARMAN_PERMUTATION:
        _keep(f, quick)
        return quick
    with _COUNTING_LOCK:
        if f not in _COUNTING:
            _COUNTING.add(f)
            _COUNTER.submit(_count_into, samples, f)
    return {**quick, "pending": True}


def _read_run(
    folder: Path,
    value: float,
    order: list[str],
    measures: list[str],
    rename: dict[str, str] | None = None,
    cache: Path | None = None,
    background: bool = False,
    separate: tuple[str, ...] = (),
) -> dict:
    """One value's means, contrasts and trends, from the tables its run wrote (its
    conditions renamed by ``rename``). A run that counted time points as samples has no
    test or trend read (pseudo-replication), only the files behind each condition. Only
    a trend whose p is read is counted exactly (`_kept_trend`, in the background with
    ``background``); any other has its ρ alone. The trends of the ``separate`` measures
    are corrected in a family of their own, as the run's tests of them are."""
    pseudo = counts_time_points(_record(folder))
    tool, per_sample = _per_sample(folder)
    outputs = _analysis(tool).outputs
    col = _group_column(tool)
    if rename:
        per_sample = per_sample.assign(**{col: per_sample[col].astype(str).replace(rename)})
    contrasts = _read_contrasts(folder / outputs["comparisons"], value, measures)
    # a measure the board says is not tested (no comparison of it has a p: too few samples)
    # has no trend claimed either
    tested = {c.measure for c in contrasts if c.p is not None} if not pseudo else set()
    means, trends, differ = [], [], set()
    for m in measures:
        rows = _samples(per_sample, m)
        if _depths_differ(rows[rows[col].astype(str).isin(order)], m):
            differ.add(m)
        by = [
            pd.to_numeric(rows.loc[rows[col].astype(str) == c, m], errors="coerce").dropna()
            for c in order
        ]
        for c, v in zip(order, by):
            sem = float(v.std(ddof=1) / math.sqrt(len(v))) if len(v) > 1 else None
            means.append(
                Mean(
                    value=value,
                    measure=m,
                    condition=c,
                    mean=_num(v.mean()),
                    sem=sem,
                    n=len(v),
                    censored=_censored(per_sample, m, c),
                )  # fmt: skip
            )
        samples = tuple(tuple(v.astype(float)) for v in by)
        # a finished run's trend: the batch run's exact count, as trend.csv's; ρ alone
        # (scipy's, no count) for one whose p is never read
        t = (
            _kept_trend(samples, cache, background)
            if m in tested and m not in differ
            else stats_trend.spearman_trend([list(v) for v in samples], method="scipy")
        )
        # a permutation p no arrangement reached is only an upper bound: say so
        method = f"{t['p_method']}, upper bound" if t.get("p_bound") else t.get("p_method")
        trends.append(
            Trend(
                value=value,
                measure=m,
                rho=_num(t["rho"]),
                p=_num(t["p"]),
                n=t["n"],
                method=f"{method}, {PENDING}" if t.get("pending") else method,
            )
        )
    none = {"p": None, "q": None, "method": None}
    trends = [t if t.measure in tested else t.model_copy(update=none) for t in trends]
    # nor has a full-depth window over stacks of different depths, which no single test compares
    depths = {"rho": None, **none, "reason": DEPTHS_DIFFER}
    trends = [t.model_copy(update=depths) if t.measure in differ else t for t in trends]
    # nor a measure with the very values of one before it in the run's own column order:
    # the run tested that one in its place (`stats.twins`, over the samples the trends read)
    kept = _primary(per_sample)
    kept = kept[kept[col].astype(str).isin(order)]
    twin_of = stats.twins({m: kept[m] for m in kept.columns if m in measures})
    trends = [
        t.model_copy(
            update={
                "rho": None,
                **none,
                "reason": stats.SAME_VALUES_REASON.format(twin_of[t.measure]),
            }
        )
        if t.measure in twin_of and t.measure not in differ
        else t
        for t in trends
    ]
    q_of: dict[str, float | None] = {}
    for family in (
        [t for t in trends if t.measure not in separate],
        [t for t in trends if t.measure in separate],
    ):
        qs = stats.bh_fdr([math.nan if t.p is None else t.p for t in family])
        q_of.update({t.measure: _num(q) for t, q in zip(family, qs)})
    trends = [t.model_copy(update={"q": q_of[t.measure]}) for t in trends]
    omnibus = _read_omnibus(folder, outputs.get("omnibus"), value, measures)
    if not pseudo:
        return {
            "means": means,
            "contrasts": contrasts,
            "trends": trends,
            "omnibus": omnibus,
            "files": {},
        }
    untested = {"p": None, "q": None, "p_bound": False}
    return {
        "means": means,
        "contrasts": [c.model_copy(update={"p": None, "q": None}) for c in contrasts],
        "trends": [t.model_copy(update=none) for t in trends],
        "omnibus": [o.model_copy(update=untested) for o in omnibus],
        "files": files_per_condition(per_sample, col),
    }


def _read_contrasts(tests_file: Path, value: float, measures: list[str]) -> list[SweepContrast]:
    """The run's comparisons of ``measures`` (its comparisons table); none when a folder
    run of one condition wrote no table."""
    tests = (
        pd.read_csv(tests_file, keep_default_na=False) if tests_file.is_file() else pd.DataFrame()
    )
    contrasts = []
    for r in tests.to_dict("records"):
        window = r.get("window")
        measure = f"{r['metric']}_{window}" if window else str(r["metric"])
        if measure in measures:
            contrasts.append(
                SweepContrast(
                    value=value,
                    measure=measure,
                    group_a=str(_first(r, "group_a", "condition_a")),
                    group_b=str(_first(r, "group_b", "condition_b")),
                    cliffs_delta=_num(r["cliffs_delta"]),
                    p=_num(_first(r, "p", "p_value")),
                    q=_num(_first(r, "q", "q_value")),
                )  # fmt: skip
            )
    return contrasts


def _read_omnibus(
    folder: Path, name: str | None, value: float, measures: list[str]
) -> list[SweepOmnibus]:
    """The run's Kruskal–Wallis tests of ``measures`` (its omnibus.csv); none when it
    wrote none (two conditions, or an analysis without one)."""
    f = folder / name if name else None
    if f is None or not f.is_file():
        return []
    rows = pd.read_csv(f, keep_default_na=False).to_dict("records")
    return [
        SweepOmnibus(
            value=value,
            measure=str(r["metric"]),
            h=_num(r.get("H")),
            p=_num(r.get("p")),
            q=_num(r.get("q")),
            p_bound=str(r.get("p_is_upper_bound")) == "True",
        )
        for r in rows
        if str(r["metric"]) in measures
    ]


def read_scores(folder: Path, value: float) -> list[Score]:
    """A score run's means over all its images (its summary's ``all`` rows); none
    when it wrote no summary."""
    f = folder / SCORES
    if not f.is_file():
        return []
    rows = pd.read_csv(f, keep_default_na=False)
    rows = rows[rows["condition"].astype(str) == ALL_IMAGES]
    return [
        Score(
            value=value,
            measure=str(r["measure"]),
            mean=_num(r["mean"]),
            ci_low=_num(r.get("ci_low")),
            ci_high=_num(r.get("ci_high")),
            n=int(r["n_images"]),
        )
        for r in rows.to_dict("records")
    ]


def _places(param: Param, raw: list[Value]) -> tuple[str, list[str], list[str]]:
    """What a sweep varies, each choice or folder in its order (a choice's as the
    setting lists them, folders in natural order), and their names."""
    if param.kind in NUMERIC:
        return "number", [], []
    distinct = list(dict.fromkeys(str(v) for v in raw))
    if param.kind == CHOICE:
        listed = param.choices or []
        order = [c for c in listed if c in distinct] + [v for v in distinct if v not in listed]
        return CHOICE, order, [shown_value(param, v) for v in order]
    order = natural_sorted(distinct)
    return "folder", order, [Path(v).name for v in order]


def _series(
    kind: str, own: dict[str, list[str]], groups: list[str], order: list[str] | None
) -> tuple[list[str], dict[str, dict[str, str]]]:
    """The conditions a sweep compares, in order, and how each run's conditions are
    renamed to them. Folders of one condition each, named after themselves, are one
    series (`ALL_SAMPLES`); folders with conditions of other names show each its own."""
    conditions = [c for c in (order or []) if c in groups] or groups
    if kind != "folder" or all(set(c) <= set(groups) for c in own.values()):
        return conditions, {}
    if all(len(c) == 1 for c in own.values()):
        return [ALL_SAMPLES], {path: {c[0]: ALL_SAMPLES} for path, c in own.items()}
    every = list(dict.fromkeys(x for c in own.values() for x in c))
    return conditions + [c for c in every if c not in conditions], {}


def sweep_summary(
    folder: Path,
    jobs: list[Job],
    order: list[str] | None = None,
    cache: Path | None = None,
    background: bool = False,
) -> Sweep:
    """The sweep ``folder`` (a parent run or one of its repeats) belongs to, read
    from the runs' own tables (module docstring). ValueError when it is not one. With
    ``background``, exact trend counts not yet kept are made in the background
    (`_kept_trend`), the sweep then ``pending``."""
    config = _record(folder)
    # a manifest run records the repeat it is; a folder analysis's repeat is known by its job
    own = next((j.sweep for j in jobs if j.output_dir == str(folder) and j.sweep), None)
    parent, family = _family(jobs, folder, config.get("sweep") or own)
    if not family:
        raise ValueError("this run has not been repeated at other values")
    children = _newest(family)
    head = _record(Path(parent))
    tool = str(head.get("tool"))
    # a manifest run's settings and conditions are its resolved manifest's; a folder analysis
    # records its settings at the top of its record, and under resolved only an experiment's
    # conditions (--conditions)
    resolved = head.get("resolved") or {}
    settings = resolved if tool in MANIFEST_KINDS else head
    param = sweep_param(tool, str(children[0].sweep["setting"]))  # type: ignore[index]
    per_sample = pd.read_csv(Path(parent) / _analysis(tool).outputs["per_sample"])
    groups = [str(g["name"]) for g in resolved.get("groups", [])] or list(
        dict.fromkeys(per_sample[_group_column(tool)].dropna().astype(str))
    )
    if param.kind == "folder":  # the folder the parent read, as its job was given it
        source = next((j.source for j in jobs if j.output_dir == parent and j.source), None)
        mine: Value = source or str(head.get(FOLDER))
    else:
        mine = setting_value(settings, param)
    raw = [mine, *(j.sweep["value"] for j in children)]  # type: ignore[index]
    kind, places, names = _places(param, raw)

    def place(v: Value) -> float:
        return float(places.index(str(v))) if places else float(v)

    def scored(path: str) -> str | None:
        s = latest_score(jobs, path)
        return s.status if s else None

    runs = [SweepRun(value=place(mine), path=parent, status="succeeded", parent=True, score=scored(parent), setting_value=mine)]  # fmt: skip
    # a run that skipped a stack it could not measure still wrote its tables for the rest
    # (its full record); one that stopped on an error is never a result, whatever it wrote
    runs += [
        SweepRun(
            value=place(j.sweep["value"]),  # type: ignore[index]
            path=j.output_dir,
            job=j.id,
            status=j.status,
            score=scored(j.output_dir),
            setting_value=j.sweep["value"],  # type: ignore[index]
            reason=(j.error or STOPPED)
            if j.status == "failed" and not _finished(Path(j.output_dir))
            else None,
        )
        for j in children
    ]
    runs.sort(key=lambda r: r.value)
    measures = measures_of(tool, list(per_sample.columns))
    separate = separate_of(Path(parent), tool, list(per_sample.columns), measures)
    measures += separate
    read = [
        r
        for r in runs
        if (r.status == "succeeded" or (r.status == "failed" and r.reason is None))
        and (Path(r.path) / report.RUN_RECORD).is_file()
    ]
    col = _group_column(tool)
    own_conditions = {
        r.path: list(dict.fromkeys(_per_sample(Path(r.path))[1][col].dropna().astype(str)))
        for r in read
    }
    conditions, rename = _series(kind, own_conditions, groups, order)
    parts = [_read_run(Path(r.path), r.value, conditions, measures, rename.get(r.path), cache, background, tuple(separate)) for r in read]  # fmt: skip
    scores = [
        s
        for r in runs
        if (job := latest_score(jobs, r.path, done=True))
        for s in read_scores(Path(job.output_dir), r.value)
    ]
    files: dict[str, int] = next((p["files"] for p in parts if p["files"]), {})
    return Sweep(
        tool=tool, setting=param.name, label=param.label, unit=param.unit, parent=parent,
        kind=kind, names=names,  # type: ignore[arg-type]
        conditions=conditions, measures=measures, separate=separate, runs=runs,
        means=[m for p in parts for m in p["means"]],
        contrasts=[c for p in parts for c in p["contrasts"]],
        trends=[t for p in parts for t in p["trends"]],
        omnibus=[o for p in parts for o in p["omnibus"]],
        scores=scores,
        untested=PSEUDO_REPLICATED if files else None,
        files=files,
        pending=any(t.method and t.method.endswith(PENDING) for p in parts for t in p["trends"]),
    )  # fmt: skip


@router.post("/sweep", response_model=Sweep)
def get_sweep(request: Request, body: SummaryIn) -> Sweep:
    folder = confine(body.path, request.app.state.settings.readable)
    try:
        cache = request.app.state.settings.workdir / TREND_CACHE
        return sweep_summary(folder, request.app.state.jobs.list(), body.order, cache, True)
    except (ValueError, OSError, KeyError, StopIteration) as e:
        raise HTTPException(422, str(e)) from e


__all__ = ["repeat_run", "router", "start_sweep", "sweep_summary", "with_value"]

"""Starting a setting sweep: a finished run repeated at other values of one setting (a
number, or a choice such as the threshold method) or, for a folder analysis, on other
folders, each value an ordinary run of the parent's own manifest or command with that one
setting changed, recorded with ``sweep: {setting, value, parent}``, and each scored as the
run was when asked. `sweeps` reads a sweep back."""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import io as fio
from .. import cli_diameter, presets
from ..cli import quant_inputs
from ..cli_paths import get_condition, name_conditions
from .catalog import analysis
from .commands import commands
from .dataguard import guard_new_outputs, manifest_paths
from .forms import Param
from .jobs import GROUPED_KINDS, MANIFEST_KINDS, SPEC_FILE, Job, Kind
from .relocate import MissingInput, NotInChosen, relocated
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
SCORED = "scores"  # a repeat's score is written beside it, as the GUI writes a run's
Value = float | str


class SweepIn(BaseModel):
    setting: str
    values: list[float | str]
    # score each repeat as the run itself was last scored (`score_spec`)
    score: bool = False
    # where the folder the run read is now, when it moved (`relocate.relocated`)
    input_dir: str | None = None
    # the repeats' new folders the user agreed, in a dialog that named them, to write among
    # their data (`dataguard.guard_new_outputs`: agreeing to the run's own never covers them)
    confirm_output: list[str] = []
    # write the repeats among FluoroStats's runs instead of beside the run
    in_runs: bool = False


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
    found = [p for p in analysis(kind).params if p.name == setting and swept(p)]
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
    of = name_conditions(found) if mode == "filename" else mode
    own: dict[str, set[Path]] = {}
    for f in found:
        own.setdefault(get_condition(f, of), set()).add(f.resolve())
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
        held = jobs.held(parent)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except OSError as e:
        raise HTTPException(422, "this run's settings are gone, so it cannot be repeated") from e
    if parent.sweep:
        raise HTTPException(422, IS_REPEAT)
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
        return f"Give 1 to {MAX_VALUES} values this run was not already run at."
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
        job = jobs.submit(kind, _repeat_spec(kind, held, param, v, parent_out), target, label, notes=notes)  # fmt: skip
        started.append(job)
        if scored:
            run_out = Path(job.output_dir)
            spec = score_spec(held_score, str(run_out), current if folder else None, str(v) if folder else None)  # fmt: skip
            to = run_out.with_name(f"{run_out.name}_{SCORED}")
            started.append(jobs.submit("validate", spec, to, f"{_score_title()}: {label}", after=job.id))  # fmt: skip
    return started


# The setting a preset is chosen by (`cli_options.preset_option`).
PRESET = "preset"


def with_preset(kind: str, params: dict, value: Value) -> dict:
    """A folder analysis's ``params`` at preset ``value`` as the form's preset menu sets them:
    the preset's settings, after those the run's own preset filled are put back to their
    defaults (all a "none" does), so a repeat at another preset differs by what it fills
    (r40 H2: a repeat at None kept every value the preset had filled)."""
    chosen = presets.for_command(kind)
    old, new = chosen.get(str(params.get(PRESET))), chosen.get(str(value))
    defaults = {p.name: p.default for p in analysis(kind).params}
    filled = old.settings[kind] if old else {}
    reset = {k: defaults[k] for k in filled if k in defaults}
    # the nucleus diameter belongs to the preset it scales: another preset starts without one
    reset |= {DIAMETER: None} if DIAMETER in params else {}
    return {**params, **reset, **(new.settings[kind] if new else {})}


# The setting the dense_nuclei preset is scaled by (`cli_diameter`).
DIAMETER = "nucleus_diameter_um"


def with_diameter(kind: str, params: dict, value: Value) -> dict:
    """A folder analysis's ``params`` at nucleus diameter ``value`` as the form's field sets them:
    the scaled preset's size-dependent settings at that diameter (`presets.scaled`), so a
    repeat at another diameter differs by what the diameter sets, not only by its name."""
    if params.get(PRESET) != cli_diameter.SCALED_PRESET:
        return params
    sizes = presets.PRESETS[cli_diameter.SCALED_PRESET].scales
    at = presets.scaled(cli_diameter.SCALED_PRESET, kind, float(value))
    return {**params, **{k: v for k, v in at.items() if k in sizes}}


def _repeat_spec(kind: Kind, held: dict, param: Param, v: Value, parent_out: str) -> dict:
    """The spec of the repeat at ``v`` of the run in ``parent_out`` (``held``: its manifest
    or folder spec), recorded as a repeat of it."""
    if kind in MANIFEST_KINDS:
        return {"manifest": with_value(held, param, v, parent_out), "params": {}}
    if (
        param.kind == "folder"
    ):  # the folder analysis on that folder: its own subfolders its conditions
        own = {k: x for k, x in held.items() if k != "groups"}
        return {
            **own,
            "input_dir": v,
            "sweep": {"setting": param.name, "value": v, "parent": parent_out},
        }
    base = held.get("params", {})
    base = with_preset(kind, base, v) if param.name == PRESET else base
    base = with_diameter(kind, base, v) if param.name == DIAMETER else base
    again = with_value(base, param, v, parent_out)
    spec = {**held, "params": {k: x for k, x in again.items() if k != "sweep"}}
    return {**spec, "sweep": again["sweep"]}


class FolderSweep(BaseModel):
    # the folder a folder analysis read, which it can be repeated beside; None otherwise
    folder: str | None
    # why a folder analysis cannot be repeated on other folders
    why: str | None = None
    # why the run cannot be repeated at all now (what it read is gone), and the folder
    # gone, which the user can say where it is now (`relocate.relocated`)
    refused: str | None = None
    missing: str | None = None


@router.get("/jobs/{job_id}/sweep/folder", response_model=FolderSweep)
def folder_sweep(request: Request, job_id: str, input: str | None = None) -> FolderSweep:
    """The folder run ``job_id`` read, when it can be repeated on the folders beside it
    (`whole_folder`), or why it cannot (neither for an analysis of a manifest); and, for
    any run, the folder it read when that is gone (reading ``input`` when given: where it
    is now), so its repeats never start on stacks no longer there."""
    jobs = request.app.state.jobs
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(404, f"no job {job_id}")
    try:
        held = jobs.held(job)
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


__all__ = [
    "CHOICE",
    "FOLDER",
    "FOLDER_PARAM",
    "FolderSweep",
    "IS_REPEAT",
    "MAX_VALUES",
    "NOT_SWEPT",
    "NOT_WHOLE",
    "NUMERIC",
    "SCORED",
    "SIZE_BOUNDED",
    "SLICES_BOUNDED",
    "SWITCH",
    "SweepIn",
    "Value",
    "check_value",
    "fits_stacks",
    "folder_sweep",
    "latest_score",
    "repeat_folder",
    "repeat_run",
    "router",
    "score_spec",
    "setting_value",
    "shown_value",
    "smallest_sizes",
    "start_sweep",
    "sweep_param",
    "swept",
    "value_name",
    "values_problem",
    "whole_folder",
    "with_value",
]

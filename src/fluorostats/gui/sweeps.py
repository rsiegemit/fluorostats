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

Starting a sweep is `sweep_start`'s, reading each of its runs back `sweep_read`'s; this
module assembles them into the one table (and re-exports both modules' names).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Literal

import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import report
from ..depth_contrasts import DEPTHS_DIFFER
from ..natural_order import natural_sorted, run_order
from .catalog import analysis
from .forms import Param
from .jobs import MANIFEST_KINDS, Job
from .security import confine
from .sweep_read import (  # re-exported: callers import these from here
    PENDING,
    PSEUDO_REPLICATED,
    STOPPED,
    TREND_CACHE,
    Mean,
    Score,
    SweepContrast,
    SweepOmnibus,
    Trend,
    files_per_condition,
    finished,
    group_column,
    measures_of,
    read_per_sample,
    read_run,
    read_scores,
    run_record,
    separate_of,
)
from .sweep_start import (  # re-exported: callers import these from here
    CHOICE,
    FOLDER,
    FOLDER_PARAM,
    IS_REPEAT,
    MAX_VALUES,
    NOT_SWEPT,
    NOT_WHOLE,
    NUMERIC,
    SCORED,
    SIZE_BOUNDED,
    SLICES_BOUNDED,
    SWITCH,
    FolderSweep,
    SweepIn,
    Value,
    check_value,
    fits_stacks,
    folder_sweep,
    latest_score,
    repeat_folder,
    repeat_run,
    score_spec,
    setting_value,
    shown_value,
    smallest_sizes,
    start_sweep,
    sweep_param,
    swept,
    value_name,
    values_problem,
    whole_folder,
    with_value,
)

router = APIRouter(prefix="/api", tags=["sweeps"])

# one series, when each folder of a folder sweep is one condition named after itself
ALL_SAMPLES = "All samples"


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
    # the measures some runs did not make, each with the values (`SweepRun.value`) that lack
    # it: compared among the values that made it (a repeat at Preset None counts no objects)
    unshared: dict[str, list[float]] = {}


class SummaryIn(BaseModel):
    path: str
    # the conditions in the order a trend runs along (the GUI's ordered series)
    order: list[str] | None = None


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


def _places(param: Param, raw: list[Value]) -> tuple[str, list[str], list[str]]:
    """What a sweep varies, each choice or folder in its order (a choice's as the
    setting lists them, folders in run order), and their names."""
    if param.kind in NUMERIC:
        return "number", [], []
    distinct = list(dict.fromkeys(str(v) for v in raw))
    if param.kind == CHOICE:
        listed = param.choices or []
        order = [c for c in listed if c in distinct] + [v for v in distinct if v not in listed]
        return CHOICE, order, [shown_value(param, v) for v in order]
    # folders by their names in run order ("100 nM" before "1 µM"); two of one name by path
    by_name = {Path(v).name: v for v in distinct}
    unique = len(by_name) == len(distinct)
    order = [by_name[n] for n in run_order(by_name)] if unique else natural_sorted(distinct)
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


def _sweep_runs(
    jobs: list[Job], parent: str, mine: Value, children: list[Job], place: Callable[[Value], float]
) -> list[SweepRun]:
    """The parent run (at its own value ``mine``) and each repeat in ``children``, each at
    its ``place`` along the setting, with the status of its latest score."""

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
            if j.status == "failed" and not finished(Path(j.output_dir))
            else None,
        )
        for j in children
    ]
    return sorted(runs, key=lambda r: r.value)


def _has_tables(r: SweepRun) -> bool:
    """Whether run ``r`` wrote its tables: it succeeded, or failed after writing them (it
    skipped a stack it could not measure, `finished`), and its record is there."""
    done = r.status == "succeeded" or (r.status == "failed" and r.reason is None)
    return done and (Path(r.path) / report.RUN_RECORD).is_file()


def _scores(jobs: list[Job], runs: list[SweepRun]) -> list[Score]:
    """Each run's scores over all its images, from its latest score that succeeded."""
    return [
        s
        for r in runs
        if (job := latest_score(jobs, r.path, done=True))
        for s in read_scores(Path(job.output_dir), r.value)
    ]


def _measures(
    tool: str, per_sample: pd.DataFrame, read: list[SweepRun], tables: dict[str, pd.DataFrame]
) -> tuple[list[str], list[str], dict[str, list[Value]]]:
    """The measures any of the ``read`` runs made (their per-sample ``tables``), the parent's
    (``per_sample``) first, each compared among the values that made it: a repeat at Preset
    None counts no objects, one at Dense nuclei from a run at None does. Returns the measures,
    those of them kept in their own tables (`separate_of`), and per measure some value did not
    make, those values (the Sweep tab says so, never dropping the measure from every value)."""
    columns = list(dict.fromkeys([*per_sample.columns, *(c for t in tables.values() for c in t.columns)]))  # fmt: skip
    main = measures_of(tool, columns)
    separate = list(
        dict.fromkeys(m for r in read for m in separate_of(Path(r.path), tool, columns, main))
    )
    measures = main + separate
    unshared = {
        m: [r.value for r in read if m not in tables[r.path].columns]
        for m in measures
        if any(m not in t.columns for t in tables.values())
    }
    return measures, separate, unshared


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
    config = run_record(folder)
    # a manifest run records the repeat it is; a folder analysis's repeat is known by its job
    own = next((j.sweep for j in jobs if j.output_dir == str(folder) and j.sweep), None)
    parent, family = _family(jobs, folder, config.get("sweep") or own)
    if not family:
        raise ValueError("this run has not been repeated at other values")
    children = _newest(family)
    head = run_record(Path(parent))
    tool = str(head.get("tool"))
    # a manifest run's settings and conditions are its resolved manifest's; a folder analysis
    # records its settings at the top of its record, and under resolved only an experiment's
    # conditions (--conditions)
    resolved = head.get("resolved") or {}
    settings = resolved if tool in MANIFEST_KINDS else head
    param = sweep_param(tool, str(children[0].sweep["setting"]))  # type: ignore[index]
    per_sample = pd.read_csv(Path(parent) / analysis(tool).outputs["per_sample"])
    groups = [str(g["name"]) for g in resolved.get("groups", [])] or list(
        dict.fromkeys(per_sample[group_column(tool)].dropna().astype(str))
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

    runs = _sweep_runs(jobs, parent, mine, children, place)
    read = [r for r in runs if _has_tables(r)]
    col = group_column(tool)
    tables = {r.path: read_per_sample(Path(r.path))[1] for r in read}
    measures, separate, unshared = _measures(tool, per_sample, read, tables)
    own_conditions = {
        path: list(dict.fromkeys(t[col].dropna().astype(str))) for path, t in tables.items()
    }
    conditions, rename = _series(kind, own_conditions, groups, order)

    def made(r: SweepRun, of: list[str]) -> list[str]:
        return [m for m in of if m in tables[r.path].columns]

    parts = [read_run(Path(r.path), r.value, conditions, made(r, measures), rename.get(r.path), cache, background, tuple(made(r, separate))) for r in read]  # fmt: skip
    files: dict[str, int] = next((p["files"] for p in parts if p["files"]), {})
    return Sweep(
        tool=tool, setting=param.name, label=param.label, unit=param.unit, parent=parent,
        kind=kind, names=names,  # type: ignore[arg-type]
        conditions=conditions, measures=measures, separate=separate, runs=runs,
        means=[m for p in parts for m in p["means"]],
        contrasts=[c for p in parts for c in p["contrasts"]],
        trends=[t for p in parts for t in p["trends"]],
        omnibus=[o for p in parts for o in p["omnibus"]],
        scores=_scores(jobs, runs),
        untested=PSEUDO_REPLICATED if files else None,
        files=files,
        pending=any(t.method and t.method.endswith(PENDING) for p in parts for t in p["trends"]),
        unshared=unshared,
    )  # fmt: skip


@router.post("/sweep", response_model=Sweep)
def get_sweep(request: Request, body: SummaryIn) -> Sweep:
    folder = confine(body.path, request.app.state.settings.readable)
    try:
        cache = request.app.state.settings.workdir / TREND_CACHE
        return sweep_summary(folder, request.app.state.jobs.list(), body.order, cache, True)
    except (ValueError, OSError, KeyError, StopIteration) as e:
        raise HTTPException(422, str(e)) from e


__all__ = [
    "CHOICE",
    "DEPTHS_DIFFER",
    "FOLDER",
    "FOLDER_PARAM",
    "FolderSweep",
    "IS_REPEAT",
    "MAX_VALUES",
    "Mean",
    "NOT_SWEPT",
    "NOT_WHOLE",
    "NUMERIC",
    "PENDING",
    "PSEUDO_REPLICATED",
    "SCORED",
    "SIZE_BOUNDED",
    "SLICES_BOUNDED",
    "STOPPED",
    "SWITCH",
    "Score",
    "SweepContrast",
    "SweepIn",
    "SweepOmnibus",
    "TREND_CACHE",
    "Trend",
    "Value",
    "check_value",
    "files_per_condition",
    "finished",
    "fits_stacks",
    "folder_sweep",
    "get_sweep",
    "group_column",
    "latest_score",
    "measures_of",
    "read_per_sample",
    "read_run",
    "read_scores",
    "repeat_folder",
    "repeat_run",
    "router",
    "run_record",
    "score_spec",
    "separate_of",
    "setting_value",
    "shown_value",
    "smallest_sizes",
    "start_sweep",
    "sweep_param",
    "sweep_summary",
    "swept",
    "value_name",
    "values_problem",
    "whole_folder",
    "with_value",
]

"""Setting sweeps: a finished run repeated at other values of one numeric setting,
and the sweep read back as one table.

A sweep reuses the analysis: each value is an ordinary run of the parent's own
manifest with that one setting changed, recorded with ``sweep: {setting, value,
parent}`` (`manifest.sweep_problems`; ``parent`` is the parent run's output
folder). `sweep_summary` only reads what those runs wrote: each main measure's
mean per condition (the run's tested metrics, from its per-sample table), the
contrasts it already computed (Cliff's δ and q), and Spearman's ρ along the
conditions' order (`stats_trend.spearman_trend`), its p corrected over the measures
(Benjamini–Hochberg), per value. A λ beyond the depths sampled (right-censored) is
counted apart, never in a mean.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import report, stats
from ..depth_contrasts import AUC_METRIC, LAMBDA_METRIC
from ..manifest import ROLE_PRIMARY
from ..stats_trend import spearman_trend
from .catalog import Analysis, catalog
from .forms import Param
from .jobs import GROUPED_KINDS, MANIFEST_KINDS, SPEC_FILE, Job
from .security import confine

router = APIRouter(prefix="/api", tags=["sweeps"])

NUMERIC = ("number", "integer")
MAX_VALUES = 12  # values one sweep may start


class SweepIn(BaseModel):
    setting: str
    values: list[float]


class SweepRun(BaseModel):
    value: float
    path: str
    job: str | None = None
    status: str  # a job's status; "succeeded" for a run read from its folder
    parent: bool = False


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


class Trend(BaseModel):
    value: float
    measure: str
    rho: float | None
    p: float | None
    q: float | None = None  # p corrected over the run's measures at this value (BH)
    n: int


class Sweep(BaseModel):
    tool: str
    setting: str
    label: str
    unit: str | None
    parent: str
    conditions: list[str]
    measures: list[str]
    runs: list[SweepRun]
    means: list[Mean]
    contrasts: list[SweepContrast]
    trends: list[Trend]


class SummaryIn(BaseModel):
    path: str
    # the conditions in the order a trend runs along (the GUI's ordered series)
    order: list[str] | None = None


def _analysis(kind: str) -> Analysis:
    return next(a for a in catalog() if a.id == kind)


def numeric_param(kind: str, setting: str) -> Param:
    """The numeric setting ``setting`` of analysis ``kind``; ValueError otherwise."""
    if kind not in MANIFEST_KINDS and kind not in GROUPED_KINDS:
        raise ValueError("only an analysis of conditions can be repeated")
    found = [p for p in _analysis(kind).params if p.name == setting and p.kind in NUMERIC]
    if not found:
        raise ValueError(f"{setting} is not a number setting of this analysis")
    return found[0]


def setting_value(manifest: dict, param: Param) -> Any:
    """``param``'s value in ``manifest`` (inside its group object when it has one), else its default."""
    holder = manifest.get(param.group, {}) if param.group else manifest
    return holder.get(param.name, param.default) if isinstance(holder, dict) else param.default


def with_value(manifest: dict, param: Param, value: float, parent: str) -> dict:
    """``manifest`` at ``value`` of ``param``, recorded as a repeat of ``parent``."""
    v: float | int = int(value) if param.kind == "integer" else value
    m = {k: x for k, x in manifest.items() if k not in ("output_dir", "sweep")}
    if param.group:
        m[param.group] = {**(m.get(param.group) or {}), param.name: v}
    else:
        m[param.name] = v
    return {**m, "sweep": {"setting": param.name, "value": v, "parent": parent}}


def check_value(param: Param, value: float) -> str | None:
    """Why ``value`` is outside what ``param`` accepts, or None."""
    if not math.isfinite(value) or (param.kind == "integer" and value != int(value)):
        return f"{value:g} is not a valid {param.label.lower()}"
    lo, hi = param.lowest, param.highest
    if lo is not None and (value < lo or (param.lowest_open and value == lo)):
        return f"{value:g} is below what {param.label.lower()} accepts"
    if hi is not None and (value > hi or (param.highest_open and value == hi)):
        return f"{value:g} is above what {param.label.lower()} accepts"
    return None


def value_name(value: float) -> str:
    return f"{value:g}"


@router.post("/jobs/{job_id}/sweep", response_model=list[Job], status_code=201)
def start_sweep(request: Request, job_id: str, body: SweepIn) -> list[Job]:
    """Repeat run ``job_id`` at each of ``values`` of one numeric setting (one linked
    run per value; a value the run already has is not run again)."""
    jobs = request.app.state.jobs
    parent = jobs.get(job_id)
    if parent is None:
        raise HTTPException(404, f"no job {job_id}")
    manifests = parent.kind in MANIFEST_KINDS
    try:
        param = numeric_param(parent.kind, body.setting)
        kept = "manifest.json" if manifests else SPEC_FILE
        held = json.loads((jobs.dir(job_id) / kept).read_text(encoding="utf-8"))
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except OSError as e:
        raise HTTPException(422, "this run's settings are gone, so it cannot be repeated") from e
    if parent.sweep:
        raise HTTPException(422, "this run is itself a repeat: repeat the run it repeats")
    # a manifest run's settings are its manifest's; a folder analysis's (on a folder or the
    # experiment's conditions, --conditions) are its command options, kept with its job
    current = setting_value(held if manifests else held.get("params", {}), param)
    values = [v for v in dict.fromkeys(body.values) if current is None or v != current]
    problems = [p for p in (check_value(param, v) for v in values) if p]
    if not values or len(values) > MAX_VALUES or problems:
        raise HTTPException(
            422, problems[0] if problems else f"give 1 to {MAX_VALUES} values the run does not have"
        )
    out = Path(parent.output_dir)
    started = []
    for v in values:
        label = f"{parent.label} · {param.label} {value_name(v)}"
        target = out.with_name(f"{out.name} {param.name} {value_name(v)}")
        if manifests:
            spec = {"manifest": with_value(held, param, v, parent.output_dir), "params": {}}
        else:
            again = with_value(held.get("params", {}), param, v, parent.output_dir)
            spec = {**held, "params": {k: x for k, x in again.items() if k != "sweep"}}
            spec["sweep"] = again["sweep"]
        started.append(jobs.submit(parent.kind, spec, target, label))
    return started


def _record(folder: Path) -> dict:
    try:
        config = json.loads((folder / report.RUN_RECORD).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise ValueError(f"{folder.name} has no readable run record") from e
    if not isinstance(config, dict):
        raise ValueError(f"{folder.name} has no readable run record")
    return config


def _family(jobs: list[Job], folder: Path, sweep: dict | None) -> tuple[str, list[Job]]:
    """The parent folder of the sweep ``folder`` belongs to, and the runs repeating it."""
    parent = str(sweep["parent"]) if sweep else str(folder)
    return parent, [j for j in jobs if j.sweep and str(j.sweep.get("parent")) == parent]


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
        if tool == "depth" and m == AUC_METRIC:
            out += [c for c in columns if c.startswith(f"{AUC_METRIC}_")]
        elif m in columns:
            out.append(m)
    return out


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


def _read_run(folder: Path, value: float, order: list[str], measures: list[str]) -> dict:
    """One value's means, contrasts and trends, from the tables its run wrote."""
    tool = str(_record(folder).get("tool"))
    outputs = _analysis(tool).outputs
    per_sample = pd.read_csv(folder / outputs["per_sample"])
    col = _group_column(tool)
    means, trends = [], []
    for m in measures:
        rows = _samples(per_sample, m)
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
        t = spearman_trend([v.to_numpy() for v in by])
        trends.append(Trend(value=value, measure=m, rho=_num(t["rho"]), p=_num(t["p"]), n=t["n"]))
    tests_file = folder / outputs["comparisons"]
    # a folder run of one condition draws no tests: no table, no contrast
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
    # a measure the board says is not tested (no comparison of it has a p: too few samples)
    # has no trend claimed either
    tested = {c.measure for c in contrasts if c.p is not None}
    trends = [t if t.measure in tested else t.model_copy(update={"p": None}) for t in trends]
    qs = stats.bh_fdr([math.nan if t.p is None else t.p for t in trends])
    trends = [t.model_copy(update={"q": _num(q)}) for t, q in zip(trends, qs)]
    return {"means": means, "contrasts": contrasts, "trends": trends}


def sweep_summary(folder: Path, jobs: list[Job], order: list[str] | None = None) -> Sweep:
    """The sweep ``folder`` (a parent run or one of its repeats) belongs to, read
    from the runs' own tables (module docstring). ValueError when it is not one."""
    config = _record(folder)
    # a manifest run records the repeat it is; a folder analysis's repeat is known by its job
    own = next((j.sweep for j in jobs if j.output_dir == str(folder) and j.sweep), None)
    parent, children = _family(jobs, folder, config.get("sweep") or own)
    if not children:
        raise ValueError("this run has not been repeated at other values")
    head = _record(Path(parent))
    tool = str(head.get("tool"))
    # a folder analysis records its settings at the top of its record, not under resolved
    resolved = head.get("resolved") or ({} if tool in MANIFEST_KINDS else head)
    param = numeric_param(tool, str(children[0].sweep["setting"]))  # type: ignore[index]
    per_sample = pd.read_csv(Path(parent) / _analysis(tool).outputs["per_sample"])
    groups = [str(g["name"]) for g in resolved.get("groups", [])] or list(
        dict.fromkeys(per_sample[_group_column(tool)].dropna().astype(str))
    )
    conditions = [c for c in (order or []) if c in groups] or groups
    runs = [
        SweepRun(
            value=float(setting_value(resolved, param)),
            path=parent,
            status="succeeded",
            parent=True,
        )
    ]
    runs += [
        SweepRun(value=float(j.sweep["value"]), path=j.output_dir, job=j.id, status=j.status)  # type: ignore[index]
        for j in children
    ]
    runs.sort(key=lambda r: r.value)
    measures = measures_of(tool, list(per_sample.columns))
    # a run that skipped a stack it could not measure still wrote its tables for the rest
    parts = [
        _read_run(Path(r.path), r.value, conditions, measures)
        for r in runs
        if r.status in ("succeeded", "failed") and (Path(r.path) / report.RUN_RECORD).is_file()
    ]
    return Sweep(
        tool=tool, setting=param.name, label=param.label, unit=param.unit, parent=parent,
        conditions=conditions, measures=measures, runs=runs,
        means=[m for p in parts for m in p["means"]],
        contrasts=[c for p in parts for c in p["contrasts"]],
        trends=[t for p in parts for t in p["trends"]],
    )  # fmt: skip


@router.post("/sweep", response_model=Sweep)
def get_sweep(request: Request, body: SummaryIn) -> Sweep:
    folder = confine(body.path, request.app.state.settings.readable)
    try:
        return sweep_summary(folder, request.app.state.jobs.list(), body.order)
    except (ValueError, OSError, KeyError, StopIteration) as e:
        raise HTTPException(422, str(e)) from e


__all__ = ["router", "start_sweep", "sweep_summary", "with_value"]

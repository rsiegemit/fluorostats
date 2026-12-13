"""One finished run of a sweep read back: each main measure's mean per condition from its
per-sample table, the contrasts and omnibus tests it already computed, Spearman's rho along
the conditions' order (its exact count made once and kept, `_kept_trend`) with the p
corrected over the measures, and a scored run's scores. `sweeps` assembles a sweep from them."""

from __future__ import annotations

import functools
import hashlib
import json
import math
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pandas as pd
from pydantic import BaseModel

from .. import report, stats, stats_trend
from ..cli_methods import BATCH_TABLES
from ..depth_contrasts import AUC_METRIC, DEPTHS_DIFFER, LAMBDA_METRIC
from ..manifest import ROLE_PRIMARY
from ..stats_trend import (
    SPEARMAN_BATCH_MAX_WORK,
    SPEARMAN_MAX_WORK,
    SPEARMAN_PERMUTATION,
    spearman_trend,
)
from ..table_stats import depths_differ
from ..validate_batch import ALL_IMAGES
from .catalog import analysis
from .jobs import GROUPED_KINDS

SCORES = BATCH_TABLES[0]  # a scored run's means over all its images


# where, in the app's work folder, each finished value's exact trend count is kept (`_kept_trend`)
TREND_CACHE = Path("cache") / "sweep-trends"


# a run that counted a time-lapse's time points as samples (`cli_measure.each_time_point`)
TIME_POINTS = "time_points_as_samples"


# a time point's mark in a sample's name ("s1.tif [t 3]"): the file is the name without it
TIME_POINT_MARK = re.compile(r"\s*\[t \d+\]$")


# why such a run's sweep reads no test (as the board says it, `findings.pseudoReplicated`)
PSEUDO_REPLICATED = (
    "its time points were counted as samples, but they are repeated measures of one file"
)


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


# Why a failed run that said no error of its own is not read.
STOPPED = "it stopped on an error before its tables were written"


def finished(folder: Path) -> bool:
    """Whether the run in ``folder`` wrote its full record: a run that stopped on an
    error leaves the marker of a run under way (`report.mark_output_dir`: its tool and
    status alone), whatever tables it wrote before."""
    try:
        return bool(set(run_record(folder)) - {"tool", "status"})
    except ValueError:
        return False


def run_record(folder: Path) -> dict:
    """The run record in ``folder`` (`report.read_record`); ValueError naming the folder."""
    try:
        return report.read_record(folder)
    except ValueError as e:
        raise ValueError(f"{folder.name} has no readable run record") from e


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
    for m in analysis(tool).tested_metrics:
        if analysis(tool).fits_windows and m == AUC_METRIC:  # an AUC per window
            out += [c for c in columns if c.startswith(f"{AUC_METRIC}_")]
        elif m in columns:
            out.append(m)
    return out


def separate_of(folder: Path, tool: str, columns: list[str], main: list[str]) -> list[str]:
    """The run's measures tested in a family of their own (its comparisons table's
    ``secondary`` rows: an analysis's secondary measure, or one switched on for the run),
    as per-sample columns: a conclusion they reverse is shown too (r14 walk-3 R14-1)."""
    f = folder / analysis(tool).outputs["comparisons"]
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


def group_column(tool: str) -> str:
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


def read_per_sample(folder: Path) -> tuple[str, pd.DataFrame]:
    """A run's analysis and its per-sample table."""
    tool = str(run_record(folder).get("tool"))
    return tool, pd.read_csv(folder / analysis(tool).outputs["per_sample"])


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


def read_run(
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
    pseudo = counts_time_points(run_record(folder))
    tool, per_sample = read_per_sample(folder)
    outputs = analysis(tool).outputs
    col = group_column(tool)
    if rename:
        per_sample = per_sample.assign(**{col: per_sample[col].astype(str).replace(rename)})
    contrasts = _read_contrasts(folder / outputs["comparisons"], value, measures)
    # a measure the board says is not tested (no comparison of it has a p: too few samples)
    # has no trend claimed either
    tested = {c.measure for c in contrasts if c.p is not None} if not pseudo else set()
    means, trends, differ = [], [], set()
    for m in measures:
        rows = _samples(per_sample, m)
        # a deeper stack sums more: its full-depth values do not compare (r13 walk-1 M-d)
        if depths_differ(rows[rows[col].astype(str).isin(order)], m):
            differ.add(m)
        by = [
            pd.to_numeric(rows.loc[rows[col].astype(str) == c, m], errors="coerce").dropna()
            for c in order
        ]
        for c, v in zip(order, by):
            d = stats.describe(v)
            means.append(
                Mean(
                    value=value,
                    measure=m,
                    condition=c,
                    mean=_num(d["mean"]),
                    sem=_num(d["sem"]),
                    n=len(v),
                    censored=_censored(per_sample, m, c),
                )  # fmt: skip
            )
        samples = tuple(tuple(v.astype(float)) for v in by)
        exact = m in tested and m not in differ  # only a trend whose p is read is counted
        trends.append(_trend(value, m, samples, exact, cache, background))
    # the run tested a measure with the very values of one before it in its own column
    # order in that one's place (`stats.twins`, over the samples the trends read)
    kept = _primary(per_sample)
    kept = kept[kept[col].astype(str).isin(order)]
    twin_of = stats.twins({m: kept[m] for m in kept.columns if m in measures})
    trends = _corrected(_vetoed(trends, tested, differ, twin_of), separate)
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
    none = {"p": None, "q": None, "method": None}
    return {
        "means": means,
        "contrasts": [c.model_copy(update={"p": None, "q": None}) for c in contrasts],
        "trends": [t.model_copy(update=none) for t in trends],
        "omnibus": [o.model_copy(update=untested) for o in omnibus],
        "files": files_per_condition(per_sample, col),
    }


def _trend(
    value: float,
    measure: str,
    samples: tuple[tuple[float, ...], ...],
    exact: bool,
    cache: Path | None,
    background: bool,
) -> Trend:
    """``measure``'s trend along the conditions' ``samples``: with ``exact``, the batch
    run's exact count, as trend.csv's (`_kept_trend`); else ρ alone (scipy's, no count)."""
    t = (
        _kept_trend(samples, cache, background)
        if exact
        else stats_trend.spearman_trend([list(v) for v in samples], method="scipy")
    )
    # a permutation p no arrangement reached is only an upper bound: say so
    method = f"{t['p_method']}, upper bound" if t.get("p_bound") else t.get("p_method")
    return Trend(
        value=value,
        measure=measure,
        rho=_num(t["rho"]),
        p=_num(t["p"]),
        n=t["n"],
        method=f"{method}, {PENDING}" if t.get("pending") else method,
    )


def _vetoed(
    trends: list[Trend], tested: set[str], differ: set[str], twin_of: dict[str, str]
) -> list[Trend]:
    """``trends`` without a p for a measure the board does not test (no comparison of it
    has a p: too few samples), without any claim for a full-depth window over stacks of
    different depths (``differ``: no single test compares them), nor for a measure with the
    very values of one before it (``twin_of``: the run tested that one in its place)."""
    none = {"p": None, "q": None, "method": None}
    trends = [t if t.measure in tested else t.model_copy(update=none) for t in trends]
    depths = {"rho": None, **none, "reason": DEPTHS_DIFFER}
    trends = [t.model_copy(update=depths) if t.measure in differ else t for t in trends]
    return [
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


def _corrected(trends: list[Trend], separate: tuple[str, ...]) -> list[Trend]:
    """``trends`` with their q: p corrected (Benjamini–Hochberg) over the main measures,
    and over the ``separate`` ones in a family of their own, as the run's tests of them are."""
    q_of: dict[str, float | None] = {}
    for family in (
        [t for t in trends if t.measure not in separate],
        [t for t in trends if t.measure in separate],
    ):
        qs = stats.bh_fdr([math.nan if t.p is None else t.p for t in family])
        q_of.update({t.measure: _num(q) for t, q in zip(family, qs)})
    return [t.model_copy(update={"q": q_of[t.measure]}) for t in trends]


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


__all__ = [
    "Mean",
    "PENDING",
    "PSEUDO_REPLICATED",
    "STOPPED",
    "Score",
    "SweepContrast",
    "SweepOmnibus",
    "TREND_CACHE",
    "Trend",
    "counts_time_points",
    "files_per_condition",
    "finished",
    "group_column",
    "measures_of",
    "read_per_sample",
    "read_run",
    "read_scores",
    "run_record",
    "separate_of",
]

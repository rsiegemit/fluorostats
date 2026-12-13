"""Statistics on any per-sample results table (`fluorostats stats`).

A results table has one row per biological replicate (a stack, a file), a column
naming each row's group and numeric metric columns: a run's ``per_file.csv``,
``domains_per_stack.csv``, ``auc_per_stack.csv``, ``viability_per_stack.csv`` or any
CSV of that shape. Every test here is the library's (`stats`, `stats_combine`,
`depth_contrasts.mann_whitney_contrasts`); this module picks the rows and columns,
runs the test over every metric and pair of groups, and lays the results out as tidy
tables, one row per comparison.

The analyses, by name (:data:`ANALYSES`), and the tables they return:

- ``pairs`` — ``pairwise.csv``: two-sided Mann–Whitney U with Cliff's δ for every
  pair of groups and metric, BH-FDR across that whole grid; with three or more groups
  also ``omnibus.csv``, as ``omnibus``.
- ``omnibus`` — ``omnibus.csv``: the Kruskal–Wallis test of each metric across every
  group (`stats_omnibus.omnibus_table`), whether any differs, BH-FDR across the metrics.
- ``welch`` — ``welch.csv``: Welch's t-test in the same layout; parametric, so run
  only when asked for (and labelled so in ``test``). Its last columns are the effect
  it tests: the difference of the means (group_a − group_b), its 95% confidence
  interval and the Welch-Satterthwaite df.
- ``stratified`` — ``stratified.csv``: the Mann–Whitney test within each stratum
  (``strata`` columns), BH-FDR across every stratum, metric and pair; and
  ``stouffer.csv``: each metric and pair's per-stratum p-values pooled by Stouffer's
  Z, BH-FDR across those rows.
- ``srh`` — ``scheirer_ray_hare.csv``: Scheirer–Ray–Hare two-way ANOVA on ranks of
  the group column and a second ``factor`` column, BH-FDR across metrics and sources.
- ``bootstrap`` — ``bootstrap_fold_change.csv``: percentile-bootstrap interval of
  median(group_b) / median(group_a) per pair; ``bootstrap_mean.csv``: of each
  group's mean.
- ``trend`` — ``trend.csv``: a trend across the groups in a given ``order`` (a time
  course, a dose series), by Spearman's ρ on the order and the Jonckheere–Terpstra
  test (`stats_trend`), each BH-FDR across the metrics; ``trend_means.csv``: each
  group's mean and SEM by its position in the order.

A depth run's table (one with ``window_covered_um_full``) follows the run's same-depth
rule: a full-depth measure is tested only between groups whose stacks reach one depth
(`depths_differ`), any other pair listed not tested (``reason`` "depths differ") and
left out of the BH family, and its test across all groups refused, as the run's own.

Measures named ``secondary`` (an analysis's secondary measure, or one switched on for the
run) are corrected in a family of their own in every table, apart from the others, and
each row then names its ``family`` ("main" or "secondary"), as a run's own tables do.

In the two-group tables ``cliffs_delta`` > 0 means ``group_a`` tends to be larger.
Pairs follow the order in which the groups first appear in the table.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from itertools import combinations, product
from pathlib import Path

import numpy as np
import pandas as pd

from . import report, stats, stats_omnibus, stats_trend
from .depth import FULL_WINDOW
from .items import split_items
from .depth_contrasts import DEPTHS_DIFFER, depths_alike, family_correction, mann_whitney_contrasts
from .table_io import read_table

# Columns that identify a row rather than measure it, so a default metric list leaves
# them out even when they hold numbers (``replicate``).
ID_COLUMNS = ("file", "condition", "replicate", "group", "stack", "role")
# The group column when none is named: the first of these the table has (the batch
# drivers' tables use ``group``, the quant commands' ``per_file.csv`` ``condition``).
# The column a table's groups are taken from when none is named, matched in any case
# ("Condition", "GROUP"): FluoroStats' own tables' names, then the same word in other
# languages a lab's sheet is written in. A table with none of them is asked (--group).
GROUP_COLUMNS = (
    "group", "condition",
    "gruppe", "bedingung", "groupe", "grupo", "condición", "condicion", "gruppo",
    "condizione", "groep", "conditie", "grupa", "warunek",
    "グループ", "条件", "群", "组", "組", "그룹", "조건",
)  # fmt: skip
# Bootstrap intervals are central 95% intervals (the `stats` default).
CI = stats.CI

MANN_WHITNEY_TEST = stats.MANN_WHITNEY_TEST
WELCH_TEST = "Welch t-test, two-sided (parametric, requested)"
STOUFFER_TEST = (
    "Stouffer Z of the per-stratum two-sided Mann-Whitney p-values "
    "(unweighted; two-sided p carry no direction)"
)
SRH_TEST = "Scheirer-Ray-Hare two-way ANOVA on ranks (H vs chi-squared)"
SPEARMAN_TREND_TEST = "Spearman rank correlation with the group order, two-sided"
# how trend.csv's `order` joins the groups a test ran over, first to last ("A < B < C")
ORDER_SEP = " < "
# A small design's Spearman p is exact (`stats_trend.spearman_trend`), as the JT's.
SPEARMAN_EXACT_TEST = (
    "Spearman rank correlation with the group order, two-sided (exact permutation, ties included)"
)
# A small design too wide to count exactly has a seeded permutation p, a larger one the
# t approximation: `test` always names which.
SPEARMAN_PERMUTATION_TEST = (
    "Spearman rank correlation with the group order, two-sided (permutation p: "
    f"{stats_trend.RESAMPLES:,} random arrangements, seed {stats_trend.SEED})"
)
SPEARMAN_BOUND_TEST = f"{SPEARMAN_PERMUTATION_TEST[:-1]}; none as extreme, so p is an upper bound)"
SPEARMAN_TESTS = {
    stats_trend.SPEARMAN_EXACT: SPEARMAN_EXACT_TEST,
    stats_trend.SPEARMAN_PERMUTATION: SPEARMAN_PERMUTATION_TEST,
    stats_trend.SPEARMAN_T: f"{SPEARMAN_TREND_TEST} (t approximation)",
}
JT_TEST = "Jonckheere-Terpstra, two-sided (normal approximation, tie-corrected)"
# A small design's JT p is exact (`stats_trend.jonckheere_terpstra`), as the Mann–Whitney's.
JT_EXACT_TEST = "Jonckheere-Terpstra, two-sided (exact permutation, ties included)"

OMNIBUS_FILE = report.OMNIBUS_FILE

TWO_GROUP_COLUMNS = (
    "metric group_a group_b n_a n_b statistic p q cliffs_delta test correction reason".split()
)
# welch.csv's effect, after the two-group columns (`stats.welch_t`)
WELCH_EFFECT = ["mean_difference", "ci_low", "ci_high", "df"]


def load_table(path: Path, where: Sequence[str] = ()) -> pd.DataFrame:
    """The CSV at ``path``, keeping only the rows that match every ``where`` filter
    (``"COLUMN=VALUE"``, compared as text, e.g. ``"role=primary"``; ``"COLUMN!=VALUE"``
    keeps the rows that differ). ValueError for a malformed filter, an unknown column or
    no row left."""
    df = read_table(path)
    for spec in where:
        df = df[_filter_mask(df, spec, "--where", "COLUMN=VALUE, e.g. role=primary")]
    if df.empty:
        matching = f" matching --where {', '.join(where)}" if where else ""
        raise ValueError(f"{path}: no rows to analyse{matching}")
    return df


def _filter_mask(df: pd.DataFrame, spec: str, option: str, form: str) -> pd.Series:
    """The rows ``spec`` (``"COLUMN=VALUE"`` or ``"COLUMN!=VALUE"``) keeps, as text."""
    col, sep, value = spec.partition("=")
    if not sep:
        raise ValueError(f"{option} {spec!r}: write it as {form}")
    differs = col.endswith("!")
    col = col.removesuffix("!")
    _require_columns(df, [col], option)
    return (df[col].astype(str) == value) != differs


def measure_where(df: pd.DataFrame, specs: Sequence[str]) -> pd.DataFrame:
    """``df`` with each ``"METRIC:COLUMN=VALUE"`` filter applied to METRIC alone: its
    value is blanked on the rows the filter rejects, so its tests leave them out while
    every other measure keeps them (e.g. ``lambda_um:lambda_fit_ok=1``). ValueError for
    a malformed filter or an unknown column."""
    form = "METRIC:COLUMN=VALUE, e.g. lambda_um:lambda_fit_ok=1"
    for spec in specs:
        metric, sep, rest = spec.partition(":")
        if not sep or "=" not in rest:
            raise ValueError(f"--measure-where {spec!r}: write it as {form}")
        _require_columns(df, [metric], "--measure-where")
        keep = _filter_mask(df, rest, "--measure-where", form)
        df = df.assign(**{metric: df[metric].where(keep)})
    return df


def resolve_group(df: pd.DataFrame, group: str | None) -> str:
    """``group``, checked to be a column; when None, the table's column named like the
    first of :data:`GROUP_COLUMNS` it has, in any case."""
    if group is not None:
        _require_columns(df, [group], "--group")
        return group
    by_name = {str(c).strip().casefold(): str(c) for c in df.columns}
    for col in GROUP_COLUMNS:
        if col.casefold() in by_name:
            return by_name[col.casefold()]
    raise ValueError(
        "no column says which group each row is in; name it with --group "
        f"(columns: {', '.join(map(str, df.columns))})"
    )


def split_groups(df: pd.DataFrame, group_col: str) -> tuple[pd.DataFrame, list[str], int]:
    """``(rows with a group label, the labels as text in order of first appearance,
    the number of rows left out for having none)``. ValueError with fewer than two
    groups."""
    labelled = df[df[group_col].notna()]
    labelled = labelled.assign(**{group_col: labelled[group_col].astype(str)})
    groups = list(pd.unique(labelled[group_col]))
    if len(groups) < 2:
        raise ValueError(
            f"group column {group_col!r} has {len(groups)} group(s) "
            f"({', '.join(groups) or 'none'}); a comparison needs at least 2. "
            "Name another column with --group."
        )
    return labelled, groups, len(df) - len(labelled)


def resolve_metrics(df: pd.DataFrame, metrics: Sequence[str], exclude: Sequence[str]) -> list[str]:
    """``metrics``, checked to be numeric columns; when empty, every numeric column but
    :data:`ID_COLUMNS` and ``exclude`` (the group, strata and factor columns) that holds
    a value (an empty text or bookkeeping column reads as an all-NaN number column, and
    is no measure). True/False columns are not metrics. ValueError naming the numeric
    columns otherwise."""
    numeric = [
        c
        for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_bool_dtype(df[c])
    ]
    if not metrics:
        found = [
            c
            for c in numeric
            if c not in ID_COLUMNS and c not in exclude and bool(df[c].notna().any())
        ]
        if not found:
            raise ValueError("the table has no numeric metric column to test")
        return found
    _require_columns(df, metrics, "--metric")
    if bad := [m for m in metrics if m not in numeric]:
        raise ValueError(
            f"--metric {', '.join(bad)}: not numeric; numeric columns: {', '.join(numeric)}"
        )
    return list(metrics)


def _require_columns(df: pd.DataFrame, cols: Sequence[str], option: str) -> None:
    """ValueError naming ``option`` and the table's columns unless all ``cols`` exist."""
    if missing := [c for c in cols if c not in df.columns]:
        raise ValueError(
            f"{option} {', '.join(missing)}: no such column; the table has "
            f"{', '.join(map(str, df.columns))}"
        )


@dataclass(frozen=True)
class Design:
    """What one `fluorostats stats` run tests: the rows (``df``), the group column and
    its groups (in order), the metrics, and the options some analyses need."""

    df: pd.DataFrame
    group: str
    groups: list[str]
    metrics: list[str]
    strata: tuple[str, ...] = ()
    factor: str | None = None
    n_boot: int = 5000
    seed: int = 0
    order: tuple[str, ...] = ()
    secondary: tuple[str, ...] = ()

    @property
    def apart(self) -> list[str]:
        """The ``secondary`` measures among the metrics: corrected in a family of their own."""
        return [m for m in self.metrics if m in self.secondary]

    def family_columns(self) -> list[str]:
        """``["family"]`` when some measures are corrected apart, else none."""
        return ["family"] if self.apart else []

    def values(self, group: str, metric: str) -> np.ndarray:
        """``metric``'s non-NaN values in ``group``."""
        return self.df.loc[self.df[self.group] == group, metric].dropna().to_numpy(float)

    def pairs(self) -> list[tuple[str, str]]:
        """Every pair of groups, in order of first appearance."""
        return list(combinations(self.groups, 2))

    def twins(self) -> dict[str, str]:
        """Each metric with the very values of one before it in every row of the groups
        (`stats.twins`, the main metrics first), with that one: the same test, so every
        analysis tests it once (r15 correctness N4)."""
        labelled = self.df[self.df[self.group].isin(self.groups)]
        main = [m for m in self.metrics if m not in self.apart]
        return stats.twins({m: labelled[m] for m in [*main, *self.apart]})


# A depth run's covered depth of each stack's full-depth window (`depth_tables`).
FULL_COVERED = f"window_covered_um_{FULL_WINDOW}"


def depths_differ(rows: pd.DataFrame, measure: str) -> bool:
    """Whether ``measure`` is a full-depth window whose stacks in ``rows`` (those with a
    value of it) reach different depths (`depth_contrasts.depths_alike` on each stack's
    covered depth and z-step): a deeper stack sums more, so their values do not compare
    and the depth run tests none across them. False for a table without the depth column."""
    if not str(measure).endswith(f"_{FULL_WINDOW}") or FULL_COVERED not in rows:
        return False
    if measure in rows:
        rows = rows[pd.to_numeric(rows[measure], errors="coerce").notna()]
    depth = pd.to_numeric(rows[FULL_COVERED], errors="coerce")
    z = (
        pd.to_numeric(rows["voxel_z_um"], errors="coerce")
        if "voxel_z_um" in rows
        else depth * np.nan
    )
    return not depths_alike([(float(a), float(b)) for a, b in zip(depth, z) if a == a])


def _depth_refusal(d: Design) -> Callable[[dict], str]:
    """`mann_whitney_contrasts`' ``refuse`` of a side test: a full-depth pair whose stacks
    differ in depth (`depths_differ`), as the depth run refuses it."""

    def refuse(c: dict) -> str:
        pair = d.df[d.df[d.group].isin([c["group_a"], c["group_b"]])]
        return DEPTHS_DIFFER if depths_differ(pair, c["metric"]) else ""

    return refuse


# A test's results, blanked on a row it does not run (`_with_bh`'s twins); its counts and
# medians, which describe the samples, stay.
TEST_RESULTS = ("statistic", "z", "H", "df", "p", "cliffs_delta", *WELCH_EFFECT)


def _with_bh(
    rows: list[dict],
    across: str,
    apart: Sequence[str] = (),
    twin_of: Mapping[str, str] | None = None,
) -> list[dict]:
    """``rows`` with BH ``q`` across them and the ``correction`` naming the family
    (its size counts the rows with a p-value, which `stats.bh_fdr` corrects). With
    ``apart`` (`Design.apart`), the rows of those metrics are a family of their own, and
    every row names its ``family``; the main rows first. A row of a metric in ``twin_of``
    (`Design.twins`) that has no reason of its own is not tested: the same test as that
    one's, listed for `stats.SAME_VALUES_REASON` and left out of the family."""
    if twin_of:
        rows = [
            {
                **r,
                **dict.fromkeys((k for k in TEST_RESULTS if k in r), np.nan),
                "reason": stats.SAME_VALUES_REASON.format(twin_of[r["metric"]]),
            }
            if r["metric"] in twin_of and not r.get("reason")
            else r
            for r in rows
        ]
    if apart:
        main = [r for r in rows if r["metric"] not in apart]
        more = [r for r in rows if r["metric"] in apart]
        return [
            *({**r, "family": "main"} for r in _with_bh(main, across)),
            *({**r, "family": "secondary"} for r in _with_bh(more, f"secondary {across}")),
        ]
    qs = stats.bh_fdr([r["p"] for r in rows])
    n_tested = sum(r["p"] == r["p"] for r in rows)
    correction = family_correction(n_tested, across)
    return [{**r, "q": float(q), "correction": correction} for r, q in zip(rows, qs)]


def pairwise(d: Design) -> dict[str, pd.DataFrame]:
    """``pairwise.csv``: `mann_whitney_contrasts` over every metric and pair of groups,
    one BH family; a metric with the very values of one before it (`stats.twins`, the
    main ones first) is listed not tested."""

    def entries(metrics):
        return [
            (m, "", {a: list(d.values(a, m)), b: list(d.values(b, m))})
            for m, (a, b) in product(metrics, d.pairs())
        ]

    across = "metric x group-pair tests"
    main = [m for m in d.metrics if m not in d.apart]
    refuse = _depth_refusal(d)
    twin_of = d.twins()
    rows = mann_whitney_contrasts(entries(main), across, refuse, twin_of)
    if d.apart:
        more = mann_whitney_contrasts(entries(d.apart), f"secondary {across}", refuse, twin_of)
        rows = [{**r, "family": "main"} for r in rows] + [
            {**r, "family": "secondary"} for r in more
        ]
    tests = pd.DataFrame([{**r, "statistic": r["U"]} for r in rows])
    pairs = tests[[*TWO_GROUP_COLUMNS, "same_as", *d.family_columns()]]
    # with three or more groups, whether any differs at all, beside every pair
    many = len(d.groups) >= stats_omnibus.MIN_GROUPS
    return {"pairwise.csv": pairs, **(omnibus(d) if many else {})}


def omnibus(d: Design) -> dict[str, pd.DataFrame]:
    """``omnibus.csv``: `stats_omnibus.omnibus_table`, the Kruskal–Wallis test of each
    metric across every group, BH-FDR across the metrics."""
    main = [m for m in d.metrics if m not in d.apart]
    refused = {m: DEPTHS_DIFFER for m in d.metrics if depths_differ(d.df, m)}
    table = stats_omnibus.omnibus_table(d.df, main, d.group, refused=refused, secondary=d.apart)
    return {OMNIBUS_FILE: table}


def welch(d: Design) -> dict[str, pd.DataFrame]:
    """``welch.csv``: `stats.welch_t` over every metric and pair of groups, one BH
    family, with Cliff's δ beside it."""
    rows = []
    refuse = _depth_refusal(d)
    for m, (a, b) in product(d.metrics, d.pairs()):
        va, vb = d.values(a, m), d.values(b, m)
        r = stats.welch_t(va, vb)
        delta = stats.cliffs_delta(va, vb)
        if why := refuse({"metric": m, "group_a": a, "group_b": b}):
            r = {**r, **dict.fromkeys(("t", "p", *WELCH_EFFECT), np.nan), "reason": why}
            delta = np.nan
        rows.append(
            {
                "metric": m,
                "group_a": a,
                "group_b": b,
                "n_a": r["n_x"],
                "n_b": r["n_y"],
                "statistic": r["t"],
                "p": r["p"],
                "cliffs_delta": delta,
                "test": WELCH_TEST,
                "reason": r["reason"],
                **{k: r[k] for k in WELCH_EFFECT},
            }
        )
    welch_rows = _with_bh(rows, "metric x group-pair tests", d.apart, d.twins())
    cols = TWO_GROUP_COLUMNS + WELCH_EFFECT + d.family_columns()
    return {"welch.csv": pd.DataFrame(welch_rows)[cols]}


def stratified(d: Design) -> dict[str, pd.DataFrame]:
    """``stratified.csv``: `stats.stratified_mann_whitney` for every pair of groups,
    BH-FDR across all of its rows; ``stouffer.csv``: `stats.stouffer_combine` of each
    metric and pair's per-stratum p-values."""
    strata = list(d.strata)
    frames = [
        stats.stratified_mann_whitney(d.df, d.metrics, d.group, a, b, strata).assign(
            group_a=a, group_b=b
        )
        for a, b in d.pairs()
    ]
    tab = pd.concat(frames, ignore_index=True).rename(columns={"u": "statistic"})
    rows = _with_bh(
        tab.drop(columns=["q", "sig_q05"]).to_dict("records"),
        "stratum x metric x group-pair tests",
        d.apart,
        d.twins(),
    )
    cols = (
        strata
        + "metric group_a group_b n_a n_b median_a median_b statistic p q cliffs_delta".split()
    )
    out = pd.DataFrame(rows).assign(test=MANN_WHITNEY_TEST)
    return {
        "stratified.csv": out[cols + ["test", "correction", "reason", *d.family_columns()]],
        "stouffer.csv": _stouffer(out, d),
    }


def _stouffer(strat: pd.DataFrame, d: Design) -> pd.DataFrame:
    """Per metric and pair, `stats.stouffer_combine` of the per-stratum p-values."""
    strata = list(d.strata)
    rows = []
    for (m, a, b), sub in strat.groupby(["metric", "group_a", "group_b"], sort=False):
        res = stats.stouffer_combine(sub["p"].to_numpy(float))
        rows.append(
            {
                "metric": m,
                "group_a": a,
                "group_b": b,
                "n_strata": res["n"],
                "z": res["z"],
                "p": res["p"],
                "strata": " x ".join(strata),
                "test": STOUFFER_TEST,
            }
        )
    cols = "metric group_a group_b n_strata z p q strata test correction".split()
    out = _with_bh(rows, "metric x group-pair tests", d.apart, d.twins())
    return pd.DataFrame(out)[cols + d.family_columns()]


def scheirer_ray_hare(d: Design) -> dict[str, pd.DataFrame]:
    """``scheirer_ray_hare.csv``: `stats.scheirer_ray_hare` of each metric on the group
    and ``factor`` columns, BH-FDR across every metric and source."""
    assert d.factor is not None  # checked by `check_options`
    rows = []
    for m in d.metrics:
        n = int(d.df[[m, d.group, d.factor]].dropna().shape[0])
        res = stats.scheirer_ray_hare(d.df, m, d.group, d.factor)
        rows += [{"metric": m, **r, "n": n, "test": SRH_TEST} for r in res.to_dict("records")]
    cols = "metric source df H p q n test correction".split() + d.family_columns()
    out = _with_bh(rows, "metric x source tests", d.apart, d.twins())
    return {"scheirer_ray_hare.csv": pd.DataFrame(out)[cols]}


def bootstrap(d: Design) -> dict[str, pd.DataFrame]:
    """``bootstrap_fold_change.csv`` (`stats.bootstrap_fold_change_ci` of
    median(group_b) / median(group_a) per metric and pair) and ``bootstrap_mean.csv``
    (`stats.bootstrap_mean_ci` per metric and group), each drawn with ``seed``."""
    fold = []
    for m, (a, b) in product(d.metrics, d.pairs()):
        va, vb = d.values(a, m), d.values(b, m)
        r = stats.bootstrap_fold_change_ci(va, vb, n_boot=d.n_boot, ci=CI, seed=d.seed)
        fold.append({"metric": m, "group_a": a, "group_b": b, "n_a": va.size, "n_b": vb.size, **r})
    mean = []
    for m, g in product(d.metrics, d.groups):
        v = d.values(g, m)
        nan = {"mean": np.nan, "ci_low": np.nan, "ci_high": np.nan}
        r = stats.bootstrap_mean_ci(v, n_boot=d.n_boot, ci=CI, seed=d.seed) if v.size else nan
        mean.append({"metric": m, "group": g, "n": v.size, **r, "n_boot": d.n_boot})
    method = {"ci": CI, "seed": d.seed, "method": "percentile bootstrap"}
    return {
        "bootstrap_fold_change.csv": pd.DataFrame(fold).assign(**method, agg="median"),
        "bootstrap_mean.csv": pd.DataFrame(mean).assign(**method),
    }


def _trend_tests(metric: str, order: str, samples: list[np.ndarray]) -> list[dict]:
    """One metric's `stats_trend.spearman_trend` and `stats_trend.jonckheere_terpstra`
    rows of trend.csv (Spearman's statistic is ρ, which has no z). A batch run: the
    exact Spearman p within `stats_trend.SPEARMAN_BATCH_MAX_WORK`."""
    rho = stats_trend.spearman_trend(samples, max_work=stats_trend.SPEARMAN_BATCH_MAX_WORK)
    jt = stats_trend.jonckheere_terpstra(samples)
    return [
        {
            "metric": metric,
            "order": order,
            "n": r["n"],
            "n_groups": r["n_groups"],
            "statistic": stat,
            "z": z,
            "p": r["p"],
            "test": test,
            "reason": r["reason"],
        }
        for test, r, stat, z in (
            (
                SPEARMAN_BOUND_TEST
                if rho.get("p_bound")
                else SPEARMAN_TESTS.get(str(rho.get("p_method")), SPEARMAN_TREND_TEST),
                rho,
                rho["rho"],
                np.nan,
            ),
            (
                JT_EXACT_TEST if jt.get("p_method") == stats_trend.JT_EXACT else JT_TEST,
                jt,
                jt["J"],
                jt["z"],
            ),
        )
    ]


def trend(d: Design) -> dict[str, pd.DataFrame]:
    """``trend.csv``: per metric, Spearman's ρ on the group order and the
    Jonckheere–Terpstra test over the groups in ``order`` (`_trend_tests`), each test
    BH-FDR across the metrics; ``trend_means.csv``: each group's mean and SEM by its
    position in the order."""
    rows: list[dict] = []
    means = []
    for m in d.metrics:
        samples = [d.values(g, m) for g in d.order]
        # the order the test ran on: a group with no value of this metric is not in it
        tested_order = ORDER_SEP.join(g for g, v in zip(d.order, samples) if v.size)
        tests = _trend_tests(m, tested_order, samples)
        k = sum(v.size > 0 for v in samples)
        if k < len(d.order):
            # values in only some of the ordered groups: no trend over the order, and
            # not counted in the metrics' BH family (a refused fit, a filtered measure)
            gap = f"values in {k} of the {len(d.order)} ordered groups: not a trend"
            no_test = {"statistic": np.nan, "z": np.nan, "p": np.nan}
            # the gap says more than "fewer than 3 conditions have a value", which it causes
            few = k < stats_trend.MIN_GROUPS
            tests = [{**r, **no_test, "reason": gap if few else r["reason"] or gap} for r in tests]
        rows += tests
        for i, (g, v) in enumerate(zip(d.order, samples), start=1):
            mean = float(v.mean()) if v.size else np.nan
            sem = float(v.std(ddof=1) / np.sqrt(v.size)) if v.size > 1 else np.nan
            means.append(
                {"metric": m, "group": g, "position": i, "n": v.size, "mean": mean, "sem": sem}
            )
    spearman = [r for r in rows if r["test"].startswith("Spearman")]
    by_test = [spearman, [r for r in rows if not r["test"].startswith("Spearman")]]
    twin_of = d.twins()
    tested = [r for family in by_test for r in _with_bh(family, "metrics", d.apart, twin_of)]
    cols = "metric order n n_groups statistic z p q test correction reason".split()
    cols += d.family_columns()
    return {"trend.csv": pd.DataFrame(tested)[cols], "trend_means.csv": pd.DataFrame(means)}


# The analyses by name (`fluorostats stats --analysis`), each with the files it writes.
ANALYSES: dict[str, tuple[Callable[[Design], dict[str, pd.DataFrame]], tuple[str, ...]]] = {
    # pairs writes omnibus.csv too with three or more groups
    "pairs": (pairwise, ("pairwise.csv", OMNIBUS_FILE)),
    "omnibus": (omnibus, (OMNIBUS_FILE,)),
    "welch": (welch, ("welch.csv",)),
    "stratified": (stratified, ("stratified.csv", "stouffer.csv")),
    "srh": (scheirer_ray_hare, ("scheirer_ray_hare.csv",)),
    "bootstrap": (bootstrap, ("bootstrap_fold_change.csv", "bootstrap_mean.csv")),
    "trend": (trend, ("trend.csv", "trend_means.csv")),
}


def resolve_order(
    order: str | None, analyses: Sequence[str], groups: Sequence[str], emptied: Sequence[str] = ()
) -> list[str]:
    """``order`` (comma-separated groups, e.g. ``"4h,12h,24h"``; a name holding a comma
    quoted, `items.split_items`) as a list, checked against ``groups``, without the
    ``emptied`` groups (a row filter left them no row); [] when it is not given.
    ValueError when trend has no order, an order is given without trend, or it names an
    unknown or repeated group or fewer than `stats_trend.MIN_GROUPS` groups."""
    names = [g for g in split_items(order) if g not in emptied]
    if "trend" in analyses and not names:
        raise ValueError("--analysis trend needs --order, the groups in order, e.g. 4h,12h,24h")
    if names and "trend" not in analyses:
        raise ValueError("--order is used only by --analysis trend")
    if unknown := [g for g in names if g not in groups]:
        raise ValueError(
            f"--order {', '.join(unknown)}: no such group; groups: {', '.join(groups)}"
        )
    if len(set(names)) != len(names):
        raise ValueError("--order names a group twice")
    if names and len(names) < stats_trend.MIN_GROUPS:
        raise ValueError(f"--order needs at least {stats_trend.MIN_GROUPS} groups")
    return names


def check_options(
    df: pd.DataFrame,
    analyses: Sequence[str],
    strata: Sequence[str],
    factor: str | None,
    n_groups: int | None = None,
    group: str | None = None,
) -> None:
    """ValueError unless each analysis has the columns (and omnibus the ``n_groups``)
    it needs and no column option is given that no chosen analysis uses; a stratum or
    second factor is never the ``group`` column itself."""
    few = n_groups is not None and n_groups < stats_omnibus.MIN_GROUPS
    if "omnibus" in analyses and few:
        raise ValueError(
            f"--analysis omnibus needs {stats_omnibus.MIN_GROUPS} or more groups; "
            "with two, the pairs test is the whole comparison"
        )
    if "stratified" in analyses and not strata:
        raise ValueError("--analysis stratified needs --stratum COLUMN (one or more)")
    if strata and "stratified" not in analyses:
        raise ValueError("--stratum is used only by --analysis stratified")
    if "srh" in analyses and factor is None:
        raise ValueError("--analysis srh needs --factor COLUMN (the second factor)")
    if factor is not None and "srh" not in analyses:
        raise ValueError("--factor is used only by --analysis srh")
    if group is not None and factor == group:
        raise ValueError(
            f"--factor {factor}: the second factor must be another column than the groups"
        )
    if group is not None and group in strata:
        raise ValueError(f"--stratum {group}: a stratum must be another column than the groups")
    _require_columns(df, list(strata), "--stratum")
    _require_columns(df, [factor] if factor else [], "--factor")


def summary_line(row: dict, keys: Sequence[str] = ()) -> str:
    """One printed line for a result row: what was compared (the ``keys`` columns,
    metric, groups, source), then its numbers, then why it was not tested."""
    what = [f"{k}={row[k]}" for k in keys] + [str(row["metric"])]
    if "group_a" in row:
        what.append(f"{row['group_a']} vs {row['group_b']}")
    what += [str(row[k]) for k in ("group", "source") if k in row]
    nums = "statistic H z p q cliffs_delta fold_change_median mean ci_low ci_high".split()
    # a p no random arrangement reached is only an upper bound, and so is its q
    bound = {"p", "q"} if row.get("p_is_upper_bound") else set()
    shown = [
        f"{k}{'≤' if k in bound else '='}{row[k]:.4g}"
        for k in nums
        if k in row and row[k] == row[k]
    ]
    note = f" (not tested: {row['reason']})" if row.get("reason") else ""
    return f"{' '.join(what)}: {', '.join(shown) or 'no value'}{note}"

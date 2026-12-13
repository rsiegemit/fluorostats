"""Statistics on any per-sample results table (`fluorostats stats`).

A results table has one row per biological replicate (a stack, a file), a column
naming each row's group and numeric metric columns: a run's ``per_file.csv``,
``domains_per_stack.csv``, ``auc_per_stack.csv``, ``viability_per_stack.csv`` or any
CSV of that shape. Every test here is the library's (`stats`, `stats_combine`,
`depth_contrasts.mann_whitney_contrasts`); this module picks the rows and columns
(`table_design`), runs the test over every metric and pair of groups, and lays the results out as tidy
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
from itertools import product

import numpy as np
import pandas as pd

from . import report, stats, stats_omnibus, stats_trend
from .depth import FULL_WINDOW
from .depth_contrasts import DEPTHS_DIFFER, depths_alike, family_correction, mann_whitney_contrasts
from .table_design import (  # noqa: F401  (table_stats' API, as before the split)
    GROUP_COLUMNS,
    ID_COLUMNS,
    Design,
    check_options,
    load_table,
    measure_where,
    resolve_group,
    resolve_metrics,
    resolve_order,
    split_groups,
)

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

TWO_GROUP_COLUMNS = (
    "metric group_a group_b n_a n_b statistic p q cliffs_delta test correction reason".split()
)
# welch.csv's effect, after the two-group columns (`stats.welch_t`)
WELCH_EFFECT = ["mean_difference", "ci_low", "ci_high", "df"]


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
    return {report.OMNIBUS_FILE: table}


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
    "pairs": (pairwise, ("pairwise.csv", report.OMNIBUS_FILE)),
    "omnibus": (omnibus, (report.OMNIBUS_FILE,)),
    "welch": (welch, ("welch.csv",)),
    "stratified": (stratified, ("stratified.csv", "stouffer.csv")),
    "srh": (scheirer_ray_hare, ("scheirer_ray_hare.csv",)),
    "bootstrap": (bootstrap, ("bootstrap_fold_change.csv", "bootstrap_mean.csv")),
    "trend": (trend, ("trend.csv", "trend_means.csv")),
}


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

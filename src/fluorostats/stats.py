"""Statistical comparisons for multi-condition experiments.

Non-parametric tests and summaries:

  - `bh_fdr` — Benjamini–Hochberg q-values from p-values.
  - `cliffs_delta` — non-parametric effect size in [-1, 1].
  - `mann_whitney` — two-group two-sided test with effect size + n.
  - `welch_t` — Welch's t-test, for contrasts that explicitly ask for it.
  - `stratified_mann_whitney` — per-stratum tests + BH-FDR across strata.
  - `bootstrap_fold_change_ci` — distribution-free fold-change interval.
  - `bootstrap_mean_ci` — percentile-bootstrap interval for a mean (both defined in
    `stats_bootstrap`).
  - `stouffer_combine` — meta-analytic Z-pooling across independent tests
    (defined in `stats_combine`, as is `scheirer_ray_hare`).
  - `scheirer_ray_hare` — non-parametric 2-way ANOVA on ranks.
  - `gini`, `coefficient_of_variation` — dispersion summaries used by the
    homogeneity metrics (`morphometry`, `objects`, `spatial`, `ring`), defined in
    `stats_describe` with `describe` and the `REDUCERS`.

All functions return plain dicts or :class:`pandas.DataFrame` — no
domain-specific column names baked in.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from itertools import combinations
from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from scipy import stats as sps

from . import notes
from .stats_bootstrap import CI, bootstrap_fold_change_ci, bootstrap_mean_ci
from .stats_describe import (  # noqa: F401  (SD_BELOW_N, spread_is_sd: stats' API)
    REDUCERS,
    SD_BELOW_N,
    coefficient_of_variation,
    describe,
    gini,
    reducer,
    spread_is_sd,
)


# ---------------------------------------------------------------------------
# Effect sizes
# ---------------------------------------------------------------------------


def cliffs_delta(x: np.ndarray, y: np.ndarray) -> float:
    """Cliff's delta = P(X > Y) - P(X < Y), in [-1, 1].

    Positive values mean ``x`` tends to exceed ``y``. Robust to outliers,
    distribution-free, and meaningful even for tiny samples. NaN values are
    dropped; NaN when either sample is then empty.
    """
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    x, y = x[~np.isnan(x)], y[~np.isnan(y)]
    if x.size == 0 or y.size == 0:
        return float("nan")
    gt = (x[:, None] > y[None, :]).sum()
    lt = (x[:, None] < y[None, :]).sum()
    return float((gt - lt) / (x.size * y.size))


# ---------------------------------------------------------------------------
# Multiple-testing correction
# ---------------------------------------------------------------------------


def bh_fdr(p_values: ArrayLike) -> np.ndarray:
    """Benjamini–Hochberg adjusted q-values from a 1D array of p-values.

    NaNs are preserved and excluded from the rank denominator.
    """
    p = np.asarray(p_values, dtype=float)
    out = np.full_like(p, np.nan)
    mask = ~np.isnan(p)
    if not mask.any():
        return out
    pv = p[mask]
    n = pv.size
    order = np.argsort(pv)
    ranked = pv[order]
    q = ranked * n / (np.arange(n) + 1)
    # Enforce monotonicity from largest to smallest p
    q = np.minimum.accumulate(q[::-1])[::-1]
    q = np.clip(q, 0.0, 1.0)
    inverse = np.empty_like(order)
    inverse[order] = np.arange(n)
    out[mask] = q[inverse]
    return out


# ---------------------------------------------------------------------------
# Two-group comparisons
# ---------------------------------------------------------------------------


def welch_t(x: Sequence[float] | np.ndarray, y: Sequence[float] | np.ndarray) -> dict:
    """Welch's unequal-variance t-test, two-sided.

    Parametric, so not this package's default (see `mann_whitney`); provided for
    descriptive contrasts that name it. Returns ``t``, ``p``, ``n_x``, ``n_y`` and
    ``reason``: empty when tested, ``"n<2"`` when a group has fewer than
    :data:`MIN_N` values (``t`` and ``p`` NaN, not tested), ``"no variance in either
    group"`` when both groups are constant and ``"test not computable"`` when scipy's p
    is not finite (both with ``t`` and ``p`` NaN); and the effect the test is
    about: ``mean_difference`` (mean x − mean y), its 95% confidence interval
    ``ci_low``/``ci_high`` and the Welch-Satterthwaite ``df`` (NaN when not tested).
    Values are passed to scipy unchanged, so NaN propagates into the result.
    """
    nan = float("nan")
    n = {"n_x": len(x), "n_y": len(y)}
    if min(len(x), len(y)) < MIN_N:
        effect = dict.fromkeys(("mean_difference", "ci_low", "ci_high", "df"), nan)
        return {"t": nan, "p": nan, **n, **effect, "reason": f"n<{MIN_N}"}
    xa, ya = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    vx, vy = xa.var(ddof=1) / xa.size, ya.var(ddof=1) / ya.size
    with np.errstate(divide="ignore", invalid="ignore"):
        t, p = sps.ttest_ind(xa, ya, equal_var=False)
        diff, se = float(xa.mean() - ya.mean()), float(np.sqrt(vx + vy))
        df = float((vx + vy) ** 2 / (vx**2 / (xa.size - 1) + vy**2 / (ya.size - 1)))
    half = float(sps.t.ppf(0.975, df)) * se
    effect = {"mean_difference": diff, "ci_low": diff - half, "ci_high": diff + half, "df": df}
    reason = ""
    if vx == 0 and vy == 0:  # t = ±inf and p = 0 would call two constants significant
        reason = "no variance in either group"
    elif not np.isfinite(p):
        reason = "test not computable"
    if reason:
        t = p = nan
    return {"t": float(t), "p": float(p), **n, **effect, "reason": reason}


# The fewest values per group a two-group test is run on: a group of one has no spread.
# Every two-group entry point (`mann_whitney`, the grids built on it, and `welch_t`)
# reports such a pair as untested (p NaN, reason "n<2"), so it never enters a BH
# denominator.
MIN_N = 2
# The significance level every verdict and test uses (a q below it is significant;
# ``sig_q05`` keeps its name) and the coverage of every confidence interval.
ALPHA = 0.05
# A p or q this close to `ALPHA` (relative) is `ALPHA` itself: an exact 0.05, as Benjamini-
# Hochberg makes of p = 1/70 over 7 measures at rank 2, is stored as 0.049999999999999996.
ALPHA_REL_TOL = 1e-12


def at_alpha(v: ArrayLike, alpha: float = ALPHA) -> np.ndarray:
    """Whether each p or q is ``alpha`` itself, up to floating point (`ALPHA_REL_TOL`)."""
    return np.isclose(np.asarray(v, dtype=float), alpha, rtol=ALPHA_REL_TOL, atol=0.0)


def below_alpha(v: ArrayLike, alpha: float = ALPHA) -> np.ndarray:
    """Whether each p or q is clear: below ``alpha`` and not ``alpha`` itself, the one rule
    every verdict, table and count uses (a q of exactly 0.05 is not clear). NaN is not."""
    a = np.asarray(v, dtype=float)
    return (a < alpha) & ~at_alpha(a, alpha)


# The names the tables write, spelled once. ASCII hyphens: the CSV text stays as it
# has been; the interface renders the en dash (Mann–Whitney).
MANN_WHITNEY_TEST = "Mann-Whitney U, two-sided"
BENJAMINI_HOCHBERG = "Benjamini-Hochberg"
_ALTERNATIVES = ("two-sided", "less", "greater")

# How `mann_whitney` computes p. "exact" (the default): the exact permutation
# distribution of the rank sum, ties included, whenever the two groups hold at most
# `EXACT_MAX_N` values together; scipy's tie-corrected normal approximation above
# that. "scipy": scipy's own default (exact only without ties and with 8 or fewer
# per group, else the normal approximation), the method before 0.10. With ties and
# few samples the normal approximation gives p below the smallest p the sample sizes
# allow (2 / C(n_x + n_y, n_x): 0.1 for 3 vs 3). An entry point sets the method for
# every caller that does not pass one (`use_mwu_method`); the CLI reads it from the
# environment variable FLUOROSTATS_MWU_METHOD.
MWU_METHODS = ("exact", "scipy")
MWU_METHOD_ENV = "FLUOROSTATS_MWU_METHOD"
_MWU_DEFAULT = {"method": "exact"}  # the run's choice, set once by its entry point
# Up to 50 values the permutation counts (at most C(50, 25), about 1.3e14) are exact in float64.
EXACT_MAX_N = 50


def mwu_method(method: str | None = None) -> str:
    """The Mann–Whitney p method in force: ``method`` when given, else the one the
    entry point set (`use_mwu_method`), else ``"exact"``. ValueError for a name not in
    :data:`MWU_METHODS`."""
    chosen = method if method is not None else _MWU_DEFAULT["method"]
    if chosen not in MWU_METHODS:
        raise ValueError(f"Mann–Whitney method must be one of {MWU_METHODS}, got {chosen!r}")
    return chosen


def use_mwu_method(method: str | None) -> None:
    """Make ``method`` the Mann–Whitney p method of every call that names none (None or
    "": ``"exact"``). ValueError for a name not in :data:`MWU_METHODS`."""
    _MWU_DEFAULT["method"] = mwu_method(method or "exact")


def method_record() -> dict:
    """The p method as a run's record keeps it (`report.write_run_config`):
    ``{"mwu_method": ...}`` when it is not the default ``"exact"``, else nothing."""
    chosen = mwu_method()
    return {} if chosen == "exact" else {"mwu_method": chosen}


def _exact_rank_sum_p(xa: np.ndarray, ya: np.ndarray, alternative: str) -> float:
    """Exact permutation p of the rank sum of ``xa`` over every way of drawing
    ``len(xa)`` of the pooled values, with mid-ranks for ties. Two-sided is twice the
    smaller one-sided p, capped at 1 (scipy's convention for its exact and
    permutation tests)."""
    weights = np.rint(2 * sps.rankdata(np.concatenate([xa, ya]))).astype(
        int
    )  # mid-ranks are halves
    m = xa.size
    # counts[k, s]: the ways k of the values seen so far have a doubled rank sum s;
    # after each value only the sums reached so far (`top`) can be non-zero
    counts = np.zeros((m + 1, int(weights.sum()) + 1))
    counts[0, 0] = 1.0
    top = 0
    for w in weights:
        top += w
        counts[1:, w : top + 1] += counts[:-1, : top + 1 - w].copy()
    dist = counts[m] / counts[m].sum()
    observed = int(weights[:m].sum())
    greater, less = float(dist[observed:].sum()), float(dist[: observed + 1].sum())
    if alternative == "greater":
        return greater
    if alternative == "less":
        return less
    return min(1.0, 2 * min(greater, less))


def mann_whitney(
    x: ArrayLike, y: ArrayLike, alternative: str = "two-sided", method: str | None = None
) -> dict:
    """Mann–Whitney U test with effect size and sample sizes.

    NaN values are dropped. Returns ``u``, ``p``, ``cliffs_delta``, ``n_x``, ``n_y``
    and ``reason``: empty when tested, else why ``p`` is NaN. ``"n<2"``: a group has
    fewer than :data:`MIN_N` values (``u`` and ``cliffs_delta`` are NaN too).
    ``"all values tied"``: the test has no information, whatever the installed
    scipy says (scipy < 1.18 returned 1.0 there, later versions NaN).
    ``"test not computable"``: scipy returned NaN. ``alternative`` is
    ``"two-sided"``, ``"less"`` or ``"greater"``; anything else is a ValueError.

    ``method`` is how p is computed (`mwu_method`; None takes the one the entry point
    set, `use_mwu_method`). ``"exact"``, the default: the
    exact permutation distribution, ties included, for up to :data:`EXACT_MAX_N`
    values in all, so p never falls below what the sample sizes allow; above that,
    scipy's normal approximation. ``"scipy"``: scipy's default, the method before
    0.10.
    """
    if alternative not in _ALTERNATIVES:
        raise ValueError(f"alternative must be one of {_ALTERNATIVES}, got {alternative!r}")
    exact = mwu_method(method) == "exact"
    xa: np.ndarray = np.asarray(x, dtype=float)
    ya: np.ndarray = np.asarray(y, dtype=float)
    xa = xa[~np.isnan(xa)]
    ya = ya[~np.isnan(ya)]
    nan = float("nan")
    n = {"n_x": int(xa.size), "n_y": int(ya.size)}
    if min(xa.size, ya.size) < MIN_N:
        return {"u": nan, "p": nan, "cliffs_delta": nan, **n, "reason": f"n<{MIN_N}"}
    u, p = sps.mannwhitneyu(xa, ya, alternative=alternative)
    reason = ""
    if np.ptp(np.concatenate([xa, ya])) == 0:  # all tied: no information
        p, reason = nan, "all values tied"
    elif exact and xa.size + ya.size <= EXACT_MAX_N:
        p = _exact_rank_sum_p(xa, ya, alternative)
    elif np.isnan(p):
        reason = "test not computable"
    delta = cliffs_delta(xa, ya)
    return {"u": float(u), "p": float(p), "cliffs_delta": delta, **n, "reason": reason}


def stratified_mann_whitney(
    df: pd.DataFrame,
    value_cols: list[str],
    group_col: str,
    group_a: Any,
    group_b: Any,
    strata: list[str] | None = None,
) -> pd.DataFrame:
    """Per-stratum two-group test plus BH-FDR across the entire grid.

    Parameters
    ----------
    df : DataFrame
    value_cols : list of metric column names
    group_col : column distinguishing the two groups being compared
    group_a, group_b : values of `group_col` for the two groups
    strata : list of additional columns to stratify by. If None, a single
        stratum is used. The within-stratum two-group test is unaffected
        by the stratification; BH-FDR is computed across every
        (stratum × metric) cell.

    Returns
    -------
    DataFrame with one row per (stratum × metric): stratum keys,
    `metric`, `n_a`, `n_b`, `median_a`, `median_b`, `cliffs_delta`,
    `u`, `p`, BH-corrected `q`, `sig_q05` and `reason` (`mann_whitney`'s: empty
    when tested, else why `p` is NaN).
    """
    strata = list(strata or [])
    grouped = df.groupby(strata, dropna=False) if strata else [((), df)]
    rows = []
    for keys, sub in grouped:
        a_df = sub[sub[group_col] == group_a]
        b_df = sub[sub[group_col] == group_b]
        for metric in value_cols:
            if metric not in sub.columns:
                continue
            a = a_df[metric].dropna().values
            b = b_df[metric].dropna().values
            res = mann_whitney(a, b)
            row = {k: v for k, v in zip(strata, keys)}
            row.update(
                {
                    "metric": metric,
                    "n_a": res["n_x"],
                    "n_b": res["n_y"],
                    "median_a": float(np.median(a)) if a.size else float("nan"),
                    "median_b": float(np.median(b)) if b.size else float("nan"),
                    "cliffs_delta": res["cliffs_delta"],
                    "u": res["u"],
                    "p": res["p"],
                    "reason": res["reason"],
                }
            )
            rows.append(row)
    out = pd.DataFrame(rows)
    if not out.empty:
        out["q"] = bh_fdr(out["p"].values)
        out["sig_q05"] = below_alpha(out["q"].to_numpy())
    return out


# The most decimals `stat_text` adds to keep a p or q on its own side of `ALPHA`.
_MAX_P_DECIMALS = 9


def stat_text(v: float, digits: int = 4, style: str = "f") -> str:
    """A p or q for the console, to ``digits`` decimals (``style`` "f") or significant
    figures ("g"), with as many more as it takes never to round it onto or across
    `ALPHA` ("0.04996", never "0.0500" for a value below it: r13 corr R1)."""
    d = digits
    while d < _MAX_P_DECIMALS:
        shown = float(f"{v:.{d}{style}}")
        if below_alpha(shown) == below_alpha(v) and (shown != ALPHA or at_alpha(v)):
            break
        d += 1
    return f"{v:.{d}{style}}"


def significance_stars(p: float) -> str:
    """``***`` p < 0.001, ``**`` < 0.01, ``*`` < 0.05, else ``ns``."""
    if p < 0.001:
        return "***"
    if p < 0.01:
        return "**"
    if below_alpha(p):
        return "*"
    return "ns"


# The run note (`notes.CODES`) of a file's time points measured as samples of one
# condition: repeated measures of one sample, which the tests take as independent.
PSEUDO_REPLICATION_NOTE = "time_points_as_samples"
PSEUDO_REPLICATION_REASON = (
    "time points of one file counted as independent samples (pseudo-replication): "
    "not a valid test of the conditions"
)


def pseudo_replicated() -> bool:
    """Whether the run so far counted a file's time points as samples (its recorded
    notes, `notes.recorded`)."""
    return any(n["code"] == PSEUDO_REPLICATION_NOTE for n in notes.recorded())


def flag_pseudo_replication(table: pd.DataFrame) -> pd.DataFrame:
    """``table`` (a run's tests, one per row) as it is, or, when the run counted time
    points as samples (`pseudo_replicated`), with a ``pseudo_replicated`` column (True),
    `PSEUDO_REPLICATION_REASON` added to its ``reason`` and no ``significance`` stars:
    its p and q are kept, said to be invalid."""
    if table.empty or not pseudo_replicated():
        return table
    given = table["reason"].fillna("").astype(str) if "reason" in table else [""] * len(table)
    joined = [
        f"{r}; {PSEUDO_REPLICATION_REASON}" if r else PSEUDO_REPLICATION_REASON for r in given
    ]
    flagged = table.assign(reason=joined, pseudo_replicated=True)
    return flagged.assign(significance="") if "significance" in table else flagged


# A measure whose values are, sample by sample, those of a measure before it in the run (a
# window the stacks fill alike, a count that equals another) is the same test: only the first
# is tested and counted in its correction family; the twin is listed not tested, for this
# reason, naming the first (owner decision, r15 correctness N4).
SAME_VALUES_REASON = "same values as {}"


def twins(values: Mapping[str, Iterable]) -> dict[str, str]:
    """Each measure of ``values`` (its name -> its values, the run's samples in one order)
    whose values are exactly those of a measure before it, NaN equal to NaN, with the
    first measure that holds them; the first of each set of twins is not a key."""
    first: dict[tuple, str] = {}
    out: dict[str, str] = {}
    for name, v in values.items():
        num = pd.to_numeric(pd.Series(list(v), dtype=object), errors="coerce").astype(float)
        key = tuple("nan" if x != x else x for x in num)
        if first.setdefault(key, name) != name:
            out[name] = first[key]
    return out


_PVALUE_COLUMNS = (
    "metric condition_a condition_b n_a n_b p_value q_value significance cliffs_delta test "
    "correction reason"
).split()


# How the pairwise table's switched-on family (`compute_pvalues` ``secondary``) is corrected.
SECONDARY_PAIRS_CORRECTION = (
    f"{BENJAMINI_HOCHBERG} FDR across the switched-on measures' tested rows"
)
# ... and its main family's, beside it: never "all tested rows" beside a second family
# (r13 corr, r12 L3)
MAIN_PAIRS_CORRECTION = f"{BENJAMINI_HOCHBERG} FDR across the main measures' tested rows"
# The two test families a table names in its ``family`` column, each BH-corrected among its
# own tests: the analysis's measures, and the secondary (built-in or switched-on) ones.
FAMILY_MAIN, FAMILY_SECONDARY = "main", "secondary"


def tag_families(main: list[dict], secondary: list[dict]) -> list[dict]:
    """The ``main`` result rows, then the ``secondary`` ones, each naming its ``family``."""
    return [{**r, "family": FAMILY_MAIN} for r in main] + [
        {**r, "family": FAMILY_SECONDARY} for r in secondary
    ]


def compute_pvalues(
    df: pd.DataFrame,
    metrics: list[str],
    secondary: Sequence[str] = (),
) -> pd.DataFrame:
    """`_pair_table` of ``metrics`` and, when the run switched on measures of its own
    (``secondary``: those of them in ``df`` and not in ``metrics``), theirs after it,
    corrected only among themselves, each row naming its ``family`` ("main" or
    "secondary"): the main family's q are those without them. Without switched-on
    measures, the main table alone, with no ``family`` column. A measure with the very
    values of one before it (`twins`) is listed not tested (`SAME_VALUES_REASON`)."""
    extra = [m for m in dict.fromkeys(secondary) if m in df.columns and m not in metrics]
    # a measure with the values of one before it (the main measures first) is not tested
    labelled = df[df["condition"].notna()]
    twin_of = twins({m: labelled[m] for m in [*metrics, *extra] if m in df.columns})
    main = _pair_table(df, metrics, twin_of)
    if not extra or main.empty:
        return main
    more = _pair_table(df, extra, twin_of).assign(correction=SECONDARY_PAIRS_CORRECTION)
    return pd.concat(
        [
            main.assign(family=FAMILY_MAIN, correction=MAIN_PAIRS_CORRECTION),
            more.assign(family=FAMILY_SECONDARY),
        ],
        ignore_index=True,
    )


def _pair_table(
    df: pd.DataFrame,
    metrics: Sequence[str],
    twin_of: Mapping[str, str],
) -> pd.DataFrame:
    """Compute pairwise Mann–Whitney U p-values for all condition pairs.

    Multiple-comparison corrected: a Benjamini–Hochberg ``q_value`` is computed
    across every tested row of the grid (metric × condition-pair), and the
    ``significance`` stars reflect the corrected q, matching the library's default
    correction (``stats.bh_fdr``). The raw ``p_value`` is retained for transparency.

    A pair that cannot be tested is kept with ``p_value``/``q_value`` NaN, empty
    ``significance`` and `mann_whitney`'s ``reason`` ("n<2", "all values tied",
    "test not computable"), or, for a measure in ``twin_of``, `SAME_VALUES_REASON` (the
    same test as that one's, left out of the family); ``reason`` is empty for tested rows. Rows with no
    condition label are left out, with a warning; labels mixing numbers and
    strings sort numbers first.

    Returns a DataFrame with columns: metric, condition_a, condition_b, n_a, n_b,
    p_value, q_value, significance, cliffs_delta (``stats.cliffs_delta`` of a vs b),
    test and correction (naming both), reason; empty if no metric is in ``df``.
    """

    if unlabelled := int(df["condition"].isna().sum()):
        msg = f"compute_pvalues: left out {unlabelled} row(s) with no condition label"
        notes.warn(msg, RuntimeWarning, stacklevel=3)
    labels = df["condition"].dropna().unique()
    conditions = sorted(labels, key=lambda c: (isinstance(c, str), c))
    rows = []

    for metric in metrics:
        if metric not in df.columns:
            continue
        for i, j in combinations(range(len(conditions)), 2):
            a = df.loc[df["condition"] == conditions[i], metric].dropna().values
            b = df.loc[df["condition"] == conditions[j], metric].dropna().values
            test = _pair_test(a, b)
            if metric in twin_of and not test["reason"]:
                why = SAME_VALUES_REASON.format(twin_of[metric])
                test = {"p_value": np.nan, "cliffs_delta": np.nan, "reason": why}
            rows.append(
                {
                    "metric": metric,
                    "condition_a": conditions[i],
                    "condition_b": conditions[j],
                    "n_a": len(a),
                    "n_b": len(b),
                    **test,
                }
            )

    out = pd.DataFrame(rows)
    if not out.empty:
        out["q_value"] = bh_fdr(out["p_value"].values)
        # stars on the CORRECTED q; none for an untested pair
        out["significance"] = [
            significance_stars(q) if not np.isnan(q) else "" for q in out["q_value"]
        ]
        out["test"] = MANN_WHITNEY_TEST
        out["correction"] = f"{BENJAMINI_HOCHBERG} FDR across all tested rows"
        # existing columns first, in their earlier order; the added ones last
        out = out[_PVALUE_COLUMNS]
    return out


def _pair_test(a: np.ndarray, b: np.ndarray) -> dict:
    """``p_value``, ``cliffs_delta`` and ``reason`` (empty when tested) for one pair."""
    res = mann_whitney(a, b)
    return {"p_value": res["p"], "cliffs_delta": res["cliffs_delta"], "reason": res["reason"]}


from fluorostats.stats_combine import scheirer_ray_hare, stouffer_combine  # noqa: E402


__all__ = [
    "compute_pvalues",
    "SAME_VALUES_REASON",
    "twins",
    "tag_families",
    "flag_pseudo_replication",
    "pseudo_replicated",
    "significance_stars",
    "stat_text",
    "describe",
    "REDUCERS",
    "reducer",
    "gini",
    "coefficient_of_variation",
    "cliffs_delta",
    "bh_fdr",
    "at_alpha",
    "below_alpha",
    "welch_t",
    "MIN_N",
    "mann_whitney",
    "mwu_method",
    "use_mwu_method",
    "method_record",
    "MWU_METHODS",
    "MWU_METHOD_ENV",
    "EXACT_MAX_N",
    "stratified_mann_whitney",
    "bootstrap_fold_change_ci",
    "bootstrap_mean_ci",
    "CI",
    "stouffer_combine",
    "scheirer_ray_hare",
]

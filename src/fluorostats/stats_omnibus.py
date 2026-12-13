"""Whether any of three or more conditions differs: the Kruskal–Wallis omnibus test.

The pairwise Mann–Whitney tests ask which conditions differ, each corrected across
every pair; with many conditions that correction can hide a clear overall difference.
`kruskal_wallis` asks the one question first, on every value at once: its H is
scipy's, tie-corrected, and its p follows the exact Mann–Whitney's policy
(`stats.mwu_method`): a permutation p, exact over every assignment of the values to the
groups when there are at most `EXACT_ARRANGEMENTS`, else from `RESAMPLES` seeded random
assignments, for a small design (up to `stats.EXACT_MAX_N` values) and for any design
with a group under `MIN_CHI2_SIZE` values; the chi-squared approximation only for a
large design of large groups, or the "scipy" method. That approximation is
far off in the tail of a small design: H cannot exceed (N³ - Σnᵢ³) / (N(N + 1)) (27.4 for
seven groups of about four), where χ² runs on, so for an H near its largest it gives a p
hundreds of times too large (H 21.8, df 6: χ² 0.0013, permutation about 7e-6). When no
random arrangement reaches H, the p is only an upper bound (``p_bound``). `omnibus_table`
tests each measure of a per-sample table and corrects the p across the measures
(Benjamini–Hochberg).
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from scipy import stats as _sps

from . import stats

EXACT_ARRANGEMENTS = 10**6
RESAMPLES = 100_000
SEED = 0
EXACT, PERMUTATION, CHI2 = "exact", "permutation", "chi-squared approximation"
TESTS = {
    EXACT: "Kruskal-Wallis H, tie-corrected (exact permutation p)",
    PERMUTATION: (
        f"Kruskal-Wallis H, tie-corrected (permutation p: {RESAMPLES:,} random arrangements, "
        f"seed {SEED})"
    ),
    CHI2: "Kruskal-Wallis H, tie-corrected (chi-squared approximation)",
}
MIN_GROUPS = 3  # two groups are the pairwise test itself
# the smallest group the chi-squared approximation is used for (with more than
# `stats.EXACT_MAX_N` values in all); a design with a smaller group gets a permutation p
MIN_CHI2_SIZE = 5
# Whether a test of the same values as an earlier one (``same_as``: a window the stacks
# fill alike) leaves the BH family and takes that one's q. Off: the family is as it
# was, so published q values stand; the owner decides whether to switch it on.
DROP_SAME_FROM_FAMILY = False


def _arrangements(sizes: Sequence[int]) -> int:
    """How many ways the pooled values split into groups of ``sizes``."""
    return math.factorial(sum(sizes)) // math.prod(math.factorial(s) for s in sizes)


def _rank_spread(ranks: np.ndarray, sizes: Sequence[int]) -> float:
    """Σ Rᵢ² / nᵢ over the groups, the ranks taken in order: H rises with it, the
    values' ranks and the groups' sizes fixed."""
    edges = np.cumsum([0, *sizes])
    return float(sum(ranks[a:b].sum() ** 2 / (b - a) for a, b in zip(edges[:-1], edges[1:])))


def _exact_p(ranks: np.ndarray, sizes: Sequence[int]) -> float:
    """The share of all splits of the ranks into groups of ``sizes`` whose spread is
    at least the observed one. The splits are walked group by group, every state at
    once: each still-unassigned set of positions takes each choice of the next group's
    members from one index table (the sets left all have the same size), and the last
    group's sum is what remains, so the count holds at most `EXACT_ARRANGEMENTS` rows."""
    observed = _rank_spread(ranks, sizes)
    order = sorted(range(len(sizes)), key=lambda g: sizes[g])  # the largest group last
    first = [sizes[g] for g in order[:-1]]
    total_sum = float(ranks.sum())
    left = np.arange(ranks.size)[None, :]  # each state's unassigned positions
    spread = np.zeros(1)
    sums = np.zeros(1)  # the rank sum the assigned groups hold
    for level, size in enumerate(first, start=1):
        m = left.shape[1]
        pick = np.array(list(combinations(range(m), size)), dtype=np.intp)
        group = ranks[left[:, pick]].sum(axis=2)  # (states, choices)
        spread = (spread[:, None] + group**2 / size).ravel()
        sums = (sums[:, None] + group).ravel()
        if level < len(first):  # the last group takes whatever is left
            out = np.ones((len(pick), m), bool)
            out[np.arange(len(pick))[:, None], pick] = False
            keep = np.nonzero(out)[1].reshape(len(pick), m - size)
            left = left[:, keep].reshape(-1, m - size)
    spread = spread + (total_sum - sums) ** 2 / sizes[order[-1]]
    return float(np.count_nonzero(spread >= observed - 1e-9 * observed) / spread.size)


def _permutation_p(ranks: np.ndarray, sizes: Sequence[int]) -> tuple[float, bool]:
    """As `_exact_p`, from `RESAMPLES` seeded random splits ((count + 1) / (resamples + 1)),
    and whether it is only an upper bound: no split reached the observed spread, so the p
    is below 1 / (resamples + 1), not at it."""
    observed = _rank_spread(ranks, sizes)
    rng = np.random.default_rng(SEED)
    shuffled = rng.permuted(np.tile(ranks, (RESAMPLES, 1)), axis=1)
    member = np.zeros((ranks.size, len(sizes)))
    edges = np.cumsum([0, *sizes])
    for g, (a, b) in enumerate(zip(edges[:-1], edges[1:])):
        member[a:b, g] = 1
    spread = ((shuffled @ member) ** 2 / np.asarray(sizes, float)).sum(axis=1)
    hits = np.count_nonzero(spread >= observed - 1e-9 * observed)
    return float((hits + 1) / (RESAMPLES + 1)), hits == 0


def _refusal(kept: list[np.ndarray]) -> str:
    """Why the conditions with a value (``kept``) cannot be tested ('' when they can):
    fewer than `MIN_GROUPS` of them (two are the pairwise test), every value the same,
    or too few repeated samples for the ranks to say anything about a condition."""
    if len(kept) < 2:
        return "fewer than 2 groups"
    if len(kept) < MIN_GROUPS:
        return f"values in fewer than {MIN_GROUPS} conditions"
    if np.ptp(np.concatenate(kept)) == 0:
        return "all values tied"
    if all(g.size == 1 for g in kept):
        return "every condition has one sample"
    if sum(g.size >= 2 for g in kept) < 2:
        return "fewer than 2 conditions have 2 or more samples"
    return ""


def kruskal_wallis(samples: Sequence[ArrayLike], method: str | None = None) -> dict:
    """The Kruskal–Wallis test of ``samples`` (one array per condition; NaN left out).

    Returns ``{"H", "df", "p", "p_bound", "p_method", "n", "n_groups", "reason"}``; H
    and p are NaN, with the reason (`_refusal`), when fewer than `MIN_GROUPS` conditions
    have a value, every value is the same, every condition has one sample or fewer than
    two have more. ``p_bound`` is True when p is only an upper bound (no random
    arrangement reached H: the p is below 1 / (`RESAMPLES` + 1)).
    """
    groups = [g[~np.isnan(g)] for g in (np.asarray(s, float).ravel() for s in samples)]
    kept = [g for g in groups if g.size]
    n = int(sum(g.size for g in kept))
    out = {"n": n, "n_groups": len(kept), "df": max(len(kept) - 1, 0), "p_bound": False}
    reason = _refusal(kept)
    if reason:
        return {**out, "H": np.nan, "p": np.nan, "p_method": "", "reason": reason}
    pooled = np.concatenate(kept)
    h = float(_sps.kruskal(*kept).statistic)
    sizes = [g.size for g in kept]
    ranks = _sps.rankdata(pooled)
    # chi-squared only for the "scipy" method or a large design of large groups: with a
    # group under `MIN_CHI2_SIZE` its tail is far off however many values the rest hold
    large = n > stats.EXACT_MAX_N and min(sizes) >= MIN_CHI2_SIZE
    if stats.mwu_method(method) != "exact" or large:
        p, how = float(_sps.chi2.sf(h, len(kept) - 1)), CHI2
    elif _arrangements(sizes) <= EXACT_ARRANGEMENTS:
        p, how = _exact_p(ranks, sizes), EXACT
    else:
        (p, bound), how = _permutation_p(ranks, sizes), PERMUTATION
        out["p_bound"] = bound
    return {**out, "H": h, "p": p, "p_method": how, "reason": ""}


def _refused(result: dict, reason: str) -> dict:
    """``result`` as not tested, for ``reason``."""
    return {**result, "H": np.nan, "p": np.nan, "p_bound": False, "p_method": "", "reason": reason}


def omnibus_table(
    df: pd.DataFrame,
    metrics: Sequence[str],
    group: str,
    method: str | None = None,
    refused: Mapping[str, str] | None = None,
    secondary: Sequence[str] = (),
    secondary_noun: str = "",
) -> pd.DataFrame:
    """`_family_table` of ``metrics`` and, when the run has secondary measures
    (``secondary``: those of them in ``df`` and not in ``metrics``), theirs after it, each
    family corrected only among its own measures, and each row naming its ``family``
    ("main" or "secondary"): the main family's q are those without them. Their
    correction names them ``secondary_noun``: `SECONDARY_NOUN` (the analysis's own) by
    default, `SWITCHED_ON_NOUN` for those a run option added. Without secondary
    measures, the main table alone, with no ``family`` column."""
    extra = [m for m in dict.fromkeys(secondary) if m in df.columns and m not in metrics]
    main = _family_table(df, metrics, group, method, refused)
    if not extra or main.empty:
        return main
    more = _family_table(df, extra, group, method, refused, secondary_noun or SECONDARY_NOUN)
    # a switched-on measure with the very values of a main one names it too (its q stays
    # its own family's): "objects counted" is "separate pieces" (r13 corr, r12 L5)
    labelled = df[df[group].notna()]

    def values(m: str) -> tuple:
        return tuple(map(repr, pd.to_numeric(labelled[m], errors="coerce").tolist()))

    mains: dict[tuple, str] = {}
    for m in main["metric"]:
        mains.setdefault(values(m), m)
    more["same_as"] = [s or mains.get(values(m), "") for m, s in zip(more["metric"], more["same_as"])]  # fmt: skip
    return pd.concat(
        [main.assign(family="main"), more.assign(family="secondary")], ignore_index=True
    )


# How the correction of a secondary family names its measures: an analysis's own secondary
# measures, tested in every run (never "switched-on": the user switched nothing on), and
# those a run option added (r14 walk-1 N-1).
SECONDARY_NOUN = "secondary measure"
SWITCHED_ON_NOUN = "switched-on measure"


def _family_table(
    df: pd.DataFrame,
    metrics: Sequence[str],
    group: str,
    method: str | None,
    refused: Mapping[str, str] | None,
    noun: str = "measure",
) -> pd.DataFrame:
    """Per measure of ``df`` (one row per sample, its condition in ``group``), the
    Kruskal–Wallis test across the conditions, its p corrected across the measures
    (Benjamini–Hochberg ``q``); a measure in ``refused`` is listed not tested, for the
    reason given (e.g. censored values, whose order is not known); a measure with the
    same values as an earlier one names it in ``same_as`` (with
    `DROP_SAME_FROM_FAMILY`, it takes that one's q and is not counted in the
    correction). Empty with fewer than `MIN_GROUPS` conditions. The table is flagged when the run counted a file's
    time points as samples (`stats.flag_pseudo_replication`)."""
    labelled = df[df[group].notna()]
    conditions = list(dict.fromkeys(labelled[group]))
    if len(conditions) < MIN_GROUPS:
        return pd.DataFrame()
    rows: list[dict] = []
    first: dict[tuple, str] = {}
    for m in metrics:
        values = pd.to_numeric(labelled[m], errors="coerce")
        # a measure holding the same values as an earlier one (a window the stacks fill
        # alike) is the same test, named in ``same_as``
        key = tuple(map(repr, values.tolist()))
        same_as = first.setdefault(key, m)
        r = kruskal_wallis([values[labelled[group] == c] for c in conditions], method)
        if refused and m in refused:  # the test's own reason first, then the refusal's
            r = _refused(r, "; ".join(filter(None, [r["reason"], refused[m]])))
        rows.append(
            {
                "metric": m,
                "n": r["n"],
                "n_groups": r["n_groups"],
                "H": r["H"],
                "df": r["df"],
                "p": r["p"],
                "p_is_upper_bound": r["p_bound"],
                "test": TESTS.get(r["p_method"], ""),
                "reason": r["reason"],
                "same_as": "" if same_as == m else same_as,
            }
        )
    table = pd.DataFrame(rows)
    copies = (table["same_as"] != "") & DROP_SAME_FROM_FAMILY
    tested = table["p"].notna() & ~copies
    table["q"] = np.nan
    table.loc[tested, "q"] = stats.bh_fdr(table.loc[tested, "p"].to_numpy())
    q_of = dict(zip(table["metric"], table["q"]))
    if copies.any():  # an empty .loc assignment of a mapped Series fails on pandas >= 3.1
        table.loc[copies, "q"] = table.loc[copies, "same_as"].map(q_of).astype(float)
    k = int(tested.sum())
    # every correction names its method first: "Benjamini–Hochberg …" or "none (…)"
    table["correction"] = (
        f"{stats.BENJAMINI_HOCHBERG} FDR across {k} {noun}{'' if k == 1 else 's'}"
        if k
        else "none (no test had a p-value)"
    )
    # a p that is only an upper bound gives a q that is only one too (BH rises with p)
    cols = ["metric", "n", "n_groups", "H", "df", "p", "q", "p_is_upper_bound", "test"]
    return stats.flag_pseudo_replication(table[[*cols, "correction", "reason", "same_as"]])


def write_omnibus_csv(
    path: Path,
    rows: Sequence[Mapping],
    metrics: Sequence[str],
    refused: Mapping[str, str] | None = None,
    secondary: Sequence[str] = (),
    secondary_noun: str = "",
) -> bool:
    """Write `omnibus_table` of a manifest run's per-sample ``rows`` (each with its
    ``group``; primary samples only, as the pairwise contrasts) to ``path``, with the
    run's secondary measures (``secondary``, named ``secondary_noun``) in their own
    family; whether it was written: nothing is with fewer than `MIN_GROUPS` conditions."""
    rows_df = pd.DataFrame(list(rows))
    table = omnibus_table(
        rows_df,
        metrics,
        "group",
        refused=refused,
        secondary=secondary,
        secondary_noun=secondary_noun,
    )
    if table.empty:
        return False
    table.to_csv(path, index=False)
    return True


__all__ = [
    "EXACT_ARRANGEMENTS",
    "MIN_GROUPS",
    "RESAMPLES",
    "SEED",
    "kruskal_wallis",
    "omnibus_table",
    "write_omnibus_csv",
]

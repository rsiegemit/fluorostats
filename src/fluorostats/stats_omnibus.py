"""Whether any of three or more conditions differs: the Kruskal-Wallis omnibus test.

The pairwise Mann-Whitney tests ask which conditions differ, each corrected across
every pair; with many conditions that correction can hide a clear overall difference.
`kruskal_wallis` asks the one question first, on every value at once: its H is
scipy's, tie-corrected, and its p follows the exact Mann-Whitney's policy
(`stats.mwu_method`): for a small design (up to `stats.EXACT_MAX_N` values) a
permutation p, exact over every assignment of the values to the groups when there are
at most `EXACT_ARRANGEMENTS`, else from `RESAMPLES` seeded random assignments; for a
larger one, or the "scipy" method, the chi-squared approximation. That approximation is
far off in the tail of a small design: H cannot exceed (N³ - Σnᵢ³) / (N(N + 1)) (27.4 for
seven groups of about four), where χ² runs on, so for an H near its largest it gives a p
hundreds of times too large (H 21.8, df 6: χ² 0.0013, permutation about 7e-6). When no
random arrangement reaches H, the p is only an upper bound (``p_bound``). `omnibus_table`
tests each measure of a per-sample table and corrects the p across the measures
(Benjamini-Hochberg).
"""

from __future__ import annotations

import math
from collections.abc import Iterator, Mapping, Sequence
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from scipy import stats as _sps

from . import stats

EXACT_ARRANGEMENTS = 20_000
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


def _arrangements(sizes: Sequence[int]) -> int:
    """How many ways the pooled values split into groups of ``sizes``."""
    return math.factorial(sum(sizes)) // math.prod(math.factorial(s) for s in sizes)


def _splits(items: tuple[int, ...], sizes: Sequence[int]) -> Iterator[list[tuple[int, ...]]]:
    """Every split of ``items`` into groups of ``sizes``, in turn."""
    if not sizes:
        yield []
        return
    for first in combinations(items, sizes[0]):
        rest = tuple(i for i in items if i not in first)
        for others in _splits(rest, sizes[1:]):
            yield [first, *others]


def _rank_spread(ranks: np.ndarray, sizes: Sequence[int]) -> float:
    """Σ Rᵢ² / nᵢ over the groups, the ranks taken in order: H rises with it, the
    values' ranks and the groups' sizes fixed."""
    edges = np.cumsum([0, *sizes])
    return float(sum(ranks[a:b].sum() ** 2 / (b - a) for a, b in zip(edges[:-1], edges[1:])))


def _exact_p(ranks: np.ndarray, sizes: Sequence[int]) -> float:
    """The share of all splits of the ranks into groups of ``sizes`` whose spread is
    at least the observed one."""
    observed = _rank_spread(ranks, sizes)
    tol = 1e-9 * observed
    hits = total = 0
    for split in _splits(tuple(range(ranks.size)), sizes):
        spread = sum(ranks[list(g)].sum() ** 2 / len(g) for g in split)
        hits += int(spread >= observed - tol)
        total += 1
    return hits / total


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
    """The Kruskal-Wallis test of ``samples`` (one array per condition; NaN left out).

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
    if stats.mwu_method(method) != "exact" or n > stats.EXACT_MAX_N:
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
) -> pd.DataFrame:
    """Per measure of ``df`` (one row per sample, its condition in ``group``), the
    Kruskal-Wallis test across the conditions, its p corrected across the measures
    (Benjamini-Hochberg ``q``); a measure in ``refused`` is listed not tested, for the
    reason given (e.g. censored values, whose order is not known). Empty with fewer
    than `MIN_GROUPS` conditions. The table is flagged when the run counted a file's
    time points as samples (`stats.flag_pseudo_replication`)."""
    labelled = df[df[group].notna()]
    conditions = list(dict.fromkeys(labelled[group]))
    if len(conditions) < MIN_GROUPS:
        return pd.DataFrame()
    rows = []
    for m in metrics:
        values = pd.to_numeric(labelled[m], errors="coerce")
        r = kruskal_wallis([values[labelled[group] == c] for c in conditions], method)
        if refused and m in refused:
            r = _refused(r, refused[m])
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
            }
        )
    table = pd.DataFrame(rows)
    tested = table["p"].notna()
    table["q"] = np.nan
    table.loc[tested, "q"] = stats.bh_fdr(table.loc[tested, "p"].to_numpy())
    k = int(tested.sum())
    # every correction names its method first: "Benjamini-Hochberg …" or "none (…)"
    table["correction"] = (
        f"Benjamini-Hochberg FDR across {k} measure{'' if k == 1 else 's'}"
        if k
        else "none (no test had a p-value)"
    )
    # a p that is only an upper bound gives a q that is only one too (BH rises with p)
    cols = ["metric", "n", "n_groups", "H", "df", "p", "q", "p_is_upper_bound", "test"]
    return stats.flag_pseudo_replication(table[[*cols, "correction", "reason"]])


def write_omnibus_csv(
    path: Path,
    rows: Sequence[Mapping],
    metrics: Sequence[str],
    refused: Mapping[str, str] | None = None,
) -> bool:
    """Write `omnibus_table` of a manifest run's per-sample ``rows`` (each with its
    ``group``; primary samples only, as the pairwise contrasts) to ``path``; whether it
    was written: nothing is with fewer than `MIN_GROUPS` conditions."""
    table = omnibus_table(pd.DataFrame(list(rows)), metrics, "group", refused=refused)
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

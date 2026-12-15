"""Trend across ordered conditions (a time course, a dose series): does a measure
rise or fall with the conditions' order?

Two rank tests, each on samples given in their hypothesised order:

- `spearman_trend`: Spearman's ρ between each value and its condition's position
  (1, 2, 3, …), as the methods paper's time course reported it. ρ on the positions
  equals ρ on any increasing numeric coding of the conditions (hours, doses), since
  ranks do not change.
- `jonckheere_terpstra`: the Jonckheere–Terpstra test of an ordered alternative,
  with the tie-corrected normal approximation (Hollander, Wolfe & Chicken,
  *Nonparametric Statistical Methods*, 3rd ed., §6.2).

Both are two-sided: a rise and a fall are both a trend.
"""

from __future__ import annotations

import itertools
import math
from collections.abc import Sequence

import numpy as np
from numpy.typing import ArrayLike
from scipy import stats as _sps

from . import stats

# The fewest conditions with a value an ordered trend is tested over: two are the pairwise
# test itself, not a trend. The GUI reads it from the catalog (`trend_min_groups`).
MIN_GROUPS = 3


def _clean(samples: Sequence[ArrayLike]) -> list[np.ndarray]:
    """Each sample as a float array without NaN."""
    out = []
    for s in samples:
        a = np.asarray(s, float).ravel()
        out.append(a[~np.isnan(a)])
    return out


def _refusal(groups: list[np.ndarray], min_groups: int = MIN_GROUPS) -> str:
    """Why the samples cannot show a trend ('' when they can): fewer than ``min_groups``
    conditions with a value, or every value the same."""
    if sum(g.size > 0 for g in groups) < min_groups:
        return f"fewer than {min_groups} conditions have a value"
    if np.ptp(np.concatenate(groups)) == 0:
        return "every value is the same"
    return ""


SPEARMAN_EXACT, SPEARMAN_T = "exact", "t approximation"
# The exact Spearman p (`_exact_spearman_p`) counts S's distribution in arrays whose
# cells, times the groups, it adds once each ("work"): about 10⁹ a second. An
# interactive preview counts at most `SPEARMAN_MAX_WORK` (about a second); a batch run
# (trend.csv) `SPEARMAN_BATCH_MAX_WORK` (half a minute at most). A design past its
# budget has a seeded permutation p, as one past `stats.EXACT_MAX_N` values has the t
# approximation. The walk's arrangements of group counts (Π (nᵢ + 1)) and its largest
# step's memory are capped whatever the budget.
SPEARMAN_MAX_WORK = 10**9
SPEARMAN_BATCH_MAX_WORK = 2 * 10**10
SPEARMAN_MAX_ARRANGEMENTS = 10**6
SPEARMAN_MAX_CELLS = 32 * 10**6  # 256 MB of 8-byte counts in one step


def _spearman_scores(groups: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray, int]:
    """The values' and the groups' rank scores, each shifted to start at 0 and divided by
    its common factor, and the observed S = Σ (a value's score x its group's score).
    Doubled midranks are whole numbers, so S is counted exactly; with the group sizes
    fixed, S rises with Spearman's ρ (the shifts and factors only add and scale)."""
    sizes = [g.size for g in groups]
    value = np.rint(2 * _sps.rankdata(np.concatenate(groups))).astype(np.int64)
    position = np.concatenate([np.full(s, i) for i, s in enumerate(sizes)])
    group = np.rint(2 * _sps.rankdata(position)).astype(np.int64)[np.cumsum(sizes) - 1]
    value -= value.min()
    group -= group[0]
    value //= math.gcd(*value.tolist()) or 1
    group //= math.gcd(*group.tolist()) or 1
    return value, group, int(group[position] @ value)


def _exact_spearman_p(groups: list[np.ndarray], max_work: float | None = None) -> float | None:
    """The exact permutation p of Spearman's ρ between the values of ``groups`` and
    their group's position, ties included: over every assignment of the pooled values
    to groups of these sizes, each equally likely. S (`_spearman_scores`) is counted
    one value at a time: after i values, one row per way of splitting i among the
    groups, holding how many assignments reach each S. Two-sided: twice the smaller
    one-sided p, capped at 1, as the exact Jonckheere–Terpstra. Counts are integers
    while every assignment fits in 62 bits, else floats (relative error ~1e-15). None
    when the count would take more than ``max_work`` (see `SPEARMAN_MAX_WORK`)."""
    sizes = [g.size for g in groups]
    if math.prod(s + 1 for s in sizes) > SPEARMAN_MAX_ARRANGEMENTS:
        return None
    value, group, observed = _spearman_scores(groups)
    width = int(np.sort(np.repeat(group, sizes)) @ np.sort(value)) + 1  # the largest S + 1
    layers: list[list[tuple[int, ...]]] = [[] for _ in range(value.size + 1)]
    for split in itertools.product(*(range(s + 1) for s in sizes)):
        layers[sum(split)].append(split)
    peak = max(len(layer) for layer in layers) * width
    if peak > SPEARMAN_MAX_CELLS or (
        max_work is not None and peak * value.size * len(sizes) > max_work
    ):
        return None
    row = {split: j for layer in layers for j, split in enumerate(layer)}
    log_total = math.lgamma(value.size + 1) - sum(math.lgamma(s + 1) for s in sizes)
    dtype = np.int64 if log_total < 62 * math.log(2) else np.float64
    counts = np.ones((1, 1), dtype)
    for i, v in enumerate(value.tolist(), start=1):
        nxt = np.zeros((len(layers[i]), min(counts.shape[1] + v * int(group[-1]), width)), dtype)
        for g, score in enumerate(group.tolist()):
            into = [j for j, split in enumerate(layers[i]) if split[g]]
            came = [
                row[split[:g] + (split[g] - 1,) + split[g + 1 :]]
                for split in (layers[i][j] for j in into)
            ]
            # a partial S never passes the largest S (every score is ≥ 0): cut the zeros
            reach = min(counts.shape[1], nxt.shape[1] - v * score)
            nxt[into, v * score : v * score + reach] += counts[came, :reach]
        counts = nxt
    dist = counts[0]
    total = dist.sum()
    greater, less = dist[observed:].sum() / total, dist[: observed + 1].sum() / total
    return float(min(1.0, 2 * min(greater, less)))


SPEARMAN_PERMUTATION = "permutation"
# A small design past its exact budget has a permutation p from this many seeded random
# assignments (the Kruskal–Wallis omnibus test's).
RESAMPLES = 100_000
SEED = 0


def _permutation_spearman_p(groups: list[np.ndarray]) -> tuple[float, bool]:
    """The two-sided permutation p of Spearman's ρ of ``groups`` against their position,
    from `RESAMPLES` seeded random assignments of the values to the groups: twice the
    smaller one-sided (count + 1) / (resamples + 1), capped at 1. S = Σ (a value's rank x
    its group's position rank) rises with ρ, as in `_exact_spearman_p`. Also whether the
    p is only an upper bound: no assignment was as extreme on that side."""
    sizes = [g.size for g in groups]
    value_rank = _sps.rankdata(np.concatenate(groups))
    position_rank = _sps.rankdata(np.concatenate([np.full(s, i) for i, s in enumerate(sizes)]))
    observed = float(value_rank @ position_rank)
    tol = 1e-9 * observed
    # the draw sees the ranks sorted, so the p is the same for any order of the values
    rng = np.random.default_rng(SEED)
    s = rng.permuted(np.tile(np.sort(value_rank), (RESAMPLES, 1)), axis=1) @ position_rank
    hits = min(np.count_nonzero(s >= observed - tol), np.count_nonzero(s <= observed + tol))
    return min(1.0, 2 * (hits + 1) / (RESAMPLES + 1)), hits == 0


def smallest_p(sizes: Sequence[int]) -> float:
    """The smallest two-sided p a rank test of groups of ``sizes`` can reach: 2 over the
    number of ways to label the pooled values with the groups, N! / Π nᵢ! (0 when that
    number is too large for a float)."""
    log_labellings = math.lgamma(sum(sizes) + 1) - sum(math.lgamma(n + 1) for n in sizes)
    return min(1.0, 2 * math.exp(-log_labellings))


def _spearman_p(
    kept: list[np.ndarray], t_p: float, method: str | None, max_work: float
) -> tuple[float, str, bool]:
    """``(p, p_method, p_bound)`` of Spearman's ρ under the exact Mann–Whitney's policy:
    exact within ``max_work``, else a seeded permutation, for a small design; the t
    approximation (``t_p``) for a larger one; none below `smallest_p`. The "scipy"
    method: scipy's p as it is."""
    if stats.mwu_method(method) != "exact":
        return t_p, SPEARMAN_T, False
    floor = smallest_p([g.size for g in kept])
    if sum(g.size for g in kept) > stats.EXACT_MAX_N:
        return max(t_p, floor), SPEARMAN_T, False
    exact = _exact_spearman_p(kept, max_work)
    if exact is not None:
        return max(exact, floor), SPEARMAN_EXACT, False
    p, bound = _permutation_spearman_p(kept)
    return max(p, floor), SPEARMAN_PERMUTATION, bound


def spearman_trend(
    samples: Sequence[ArrayLike],
    method: str | None = None,
    max_work: float = SPEARMAN_MAX_WORK,
    min_groups: int = MIN_GROUPS,
) -> dict:
    """Spearman's ρ of the values against their condition's position (``samples[0]``
    is position 1), with its two-sided p (`_spearman_p`). For a small design, under the
    exact Mann–Whitney's policy (``method``, as `stats.mwu_method`: "exact", the
    default, up to `stats.EXACT_MAX_N` values): exact (`_exact_spearman_p`, ties
    included) while its count stays within ``max_work`` (`SPEARMAN_MAX_WORK`, an
    interactive preview's; a batch run passes `SPEARMAN_BATCH_MAX_WORK`), else from
    `RESAMPLES` seeded random assignments. A larger design has `scipy.stats.spearmanr`'s t
    approximation. No p is below the smallest the design can reach (`smallest_p`),
    which the t approximation of a few values would claim; the "scipy" method keeps
    scipy's p as it is. ``p_method`` says which; ``p_bound`` is True when the p is
    only an upper bound (no random assignment was as extreme).

    Returns ``{"rho", "p", "p_method", "p_bound", "n", "n_groups", "reason"}``; ρ and
    p are NaN, with the reason, when fewer than ``min_groups`` conditions have a value
    (`MIN_GROUPS`: two are the pairwise test, not a trend) or every value is equal.
    """
    groups = _clean(samples)
    n = int(sum(g.size for g in groups))
    n_groups = int(sum(g.size > 0 for g in groups))
    reason = _refusal(groups, min_groups)
    if reason:
        return {"rho": np.nan, "p": np.nan, "n": n, "n_groups": n_groups, "reason": reason}
    position = np.concatenate([np.full(g.size, i + 1.0) for i, g in enumerate(groups)])
    res = _sps.spearmanr(position, np.concatenate(groups))
    p, p_method, bound = _spearman_p(
        [g for g in groups if g.size], float(res.pvalue), method, max_work
    )
    return {
        "rho": float(res.statistic),
        "p": p,
        "p_method": p_method,
        "p_bound": bound,
        "n": n,
        "n_groups": n_groups,
        "reason": "",
    }


def _tie_sums(sizes: np.ndarray) -> tuple[float, float, float]:
    """Σ t(t-1)(2t+5), Σ t(t-1)(t-2) and Σ t(t-1) over ``sizes``."""
    t = sizes.astype(float)
    return (
        float((t * (t - 1) * (2 * t + 5)).sum()),
        float((t * (t - 1) * (t - 2)).sum()),
        float((t * (t - 1)).sum()),
    )


# Exact JT p (`_exact_jt_p`) while the arrangements of the group counts it walks,
# the product of (nᵢ + 1), stay below this: small designs, as for the exact
# Mann–Whitney (`stats.EXACT_MAX_N` values at most).
EXACT_MAX_STATES = 20_000
JT_EXACT, JT_NORMAL = "exact", "normal approximation"


def _compositions(t: int, room: tuple[int, ...]):
    """Every way of putting ``t`` items into groups with ``room`` places left."""
    if not room:
        if t == 0:
            yield ()
        return
    for c in range(min(t, room[0]) + 1):
        for rest in _compositions(t - c, room[1:]):
            yield (c, *rest)


def _exact_jt_p(groups: list[np.ndarray], j: float) -> float:
    """The exact permutation p of the Jonckheere–Terpstra ``J`` of ``groups``, ties
    included: over every assignment of the pooled values to groups of these sizes,
    each equally likely. Values are placed one tie level at a time, lowest first;
    a group's new values outrank every earlier value of the groups before it (and tie
    with this level's values of those groups, one half each). Two-sided: twice the
    smaller one-sided p, capped at 1, as the exact Mann–Whitney."""
    sizes = tuple(g.size for g in groups)
    k = len(sizes)
    levels, ties = np.unique(np.concatenate(groups), return_counts=True)
    # state: (values placed per group, doubled J so far) -> number of assignments
    dist: dict[tuple[tuple[int, ...], int], int] = {((0,) * k, 0): 1}
    for t in ties:
        nxt: dict[tuple[tuple[int, ...], int], int] = {}
        for (placed, jj), ways in dist.items():
            room = tuple(s - p for s, p in zip(sizes, placed))
            for c in _compositions(int(t), room):
                gain = sum(
                    c[b] * (2 * placed[a] + c[a]) for b in range(k) for a in range(b) if c[b]
                )
                mult = math.factorial(int(t))
                for x in c:
                    mult //= math.factorial(x)
                key = (tuple(p + x for p, x in zip(placed, c)), jj + gain)
                nxt[key] = nxt.get(key, 0) + ways * mult
        dist = nxt
    total = sum(dist.values())
    observed = round(2 * j)
    greater = sum(w for (_, jj), w in dist.items() if jj >= observed) / total
    less = sum(w for (_, jj), w in dist.items() if jj <= observed) / total
    return min(1.0, 2 * min(greater, less))


def jonckheere_terpstra(
    samples: Sequence[ArrayLike], method: str | None = None, min_groups: int = MIN_GROUPS
) -> dict:
    """The Jonckheere–Terpstra statistic of ``samples`` in their hypothesised order.

    ``J`` counts, over every pair of conditions i < j, the pairs of values with the
    later condition's larger (a tie counts one half). Under no trend its mean is
    (N² - Σnᵢ²)/4; its variance is the tie-corrected one, and ``z`` = (J - mean)/sd.
    The two-sided p is exact (`_exact_jt_p`, ties included) for a small design, under
    the exact Mann–Whitney's policy (``method``, as `stats.mwu_method`: "exact", the
    default, up to `stats.EXACT_MAX_N` values and `EXACT_MAX_STATES`), else the normal
    one from ``z``; ``p_method`` says which.

    Returns ``{"J", "mean", "var", "z", "p", "p_method", "n", "n_groups", "reason"}``;
    z and p are NaN, with the reason, when fewer than ``min_groups`` conditions have a
    value (`MIN_GROUPS`) or every value is equal.
    """
    groups = _clean(samples)
    n = int(sum(g.size for g in groups))
    n_groups = int(sum(g.size > 0 for g in groups))
    j = 0.0
    for i, lower in enumerate(groups):
        for higher in groups[i + 1 :]:
            diff = higher[None, :] - lower[:, None]
            j += float((diff > 0).sum() + 0.5 * (diff == 0).sum())
    sizes = np.array([g.size for g in groups])
    mean = (n**2 - float((sizes**2).sum())) / 4
    out = {"J": j, "mean": mean, "n": n, "n_groups": n_groups}
    reason = _refusal(groups, min_groups)
    if reason:
        return {**out, "var": np.nan, "z": np.nan, "p": np.nan, "reason": reason}
    _, ties = np.unique(np.concatenate(groups), return_counts=True)
    g5, g3, g2 = _tie_sums(sizes)
    t5, t3, t2 = _tie_sums(ties)
    # with N = 2 no group or tie holds three values, so the middle term is 0
    middle = g3 * t3 / (36 * n * (n - 1) * (n - 2)) if n > 2 else 0.0
    var = (n * (n - 1) * (2 * n + 5) - g5 - t5) / 72 + middle + g2 * t2 / (8 * n * (n - 1))
    z = (j - mean) / np.sqrt(var)
    kept = [g for g in groups if g.size]
    exact = (
        stats.mwu_method(method) == "exact"
        and n <= stats.EXACT_MAX_N
        and math.prod(g.size + 1 for g in kept) <= EXACT_MAX_STATES
    )
    p = _exact_jt_p(kept, j) if exact else float(2 * _sps.norm.sf(abs(z)))
    return {
        **out,
        "var": float(var),
        "z": float(z),
        "p": p,
        "p_method": JT_EXACT if exact else JT_NORMAL,
        "reason": "",
    }


__all__ = [
    "EXACT_MAX_STATES",
    "JT_EXACT",
    "JT_NORMAL",
    "MIN_GROUPS",
    "SPEARMAN_EXACT",
    "RESAMPLES",
    "SEED",
    "SPEARMAN_BATCH_MAX_WORK",
    "SPEARMAN_MAX_WORK",
    "SPEARMAN_PERMUTATION",
    "SPEARMAN_T",
    "jonckheere_terpstra",
    "smallest_p",
    "spearman_trend",
]

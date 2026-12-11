"""Trend across ordered conditions (a time course, a dose series): does a measure
rise or fall with the conditions' order?

Two rank tests, each on samples given in their hypothesised order:

- `spearman_trend`: Spearman's ρ between each value and its condition's position
  (1, 2, 3, …), as the methods paper's time course reported it. ρ on the positions
  equals ρ on any increasing numeric coding of the conditions (hours, doses), since
  ranks do not change.
- `jonckheere_terpstra`: the Jonckheere-Terpstra test of an ordered alternative,
  with the tie-corrected normal approximation (Hollander, Wolfe & Chicken,
  *Nonparametric Statistical Methods*, 3rd ed., §6.2).

Both are two-sided: a rise and a fall are both a trend.
"""

from __future__ import annotations

import math
from collections.abc import Sequence

import numpy as np
from numpy.typing import ArrayLike
from scipy import stats as _sps

from . import stats

MIN_GROUPS = 2


def _clean(samples: Sequence[ArrayLike]) -> list[np.ndarray]:
    """Each sample as a float array without NaN."""
    out = []
    for s in samples:
        a = np.asarray(s, float).ravel()
        out.append(a[~np.isnan(a)])
    return out


def _refusal(groups: list[np.ndarray]) -> str:
    """Why the samples cannot show a trend ('' when they can)."""
    if sum(g.size > 0 for g in groups) < MIN_GROUPS:
        return f"fewer than {MIN_GROUPS} conditions have a value"
    if np.ptp(np.concatenate(groups)) == 0:
        return "every value is the same"
    return ""


def _exact_spearman_p(groups: list[np.ndarray]) -> float:
    """The exact permutation p of Spearman's ρ between the values of ``groups`` and
    their group's position, ties included: over every assignment of the pooled values
    to groups of these sizes, each equally likely. With the groups' sizes and the
    values' ranks fixed, ρ rises with S = Σ (a group's position rank x the ranks of
    its values), so S's distribution is walked one value at a time. Two-sided: twice
    the smaller one-sided p, capped at 1, as the exact Jonckheere-Terpstra."""
    sizes = tuple(g.size for g in groups)
    k = len(sizes)
    pooled = np.concatenate(groups)
    # doubled midranks: whole numbers, so S is counted exactly
    value_rank = np.rint(2 * _sps.rankdata(pooled)).astype(int)
    position = np.concatenate([np.full(s, i) for i, s in enumerate(sizes)])
    group_rank = [int(r) for r in np.rint(2 * _sps.rankdata(position))[np.cumsum(sizes) - 1]]
    observed = sum(group_rank[g] * int(r) for g, r in zip(position, value_rank))
    # state: (values placed per group, S so far) -> number of assignments
    dist: dict[tuple[tuple[int, ...], int], int] = {((0,) * k, 0): 1}
    for r in value_rank:
        nxt: dict[tuple[tuple[int, ...], int], int] = {}
        for (placed, s), ways in dist.items():
            for g in range(k):
                if placed[g] < sizes[g]:
                    key = (
                        placed[:g] + (placed[g] + 1,) + placed[g + 1 :],
                        s + group_rank[g] * int(r),
                    )
                    nxt[key] = nxt.get(key, 0) + ways
        dist = nxt
    total = sum(dist.values())
    greater = sum(w for (_, s), w in dist.items() if s >= observed) / total
    less = sum(w for (_, s), w in dist.items() if s <= observed) / total
    return min(1.0, 2 * min(greater, less))


def _permutation_spearman_p(groups: list[np.ndarray], resamples: int, seed: int) -> float:
    """Spearman's ρ p as `_exact_spearman_p`, from ``resamples`` random assignments of
    the pooled values to the groups (seeded: the same p every run), each p counting the
    observed assignment ((count + 1) / (resamples + 1)). Two-sided as the exact p."""
    pooled = np.concatenate(groups)
    position = np.concatenate([np.full(g.size, i + 1.0) for i, g in enumerate(groups)])
    pos_rank = _sps.rankdata(position)
    value_rank = _sps.rankdata(pooled)
    observed = float(pos_rank @ value_rank)
    rng = np.random.default_rng(seed)
    shuffled = rng.permuted(np.tile(value_rank, (resamples, 1)), axis=1)
    s = shuffled @ pos_rank
    tol = 1e-9 * abs(observed)  # the same S, summed in another order
    greater = (np.count_nonzero(s >= observed - tol) + 1) / (resamples + 1)
    less = (np.count_nonzero(s <= observed + tol) + 1) / (resamples + 1)
    return min(1.0, 2 * min(greater, less))


SPEARMAN_EXACT, SPEARMAN_PERMUTATION, SPEARMAN_T = "exact", "permutation", "t approximation"
# The exact Spearman p walks about (product of (nᵢ + 1)) x N states: past this many it
# takes seconds, and a seeded random sample of SPEARMAN_RESAMPLES assignments is used.
SPEARMAN_EXACT_COST = 50_000
SPEARMAN_RESAMPLES = 100_000
SPEARMAN_SEED = 0


def spearman_trend(samples: Sequence[ArrayLike], method: str | None = None) -> dict:
    """Spearman's ρ of the values against their condition's position (``samples[0]``
    is position 1), with its two-sided p by permutation for a small design, under the
    exact Mann-Whitney's policy (``method``, as `stats.mwu_method`: "exact", the
    default, up to `stats.EXACT_MAX_N` values): exact (`_exact_spearman_p`, ties
    included) up to `SPEARMAN_EXACT_COST`, else from `SPEARMAN_RESAMPLES` seeded random
    assignments (`_permutation_spearman_p`). A larger design, or the "scipy"
    method, has `scipy.stats.spearmanr`'s t approximation, which for a few values claims
    a p no arrangement can reach. ``p_method`` says which.

    Returns ``{"rho", "p", "p_method", "n", "n_groups", "reason"}``; ρ and p are NaN,
    with the reason, when fewer than two conditions have a value or every value is equal.
    """
    groups = _clean(samples)
    n = int(sum(g.size for g in groups))
    n_groups = int(sum(g.size > 0 for g in groups))
    reason = _refusal(groups)
    if reason:
        return {"rho": np.nan, "p": np.nan, "n": n, "n_groups": n_groups, "reason": reason}
    position = np.concatenate([np.full(g.size, i + 1.0) for i, g in enumerate(groups)])
    res = _sps.spearmanr(position, np.concatenate(groups))
    kept = [g for g in groups if g.size]
    if stats.mwu_method(method) != "exact" or n > stats.EXACT_MAX_N:
        p, p_method = float(res.pvalue), SPEARMAN_T
    elif math.prod(g.size + 1 for g in kept) * n <= SPEARMAN_EXACT_COST:
        p, p_method = _exact_spearman_p(kept), SPEARMAN_EXACT
    else:
        p = float(_permutation_spearman_p(kept, SPEARMAN_RESAMPLES, SPEARMAN_SEED))
        p_method = SPEARMAN_PERMUTATION
    return {
        "rho": float(res.statistic),
        "p": p,
        "p_method": p_method,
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
# Mann-Whitney (`stats.EXACT_MAX_N` values at most).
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
    """The exact permutation p of the Jonckheere-Terpstra ``J`` of ``groups``, ties
    included: over every assignment of the pooled values to groups of these sizes,
    each equally likely. Values are placed one tie level at a time, lowest first;
    a group's new values outrank every earlier value of the groups before it (and tie
    with this level's values of those groups, one half each). Two-sided: twice the
    smaller one-sided p, capped at 1, as the exact Mann-Whitney."""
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


def jonckheere_terpstra(samples: Sequence[ArrayLike], method: str | None = None) -> dict:
    """The Jonckheere-Terpstra statistic of ``samples`` in their hypothesised order.

    ``J`` counts, over every pair of conditions i < j, the pairs of values with the
    later condition's larger (a tie counts one half). Under no trend its mean is
    (N² - Σnᵢ²)/4; its variance is the tie-corrected one, and ``z`` = (J - mean)/sd.
    The two-sided p is exact (`_exact_jt_p`, ties included) for a small design, under
    the exact Mann-Whitney's policy (``method``, as `stats.mwu_method`: "exact", the
    default, up to `stats.EXACT_MAX_N` values and `EXACT_MAX_STATES`), else the normal
    one from ``z``; ``p_method`` says which.

    Returns ``{"J", "mean", "var", "z", "p", "p_method", "n", "n_groups", "reason"}``;
    z and p are NaN, with the reason, when fewer than two conditions have a value or
    every value is equal.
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
    reason = _refusal(groups)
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
    "SPEARMAN_EXACT_COST",
    "SPEARMAN_PERMUTATION",
    "SPEARMAN_RESAMPLES",
    "SPEARMAN_SEED",
    "SPEARMAN_T",
    "jonckheere_terpstra",
    "spearman_trend",
]

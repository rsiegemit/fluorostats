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

from collections.abc import Sequence

import numpy as np
from numpy.typing import ArrayLike
from scipy import stats as _sps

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


def spearman_trend(samples: Sequence[ArrayLike]) -> dict:
    """Spearman's ρ of the values against their condition's position (``samples[0]``
    is position 1), with its two-sided p (`scipy.stats.spearmanr`'s t approximation).

    Returns ``{"rho", "p", "n", "n_groups", "reason"}``; ρ and p are NaN, with the
    reason, when fewer than two conditions have a value or every value is equal.
    """
    groups = _clean(samples)
    n = int(sum(g.size for g in groups))
    n_groups = int(sum(g.size > 0 for g in groups))
    reason = _refusal(groups)
    if reason:
        return {"rho": np.nan, "p": np.nan, "n": n, "n_groups": n_groups, "reason": reason}
    position = np.concatenate([np.full(g.size, i + 1.0) for i, g in enumerate(groups)])
    res = _sps.spearmanr(position, np.concatenate(groups))
    return {
        "rho": float(res.statistic),
        "p": float(res.pvalue),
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


def jonckheere_terpstra(samples: Sequence[ArrayLike]) -> dict:
    """The Jonckheere-Terpstra statistic of ``samples`` in their hypothesised order.

    ``J`` counts, over every pair of conditions i < j, the pairs of values with the
    later condition's larger (a tie counts one half). Under no trend its mean is
    (N² - Σnᵢ²)/4; its variance is the tie-corrected one, and ``z`` = (J - mean)/sd
    gives the two-sided normal p.

    Returns ``{"J", "mean", "var", "z", "p", "n", "n_groups", "reason"}``; z and p
    are NaN, with the reason, when fewer than two conditions have a value or every
    value is equal.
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
    return {
        **out,
        "var": float(var),
        "z": float(z),
        "p": float(2 * _sps.norm.sf(abs(z))),
        "reason": "",
    }


__all__ = ["MIN_GROUPS", "jonckheere_terpstra", "spearman_trend"]

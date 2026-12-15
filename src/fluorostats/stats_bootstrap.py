"""Percentile-bootstrap confidence intervals: a fold change between two groups and one
group's mean, each from an explicit seed (EXP-4). Imported from `stats` too."""

from __future__ import annotations

import numpy as np

from . import notes
from .stats_describe import reducer

# The coverage of every confidence interval.
CI = 0.95


# ---------------------------------------------------------------------------
# Bootstrap confidence intervals
# ---------------------------------------------------------------------------


def bootstrap_fold_change_ci(
    x: np.ndarray,
    y: np.ndarray,
    n_boot: int = 5000,
    ci: float = CI,
    agg: str = "median",
    seed: int = 0,
) -> dict:
    """Distribution-free CI for the ``agg(y) / agg(x)`` ratio.

    Bootstraps both groups with replacement, recomputes the ratio, and
    returns the median and central-CI quantiles.

    ``agg`` is a :data:`REDUCERS` name. Returns dict with keys: fold_change_median,
    ci_low, ci_high, n_boot.
    """
    func = reducer(agg, "agg")
    _check_bootstrap(n_boot, ci)
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    x = np.sort(x[~np.isnan(x)])  # sorted: the draw does not depend on the order of the values
    y = np.sort(y[~np.isnan(y)])
    if x.size == 0 or y.size == 0:
        return {
            "fold_change_median": float("nan"),
            "ci_low": float("nan"),
            "ci_high": float("nan"),
            "n_boot": 0,
        }
    rng = np.random.default_rng(seed)
    bx = rng.choice(x, size=(n_boot, x.size), replace=True)
    by = rng.choice(y, size=(n_boot, y.size), replace=True)
    ax = func(bx, axis=1)
    ay = func(by, axis=1)
    eps = np.finfo(float).tiny
    n_zero = int((ax == 0).sum())
    if n_zero:
        notes.warn(
            f"bootstrap_fold_change_ci: agg(x) was 0 in {n_zero} of {n_boot} resamples; "
            "those ratios divide by the smallest float, so the interval is not "
            "meaningful.",
            RuntimeWarning,
            stacklevel=2,
        )
    fc = ay / np.where(ax == 0, eps, ax)
    lo_q = (1 - ci) / 2
    hi_q = 1 - lo_q
    return {
        "fold_change_median": float(np.median(fc)),
        "ci_low": float(np.quantile(fc, lo_q)),
        "ci_high": float(np.quantile(fc, hi_q)),
        "n_boot": int(n_boot),
    }


def bootstrap_mean_ci(
    x: np.ndarray,
    n_boot: int = 10_000,
    ci: float = CI,
    seed: int = 0,
    rng: np.random.Generator | None = None,
) -> dict:
    """Mean with a percentile-bootstrap confidence interval.

    Resamples ``x`` (sorted first, so the order of the values does not matter) with
    replacement ``n_boot`` times (all draws in one block, so the result is fixed by
    the generator) and returns ``{"mean", "ci_low", "ci_high"}``. The generator is ``default_rng(seed)`` unless ``rng`` is given;
    pass one ``rng`` to draw several intervals from a single stream. NaNs are
    dropped first; raises ValueError when no value remains.
    """
    _check_bootstrap(n_boot, ci)
    x = np.asarray(x, float)
    x = np.sort(x[~np.isnan(x)])  # sorted: the draw does not depend on the order of the values
    if x.size == 0:
        raise ValueError("bootstrap_mean_ci needs at least one non-NaN value")
    rng = np.random.default_rng(seed) if rng is None else rng
    idx = rng.integers(0, len(x), (n_boot, len(x)))
    means = x[idx].mean(1)
    lo = (100 - 100 * ci) / 2  # exactly 2.5 for ci=0.95
    return {
        "mean": float(x.mean()),
        "ci_low": float(np.percentile(means, lo)),
        "ci_high": float(np.percentile(means, 100 - lo)),
    }


def _check_bootstrap(n_boot: int, ci: float) -> None:
    """ValueError naming the parameter unless ``n_boot >= 1`` and ``0 < ci < 1``."""
    if n_boot < 1:
        raise ValueError(f"n_boot must be at least 1, got {n_boot!r}")
    if not 0 < ci < 1:
        raise ValueError(f"ci must be in (0, 1), got {ci!r}")


__all__ = ["CI", "bootstrap_fold_change_ci", "bootstrap_mean_ci"]

"""Descriptive and dispersion summaries: n / mean / SD / SEM (`describe`), the location
statistics chosen by name (`REDUCERS`), and the Gini coefficient and coefficient of
variation the homogeneity metrics use. Imported from `stats` too."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from typing import Any

import numpy as np
from numpy.typing import ArrayLike


# ---------------------------------------------------------------------------
# Descriptive summaries
# ---------------------------------------------------------------------------


def describe(values: ArrayLike, axis: int | None = None) -> dict:
    """``{"n", "mean", "sd", "sem"}`` of the non-NaN values; NaN where undefined.

    NaN entries are dropped and ``n`` counts what remains. The mean is NaN for
    n = 0; the sample SD (ddof=1) and SEM are NaN for n < 2, because a single value
    has no measured spread (0.0 would claim a precision nobody measured).

    With ``axis`` the same summary is taken along that axis of an array (e.g. per
    depth over a ``(stacks, depths)`` array with ``axis=0``) and each entry is an
    array; without it, of all values, as scalars.
    """
    if axis is not None:
        return _describe_along(np.asarray(values, dtype=float), axis)
    a = np.asarray(values, dtype=float).ravel()
    a = a[~np.isnan(a)]
    n = int(a.size)
    nan = float("nan")
    sd = float(a.std(ddof=1)) if n > 1 else nan
    return {
        "n": n,
        "mean": float(a.mean()) if n else nan,
        "sd": sd,
        "sem": sd / float(np.sqrt(n)) if n > 1 else nan,
    }


# A condition mean's spread is drawn as its SD, not its SEM, when every condition with a
# value has fewer than this many: an SEM bar that small hides how far the samples scatter.
# The owner's rule (no benchmark: a display choice) for the board's condition-means chart and
# the run's figures alike; the interface reads it from the catalog (`test_limits`).
SD_BELOW_N = 10


def spread_is_sd(ns: Iterable[int]) -> bool:
    """Whether condition means of ``ns`` values each are drawn ± SD rather than ± SEM: when
    every condition with a value has fewer than `SD_BELOW_N` (and one has a value)."""
    valued = [n for n in ns if n > 0]
    return bool(valued) and all(n < SD_BELOW_N for n in valued)


def _describe_along(a: np.ndarray, axis: int) -> dict:
    """`describe` along ``axis``: the same rules per position, as arrays, without warnings."""
    valid = ~np.isnan(a)
    n = valid.sum(axis=axis)
    undefined = np.full(n.shape, np.nan)
    mean = np.divide(np.where(valid, a, 0.0).sum(axis=axis), n, out=undefined.copy(), where=n > 0)
    dev = np.where(valid, a - np.expand_dims(mean, axis), 0.0)
    sd = np.sqrt(np.divide((dev**2).sum(axis=axis), n - 1, out=undefined.copy(), where=n > 1))
    sem = np.divide(sd, np.sqrt(n), out=undefined.copy(), where=n > 1)
    return {"n": n, "mean": mean, "sd": sd, "sem": sem}


# Location statistics selectable by name: `depth`'s per-slice reducer and the
# bootstrap fold-change aggregate. One registry, so both accept the same names.
REDUCERS: dict[str, Callable[..., Any]] = {"mean": np.mean, "median": np.median}


def reducer(name: str, what: str = "reducer") -> Callable[..., Any]:
    """The :data:`REDUCERS` function called ``name``; ValueError naming the parameter
    ``what`` and the valid names otherwise."""
    if not isinstance(name, str) or name not in REDUCERS:
        names = " or ".join(repr(k) for k in REDUCERS)
        raise ValueError(f"{what} must be {names}, got {name!r}")
    return REDUCERS[name]


def gini(values: ArrayLike) -> float:
    """Gini coefficient of a 1D array (0 = perfectly even, -> 1 = concentrated).

    Negative inputs are shifted to be non-negative; an all-zero array is 0.0 and
    an empty one NaN.
    """
    v: np.ndarray = np.asarray(values, dtype=float).ravel()
    if v.size == 0:
        return float("nan")
    v = v - v.min() if v.min() < 0 else v
    if v.sum() == 0:
        return 0.0
    v = np.sort(v)
    n = v.size
    cum = np.cumsum(v)
    return float((n + 1 - 2 * cum.sum() / cum[-1]) / n)


def coefficient_of_variation(values: np.ndarray, ddof: int = 0) -> float:
    """Coefficient of variation ``std(ddof) / mean``.

    Every caller in the package (the homogeneity metrics in `morphometry`,
    `objects`, `ring` and `spatial`) takes the CV over every tile of the image:
    the whole population of tiles, not a sample drawn from one, so they use
    ``ddof=0``. ``ddof`` stays a parameter for a caller whose values are a sample
    (``ddof=1``). NaN when there are ``<= ddof`` values or the mean is 0.
    """
    v = np.asarray(values, dtype=float).ravel()
    if v.size <= ddof or v.mean() == 0:
        return float("nan")
    return float(v.std(ddof=ddof) / v.mean())


__all__ = ["describe", "REDUCERS", "reducer", "gini", "coefficient_of_variation"]

"""Method-comparison / agreement statistics.

For validating one measurement method against another (or against ground
truth): Bland-Altman limits of agreement, Lin's concordance correlation
coefficient, ICC(A,1) absolute agreement, plus a combined report. Kept as its
own module (not folded into ``stats``) since it answers a different question —
*do two methods agree?* rather than *do two groups differ?*
"""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike
from scipy import stats as _sps

from .stats import CI


def _paired(a: ArrayLike, b: ArrayLike) -> tuple[np.ndarray, np.ndarray]:
    a = np.asarray(a, float)
    b = np.asarray(b, float)
    m = ~(np.isnan(a) | np.isnan(b))
    return a[m], b[m]


def bland_altman(a: ArrayLike, b: ArrayLike) -> dict:
    """Bland-Altman agreement between two paired measurement vectors.

    Returns bias (mean difference), SD of differences, 95% limits of
    agreement, and the per-point means/differences for plotting. With fewer than
    two pairs the SD and the limits are NaN.
    """
    a, b = _paired(a, b)
    diff = a - b
    bias = float(diff.mean()) if diff.size else float("nan")
    sd = float(diff.std(ddof=1)) if diff.size > 1 else float("nan")  # n < 2: no spread
    return {
        "n": int(a.size),
        "bias": bias,
        "sd_diff": sd,
        "loa_lower": bias - 1.96 * sd,
        "loa_upper": bias + 1.96 * sd,
        "mean_vals": (a + b) / 2,
        "diff_vals": diff,
    }


def lins_ccc(a: ArrayLike, b: ArrayLike) -> float:
    """Lin's concordance correlation coefficient (agreement with the identity
    line): combines precision (correlation) and accuracy (bias)."""
    a, b = _paired(a, b)
    if a.size < 2:
        return float("nan")
    ma, mb = a.mean(), b.mean()
    va, vb = a.var(), b.var()
    cov = ((a - ma) * (b - mb)).mean()
    denom = va + vb + (ma - mb) ** 2
    return float(2 * cov / denom) if denom > 0 else float("nan")


def _two_way_mean_squares(Y: np.ndarray) -> tuple[float, float, float]:
    """``(MS_rows, MS_cols, MS_err)`` of a two-way ANOVA without replication on an
    (n targets, k raters) table ``Y``."""
    n, k = Y.shape
    grand = Y.mean()
    ms_rows = k * ((Y.mean(axis=1) - grand) ** 2).sum() / (n - 1)
    ms_cols = n * ((Y.mean(axis=0) - grand) ** 2).sum() / (k - 1)
    resid = Y - Y.mean(axis=1, keepdims=True) - Y.mean(axis=0, keepdims=True) + grand
    ms_err = (resid**2).sum() / ((n - 1) * (k - 1))
    return float(ms_rows), float(ms_cols), float(ms_err)


def icc(a: ArrayLike, b: ArrayLike) -> float:
    """ICC(A,1), two-way random, absolute agreement, single measure — treats
    the two methods as two raters of the same targets."""
    a, b = _paired(a, b)
    n = a.size
    if n < 2:
        return float("nan")
    k = 2
    ms_rows, ms_cols, ms_err = _two_way_mean_squares(np.column_stack([a, b]))
    denom = ms_rows + (k - 1) * ms_err + k * (ms_cols - ms_err) / n
    return float((ms_rows - ms_err) / denom) if denom > 0 else float("nan")


def agreement_report(
    a: ArrayLike, b: ArrayLike, name_a: str = "method A", name_b: str = "method B"
) -> dict:
    """Full agreement summary between two paired measurement vectors:
    Bland-Altman bias + limits of agreement, Lin's CCC, ICC, Spearman,
    Pearson, MAPE (using ``b`` as reference), and an exact-match flag."""
    a, b = _paired(a, b)
    ba = bland_altman(a, b)
    spearman = _sps.spearmanr(a, b).statistic if a.size > 1 else float("nan")
    pearson = _sps.pearsonr(a, b).statistic if a.size > 1 else float("nan")
    with np.errstate(divide="ignore", invalid="ignore"):
        mape = float(np.nanmean(np.abs((a - b) / np.where(b == 0, np.nan, b)))) * 100
    return {
        "name_a": name_a,
        "name_b": name_b,
        "n": int(a.size),
        "bias": ba["bias"],
        "loa_lower": ba["loa_lower"],
        "loa_upper": ba["loa_upper"],
        "ccc": lins_ccc(a, b),
        "icc": icc(a, b),
        "spearman": float(spearman),
        "pearson": float(pearson),
        "mape_pct": mape,
        "exact_match": bool(a.size and np.array_equal(a, b)),
    }


# Intervals: central ``ci`` (default 95%) confidence intervals of the agreement
# statistics above, each from its standard reference.
_NAN2 = (float("nan"), float("nan"))


def bland_altman_ci(a: ArrayLike, b: ArrayLike, ci: float = CI) -> dict:
    """Bland-Altman bias and 95% limits of agreement with ``ci`` confidence intervals.

    The bias interval is ``bias ± t·s/√n``; each limit's is ``limit ± t·s·√(3/n)``
    (Bland & Altman 1999, Stat Methods Med Res 8:135, the approximate standard error
    of a limit), with ``t`` the two-sided ``ci`` quantile of Student's t on n - 1
    degrees of freedom. Fewer than two pairs give NaN intervals.
    """
    ba = bland_altman(a, b)
    n, sd = ba["n"], ba["sd_diff"]
    t = float(_sps.t.ppf(0.5 + ci / 2, n - 1)) if n > 1 else float("nan")
    half_bias = t * sd / np.sqrt(n) if n else float("nan")
    half_limit = t * sd * np.sqrt(3 / n) if n else float("nan")
    out = {k: ba[k] for k in ("n", "bias", "sd_diff", "loa_lower", "loa_upper")}
    for name, half in (("bias", half_bias), ("loa_lower", half_limit), ("loa_upper", half_limit)):
        out[f"{name}_ci_low"] = float(ba[name] - half)
        out[f"{name}_ci_high"] = float(ba[name] + half)
    return out


def lins_ccc_ci(a: ArrayLike, b: ArrayLike, ci: float = CI) -> tuple[float, float]:
    """The ``ci`` interval of Lin's CCC: Fisher's z of the CCC with Lin's (1989,
    Biometrics 45:255; corrected 2000) asymptotic standard error, back-transformed.
    NaN when it is undefined: fewer than three pairs, no correlation, or a CCC of ±1."""
    a, b = _paired(a, b)
    n = a.size
    rho = lins_ccc(a, b)
    if n < 3 or not 0 < abs(rho) < 1:
        return _NAN2
    r = float(np.corrcoef(a, b)[0, 1])
    u2 = (a.mean() - b.mean()) ** 2 / np.sqrt(a.var() * b.var())
    var_rho = (
        (1 - r**2) * rho**2 * (1 - rho**2) / r**2
        + 2 * rho**3 * (1 - rho) * u2 / r
        - rho**4 * u2**2 / (2 * r**2)
    ) / (n - 2)
    se_z = np.sqrt(var_rho) / (1 - rho**2)
    z = np.arctanh(rho)
    half = float(_sps.norm.ppf(0.5 + ci / 2)) * se_z
    return float(np.tanh(z - half)), float(np.tanh(z + half))


def icc_interval(Y: np.ndarray, ci: float = CI) -> tuple[float, float]:
    """The ``ci`` interval of ICC(A,1) for an (n targets, k raters) table ``Y``: the
    F-based interval with Satterthwaite's degrees of freedom of McGraw & Wong (1996,
    Psychol Methods 1:30, case 2A). NaN when the ICC is 1 or undefined."""
    n, k = Y.shape
    if n < 2:
        return _NAN2
    msr, msc, mse = _two_way_mean_squares(Y)
    denom = msr + (k - 1) * mse + k * (msc - mse) / n
    rho = (msr - mse) / denom if denom > 0 else float("nan")
    if not rho < 1:  # NaN or a perfect ICC: no spread to form an interval from
        return _NAN2
    alpha = 1 - ci
    ka = k * rho / (n * (1 - rho))
    kb = 1 + k * rho * (n - 1) / (n * (1 - rho))
    v = (ka * msc + kb * mse) ** 2 / (
        (ka * msc) ** 2 / (k - 1) + (kb * mse) ** 2 / ((n - 1) * (k - 1))
    )
    f_low = float(_sps.f.ppf(1 - alpha / 2, n - 1, v))
    f_high = float(_sps.f.ppf(1 - alpha / 2, v, n - 1))
    spread = k * msc + (k * n - k - n) * mse
    low = n * (msr - f_low * mse) / (f_low * spread + n * msr)
    high = n * (f_high * msr - mse) / (spread + n * f_high * msr)
    return float(low), float(high)


def icc_ci(a: ArrayLike, b: ArrayLike, ci: float = CI) -> tuple[float, float]:
    """The ``ci`` interval of `icc` (two methods as two raters), by `icc_interval`."""
    a, b = _paired(a, b)
    return icc_interval(np.column_stack([a, b]), ci)


def agreement_intervals(a: ArrayLike, b: ArrayLike, ci: float = CI) -> dict:
    """Bland-Altman bias and limits (`bland_altman_ci`), Lin's CCC and ICC(A,1), each
    with its ``ci`` confidence interval, as one flat dict of named scalars."""
    ccc_low, ccc_high = lins_ccc_ci(a, b, ci)
    icc_low, icc_high = icc_ci(a, b, ci)
    return {
        **bland_altman_ci(a, b, ci),
        "ccc": lins_ccc(a, b),
        "ccc_ci_low": ccc_low,
        "ccc_ci_high": ccc_high,
        "icc": icc(a, b),
        "icc_ci_low": icc_low,
        "icc_ci_high": icc_high,
    }


__all__ = [
    "agreement_intervals",
    "agreement_report",
    "bland_altman",
    "bland_altman_ci",
    "icc",
    "icc_ci",
    "icc_interval",
    "lins_ccc",
    "lins_ccc_ci",
]

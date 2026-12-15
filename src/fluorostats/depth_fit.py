"""The penetration constant λ of a depth profile: a single-exponential fit with its
quality, the guards that refuse a λ the stack cannot measure (too few slices, past the
stack, inside one z-step) and the reason a run reports for each. Imported from `depth`
too."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class PenetrationFit:
    """Single-exponential fit of an axial intensity profile.

    Models the background-subtracted profile as ``I(z) = I0 · exp(−z/λ)``
    (or ``+ offset`` when a non-penetrating floor is fitted). ``lambda_um``
    is the physical penetration depth — the distance over which the signal
    falls to ``1/e`` — and is the field-standard permeability/clearing
    parameter (cf. Amira Correct-Z-Drop; Bonda et al. 2020).

    Attributes
    ----------
    lambda_um:
        Fitted penetration constant λ, in micrometres.
    I0:
        Fitted surface amplitude (absorbs acquisition gain/laser power, so
        λ itself is gain-independent).
    offset:
        Fitted additive floor ``c`` if the 3-parameter model was used,
        else ``None``.
    r_squared:
        Coefficient of determination of the fit (1 = perfect); NaN for a profile
        with no variance, where it is undefined.
    rmse:
        Root-mean-square residual, in the profile's intensity units.
    n_points:
        Number of depth samples used in the fit.
    fit_ok:
        ``True`` only if the optimiser converged, ``r_squared`` clears the
        acceptance threshold, AND λ lies between the smallest z-step and the
        acquired depth range (a decay length longer than the stack is
        unmeasurable extrapolation; one shorter than the sampling step is not
        resolved: any such λ fits the samples equally well).
        A single-exponential is not guaranteed to describe a real profile —
        always check this before quoting λ. When λ is out of range the fit is
        degenerate: ``lambda_um`` / ``I0`` (and ``offset``, if fitted) are ``nan``.
    censored:
        Why λ is out of range: ``"above"`` when the fitted λ is longer than the
        stack is deep (right-censored: the true λ exceeds ``bound_um``, the
        profile barely falls over the stack; not a missing value), ``"below"``
        when it is shorter than the smallest z-step (``bound_um``),
        ``"too_few_slices"`` when the stack has fewer than `MIN_FIT_SLICES` slices
        (no fit is tried), else ``""`` (and ``""`` for a fit whose R² is below the
        threshold: rejected, not censored).
    bound_um:
        The bound λ is censored at (the acquired depth range or the smallest
        z-step); None when it is not censored (None, not NaN, keeps fits comparable).
    """

    lambda_um: float
    I0: float
    offset: float | None
    r_squared: float
    rmse: float
    n_points: int
    fit_ok: bool
    censored: str = ""
    bound_um: float | None = None


def _exp_decay(z, I0, lam, c=0.0):
    """The decay model; curve_fit fits ``c`` only when its ``p0`` has three values."""
    return I0 * np.exp(-z / lam) + c


def _unfitted(n: int, censored: str = "") -> PenetrationFit:
    """The record of a profile of ``n`` points given no λ: every fitted value NaN."""
    nan = float("nan")
    return PenetrationFit(nan, nan, None, nan, nan, n, fit_ok=False, censored=censored)


def _initial_guess(z: np.ndarray, y: np.ndarray, n: int) -> tuple[float, float]:
    """Starting (I0, λ): I0 ~ near-surface signal; λ ~ depth where the profile
    first falls below I0/e (else the full span)."""
    surface = float(np.mean(y[: min(3, n)]))
    i0_guess = surface if surface > 0 else float(np.nanmax(y))
    if not np.isfinite(i0_guess) or i0_guess <= 0:
        i0_guess = 1.0
    below = np.where(y < i0_guess / np.e)[0]
    span = float(z[-1] - z[0]) or 1.0
    lam_guess = float(z[below[0]] - z[0]) if below.size and z[below[0]] > z[0] else span
    if lam_guess <= 0:  # pragma: no cover — lam_guess always >0 by construction
        lam_guess = span
    return i0_guess, lam_guess


def _fit_exponential(z, y, offset: bool, i0_guess: float, lam_guess: float):
    """Bounded least-squares fit; returns (model, I0, λ, c or None).

    With ``offset`` the tail floor c starts at min(y). The fit runs on ``y / s``
    (``s`` = max |y|) and I0 and c are scaled back: curve_fit's stopping
    tolerances are absolute, so on small values (a 0-1 float image) it stopped
    before λ had moved, and λ must not depend on the intensity scale. Raises
    scipy's RuntimeError/ValueError on non-convergence.
    """
    from scipy.optimize import curve_fit

    s = float(np.max(np.abs(y)))
    s = s if np.isfinite(s) and s > 0 else 1.0  # NaN/inf: curve_fit refuses y itself
    if offset:
        c_guess = float(np.min(y))
        p0 = [max(i0_guess - c_guess, i0_guess * 0.5) / s, lam_guess, c_guess / s]
        bounds = ([0.0, 1e-9, -np.inf], [np.inf, np.inf, np.inf])
        popt, _ = curve_fit(_exp_decay, z, y / s, p0=p0, bounds=bounds, maxfev=20000)
        i0, lam, c = float(popt[0]) * s, float(popt[1]), float(popt[2]) * s
        return _exp_decay(z, i0, lam, c), i0, lam, c
    p0 = [i0_guess / s, lam_guess]
    bounds = ([0.0, 1e-9], [np.inf, np.inf])
    popt, _ = curve_fit(_exp_decay, z, y / s, p0=p0, bounds=bounds, maxfev=20000)
    i0, lam = float(popt[0]) * s, float(popt[1])
    return _exp_decay(z, i0, lam), i0, lam, None


def _fit_quality(y: np.ndarray, model: np.ndarray) -> tuple[float, float]:
    """(R², RMSE) of a fitted ``model`` against the profile ``y``."""
    resid = y - model
    ss_res = float(np.sum(resid**2))
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    # A profile with no spread has no R² (0/0): NaN, which also fails the threshold.
    # Test the spread itself: rounding in the mean makes ss_tot a tiny positive number
    # for a constant profile, which would give an R² of about -1e20.
    r_squared = 1.0 - ss_res / ss_tot if np.ptp(y) > 0 else float("nan")
    rmse = float(np.sqrt(np.mean(resid**2)))
    return r_squared, rmse


# Default minimum R² for an accepted λ fit (see `fit_penetration_depth`). Chosen on
# collaborator hydrogel profiles; no committed benchmark table records that choice
# yet (REU-5, an open item).
FIT_R2_THRESHOLD = 0.85

# A profile of fewer slices than this is not fitted: a 2-parameter exponential passes
# exactly through 2 points (R² = 1) and nearly through 3, so its λ says nothing.
MIN_FIT_SLICES = 4
# `PenetrationFit.censored` of a profile too short to fit.
TOO_FEW_SLICES = "too_few_slices"


def r2_text(r_squared: float, places: int = 2) -> str:
    """R² as printed: a fit of no use reads 0.00 (or 0.0000), never -0.00."""
    text = f"{r_squared:.{places}f}"
    return text.lstrip("-") if float(text) == 0 else text


def lambda_reason(fit: PenetrationFit, r2_threshold: float = FIT_R2_THRESHOLD) -> str:
    """Why ``fit`` gives no accepted λ, in words with what to do; ``""`` when it does.
    λ past the stack is right-censored (a bound, said apart by its callers) but has its
    reason too."""
    if fit.fit_ok:
        return ""
    if fit.censored == TOO_FEW_SLICES:
        return (
            f"the profile has {fit.n_points} slices; a decay needs {MIN_FIT_SLICES} or more to fit"
        )
    if fit.censored == "above":
        return (
            f"the signal falls too little over the {fit.bound_um:g} µm sampled for λ to be "
            "measured: λ lies beyond the stack (compare the AUC instead)"
        )
    if fit.censored == "below":
        return (
            f"the signal falls within one z-step ({fit.bound_um:g} µm), so the slices do "
            "not resolve λ: image with finer z-steps"
        )
    if not np.isfinite(fit.r_squared):
        return "no single exponential could be fitted to the profile (compare the AUC instead)"
    r2 = r2_text(fit.r_squared)
    return (
        f"the fit's R² {r2} is below the {r2_threshold:g} required: the "
        "profile does not fall as one exponential (compare the AUC instead)"
    )


def fit_penetration_depth(
    depth_um: np.ndarray,
    intensity: np.ndarray,
    *,
    offset: bool = False,
    r2_threshold: float = FIT_R2_THRESHOLD,
) -> PenetrationFit:
    """Fit a single-exponential penetration constant λ to a depth profile.

    Fits ``I(z) = I0 · exp(−z/λ)`` (or, with ``offset=True``,
    ``I(z) = I0 · exp(−z/λ) + c`` for a plateau/non-penetrating floor) to
    the **background-subtracted absolute** profile, so λ is independent of
    acquisition gain (which is absorbed by ``I0``). λ is the field-standard
    depth parameter that AUC — which stays the model-agnostic default —
    does not report.

    Parameters
    ----------
    depth_um:
        Physical depth of each sample, in micrometres.
    intensity:
        Background-subtracted intensity at each depth (absolute, not
        surface-normalised).
    offset:
        Fit the 3-parameter model with an additive floor ``c``.
    r2_threshold:
        Minimum ``r_squared`` for ``fit_ok`` to be ``True`` (default
        :data:`FIT_R2_THRESHOLD`: clean single-exponential decays clear it,
        near-flat/non-exponential profiles do not; the depth manifest's
        ``fit_r2_threshold``).
        An honest flag, not a hard gate: λ is always returned, but a poor
        fit means "single-exponential does not hold; use AUC".

    Returns
    -------
    PenetrationFit. With fewer than `MIN_FIT_SLICES` points no fit is tried
    (``censored`` is `TOO_FEW_SLICES`). On non-convergence, or when the fitted λ exceeds the
    acquired depth range (degenerate near-flat profile) or is shorter than the
    smallest z-step (not resolved by the sampling), ``fit_ok`` is
    ``False`` and ``lambda_um`` / ``I0`` (and ``offset``, if fitted) are
    ``nan`` — a bad or unmeasurable λ is never silently reported.
    """
    z = np.asarray(depth_um, dtype=np.float64)
    y = np.asarray(intensity, dtype=np.float64)
    if z.shape != y.shape:
        raise ValueError("depth_um and intensity must have the same shape")
    n = int(z.size)
    min_pts = 3 if offset else 2
    if n < min_pts:
        raise ValueError(
            f"need at least {min_pts} points to fit "
            f"{'3' if offset else '2'}-parameter model, got {n}"
        )
    if n < MIN_FIT_SLICES:  # a 2- or 3-parameter curve through so few points fits anything
        return _unfitted(n, TOO_FEW_SLICES)

    order = np.argsort(z)
    z, y = z[order], y[order]

    i0_guess, lam_guess = _initial_guess(z, y, n)
    try:
        model, i0_fit, lam_fit, c_fit = _fit_exponential(z, y, offset, i0_guess, lam_guess)
    except (RuntimeError, ValueError):
        return _unfitted(n)

    r_squared, rmse = _fit_quality(y, model)

    # A decay length longer than the acquired depth is NOT constrained by the
    # data: over the measured window the profile is essentially flat, so λ is an
    # extrapolation past the stack, not a measurement — and a near-flat model
    # fitting a near-flat profile can still post a high R², so R² alone cannot
    # catch it. Likewise a decay length shorter than the sampling step: any such λ
    # fits the samples equally well (a lone bright surface slice), so it is not
    # measured either. Reject such degenerate fits and NaN the unreliable parameters
    # (r_squared/rmse are kept so callers can see a fit was attempted).
    depth_range_um = float(z[-1] - z[0])
    steps = np.diff(z)
    min_step_um = float(steps[steps > 0].min(initial=np.inf))
    lambda_in_range = bool(np.isfinite(lam_fit) and min_step_um <= lam_fit <= depth_range_um)
    fit_ok = bool(lambda_in_range and r_squared >= r2_threshold)
    # bound: the censoring depth, a float when censored. A fit below the R² threshold
    # is rejected, not censored: a poor fit does not show that λ lies past the stack.
    censored, bound = "", None
    fits_well = bool(r_squared >= r2_threshold)
    if fits_well and np.isfinite(lam_fit) and lam_fit > depth_range_um:
        censored, bound = "above", depth_range_um
    elif fits_well and np.isfinite(lam_fit) and lam_fit < min_step_um:
        censored, bound = "below", min_step_um
    if not lambda_in_range:
        lam_fit = i0_fit = float("nan")
        c_fit = None if c_fit is None else float("nan")
    return PenetrationFit(lam_fit, i0_fit, c_fit, r_squared, rmse, n, fit_ok, censored, bound)


__all__ = [
    "PenetrationFit",
    "FIT_R2_THRESHOLD",
    "MIN_FIT_SLICES",
    "TOO_FEW_SLICES",
    "lambda_reason",
    "fit_penetration_depth",
]

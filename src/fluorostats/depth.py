"""Axial (depth) intensity profiling for confocal z-stacks.

Generic, acquisition-agnostic helpers for turning a z-stack into a
mean-intensity-versus-depth profile, subtracting a matched blank/no-fluo
control, normalising to the near-surface signal, and integrating the
profile over a physical depth window (area under the curve).

Everything here is pure: functions take arrays and return arrays or
dataclasses, so they compose freely and are trivial to unit-test. Nothing
is specific to any single experiment — the caller supplies the volume, the
voxel spacing, and the analysis window.

Typical use::

    from fluorostats.io import load_volume
    from fluorostats import depth

    vol, meta = load_volume(path)
    prof = depth.intensity_depth_profile(vol, meta["voxel_size_um"][0])
    prof = depth.subtract_background(prof, blank_profile)
    prof = depth.normalize_to_surface(prof, n_surface=3)
    auc = depth.auc_depth(prof.depth_um, prof.normalized, z_max=100.0)

The volume may be 3D ``(Z, Y, X)`` or 4D ``(C, Z, Y, X)``; pass
``channel`` to pick a channel from a 4D stack.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from typing import Any

import numpy as np

from . import stats


@dataclass(frozen=True)
class DepthProfile:
    """Mean intensity as a function of physical depth.

    Attributes
    ----------
    depth_um:
        Depth of each slice from the first slice, in micrometres.
    mean:
        Spatial mean intensity per slice (background-subtracted once
        :func:`subtract_background` has been applied).
    sem:
        Standard error of the per-slice spatial mean (std / sqrt(n_px)).
    normalized:
        ``mean`` divided by the near-surface reference; ``None`` until
        :func:`normalize_to_surface` is called.
    surface_reference:
        The scalar near-surface value used for normalisation, if any.
    n_pixels:
        Number of pixels averaged per slice (for SEM bookkeeping).
    shape_yx:
        The ``(Y, X)`` size of the slices, when the profile was measured from a
        stack (`intensity_depth_profile`), so a blank can be checked against its samples.
    """

    depth_um: np.ndarray
    mean: np.ndarray
    sem: np.ndarray
    n_pixels: int
    normalized: np.ndarray | None = None
    surface_reference: float | None = None
    shape_yx: tuple[int, int] | None = None


def _select_plane_stack(volume: np.ndarray, channel: int) -> np.ndarray:
    """Return a ``(Z, Y, X)`` float array from a 3D or 4D volume."""
    arr = np.asarray(volume)
    if arr.ndim == 4:
        arr = arr[channel]
    elif arr.ndim != 3:
        raise ValueError(f"expected 3D (Z,Y,X) or 4D (C,Z,Y,X) volume, got shape {arr.shape}")
    return arr.astype(np.float64, copy=False)


# Per-slice spatial statistics, selectable by name (``reducer=``): the one
# registry in `stats`, re-exported here.
REDUCERS = stats.REDUCERS
# The same statistics leaving out voxels that are not a number.
NAN_REDUCERS: dict[str, Callable[..., Any]] = {"mean": np.nanmean, "median": np.nanmedian}


def intensity_depth_profile(
    volume: np.ndarray,
    voxel_size_um: float | Sequence[float],
    *,
    channel: int = 0,
    reducer: str = "mean",
) -> DepthProfile:
    """Collapse each z-slice to a single intensity value.

    Parameters
    ----------
    volume:
        3D ``(Z, Y, X)`` or 4D ``(C, Z, Y, X)`` array.
    voxel_size_um:
        Slice spacing in micrometres: a scalar, or the per-axis ``(z, y, x)``
        voxel size (only z is used). Depth of slice ``i`` is ``i * z``
        (slice 0 = surface).
    channel:
        Channel index to use when ``volume`` is 4D.
    reducer:
        Name in :data:`REDUCERS`: ``"mean"`` (default) or ``"median"`` for
        the per-slice spatial statistic. ``"median"`` is more robust to bright debris/bubbles.

    Returns
    -------
    DepthProfile with ``normalized`` unset.
    """
    z_um = float(np.ravel(voxel_size_um)[0])
    if z_um <= 0:
        raise ValueError(f"the z voxel size must be > 0, got {z_um}")

    stack = _select_plane_stack(volume, channel)
    n_slices = stack.shape[0]
    flat = stack.reshape(n_slices, -1)
    n_px = flat.shape[1]

    reduce = stats.reducer(reducer)
    if flat.dtype.kind == "f" and np.isnan(flat).any():
        # voxels that are not a number (a masked or registered field) are left out of
        # every slice's statistic; a slice with none left is NaN (left out of the reduction,
        # so it warns of nothing: no warning filter is touched, as requests run in threads)
        some = ~np.isnan(flat).all(axis=1)
        per_slice = np.full(n_slices, np.nan)
        std = np.full(n_slices, np.nan)
        per_slice[some] = NAN_REDUCERS[reducer](flat[some], axis=1)
        std[some] = np.nanstd(flat[some], axis=1, ddof=0)
        sem = std / np.sqrt(np.maximum(np.count_nonzero(~np.isnan(flat), axis=1), 1))
    else:
        per_slice = reduce(flat, axis=1)
        std = flat.std(axis=1, ddof=0)
        sem = std / np.sqrt(n_px)
    depth = np.arange(n_slices, dtype=np.float64) * z_um

    return DepthProfile(
        depth_um=depth,
        mean=per_slice,
        sem=sem,
        n_pixels=n_px,
        shape_yx=(int(stack.shape[1]), int(stack.shape[2])),
    )


def resample_to_depth(
    source: DepthProfile,
    target_depth_um: np.ndarray,
) -> np.ndarray:
    """Interpolate a profile's ``mean`` onto another depth axis.

    Depths outside the source range are held at the nearest endpoint
    value (``np.interp`` default), which is appropriate for flat blanks. The
    source need not be in depth order (it is sorted first).
    """
    order = np.argsort(source.depth_um, kind="stable")
    return np.interp(
        np.asarray(target_depth_um, dtype=np.float64),
        source.depth_um[order],
        source.mean[order],
    )


def subtract_background(
    signal: DepthProfile,
    background: DepthProfile | float,
    *,
    clip_negative: bool = True,
) -> DepthProfile:
    """Subtract a blank/no-fluo control from a signal profile.

    ``background`` may be a scalar (single offset) or another
    :class:`DepthProfile`, which is resampled depth-for-depth onto the
    signal's axis before subtraction — so blank and signal stacks need
    not share slice count or spacing.

    ``clip_negative`` floors the result at 0 (intensities below the blank
    are noise, not negative fluorescence).
    """
    bg: np.ndarray | float
    if isinstance(background, DepthProfile):
        bg = resample_to_depth(background, signal.depth_um)
    else:
        bg = float(background)

    corrected = signal.mean - bg
    if clip_negative:
        corrected = np.clip(corrected, 0.0, None)

    return replace(
        signal,
        mean=corrected,
        normalized=None,
        surface_reference=None,
    )


def normalize_to_surface(
    profile: DepthProfile,
    *,
    n_surface: int = 3,
) -> DepthProfile:
    """Normalise a profile to its mean near-surface intensity.

    The reference is the average of the first ``n_surface`` slices (at most all
    but the last, so a short stack keeps a depth beyond its reference). This
    removes per-stack gain/laser differences so that decay *shape* can be
    compared across acquisitions. Requires a positive surface reference (a
    non-positive or NaN one is a ValueError).
    """
    if n_surface < 1:
        raise ValueError(f"n_surface must be >= 1, got {n_surface}")
    # never every slice: the profile's own depth must remain beyond the reference
    n = max(1, min(n_surface, profile.mean.shape[0] - 1))
    reference = float(np.mean(profile.mean[:n]))
    if not reference > 0:  # also refuses NaN (a NaN-masked surface slice)
        raise ValueError(
            f"near-surface reference is {reference:g} (non-positive or NaN); cannot "
            "normalise (check background subtraction / surface orientation)"
        )
    return replace(
        profile,
        normalized=profile.mean / reference,
        surface_reference=reference,
    )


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


def _exp_decay(z, I0, lam):
    return I0 * np.exp(-z / lam)


def _exp_decay_offset(z, I0, lam, c):
    return I0 * np.exp(-z / lam) + c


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
        popt, _ = curve_fit(_exp_decay_offset, z, y / s, p0=p0, bounds=bounds, maxfev=20000)
        i0, lam, c = float(popt[0]) * s, float(popt[1]), float(popt[2]) * s
        return _exp_decay_offset(z, i0, lam, c), i0, lam, c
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
    return (
        f"the fit's R² {fit.r_squared:.2f} is below the {r2_threshold:g} required: the "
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
        return PenetrationFit(
            lambda_um=float("nan"),
            I0=float("nan"),
            offset=None,
            r_squared=float("nan"),
            rmse=float("nan"),
            n_points=n,
            fit_ok=False,
            censored=TOO_FEW_SLICES,
        )

    order = np.argsort(z)
    z, y = z[order], y[order]

    i0_guess, lam_guess = _initial_guess(z, y, n)
    try:
        model, i0_fit, lam_fit, c_fit = _fit_exponential(z, y, offset, i0_guess, lam_guess)
    except (RuntimeError, ValueError):
        return PenetrationFit(
            lambda_um=float("nan"),
            I0=float("nan"),
            offset=None,
            r_squared=float("nan"),
            rmse=float("nan"),
            n_points=n,
            fit_ok=False,
        )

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
        lam_fit = float("nan")
        i0_fit = float("nan")
        if c_fit is not None:
            c_fit = float("nan")

    return PenetrationFit(
        lambda_um=lam_fit,
        I0=i0_fit,
        offset=c_fit,
        r_squared=r_squared,
        rmse=rmse,
        n_points=n,
        fit_ok=fit_ok,
        censored=censored,
        bound_um=bound,
    )


def auc_depth(
    depth_um: np.ndarray,
    values: np.ndarray,
    *,
    z_min: float = 0.0,
    z_max: float = 100.0,
) -> float:
    """Trapezoidal area under a depth profile over ``[z_min, z_max]``.

    Endpoints falling between slices are linearly interpolated so the
    window is exactly ``[z_min, z_max]`` regardless of slice spacing.
    Units are ``value * micrometre`` (e.g. for a surface-normalised
    curve, a perfectly non-decaying signal over 0-100 um gives 100). NaN when
    the window lies entirely outside the acquired depths.
    """
    depth = np.asarray(depth_um, dtype=np.float64)
    vals = np.asarray(values, dtype=np.float64)
    if depth.shape != vals.shape:
        raise ValueError("depth_um and values must have the same shape")
    if z_max <= z_min:
        raise ValueError(f"z_max ({z_max}) must exceed z_min ({z_min})")

    order = np.argsort(depth)
    depth, vals = depth[order], vals[order]

    if z_min < depth[0] or z_max > depth[-1]:
        # Window exceeds the acquired range; clamp and let the caller
        # decide via coverage (reported separately by the driver). A window
        # entirely outside the stack measured nothing: NaN, not an area of 0.
        z_min = max(z_min, float(depth[0]))
        z_max = min(z_max, float(depth[-1]))
        if z_max <= z_min:
            return float("nan")

    # Build a grid that includes the interpolated window endpoints.
    interior = depth[(depth > z_min) & (depth < z_max)]
    grid = np.concatenate(([z_min], interior, [z_max]))
    grid_vals = np.interp(grid, depth, vals)
    trapezoid = getattr(np, "trapezoid", None) or getattr(np, "trapz")  # numpy>=2 rename
    return float(trapezoid(grid_vals, grid))


__all__ = [
    "DepthProfile",
    "PenetrationFit",
    "REDUCERS",
    "FIT_R2_THRESHOLD",
    "intensity_depth_profile",
    "resample_to_depth",
    "subtract_background",
    "normalize_to_surface",
    "auc_depth",
    "fit_penetration_depth",
]


# ---------------------------------------------------------------------------
# AUC depth windows: ``("full",)`` (each stack's own acquired range) or a fixed
# physical ``(z0, z1)`` shared by every stack. Used by `depth_batch` and
# `depth_figures`.
# ---------------------------------------------------------------------------

# The window keyword for each stack's whole acquired range, and its spec. The interface
# names the same keyword (FULL_WINDOW in gui/src/lib/windows.ts; a test holds them equal).
FULL_WINDOW = "full"
FULL = (FULL_WINDOW,)


def parse_window(w: str | Sequence[float]) -> tuple:
    """Normalise an AUC window spec to ('full',) or (z0, z1) floats.

    ``"full"`` integrates each stack over its own entire acquired range;
    a ``[z0, z1]`` pair is a fixed physical window shared by all stacks.
    """
    if isinstance(w, str) and w.lower() == FULL_WINDOW:
        return FULL
    return (float(w[0]), float(w[1]))


def window_label(w: tuple) -> str:
    """Column/file-name label for a window: ``"full"`` or ``"0_100um"``.

    15 significant digits, so windows that differ in a typed digit get distinct
    labels (``%g``'s six merged ``[0, 1234567]`` and ``[0, 1234568]``)."""
    return FULL_WINDOW if w == FULL else f"{w[0]:.15g}_{w[1]:.15g}um"


def window_title(w: tuple) -> str:
    """Human-readable window title: ``"full depth"`` or ``"0–100 µm"``."""
    return f"{FULL_WINDOW} depth" if w == FULL else f"{w[0]:g}–{w[1]:g} µm"


def window_bounds(w: tuple, max_depth_um: float) -> tuple[float, float]:
    """Resolve a window spec to concrete (z0, z1) for a stack of given depth."""
    if w == FULL:
        return 0.0, float(max_depth_um)
    return w[0], w[1]

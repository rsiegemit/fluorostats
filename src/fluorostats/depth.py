"""Axial (depth) intensity profiling for confocal z-stacks.

Generic, acquisition-agnostic helpers for turning a z-stack into a
mean-intensity-versus-depth profile, subtracting a matched blank/no-fluo
control, normalising to the near-surface signal, and integrating the
profile over a physical depth window (area under the curve).

Every function here takes arrays and returns arrays or dataclasses. The caller
supplies the volume, the voxel spacing and the window.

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

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from typing import Any

import numpy as np

from . import stats
from .depth_fit import (  # noqa: F401  (MIN_FIT_SLICES, TOO_FEW_SLICES, lambda_reason: depth's API)
    FIT_R2_THRESHOLD,
    MIN_FIT_SLICES,
    TOO_FEW_SLICES,
    PenetrationFit,
    fit_penetration_depth,
    lambda_reason,
)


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


def reference_slices(n_slices: int, n_surface: int) -> int:
    """How many top slices of an ``n_slices`` profile `normalize_to_surface` takes as its
    reference: ``n_surface``, never every slice (the profile's own depth must remain
    beyond the reference), and at least one."""
    return max(1, min(n_surface, n_slices - 1))


# A profile measured from its first slice seems to start above the sample when its brightest
# slice lies at least this many slices below the first (or this share of its slices, for a
# deep stack) and is this much brighter than the first.
PEAK_SLICES = 3
PEAK_SHARE = 0.08
PEAK_RATIO = 1.25


def starts_above_surface(raw_mean: Sequence[float] | np.ndarray) -> bool:
    """Whether a raw profile measured from its first slice peaks well below that slice and
    clearly brighter than it: "the first slice is the surface" is then implausible, and its
    AUC and λ measure the air or medium above the sample too (NaN slices never peak)."""
    values = np.nan_to_num(np.asarray(raw_mean, dtype=float), nan=-np.inf, posinf=-np.inf)
    if not values.size or values[0] == -np.inf:
        return False
    peak = int(np.argmax(values))
    deep = max(PEAK_SLICES, math.floor(PEAK_SHARE * values.size + 0.5))
    return peak >= deep and values[peak] >= PEAK_RATIO * max(values[0], 0.0)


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
    n = reference_slices(profile.mean.shape[0], n_surface)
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
    "reference_slices",
    "starts_above_surface",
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

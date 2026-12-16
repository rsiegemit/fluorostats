"""Sample-surface detection and surface-registered depth profiles.

`depth.intensity_depth_profile` assumes slice 0 is the sample surface. That
fails when the stack starts above the gel or the gel is tilted in the field:
part of each early slice is outside the sample, and the per-slice mean
mixes depths. These helpers find the surface per (y, x) column and re-index
every voxel by its depth *below the local surface*.

Typical use::

    from fluorostats import surface

    smap = surface.surface_map(vol_bgsub, block_px=32)
    prof = surface.surface_registered_profile(vol_bgsub, smap.z_index, z_um=4.8)

The surface of a column is the first slice whose (block-averaged, z-smoothed)
intensity reaches ``frac`` of that column's maximum. Columns already at or
above ``frac`` in slice 0 are *censored*: the surface is at or above the stack
top, so 0 is a lower bound, not a measurement.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage as ndi

from .depth import DepthProfile


@dataclass(frozen=True)
class SurfaceMap:
    """Per-pixel surface position.

    Attributes
    ----------
    z_index : (Y, X) float — surface slice index; ~0 where censored and
        ``n_slices`` where there is no sample.
    censored : (Y, X) bool — surface at or above the first slice.
    no_sample : (Y, X) bool — column never reaches ``min_column_fraction`` of the
        brightest column (no specimen / no tracer there).
    """

    z_index: np.ndarray
    censored: np.ndarray
    no_sample: np.ndarray

    @property
    def censored_fraction(self) -> float:
        """Fraction of the sample's columns whose surface is at or above slice 0."""
        has = ~self.no_sample
        return float(self.censored[has].mean()) if has.any() else float("nan")

    def gel_mask(self, n_slices: int) -> np.ndarray:
        """(Z, Y, X) bool: voxels at or below the local surface (none where no sample)."""
        z = np.arange(n_slices)[:, None, None]
        return (z >= np.round(self.z_index)[None]) & ~self.no_sample[None]

    def downsampled(self, factor: int, shape: tuple[int, int]) -> "SurfaceMap":
        """The map on a grid pooled by ``factor`` (as `domains.downsample_xy`), cropped to ``shape``."""
        ny, nx = shape
        pick = (slice(factor // 2, None, factor), slice(factor // 2, None, factor))
        return SurfaceMap(
            self.z_index[pick][:ny, :nx],
            self.censored[pick][:ny, :nx],
            self.no_sample[pick][:ny, :nx],
        )


def surface_map(
    volume: np.ndarray,
    block_px: int = 32,
    frac: float = 0.5,
    smooth_slices: int = 3,
    min_column_fraction: float = 0.1,
) -> SurfaceMap:
    """Detect the sample surface per (y, x) block of a background-subtracted stack.

    Parameters
    ----------
    volume : (Z, Y, X) background-subtracted intensities.
    block_px : lateral block size; each block's mean is one column profile.
        The image is edge-padded to whole blocks and the block map is
        interpolated back to full size.
    frac : the surface is the first slice reaching ``frac`` × the column max.
    smooth_slices : moving-average width along z (odd; suppresses single-slice
        noise without shifting the surface).
    min_column_fraction : columns whose max is below this fraction of the
        brightest column are ``no_sample`` (their "surface" would be noise).
    """
    if volume.ndim != 3:
        raise ValueError(f"volume must be 3D (Z, Y, X), got shape {volume.shape}")
    if not 0 < frac < 1:
        raise ValueError(f"frac must be in (0, 1), got {frac}")
    if smooth_slices < 1 or smooth_slices % 2 == 0:
        raise ValueError(f"smooth_slices must be a positive odd integer, got {smooth_slices}")
    nz, ny, nx = volume.shape
    if block_px > min(ny, nx):
        raise ValueError(
            f"the surface is found in squares of {block_px} pixels, larger than the image "
            f"({ny} × {nx} pixels)"
        )
    by, bx = -(-ny // block_px), -(-nx // block_px)
    pad = ((0, by * block_px - ny), (0, bx * block_px - nx))
    cols = np.empty((nz, by, bx))
    for z in range(nz):  # a slice at a time: no padded float copy of the whole volume
        padded = np.pad(volume[z].astype(np.float32), pad, mode="edge")
        cols[z] = padded.reshape(by, block_px, bx, block_px).mean(axis=(1, 3), dtype=np.float64)
    cols = ndi.uniform_filter1d(cols, smooth_slices, axis=0, mode="nearest")
    cmax = cols.max(axis=0)
    z_block = np.argmax(cols >= frac * cmax, axis=0).astype(np.float64)
    empty = cmax < min_column_fraction * max(float(cmax.max()), np.finfo(float).tiny)
    z_block[empty] = nz

    def up(a, order):
        big = ndi.zoom(a, block_px, order=order, mode="nearest", grid_mode=True)
        return big[:ny, :nx]

    no_sample = up(empty.astype(np.float64), 0) > 0.5
    censored = (up((z_block == 0).astype(np.float64), 0) > 0.5) & ~no_sample
    if empty.any() and not empty.all():  # interpolate from the nearest sample block
        near = ndi.distance_transform_edt(empty, return_distances=False, return_indices=True)
        z_block = z_block[tuple(near)]
    z_full = np.where(no_sample, nz, up(z_block, 1))
    return SurfaceMap(z_index=z_full, censored=censored, no_sample=no_sample)


def surface_registered_profile(
    volume: np.ndarray,
    surface_z_index: np.ndarray,
    z_um: float,
    min_coverage: float = 0.1,
    exclude: np.ndarray | None = None,
    skip_surface_slice: bool = False,
) -> DepthProfile:
    """Mean intensity vs depth below the local surface.

    Every voxel at slice ``z`` in column ``(y, x)`` is assigned depth
    ``(z - round(surface[y, x])) * z_um``; voxels above the surface and
    columns in ``exclude`` (Y, X bool, e.g. ``SurfaceMap.no_sample``) are
    dropped. Depths covered by fewer than ``min_coverage`` of the remaining
    columns are dropped too (the deepest offsets exist only where the surface
    sits high). The surface slice itself is where the column is at ``frac``
    (half) of its maximum, i.e. partly outside the sample under axial blur;
    ``skip_surface_slice`` drops it, so depth 0 is the first slice fully
    inside (use it when normalising to the near-surface signal).
    """
    if z_um <= 0:
        raise ValueError(f"z_um must be > 0, got {z_um}")
    if volume.shape[1:] != surface_z_index.shape:
        raise ValueError(
            f"surface map shape {surface_z_index.shape} != image shape {volume.shape[1:]}"
        )
    nz = volume.shape[0]
    cols = np.ones(surface_z_index.shape, bool) if exclude is None else ~exclude
    if not cols.any():
        raise ValueError("every column is excluded; there is no profile to compute")
    surf = np.round(surface_z_index[cols]).astype(np.int32) + int(skip_surface_slice)
    offset = np.arange(nz, dtype=np.int32)[:, None] - surf[None]
    keep = offset >= 0
    k = offset[keep]
    vals = volume[:, cols][keep].astype(np.float64)
    n = np.bincount(k, minlength=nz)[:nz]
    s1 = np.bincount(k, weights=vals, minlength=nz)[:nz]
    s2 = np.bincount(k, weights=vals * vals, minlength=nz)[:nz]
    ok = n >= max(1, min_coverage * cols.sum())
    n, s1, s2 = n[ok], s1[ok], s2[ok]
    mean = s1 / n
    std = np.sqrt(np.maximum(s2 / n - mean**2, 0.0))
    return DepthProfile(
        depth_um=np.flatnonzero(ok) * float(z_um),
        mean=mean,
        sem=std / np.sqrt(n),
        n_pixels=int(np.min(n)) if n.size else 0,
    )


# A dye front whose depth differs across the field by more than this share of the stack's
# depth is tilted (r15 walk-6 L3: 0.35 on the one tilted stack of a 26-stack time
# course, at most 0.09 on the others) ...
TILT_SHARE = 0.2
# ... in a profile that falls by at least this share of its peak: a blank, whose signal
# does not fall, has no front (its quarters' half-fall depths are noise).
FRONT_FALL = 0.1


def _half_fall(profile: np.ndarray) -> int:
    """The first slice at or after the peak where ``profile`` has fallen halfway to its floor."""
    top = int(np.argmax(profile))
    lo, hi = profile[top:].min(), profile[top]
    return top + int(np.flatnonzero(profile[top:] <= lo + (hi - lo) / 2)[0])


def front_spread(vol: np.ndarray, z_um: float) -> tuple[float, float] | None:
    """The shallowest and deepest depths (from the first slice, in ``z_um`` per slice) at
    which each quarter of the field's signal falls halfway from its peak to its floor, when
    they differ by more than `TILT_SHARE` of the stack's depth in a profile that falls
    (`FRONT_FALL`): one profile then averages fronts at different depths (a tilted
    sample, or dye that came in from a side). None otherwise, or for a stack (Z, Y, X)
    too small to split in quarters."""
    n_z, n_y, n_x = vol.shape
    if n_z < 3 or n_y < 2 or n_x < 2:
        return None
    whole = vol.reshape(n_z, -1).mean(axis=1, dtype=float)
    top = int(np.argmax(whole))
    if whole[top] <= 0 or (whole[top] - whole[top:].min()) < FRONT_FALL * whole[top]:
        return None
    y, x = n_y // 2, n_x // 2
    quarters = (vol[:, :y, :x], vol[:, :y, x:], vol[:, y:, :x], vol[:, y:, x:])
    fronts = [_half_fall(q.reshape(n_z, -1).mean(axis=1, dtype=float)) for q in quarters]
    if max(fronts) - min(fronts) <= TILT_SHARE * n_z:
        return None
    return min(fronts) * float(z_um), max(fronts) * float(z_um)


def tilt_note(vol: np.ndarray, meta: dict) -> str | None:
    """`front_spread` of a stack (Z, Y, X) read with ``meta`` in words, its depths in
    slices when its file gives no z-step; None when its front is level."""
    in_slices = "z:default" in str(meta.get("voxel_size_source", "")).split(",")
    spread = front_spread(vol, 1.0 if in_slices else meta.get("voxel_size_um", (1.0,))[0])
    if spread is None:
        return None
    unit = "slices" if in_slices else "µm"
    return (
        f"The dye front lies from {spread[0]:.0f} to {spread[1]:.0f} {unit} deep across the "
        "field: the sample looks tilted, or the dye came in from a side, so one profile "
        "averages fronts at different depths. Check the side views; Sample surface › Detect "
        "automatically follows a tilted surface."
    )


__all__ = [
    "FRONT_FALL",
    "TILT_SHARE",
    "SurfaceMap",
    "front_spread",
    "surface_map",
    "surface_registered_profile",
    "tilt_note",
]

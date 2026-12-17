"""The typical nucleus diameter of an image, estimated from the image itself (`estimate_diameter_um`).

Scale-space blob detection (Lindeberg 1998): the scale-normalised Laplacian of Gaussian
``-σ² ∇²(G_σ * I)`` of a bright ball of radius ``r`` in ``d`` dimensions is largest at its
centre at ``σ = r / √d``, so a nucleus's diameter is ``2√d σ`` at the scale its response
peaks. The image is resampled to an isotropic grid in µm (an image of anisotropic voxels
is measured in the sample, not in voxels), the response is followed over scales a quarter
octave apart, and its peaks over space and scale are kept that lie inside no stronger
peak's ball (a nucleus's texture and rim peak too, inside it) and whose response is above
Otsu's threshold of theirs (blobs, not noise in the background). The diameter is the
median over them, each peak's scale refined between its neighbours by a parabola in log
scale, times `TRAINVAL_FACTOR`. Deterministic, CPU only, and fast: the grid holds at most
`GRID_BUDGET` voxels (pixels), and each scale smooths the last one further (the Gaussian
semigroup) rather than the image again.

The diameter is meant as the median equivalent-sphere diameter ``(6V/π)^(1/3)`` of the
nuclei (in 2D, the equivalent-disk diameter), the size `presets.DENSE_NUCLEUS_DIAMETER_UM`
is measured in. The blob scale gives that of a ball of uniform brightness; on real nuclei it
came out lower, and `TRAINVAL_FACTOR` is the median ratio of the annotated to the estimated
diameter over the CellTouch MaCS training and validation volumes, the only data any setting
here was chosen on (budget and threshold included).
"""

from __future__ import annotations

import math
from collections.abc import Sequence

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.filters import threshold_otsu

# The most voxels (pixels) of the grid the image is resampled to: a coarser grid for a
# larger image, so an estimate takes seconds.
GRID_BUDGET = {3: 8_000_000, 2: 4_000_000}
# Scales a quarter octave apart, from one grid step (the finest a Laplacian resolves) to a
# blob a third of the image's smallest extent across.
SCALE_STEP = 2.0**0.25
MIN_SIGMA_STEPS = 1.0
MAX_DIAMETER_SHARE = 1.0 / 3.0
# The annotated / estimated median diameter on the MaCS training and validation volumes
# (median over the 8 volumes, ratios 0.86-1.22).
TRAINVAL_FACTOR = 1.09
NO_BLOBS = "no nucleus-like blobs were found in the image"


def _grid(image: np.ndarray, spacing: tuple[float, ...]) -> tuple[np.ndarray, float]:
    """``image`` on an isotropic grid and its step in µm: mean-pooled where it is finer than
    the step (no aliasing), then linearly interpolated to the step along every axis."""
    extent = [n * s for n, s in zip(image.shape, spacing, strict=True)]
    budget = GRID_BUDGET[image.ndim]
    step = max(min(spacing), math.prod(extent) ** (1 / image.ndim) / budget ** (1 / image.ndim))
    pool = tuple(max(1, int(step // s)) for s in spacing)
    cut = tuple(slice(0, n // p * p) for n, p in zip(image.shape, pool, strict=True))
    pooled = image[cut].astype(np.float32)
    shape = [x for n, p in zip(pooled.shape, pool, strict=True) for x in (n // p, p)]
    pooled = pooled.reshape(shape).mean(axis=tuple(range(1, 2 * image.ndim, 2)))
    zoom = [s * p / step for s, p in zip(spacing, pool, strict=True)]
    return ndi.zoom(pooled, zoom, order=1, prefilter=False), step


def estimate_diameter_um(image: np.ndarray, voxel_size_um: Sequence[float]) -> float:
    """The median nucleus diameter of ``image`` ((Z, Y, X) or (Y, X)) in µm (in the units of
    ``voxel_size_um``, its (z, y, x) or (y, x) size), as the module describes. ValueError for
    an image with no blob above its background (blank, or constant)."""
    spacing = tuple(float(s) for s in voxel_size_um)
    if image.ndim not in GRID_BUDGET or len(spacing) != image.ndim:
        raise ValueError(
            f"an estimate needs a 2D or 3D image and its voxel size, got {image.shape}"
        )
    grid, step = _grid(np.nan_to_num(image), spacing)
    d = grid.ndim
    largest = MAX_DIAMETER_SHARE * min(grid.shape) / (2 * math.sqrt(d))  # σ, in grid steps
    n = int(math.floor(math.log(largest / MIN_SIGMA_STEPS, SCALE_STEP))) + 1
    if n < 3:
        raise ValueError(f"the image is too small to estimate a nucleus size: {image.shape}")
    sigmas = MIN_SIGMA_STEPS * SCALE_STEP ** np.arange(n)
    best = np.full(grid.shape, -np.inf, np.float32)
    at = np.zeros(grid.shape, np.int16)
    below = np.zeros(grid.shape, np.float32)  # the response one scale finer than the best
    above = np.zeros(grid.shape, np.float32)  # and one coarser
    prev = np.zeros(grid.shape, np.float32)
    smooth, done = grid, 0.0
    for k, sigma in enumerate(sigmas):
        smooth = ndi.gaussian_filter(smooth, math.sqrt(sigma**2 - done**2))
        done = sigma
        r = (-(sigma**2) * ndi.laplace(smooth)).astype(np.float32)
        np.copyto(above, r, where=at == k - 1)
        up = r > best
        np.copyto(below, prev, where=up)
        np.copyto(best, r, where=up)
        at[up] = k
        prev = r
    inner = (at > 0) & (at < n - 1)  # a peak at the end of the range is no peak in scale
    peaks = inner & (best > 0) & (best == ndi.maximum_filter(best, size=3))
    if np.count_nonzero(peaks) < 2 or np.ptp(best[peaks]) == 0:
        raise ValueError(NO_BLOBS)
    b, lo, hi = best[peaks], below[peaks], above[peaks]
    curve = lo - 2 * b + hi
    shift = np.clip(
        np.divide(0.5 * (lo - hi), curve, out=np.zeros_like(b), where=curve < 0), -0.5, 0.5
    )
    sigma = MIN_SIGMA_STEPS * SCALE_STEP ** (at[peaks] + shift)  # in grid steps
    own = _strongest(np.argwhere(peaks), b, math.sqrt(d) * sigma)
    if own.size < 2 or np.ptp(b[own]) == 0:
        raise ValueError(NO_BLOBS)
    kept = own[b[own] > threshold_otsu(b[own])]
    return float(TRAINVAL_FACTOR * np.median(2 * math.sqrt(d) * step * sigma[kept]))


def _strongest(points: np.ndarray, response: np.ndarray, radius: np.ndarray) -> np.ndarray:
    """The peaks (indices into ``points``) inside no stronger peak's ball (its ``radius``):
    a nucleus's texture and edges peak too, but inside the nucleus's own ball."""
    tree = cKDTree(points)
    gone = np.zeros(len(points), bool)
    for i in np.argsort(-response, kind="stable"):
        if not gone[i]:
            near = tree.query_ball_point(points[i], radius[i])
            gone[near] = True
            gone[i] = False
    return np.flatnonzero(~gone)


__all__ = ["NO_BLOBS", "estimate_diameter_um"]

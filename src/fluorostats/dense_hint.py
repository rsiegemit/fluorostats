"""Whether a stack looks like dense nuclei that the default segmentation merges, so that the
interface can suggest the ``dense_nuclei`` preset (`presets.PRESETS`); never applied by itself.

The check is cheap and deterministic. It looks at a few planes of the channel (`_planes`: up
to `MAX_PLANES` evenly spaced z-slices, pooled to about `GRID_UM` per pixel and cut to a
central block), in the plane only, so a coarse z-step cannot blur it and a 2D image is checked
alike. The planes are thresholded as the default does (Otsu of the lightly smoothed planes,
times ``0.9``) and their blobs found by a scale-normalised Laplacian of Gaussian at the scale
that answers most strongly inside that foreground. It fires when the foreground holds many
round blobs (Hessian eigenvalues of like size: not a tube's section or an edge) that the
threshold joins: most blobs share their connected region with several others, and those
regions are many blob areas large.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import ndimage as ndi
from skimage.filters import threshold_otsu

# what the check looks at: about 1 µm a pixel, a central block at most BLOCK_UM across,
# at most MAX_PLANES z-slices spread evenly through the stack
GRID_UM = 1.0
BLOCK_UM = 192.0
MAX_PLANES = 12
# blob scales tried (µm; a blob of scale sigma is a disc of radius √2·sigma): wider than nuclei,
# so that pixel noise (the finest) and smooth fields or large patches (the coarsest) answer as such
SIGMAS_UM = (1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0)
THRESHOLD_SCALE = 0.9  # quant3d's default scale of the Otsu level
STRONG = (
    0.25  # a blob answers with at least this share of the 99th percentile inside the foreground
)

# the rule (`suggests`), chosen on development data: the CellTouch MaCS training and validation
# volumes (all 8 answer at 4-5 µm with at least 102 blobs, 0.88 joined, 0.50 round and regions
# of 33 blob areas) against synthetic vessels, gels and coverage (none passes). A check on real
# vessel, gel, Live/Dead and dextran stacks then found pixel noise (1.5 µm) and one network
# (2.5 µm, 29 blob areas) passing the first limits, so they were made stricter: a sample unlike
# both errs towards no suggestion
MIN_SIGMA_UM, MAX_SIGMA_UM = 3.0, 6.0
MIN_BLOBS = 60
MIN_JOINED = 0.85
JOINED_BLOBS = 3
MIN_ROUND = 0.47
MIN_REGION_BLOBS = 30.0

# 4-connected within a plane, never across planes
_ALONE = np.array([[[0] * 3] * 3, [[0, 1, 0], [1, 1, 1], [0, 1, 0]], [[0] * 3] * 3])


def _pool(arr: np.ndarray, f: int) -> np.ndarray:
    """(N, Y, X) ``arr`` block-averaged by ``f`` in y and x (a remainder at the end dropped)."""
    n, ny, nx = arr.shape
    a = arr[:, : ny // f * f, : nx // f * f].astype(np.float32)
    return a.reshape(n, ny // f, f, nx // f, f).mean(axis=(2, 4))


def _planes(channel: np.ndarray, pixel_um: float) -> tuple[np.ndarray, float]:
    """The planes the check looks at (`MAX_PLANES`, `GRID_UM`, `BLOCK_UM`) from ``channel``
    (Z, Y, X) of ``pixel_um`` µm pixels, and their pixel size in µm."""
    f = max(1, int(round(GRID_UM / pixel_um)))
    nz, ny, nx = channel.shape
    side = max(f, int(round(BLOCK_UM / pixel_um)))
    y0, x0 = max(0, (ny - side) // 2), max(0, (nx - side) // 2)
    zs = np.unique(np.linspace(0, nz - 1, min(nz, MAX_PLANES)).round().astype(int))
    block = channel[zs, y0 : y0 + side, x0 : x0 + side]
    return np.nan_to_num(_pool(block, f)), pixel_um * f


def _laplace_in_plane(image: np.ndarray, sigma_px: float) -> np.ndarray:
    """The Laplacian of Gaussian of each plane of ``image`` (N, Y, X), never across planes
    (sigma 0 along z skips that axis; written out, as older SciPy takes no ``axes``)."""
    sigma = (0, sigma_px, sigma_px)
    return ndi.gaussian_filter(image, sigma, order=(0, 2, 0)) + ndi.gaussian_filter(
        image, sigma, order=(0, 0, 2)
    )


def _roundness(image: np.ndarray, sigma_px: float, points: tuple) -> np.ndarray:
    """At each of ``points``, the smaller over the larger |eigenvalue| of the in-plane Hessian
    of ``image`` smoothed by ``sigma_px``; 0 where either is not negative (no bright blob)."""

    def d(order: tuple[int, int]) -> np.ndarray:
        return ndi.gaussian_filter(image, (0, sigma_px, sigma_px), order=(0, *order))[points]

    yy, xx, xy = d((2, 0)), d((0, 2)), d((1, 1))
    half_trace, root = (yy + xx) / 2, np.sqrt(((yy - xx) / 2) ** 2 + xy**2)
    big, small = half_trace - root, half_trace + root  # both negative for a bright blob
    return np.where(small < 0, np.abs(small) / np.maximum(np.abs(big), 1e-12), 0.0)


NOTHING = {"blobs": 0, "joined": 0.0, "roundness": 0.0, "region_blobs": 0.0, "sigma_um": 0.0}


def measure(channel: np.ndarray, pixel_um: float) -> dict[str, Any]:
    """What the check measures on ``channel`` (Z, Y, X) of ``pixel_um`` µm pixels:
    the blobs found, the share of them whose region holds `JOINED_BLOBS` or more, their median
    roundness, the median size of those regions in blob areas, and the blob scale."""
    image, px_um = _planes(np.asarray(channel), float(pixel_um))
    smooth = ndi.gaussian_filter(image, (0, 1.0, 1.0))
    if float(smooth.max()) <= float(smooth.min()):
        return dict(NOTHING)
    fg = smooth > THRESHOLD_SCALE * threshold_otsu(smooth)
    best: tuple[float, float, np.ndarray] = (-math.inf, 0.0, smooth)
    for s in SIGMAS_UM:
        r = -(s**2) * _laplace_in_plane(image, s / px_um)
        inside = np.sort(r[fg])
        score = float(inside[-max(1, inside.size // 100) :].mean())
        if score > best[0]:
            best = (score, s, r)
    _, sigma, response = best
    w = 2 * max(1, round(sigma / px_um)) + 1
    strong = response > STRONG * float(np.percentile(response[fg], 99))
    points = np.nonzero((response == ndi.maximum_filter(response, size=(1, w, w))) & fg & strong)
    blobs = len(points[0])
    labels, _ = ndi.label(fg, _ALONE)
    per_region = np.bincount(labels[points])
    joined_ids = np.flatnonzero(per_region >= JOINED_BLOBS)
    blob_area = math.pi * 2 * sigma**2  # a disc of radius √2·sigma, the scale's own blob
    areas = np.bincount(labels.ravel())[joined_ids] * px_um**2
    return {
        "blobs": blobs,
        "joined": float(per_region[joined_ids].sum()) / max(blobs, 1),
        "roundness": float(np.median(_roundness(image, sigma / px_um, points))) if blobs else 0.0,
        "region_blobs": float(np.median(areas)) / blob_area if areas.size else 0.0,
        "sigma_um": sigma,
    }


def suggests(m: dict[str, Any]) -> bool:
    """Whether the measures ``m`` (`measure`) call for the dense-nuclei preset: at least
    `MIN_BLOBS` blobs, `MIN_JOINED` of them in regions holding `JOINED_BLOBS` or more, a median
    roundness of `MIN_ROUND`, joined regions `MIN_REGION_BLOBS` blob areas large, and a blob
    scale of a nucleus (`MIN_SIGMA_UM` to `MAX_SIGMA_UM`)."""
    return bool(
        MIN_SIGMA_UM <= m["sigma_um"] <= MAX_SIGMA_UM
        and m["blobs"] >= MIN_BLOBS
        and m["joined"] >= MIN_JOINED
        and m["roundness"] >= MIN_ROUND
        and m["region_blobs"] >= MIN_REGION_BLOBS
    )


__all__ = ["measure", "suggests"]

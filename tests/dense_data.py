"""Synthetic images for the dense-nuclei check (fluorostats.dense_hint): packed or separate
nuclei, vessels, a dye in a gel and surface coverage. Used by the tests and the e2e fixtures."""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

PX = 0.5  # µm a pixel, as a confocal's at 40x
SIDE = 240  # pixels across: 120 µm


def _finish(mask_or_level: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """An image of ``mask_or_level`` as a microscope sees it: blurred, offset and noisy."""
    blurred = ndi.gaussian_filter(mask_or_level.astype(np.float32), [0, 0.8 / PX, 0.8 / PX])
    return 200.0 * blurred + 20.0 + rng.normal(0.0, 6.0, blurred.shape)


def nuclei(seed: int = 0, dense: bool = True, planes: int = 1) -> np.ndarray:
    """Nuclei 12 µm across on a jittered grid: touching (``dense``) or far apart, each of its
    own brightness, the same in each of ``planes`` z-slices (Z, Y, X)."""
    rng = np.random.default_rng(seed)
    radius = 6.0 / PX
    step = 1.75 * radius if dense else 4.0 * radius
    y, x = np.indices((SIDE, SIDE))
    plane = np.zeros((SIDE, SIDE), np.float32)
    for cy in np.arange(step / 2, SIDE, step):
        for cx in np.arange(step / 2, SIDE, step):
            jy, jx = rng.uniform(-0.1, 0.1, 2) * step
            # a dome, brightest at its centre, as a nucleus's chromatin is thickest there
            dome = np.sqrt(np.clip(1 - ((y - cy - jy) ** 2 + (x - cx - jx) ** 2) / radius**2, 0, 1))
            plane = np.maximum(plane, rng.uniform(0.6, 1.0) * dome)
    return _finish(np.repeat(plane[None], planes, axis=0), rng)


def vessels(seed: int = 0, planes: int = 1) -> np.ndarray:
    """A network of straight tubes 4 to 8 µm wide crossing the field (Z, Y, X)."""
    rng = np.random.default_rng(seed)
    lines = np.zeros((SIDE, SIDE), bool)
    for _ in range(12):
        (y0, x0), (y1, x1) = rng.uniform(0, SIDE, (2, 2))
        t = np.linspace(0.0, 1.0, 4 * SIDE)
        lines[
            np.round(y0 + t * (y1 - y0)).astype(int).clip(0, SIDE - 1),
            np.round(x0 + t * (x1 - x0)).astype(int).clip(0, SIDE - 1),
        ] = True
    tubes = ndi.distance_transform_edt(~lines) * PX <= rng.uniform(2.0, 4.0)
    return _finish(np.repeat(tubes[None], planes, axis=0), rng)


def gel(seed: int = 0, planes: int = 1) -> np.ndarray:
    """A dye diffusing through a gel: a smooth field dimming with depth (Z, Y, X)."""
    rng = np.random.default_rng(seed)
    field = ndi.gaussian_filter(rng.normal(0.0, 1.0, (planes, SIDE, SIDE)), [0, 8 / PX, 8 / PX])
    depth = np.exp(-np.arange(planes) * 2.0 / 40.0)[:, None, None]
    return (100.0 + 20.0 * field / field.std()) * depth + rng.normal(0.0, 6.0, field.shape)


def coverage(seed: int = 0, planes: int = 1) -> np.ndarray:
    """Cells spread over a surface: irregular patches covering 40% of the field (Z, Y, X)."""
    rng = np.random.default_rng(seed)
    field = ndi.gaussian_filter(rng.normal(0.0, 1.0, (planes, SIDE, SIDE)), [0, 6 / PX, 6 / PX])
    return _finish(field > np.percentile(field, 60), rng)

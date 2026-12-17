"""The dense-nuclei check behind the interface's preset suggestion (fluorostats.dense_hint)."""

from __future__ import annotations

import numpy as np
import pytest
from scipy import ndimage as ndi

from fluorostats import dense_hint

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


@pytest.mark.parametrize("planes", [1, 6])
@pytest.mark.parametrize("seed", [0, 1])
def test_dense_nuclei_merged_by_the_default_are_suggested(seed, planes):
    m = dense_hint.measure(nuclei(seed, planes=planes), PX)
    assert dense_hint.suggests(m), m
    assert dense_hint.MIN_SIGMA_UM <= m["sigma_um"] <= dense_hint.MAX_SIGMA_UM


@pytest.mark.parametrize(
    "image",
    [
        pytest.param(lambda s: nuclei(s, dense=False, planes=6), id="nuclei apart"),
        pytest.param(lambda s: vessels(s), id="vessels 2D"),
        pytest.param(lambda s: vessels(s, planes=6), id="vessels 3D"),
        pytest.param(lambda s: gel(s, planes=12), id="dye in a gel"),
        pytest.param(lambda s: coverage(s), id="coverage"),
    ],
)
@pytest.mark.parametrize("seed", [0, 1, 2])
def test_vessels_gels_coverage_and_separate_nuclei_are_not(image, seed):
    m = dense_hint.measure(image(seed), PX)
    assert not dense_hint.suggests(m), m


def test_the_check_is_deterministic_and_reads_a_few_central_planes():
    vol = nuclei(0, planes=40)
    first = dense_hint.measure(vol, PX)
    assert dense_hint.measure(vol.copy(), PX) == first
    planes, px = dense_hint._planes(vol, PX)
    # pooled to about 1 µm, at most MAX_PLANES slices
    assert planes.shape == (dense_hint.MAX_PLANES, SIDE // 2, SIDE // 2) and px == 2 * PX


def test_a_flat_or_empty_channel_is_never_suggested():
    flat = dense_hint.measure(np.full((3, 64, 64), 7.0, np.float32), PX)
    assert flat == dense_hint.NOTHING and not dense_hint.suggests(flat)
    nan = dense_hint.measure(np.full((1, 64, 64), np.nan, np.float32), PX)
    assert not dense_hint.suggests(nan)

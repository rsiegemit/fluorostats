"""The dense-nuclei check behind the interface's preset suggestion (fluorostats.dense_hint)."""

from __future__ import annotations

import numpy as np
import pytest
from dense_data import PX, SIDE, coverage, gel, nuclei, vessels

from fluorostats import dense_hint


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
    # all negative (a background-subtracted float export): 0.9 of the Otsu level is above every voxel
    below = np.random.default_rng(0).uniform(-100, -95, (3, 64, 64)).astype(np.float32)
    assert dense_hint.measure(below, PX) == dense_hint.NOTHING

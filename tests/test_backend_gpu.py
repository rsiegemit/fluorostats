"""The GPU against the CPU, where there is a GPU (skipped elsewhere): every step
`backend` sends to the GPU gives the CPU's masks, labels and counts exactly and its
intensities to rounding, and so does every analysis run whole
(benchmarks/producers/b_gpu_agreement.py, on larger stacks, keeps the table)."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest

from fluorostats import (
    backend,
    distance,
    domains,
    metrics_3d,
    objects,
    preprocess,
    segment,
    skeleton,
)
from test_backend import _stack, _valid

pytestmark = pytest.mark.skipif(backend.gpu() is None, reason=f"needs a GPU: {backend.NO_GPU}")

sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks" / "producers"))
import b_gpu_agreement as agreement  # noqa: E402


def both(fn, *args):
    with backend.using("cpu"):
        cpu = fn(*args)
    with backend.using("gpu"):
        return cpu, fn(*args)


def exact(a, b):
    a, b = np.asarray(a), np.asarray(b)
    assert a.dtype == b.dtype and np.array_equal(a, b)


def close(a, b, computed_in=np.float64):
    """Equal to rounding in the float type the step computes in."""
    a, b = np.asarray(a), np.asarray(b)
    assert a.dtype == b.dtype
    eps = np.finfo(computed_in).eps
    np.testing.assert_allclose(b, a, rtol=64 * eps, atol=64 * eps * np.abs(a).max())


@pytest.mark.parametrize("dtype", [np.float64, np.float32, np.uint16])
def test_intensity_steps_agree_to_rounding(dtype):
    vol = _stack(dtype, shape=(12, 200, 220))
    for arr in (vol, vol[0]):
        for valid in (None, _valid(arr.shape)):
            close(
                *both(lambda: preprocess.denoise(arr, 1.5, valid)),
                np.float32 if dtype == np.float32 else np.float64,
            )
            exact(*both(lambda: preprocess.background_subtract(arr, 6, valid)))


def test_discrete_steps_agree_exactly():
    vol = _stack(shape=(12, 200, 220))
    for arr in (vol, vol[0]):
        for opening in segment.OPENINGS:
            for valid in (None, _valid(arr.shape)):
                exact(*both(lambda: segment.binarize(arr, "otsu", 8, 1.0, opening, valid)))
        mask = arr > 130
        for (cl, cn), (gl, gn) in [both(lambda: segment.label_compact(mask))] + [
            both(lambda: objects.label_3d(mask, m)) for m in (0, 5)
        ]:
            exact(cl, gl)
            assert cn == gn
        exact(*both(lambda: objects.object_centroids(objects.label_3d(mask)[0])))
        exact(*both(lambda: skeleton._neighbour_counts(mask)))
        for sampling in (None, (2.0, 0.6, 0.6)[-arr.ndim :]):
            exact(*both(lambda: distance.distance_transform(mask, sampling)))
    exact(*both(lambda: metrics_3d.euler_number_3d(vol > 130)))


def test_every_analysis_agrees(tmp_path):
    data = agreement.make_data(tmp_path / "data", (12, 160, 160))
    table = agreement.compare_all(data, tmp_path / "out", repeats=1)
    print(table.to_string(index=False))
    assert (table["discrete_mismatches"] == 0).all()
    assert (table["max_rel_diff"].fillna(0) < 1e-6).all()


def test_domains_agree_exactly():
    from test_domains import ALL, VS, _with_spheres

    vol = _with_spheres(2.5)
    cpu, gpu = both(lambda: domains.segment_domains(vol, VS, ALL, background_sigma_um=100.0))
    for field in ("labels", "depleted", "rejected", "matrix", "usable", "smoothed", "background"):
        exact(getattr(cpu, field), getattr(gpu, field))
    cpu_table, gpu_table = both(lambda: domains.domain_table(cpu, vol))
    for column, values in cpu_table.items():
        exact(values, gpu_table[column])

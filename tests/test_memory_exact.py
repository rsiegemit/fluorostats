"""The memory-lean computations give exactly what the whole-volume ones they replace give.

Each lean path (chunked distance transforms, Euler number, label sizes, Otsu's
histogram, objects reconstructed one box at a time, disk-backed intermediates) is
checked bit for bit against the scipy / skimage call it stands in for, over random
masks and images and with its chunk size forced down so chunk edges fall everywhere.
"""

import numpy as np
import pytest
from scipy import ndimage as ndi
from skimage.filters import threshold_otsu
from skimage.measure import euler_number
from skimage.morphology import reconstruction

from fluorostats import distance, metrics_3d, objects, preprocess, segment


def _blobs(rng, shape, sigma=1.5, level=0.5):
    """A random mask of rounded blobs (some touching, some separate)."""
    return ndi.gaussian_filter(rng.random(shape), sigma) > level + rng.uniform(-0.03, 0.03)


@pytest.fixture(params=[1, 37, 10**9])
def chunk(request, monkeypatch):
    """`distance.CHUNK_VOXELS` small enough to put a chunk edge on every slice, mid-sized,
    and larger than any test volume."""
    monkeypatch.setattr(distance, "CHUNK_VOXELS", request.param)
    return request.param


@pytest.mark.parametrize("sampling", [None, (2.0, 0.5, 0.75), 1.5])
def test_distance_transform_is_scipys(chunk, sampling):
    rng = np.random.default_rng(0)
    for shape in [(1, 6, 7), (9, 17, 13)]:
        mask = rng.random(shape) > 0.2
        want, want_idx = ndi.distance_transform_edt(mask, sampling=sampling, return_indices=True)
        got, got_idx = distance.distance_transform(mask, sampling, return_indices=True)
        assert got.dtype == want.dtype and np.array_equal(got, want)
        assert got_idx.dtype == want_idx.dtype and np.array_equal(got_idx, want_idx)
        assert np.array_equal(distance.distance_transform(mask, sampling), want)
        labels = rng.integers(0, 9, shape).astype(np.int32)
        assert np.array_equal(distance.take_nearest(labels, got_idx), labels[tuple(want_idx)])


def test_distance_transform_of_a_2d_image(chunk):
    mask = np.random.default_rng(1).random((23, 31)) > 0.3
    want = ndi.distance_transform_edt(mask, sampling=(0.5, 2.0))
    assert np.array_equal(distance.distance_transform(mask, (0.5, 2.0)), want)


def test_chunk_slices_is_at_least_one(monkeypatch):
    monkeypatch.setattr(distance, "CHUNK_VOXELS", 100)
    assert distance.chunk_slices((5, 10, 10)) == 1
    assert distance.chunk_slices((5, 2, 5)) == 10
    assert distance.chunk_slices((5,)) == 100


def test_euler_number_3d_is_skimages(chunk):
    rng = np.random.default_rng(2)
    for nz in (1, 2, 3, 8):
        for p in (0.1, 0.5, 0.9):
            mask = rng.random((nz, 7, 9)) < p
            assert metrics_3d.euler_number_3d(mask) == euler_number(mask, connectivity=3)
    assert metrics_3d.euler_number_3d(np.zeros((3, 4, 5), bool)) == 0


def test_connectivity_metrics_reads_any_nonzero_mask_as_foreground():
    rng = np.random.default_rng(3)
    mask = _blobs(rng, (6, 20, 20))
    as_bool = metrics_3d.connectivity_metrics(mask)
    as_int = metrics_3d.connectivity_metrics(mask.astype(np.uint8) * 7)
    assert as_bool == as_int
    labels, n = ndi.label(mask)
    sizes = np.bincount(labels.ravel())
    assert as_bool["n_components"] == n
    assert as_bool["largest_component_fraction"] == sizes[1:].max() / mask.sum()
    assert as_bool["euler_number"] == euler_number(mask, connectivity=3)


def test_label_compact_uses_16_bits_until_the_count_needs_more():
    few = np.zeros((3, 10, 10), bool)
    few[1, ::3, ::3] = True
    labels, n = segment.label_compact(few)
    want, want_n = ndi.label(few)
    assert labels.dtype == np.uint16 and n == want_n and np.array_equal(labels, want)
    many = np.zeros((2, 600, 600), bool)
    many[0, ::2, ::2] = True  # 90,000 isolated voxels: more than 16 bits can number
    labels, n = segment.label_compact(many)
    want, want_n = ndi.label(many)
    assert labels.dtype == np.int32 and n == want_n == 90_000 and np.array_equal(labels, want)


@pytest.mark.parametrize("shape", [(5, 12, 14), (12, 14)])
def test_label_sizes_is_bincount(shape):
    labels, n = ndi.label(_blobs(np.random.default_rng(4), shape))
    assert np.array_equal(segment.label_sizes(labels, n), np.bincount(labels.ravel()))


@pytest.mark.parametrize("min_size", [1, 5, 40, 10**6])
def test_remove_small_is_remove_small_labels(min_size):
    mask = _blobs(np.random.default_rng(5), (6, 25, 25), sigma=1.0)
    want = segment.remove_small_labels(ndi.label(mask)[0], min_size)[0] > 0
    assert np.array_equal(segment.remove_small(mask, min_size), want)


def test_otsu_by_slice_is_skimages_threshold():
    rng = np.random.default_rng(6)
    for k in range(12):
        stack = rng.gamma(2.0, 100.0, (int(rng.integers(1, 6)), 9, int(rng.integers(5, 12))))
        if k % 3 == 0:
            stack = np.round(stack / 50) * 50  # ties on the bin edges
        got = segment.otsu_by_slice(stack)
        assert got == threshold_otsu(stack) and type(got) is type(threshold_otsu(stack))
    flat = np.full((3, 4, 5), 7.0)
    assert segment.otsu_by_slice(flat) == threshold_otsu(flat) == 7.0


def test_binarize_thresholds_an_rgb_like_stack_as_skimage_does():
    # a last axis of 3 is what skimage warns about (an RGB image?): that path is skimage's own
    stack = np.random.default_rng(7).random((4, 6, 3)) * 100
    with pytest.warns(UserWarning, match="RGB"):
        mask = segment.binarize(stack, min_size=0, opening="none")
        want = stack > threshold_otsu(stack)
    assert np.array_equal(mask, want)


@pytest.mark.parametrize("budget", [1, 60, 10**9])
def test_h_reconstruction_is_skimages(monkeypatch, budget):
    monkeypatch.setattr(objects, "RECONSTRUCTION_BOX_VOXELS", budget)
    rng = np.random.default_rng(8)
    for k in range(10):
        shape = (8, 18, 16) if k % 2 else (15, 17)
        mask = _blobs(rng, shape, sigma=rng.uniform(0.8, 2.0))
        if k == 4:
            mask[:] = True  # one object filling the volume: no background at all
        dist = ndi.distance_transform_edt(mask, sampling=(2.0, 0.5, 0.5)[-mask.ndim :])
        for h in (0.25, 1.0, 50.0):  # 50: every seed is negative
            want = reconstruction(dist - h, dist, method="dilation")
            got = objects.h_reconstruction(dist, mask, h)
            assert got.dtype == want.dtype and np.array_equal(got, want)


def test_object_groups_join_neighbours_within_the_budget(monkeypatch):
    monkeypatch.setattr(objects, "RECONSTRUCTION_BOX_VOXELS", 30)
    boxes = [(slice(0, 1), slice(0, 2)), (slice(0, 1), slice(3, 4)), (slice(5, 9), slice(0, 9))]
    groups = list(objects._object_groups(boxes))
    # 1 and 2 share a 3 x 6 box (18 voxels); 3 alone exceeds the budget
    assert groups == [(1, 2, (slice(0, 2), slice(0, 5))), (3, 3, (slice(4, 10), slice(0, 10)))]
    assert list(objects._object_groups([])) == []


def test_scratch_array_goes_to_disk_above_the_limit_with_the_same_numbers(monkeypatch):
    stack = (np.random.default_rng(9).random((4, 20, 30)) * 4000).astype(np.uint16)
    in_memory = preprocess.denoise(stack)
    monkeypatch.setattr(preprocess, "DISK_BACKED_BYTES", 1000)
    on_disk = preprocess.denoise(stack)
    assert isinstance(on_disk.base, np.memmap) and type(on_disk) is np.ndarray
    assert np.array_equal(on_disk, in_memory)
    subtracted = preprocess.background_subtract(on_disk, radius=3)
    assert isinstance(subtracted.base, np.memmap)
    monkeypatch.setattr(preprocess, "DISK_BACKED_BYTES", 10**12)
    assert np.array_equal(subtracted, preprocess.background_subtract(in_memory, radius=3))


def test_scratch_array_stays_in_memory_when_the_disk_is_nearly_full(monkeypatch):
    monkeypatch.setattr(preprocess, "DISK_BACKED_BYTES", 1000)

    class Full:
        free = 10

    monkeypatch.setattr(preprocess.shutil, "disk_usage", lambda folder: Full)
    out = preprocess.scratch_array((10, 10, 10), np.float64)
    assert out.base is None and out.shape == (10, 10, 10)


def test_connectivity_metrics_of_a_2d_mask_is_skimages_euler_number():
    mask = _blobs(np.random.default_rng(10), (30, 30))
    out = metrics_3d.connectivity_metrics(mask)
    assert out["euler_number"] == euler_number(mask, connectivity=2)
    assert out["n_components"] == ndi.label(mask)[1]

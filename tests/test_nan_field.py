"""A field masked with NaN (stitched, registered or rotated images): the threshold is found
from the measured voxels alone, and the others are neither foreground nor counted in the
area, volume or coverage fractions."""

import numpy as np
import pytest
import tifffile
from scipy import ndimage as ndi
from skimage.filters import gaussian, threshold_li, threshold_otsu
from skimage.morphology import disk, remove_small_objects

from fluorostats import cli_measure, spatial
from fluorostats.notes import DataNote

SEG = {"sigma": 0.0, "bg_radius": 0, "threshold": "otsu", "threshold_scale": 1.0, "min_size": 0}
SEG |= {"opening": "none"}
GAP = 42  # NaN columns on the left: 21% of the 200-wide field


def _field(shape=(200, 200), seed=0) -> np.ndarray:
    """A noise floor near 40 with bright discs over about 30% of the field."""
    rng = np.random.default_rng(seed)
    img = 40 + 8 * rng.standard_normal(shape)
    yy, xx = np.mgrid[: shape[0], : shape[1]]
    for cy, cx in rng.integers(20, 180, size=(36, 2)):
        img[(yy - cy) ** 2 + (xx - cx) ** 2 < 12**2] += 300
    return img.astype(np.float32)


def _masked(img: np.ndarray) -> np.ndarray:
    out = img.copy()
    out[..., :GAP] = np.nan
    return out


def test_the_threshold_is_the_measured_voxels_and_the_others_are_not_counted():
    img = _masked(_field())
    finite = np.isfinite(img)
    with pytest.warns(DataNote, match="left out of the area and volume fractions"):
        _, mask = cli_measure.segment_with_options(img, **SEG)
    # skimage on the voxels that hold a number
    expect = finite & (img > threshold_otsu(img[finite]))
    assert np.array_equal(mask, expect)
    assert not mask[:, :GAP].any()
    share = mask.sum() / finite.sum()
    assert 0.2 < share < 0.4  # about 0.30; the whole-field fraction was 1 - 0.21


def test_measure_image_area_is_of_the_measured_pixels(tmp_path):
    full = _field()
    tifffile.imwrite(tmp_path / "masked.tif", _masked(full))
    tifffile.imwrite(tmp_path / "cropped.tif", full[:, GAP:])
    seg = {"threshold": "li", "threshold_scale": 1.0, "min_size": 64, "sigma": 1.0, "bg_radius": 0}
    args = {"ch_override": None, "auto_crop": False, "overlay_dir": None, "input_root": None}
    with pytest.warns(DataNote):
        masked = cli_measure.measure_image(tmp_path / "masked.tif", **args, **seg)
    cropped = cli_measure.measure_image(tmp_path / "cropped.tif", **args, **seg)
    # the same pipeline written with skimage, on the measured pixels
    img = _masked(full)
    finite = np.isfinite(img)
    smooth = gaussian(np.where(finite, img, img[finite].min()), sigma=1.0, preserve_range=True)
    kept = finite & (smooth > threshold_li(smooth[finite]))
    kept = ndi.binary_opening(kept, structure=disk(1))
    kept = remove_small_objects(kept, max_size=63, connectivity=1)
    assert masked["area_fraction"] == pytest.approx(kept.sum() / finite.sum(), abs=0.01)
    assert masked["area_fraction"] == pytest.approx(cropped["area_fraction"], abs=0.02)
    assert masked["area_fraction"] < 0.4  # not 1 - 0.21


def test_measure_volume_fraction_is_of_the_measured_voxels():
    stack = np.stack([_field((80, 200), seed=z) for z in range(6)])
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": ["GFP"]}
    seg = {"threshold": "li", "threshold_scale": 1.0, "min_size": 64, "sigma": 1.0}
    seg |= {"bg_radius": 0, "opening": "ball"}
    args = {"ch_override": None, "no_skeleton": True, "prune": False, "min_branch_length": 5.0}
    with pytest.warns(DataNote):
        masked, _, _ = cli_measure.measure_loaded_volume(_masked(stack)[None], meta, **args, **seg)
    cropped, _, _ = cli_measure.measure_loaded_volume(stack[None, ..., GAP:], meta, **args, **seg)
    assert masked["volume_fraction"] == pytest.approx(cropped["volume_fraction"], abs=0.03)
    assert masked["volume_fraction"] < 0.5  # not 1 - 0.21


def test_coverage_uniformity_counts_the_measured_pixels_only():
    valid = np.ones((64, 64), bool)
    valid[:, :16] = False
    mask = valid.copy()  # everything measured is foreground: perfectly even
    even = spatial.coverage_heterogeneity(mask, (4, 4), "mean", valid)
    assert even["coverage_tile_cv"] == pytest.approx(0.0, abs=1e-12)
    assert spatial.coverage_heterogeneity(mask, (4, 4), "mean")["coverage_tile_cv"] > 0.1
    # a stack: the through-z coverage of the measured voxels
    stack, stack_valid = mask[None].repeat(3, 0), valid[None].repeat(3, 0)
    through = spatial.coverage_heterogeneity(stack, (4, 4), "mean", stack_valid)
    assert through["coverage_tile_cv"] == pytest.approx(0.0, abs=1e-12)


def test_a_field_with_no_number_is_still_refused():
    with pytest.raises(ValueError, match="no voxel holds a number"):
        cli_measure.segment_with_options(np.full((8, 8), np.nan, np.float32), **SEG)

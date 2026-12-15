"""A field masked with NaN (stitched, registered or rotated images): the threshold is found
from the measured voxels alone, and the others are neither foreground nor counted in the
area, volume or coverage fractions."""

import numpy as np
import pytest
import tifffile
from scipy import ndimage as ndi
from skimage.filters import gaussian, threshold_li, threshold_otsu
from skimage.morphology import disk, remove_small_objects

from fluorostats import cli_measure, cli_objects, objects, point_patterns, report, segment, spatial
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
        masked, *_ = cli_measure.measure_loaded_volume(_masked(stack)[None], meta, **args, **seg)
    cropped, *_ = cli_measure.measure_loaded_volume(stack[None, ..., GAP:], meta, **args, **seg)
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


# The same field, masked and cropped, through the file functions the commands run.
FILE = {"threshold": "li", "threshold_scale": 1.0, "min_size": 64, "sigma": 1.0, "bg_radius": 0}
VOLUME = FILE | {"opening": "ball"}
ARGS_2D = {"ch_override": None, "overlay_dir": None, "input_root": None, "auto_crop": False}
ARGS_3D = {"ch_override": None, "overlay_dir": None, "input_root": None, "no_skeleton": True}
ARGS_3D |= {"prune": False, "min_branch_length": 5.0}


def _pair(folder, full: np.ndarray, axes: str):
    """The field masked with NaN and the same field cropped to its measured columns,
    written as files: ``(masked, cropped)``."""
    folder.mkdir(exist_ok=True)
    for name, data in (("masked", _masked(full)), ("cropped", full[..., GAP:])):
        tifffile.imwrite(
            folder / f"{name}.tif", data, photometric="minisblack", metadata={"axes": axes}
        )
    return folder / "masked.tif", folder / "cropped.tif"


def _stack() -> np.ndarray:
    return np.stack([_field((80, 200), seed=z) for z in range(6)])


def test_object_density_is_of_the_measured_pixels(tmp_path):
    masked_file, cropped_file = _pair(tmp_path / "plane", _field(), "YX")
    args = ARGS_2D | {"count_objects": True}
    with pytest.warns(DataNote):
        masked = cli_measure.measure_image(masked_file, **args, **FILE)
    cropped = cli_measure.measure_image(cropped_file, **args, **FILE)
    per_object = "object_density_per_mm2"  # 1 / the area the count is divided by
    assert masked[per_object] / masked["n_objects"] == pytest.approx(
        cropped[per_object] / cropped["n_objects"]
    )


def test_volume_densities_are_of_the_measured_voxels(tmp_path):
    masked_file, cropped_file = _pair(tmp_path / "volume", _stack(), "ZYX")
    args = ARGS_3D | {"count_objects": True, "densities": True}
    with pytest.warns(DataNote):
        masked = cli_measure.measure_volume(masked_file, **args, **VOLUME)
    cropped = cli_measure.measure_volume(cropped_file, **args, **VOLUME)
    assert masked["fov_volume_mm3"] == pytest.approx(cropped["fov_volume_mm3"])
    per_object = "object_density_per_mm3"
    assert masked[per_object] / masked["n_objects"] == pytest.approx(
        cropped[per_object] / cropped["n_objects"]
    )


def test_texture_refuses_a_field_with_voxels_that_are_not_a_number(tmp_path):
    masked_file, cropped_file = _pair(tmp_path / "plane", _field(), "YX")
    args = ARGS_2D | {"analyses": {"texture": True}}
    with pytest.warns(DataNote), pytest.raises(ValueError, match="--texture.*not a number"):
        cli_measure.measure_image(masked_file, **args, **FILE)
    assert report.OPTIONAL_METRICS["texture"][0] in cli_measure.measure_image(
        cropped_file, **args, **FILE
    )
    masked_file, cropped_file = _pair(tmp_path / "volume", _stack(), "ZYX")
    args = ARGS_3D | {"analyses": {"texture": True}}
    with pytest.warns(DataNote), pytest.raises(ValueError, match="--texture.*not a number"):
        cli_measure.measure_volume(masked_file, **args, **VOLUME)


def test_intensity_morphometry_refuses_a_field_with_voxels_that_are_not_a_number(tmp_path):
    masked_file, cropped_file = _pair(tmp_path, _stack(), "ZYX")
    args = ARGS_3D | {"analyses": {"intensity_morphometry": True}}
    with (
        pytest.warns(DataNote),
        pytest.raises(ValueError, match="--intensity-morphometry.*not a number"),
    ):
        cli_measure.measure_volume(masked_file, **args, **VOLUME)
    assert cli_measure.measure_volume(cropped_file, **args, **VOLUME)["depth_span_um"] > 0


def _tube(centre_x: int) -> np.ndarray:
    rng = np.random.default_rng(1)
    radius = np.hypot(*(np.mgrid[:200, :200] - np.array([100, centre_x])[:, None, None]))
    wall = (radius < 60) & (radius > 35)
    return (40 + 8 * rng.standard_normal((200, 200)) + 300 * wall).astype(np.float32)


def test_ring_refuses_a_tube_the_unmeasured_columns_cut(tmp_path):
    masked_file, _ = _pair(tmp_path, _tube(centre_x=60), "YX")  # reaches into the NaN columns
    args = ARGS_2D | {"analyses": {"ring": True}}
    with pytest.warns(DataNote), pytest.raises(ValueError, match="tube.*not a number"):
        cli_measure.measure_image(masked_file, **args, **FILE)


def test_ring_is_of_the_wall_in_the_measured_pixels(tmp_path):
    full = _tube(centre_x=130)  # a tube clear of the NaN columns
    masked_file, cropped_file = _pair(tmp_path, full, "YX")
    args = ARGS_2D | {"analyses": {"ring": True}}
    with pytest.warns(DataNote):
        masked = cli_measure.measure_image(masked_file, **args, **FILE)
    cropped = cli_measure.measure_image(cropped_file, **args, **FILE)
    for column in report.OPTIONAL_METRICS["ring"]:
        assert masked[column] == pytest.approx(cropped[column], rel=0.02), column
    assert masked["ring_lumen_present"] == 1


# The per-object spacing analyses and the ring, on a field with a NaN gap.
def _blobs(shape=(200, 200), seed=0) -> np.ndarray:
    """Bright discs on a jittered lattice, clear of one another, of the NaN columns and of every
    other border, so the masked and the cropped field segment to the same objects."""
    rng = np.random.default_rng(seed)
    img = 40 + 8 * rng.standard_normal(shape)
    yy, xx = np.mgrid[: shape[0], : shape[1]]
    for cy in range(20, shape[0] - 19, 30):
        for cx in range(GAP + 25, 176, 30):
            y, x = np.array([cy, cx]) + rng.integers(-5, 6, 2)
            img[(yy - y) ** 2 + (xx - x) ** 2 < 7**2] += 300
    return img.astype(np.float32)


def _counted(measure, folder, full, axes, **analyses):
    masked_file, cropped_file = _pair(folder, full, axes)
    args = (ARGS_2D if axes == "YX" else ARGS_3D) | {"count_objects": True, "analyses": analyses}
    shared = FILE if axes == "YX" else VOLUME
    with pytest.warns(DataNote):
        masked = measure(masked_file, **args, **shared)
    return masked, measure(cropped_file, **args, **shared)


def _same(masked, cropped, columns):
    # the filled gap moves an object's edge by a pixel at most (rel 1e-3, more for a small
    # resultant length), enough to put one object across a radial shell edge; the whole-field
    # centre and area they replace were 10% off
    for column in columns:
        one_object = 1.5 / masked["n_objects"] if "shell" in column else 0.0
        expect = pytest.approx(cropped[column], rel=1e-2, abs=one_object, nan_ok=True)
        assert masked[column] == expect, column


def test_object_spacing_is_of_the_objects_alone(tmp_path):
    masked, cropped = _counted(
        cli_measure.measure_image, tmp_path, _blobs(), "YX", object_spacing=True
    )
    assert masked["n_objects"] == cropped["n_objects"] >= 10
    _same(masked, cropped, report.OPTIONAL_METRICS["object_spacing"])


def test_radial_image_centre_is_the_centre_of_the_measured_region(tmp_path):
    masked, cropped = _counted(
        cli_measure.measure_image, tmp_path / "plane", _blobs(), "YX", radial_centre="image"
    )
    _same(masked, cropped, report.OPTIONAL_METRICS["radial_centre"])
    stack = np.stack([_blobs((80, 200), seed=1)] * 4)
    masked, cropped = _counted(
        cli_measure.measure_volume, tmp_path / "volume", stack, "ZYX", radial_centre="image"
    )
    _same(masked, cropped, report.OPTIONAL_METRICS["radial_centre"])


def test_radial_image_centre_refuses_a_centre_that_is_not_measured():
    valid = np.ones((64, 64), bool)
    valid[16:48, 16:48] = False  # a measured frame around a hole: its centre is not measured
    labels = np.zeros((64, 64), int)
    labels[2:6, 2:6] = 1
    meta = {"voxel_size_um": (1.0, 1.0)}
    with pytest.raises(ValueError, match="--radial-centre image.*--radial-centre objects"):
        cli_objects.object_analyses(labels, meta, None, {"radial_centre": "image"}, valid)
    around = cli_objects.object_analyses(labels, meta, None, {"radial_centre": "objects"}, valid)
    assert around[report.OPTIONAL_METRICS["radial_centre"][0]] == 0.0


def test_object_homogeneity_counts_the_measured_tiles_only(tmp_path):
    # one disc at the middle of each of 8x8 tiles, on a noisy floor (two values only would be a mask)
    img = (40 + np.random.default_rng(0).standard_normal((200, 200))).astype(np.float32)
    yy, xx = np.mgrid[:200, :200]
    for cy, cx in np.ndindex(8, 8):
        img[(yy - (25 * cy + 12)) ** 2 + (xx - (25 * cx + 12)) ** 2 < 7**2] += 300
    masked, _ = _counted(cli_measure.measure_image, tmp_path, img, "YX", object_homogeneity=True)
    # 48 tiles lie wholly in the measured columns, one object each: even, not 16 empty of 64
    assert masked["n_objects"] == 48
    for column in report.OPTIONAL_METRICS["object_homogeneity"]:
        assert masked[column] == pytest.approx(0.0, abs=1e-9), column


def test_object_homogeneity_needs_two_measured_tiles():
    valid = np.zeros((64, 64), bool)
    valid[:8, :8] = True  # one whole tile of the 8x8 grid
    h = objects.centroid_homogeneity(np.array([[4.0, 4.0]]), (64, 64), 8, valid)
    assert np.isnan(h["centroid_gini"]) and np.isnan(h["centroid_cv"])


def test_point_pattern_clark_evans_is_of_the_measured_area(tmp_path):
    masked, cropped = _counted(
        cli_measure.measure_image, tmp_path, _blobs(), "YX", point_pattern=True
    )
    assert masked["n_objects"] == cropped["n_objects"] >= point_patterns.MIN_POINTS
    _same(masked, cropped, ["clark_evans_field"])


def test_ring_refuses_a_tube_the_image_border_cuts(tmp_path):
    tifffile.imwrite(tmp_path / "cut.tif", _tube(centre_x=170))  # reaches past x = 199
    args = ARGS_2D | {"analyses": {"ring": True}}
    with pytest.raises(ValueError, match="tube.*image border"):
        cli_measure.measure_image(tmp_path / "cut.tif", **args, **FILE)


# The edge of the measured region is neutral: the blur, the background subtraction and the
# 3D opening of a masked field give what the same pixels cropped give.
def _blurred_seg(**more) -> dict:
    seg = {"sigma": 1.0, "bg_radius": 0, "threshold": "li", "threshold_scale": 1.0}
    return seg | {"min_size": 0, "opening": "none"} | more


@pytest.mark.parametrize("bg_radius", [0, 8])
def test_the_blur_and_background_subtraction_do_not_see_the_masked_edge(bg_radius):
    full, seg = _field(), _blurred_seg(bg_radius=bg_radius)
    with pytest.warns(DataNote):
        _, masked = cli_measure.segment_with_options(_masked(full), **seg)
    _, cropped = cli_measure.segment_with_options(full[:, GAP:], **seg)
    assert masked[:, GAP:].mean() == pytest.approx(cropped.mean(), rel=0.01)
    assert (masked[:, GAP:] != cropped).mean() < 0.01


def test_the_blur_is_of_the_measured_voxels_only():
    ramp = np.tile(np.linspace(200, 100, 30, dtype=np.float32), (40, 1))
    padded = np.concatenate([np.full((40, 12), np.nan, np.float32), ramp], axis=1)
    seg = _blurred_seg(sigma=2.0)
    with pytest.warns(DataNote):
        blurred, _ = cli_measure.segment_with_options(padded, **seg)
    cropped, _ = cli_measure.segment_with_options(ramp, **seg)
    assert np.abs(blurred[:, 12:] - cropped).max() < 5  # the minimum fill pulled the edge ~40 down


def test_the_3d_opening_does_not_erode_at_the_masked_edge():
    stack, seg = _stack(), SEG | {"opening": "ball", "min_size": 0}
    with pytest.warns(DataNote):
        _, masked = cli_measure.segment_with_options(_masked(stack), **seg)
    _, cropped = cli_measure.segment_with_options(stack[..., GAP:], **seg)
    assert np.array_equal(masked[..., GAP:], cropped)


def test_a_field_with_almost_nothing_measured_is_refused():
    rng = np.random.default_rng(0)
    img = np.full((100, 100), np.nan, np.float32)
    img[:4, :4] = rng.uniform(0, 100, (4, 4))  # 16 measured pixels
    seg = _blurred_seg()
    with pytest.raises(ValueError, match="measured region is too small") as refused:
        cli_measure.segment_with_options(img, **seg)
    assert "16 of the 10000" in str(refused.value) and "--min-size" not in str(refused.value)
    side = int(segment.MIN_MEASURED**0.5)
    img[:side, :side] = rng.uniform(0, 100, (side, side))  # as many as the floor asks
    with pytest.warns(DataNote):
        cli_measure.segment_with_options(img, **seg)

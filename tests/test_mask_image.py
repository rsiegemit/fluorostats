"""A channel that holds exactly two values is a segmentation already (a mask exported from
another tool): it is measured as given, not thresholded again, and never called saturated."""

import warnings

import numpy as np
import pytest
import tifffile

from fluorostats import cli_measure, io, qc
from fluorostats.notes import DataNote

SEG = {"threshold": "li", "threshold_scale": 1.0, "min_size": 64, "sigma": 1.0, "bg_radius": 0}
ARGS_2D = {"ch_override": None, "overlay_dir": None, "input_root": None, "auto_crop": False}


def _mask() -> np.ndarray:
    """Four discs, a one-pixel line (the blur and the opening erase it) and a 4-pixel speck
    (under --min-size): all of it is the mask."""
    yy, xx = np.mgrid[:128, :128]
    mask = np.zeros((128, 128), bool)
    for cy, cx in ((30, 30), (40, 90), (95, 60), (100, 105)):
        mask |= (yy - cy) ** 2 + (xx - cx) ** 2 < 14**2
    mask[5, 10:120] = True
    mask[120:122, 3:5] = True
    return mask


def _codes(caught) -> list[str]:
    return [w.message.code for w in caught if isinstance(w.message, DataNote)]


ENCODINGS = {
    "bool": lambda m: m,
    "uint8_0_1": lambda m: m.astype(np.uint8),
    "uint8_0_255": lambda m: m.astype(np.uint8) * 255,
    "uint16_0_4095": lambda m: m.astype(np.uint16) * 4095,
    "float32_0_1": lambda m: m.astype(np.float32),
}


@pytest.mark.parametrize("name", ENCODINGS)
def test_a_two_valued_image_is_measured_as_the_mask_it_is(tmp_path, name):
    mask = _mask()
    tifffile.imwrite(tmp_path / "mask.tif", ENCODINGS[name](mask))
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        got = cli_measure.measure_image(tmp_path / "mask.tif", **ARGS_2D, **SEG)
    assert got["area_fraction"] == pytest.approx(mask.mean(), abs=1e-12)
    assert "read_as_mask" in _codes(caught)
    assert "saturated" not in _codes(caught)


def test_a_two_valued_stack_is_measured_as_given_in_3d():
    mask = np.repeat(_mask()[None], 4, axis=0)  # the default 3D opening would erase the line
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": ["GFP"]}
    seg = SEG | {"opening": "ball"}
    args = {"ch_override": None, "no_skeleton": True, "prune": False, "min_branch_length": 5.0}
    with pytest.warns(DataNote, match="only two values"):
        got, *_ = cli_measure.measure_loaded_volume(
            mask[None].astype(np.uint8) * 255, meta, **args, **seg
        )
    assert got["volume_fraction"] == pytest.approx(mask.mean(), abs=1e-12)


def test_a_two_valued_field_with_voxels_that_are_not_a_number_is_a_mask_of_the_others():
    mask = _mask().astype(np.float32)
    mask[:, :40] = np.nan
    with pytest.warns(DataNote) as caught:
        _, found = cli_measure.segment_with_options(mask, **SEG, opening="ball")
    assert "read_as_mask" in _codes(caught)
    assert np.array_equal(found, _mask() & (np.arange(128) >= 40))


def test_a_noisy_picture_is_thresholded():
    # three values in clean regions are a label image (below); noise is a picture
    noise = np.random.default_rng(1).integers(0, 20, (128, 128))
    picture = (_mask() * 200 + noise).astype(np.uint8)
    picture[60:70, 60:70] = 100
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        cli_measure.segment_with_options(picture, **SEG)
    assert "read_as_mask" not in _codes(caught)


def test_two_values_are_not_called_saturated_but_a_saturated_picture_still_is(tmp_path):
    for name, image, said in (
        ("mask", _mask().astype(np.uint8) * 255, False),
        ("picture", np.where(_mask(), 255, np.arange(128) % 90).astype(np.uint8), True),
    ):
        tifffile.imwrite(tmp_path / f"{name}.tif", image)
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            io.load_image(tmp_path / f"{name}.tif")
        assert ("saturated" in _codes(caught)) is said, name
    assert qc.two_values(np.array([[3, 3], [9, 3]])) == (3.0, 9.0)
    assert qc.two_values(np.array([[3, 3], [3, 3]])) is None


def test_a_masked_mask_raises_no_numpy_warning_and_says_nan_once(tmp_path):
    # Regression (r25 NL-J): "Mean of empty slice" and "invalid value encountered in divide"
    # from the auto-crop, and the NaN share said twice per file
    mask = _mask().astype(np.float32)
    mask[:, :40] = np.nan
    tifffile.imwrite(tmp_path / "masked.tif", mask)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        cli_measure.measure_image(tmp_path / "masked.tif", **{**ARGS_2D, "auto_crop": True}, **SEG)
    assert [str(w.message) for w in caught if not isinstance(w.message, DataNote)] == []
    assert _codes(caught).count("nan") == 1
    assert "read_as_mask" in _codes(caught)


def _labels(classes: bool = False) -> np.ndarray:
    """Five discs, each with its own id (a segmenter's instances), or, as ``classes``, with
    the ids 1 and 2 (a trainable segmenter's classes: several regions to an id)."""
    yy, xx = np.mgrid[:128, :128]
    labels = np.zeros((128, 128), np.uint16)
    for i, (cy, cx) in enumerate(((30, 30), (40, 90), (95, 60), (100, 105), (64, 64)), start=1):
        labels[(yy - cy) ** 2 + (xx - cx) ** 2 < 12**2] = (1 + i % 2) if classes else i
    return labels


@pytest.mark.parametrize("classes", [False, True], ids=["instances", "three_values"])
def test_a_label_image_is_measured_as_the_mask_of_its_ids(tmp_path, classes):
    # Regression (r25 NL-I, N25): ids 0..N were smoothed and thresholded as a photograph
    # (area +4 % to +21 %), with no word
    labels = _labels(classes)
    tifffile.imwrite(tmp_path / "labels.tif", labels)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        got = cli_measure.measure_image(tmp_path / "labels.tif", **ARGS_2D, **SEG)
    assert got["area_fraction"] == pytest.approx((labels > 0).mean(), abs=1e-12)
    said = [str(w.message) for w in caught if isinstance(w.message, DataNote)]
    assert any("label image" in s and "read as a mask" in s for s in said)
    assert "read_as_mask" in _codes(caught)


def test_a_label_stack_is_measured_as_the_mask_of_its_ids_in_3d():
    labels = np.repeat(_labels()[None], 4, axis=0)
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": ["GFP"]}
    args = {"ch_override": None, "no_skeleton": True, "prune": False, "min_branch_length": 5.0}
    with pytest.warns(DataNote, match="label image"):
        got, *_ = cli_measure.measure_loaded_volume(
            labels[None], meta, **args, **SEG, opening="ball"
        )
    assert got["volume_fraction"] == pytest.approx((labels > 0).mean(), abs=1e-12)


def test_a_photograph_with_a_zero_in_it_is_not_a_label_image():
    rng = np.random.default_rng(0)
    yy, xx = np.mgrid[:128, :128]
    blob = 400.0 * np.exp(-((yy - 64) ** 2 + (xx - 64) ** 2) / (2 * 20.0**2))
    for scale in (1, 30):  # a dim 8-bit-like frame and a 12-bit one: both speckled
        picture = rng.poisson(blob * scale / 8 + 3 * scale).astype(np.uint16)
        picture[0, 0] = 0
        assert qc.label_ids(picture) is None
    assert qc.label_ids(_labels()) == 5
    assert qc.label_ids(_labels().astype(np.float32)) is None  # whole numbers, but a float
    assert qc.label_ids(_labels() + 1) is None  # ids do not start at 0: no background

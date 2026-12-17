"""A channel that holds exactly two values is a segmentation already (a mask exported from
another tool): it is measured as given, not thresholded again, and never called saturated.
A label or class image is measured as the mask of its ids only when the user says so
(``channel_is_labels``, ``--channel-is-labels``); otherwise it is thresholded, with a hint."""

import warnings

import numpy as np
import pytest
import tifffile
from PIL import Image
from scipy import ndimage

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


def _cells(n: int, seed: int = 0, size: int = 256) -> np.ndarray:
    """A segmenter's output: ``n`` cells, each the part of its Voronoi territory within a
    radius of its seed, ids 1..n in the order the seeds were drawn (cellpose-style)."""
    rng = np.random.default_rng(seed)
    seeds = rng.integers(0, size, (n, 2))
    yy, xx = np.mgrid[:size, :size]
    d2 = (yy[..., None] - seeds[:, 0]) ** 2 + (xx[..., None] - seeds[:, 1]) ** 2
    labels = d2.argmin(-1) + 1
    labels[d2.min(-1) > rng.uniform(12, 20) ** 2] = 0
    return labels.astype(np.uint16)


def _tiles(per_side: int = 6, side: int = 20) -> np.ndarray:
    """Touching cells numbered along the rows (a watershed of seeds taken in raster order):
    a neighbour is often the next id, which a photograph's bands are as well."""
    ids = np.arange(1, per_side**2 + 1, dtype=np.uint16).reshape(per_side, per_side)
    return np.pad(np.kron(ids, np.ones((side, side), np.uint16)), 8)


def _measure(path, **over):
    """``measure_image`` on a file: its measurements and the note codes it raised."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        got = cli_measure.measure_image(path, **{**ARGS_2D, **SEG, **over})
    return got, _codes(caught)


@pytest.mark.parametrize(
    "labels",
    [_labels(), _labels(classes=True), _cells(64), _cells(300), _cells(40, size=96), _tiles()],
    ids=["five_discs", "two_classes", "cells_64", "cells_300", "cells_40_tight", "touching_tiles"],
)
@pytest.mark.parametrize("dtype", [np.uint16, np.int32, np.float32, np.float64])
def test_a_label_image_is_measured_as_the_mask_of_its_ids(tmp_path, labels, dtype):
    # Regression (r25 NL-I, N25): ids 0..N were smoothed and thresholded as a photograph
    # (area +4 % to +21 %), with no word. Float labels (r27 NL-N, +9 % to +22 %) likewise
    labels = labels.astype(dtype)
    tifffile.imwrite(tmp_path / "labels.tif", labels)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        got = cli_measure.measure_image(
            tmp_path / "labels.tif", **ARGS_2D, **SEG, channel_is_labels=True
        )
    assert got["area_fraction"] == pytest.approx((labels > 0).mean(), abs=1e-12)
    said = [str(w.message) for w in caught if isinstance(w.message, DataNote)]
    assert any("read as a label image" in s for s in said)
    assert "read_as_mask" in _codes(caught)
    assert {"size_limit", "looks_like_labels"}.isdisjoint(_codes(caught))


@pytest.mark.parametrize(
    "labels",
    [_labels(), _labels(classes=True), _cells(64), _cells(300), _cells(40, size=96), _tiles()],
    ids=["five_discs", "two_classes", "cells_64", "cells_300", "cells_40_tight", "touching_tiles"],
)
def test_without_the_option_a_label_image_is_thresholded_and_hinted(tmp_path, labels):
    # Owner decision (2026-12-15): label images are asked, not guessed. The look of one is a
    # hint (a false hint is harmless), never a reading
    tifffile.imwrite(tmp_path / "labels.tif", labels)
    got, codes = _measure(tmp_path / "labels.tif")
    assert "read_as_mask" not in codes and "looks_like_labels" in codes
    assert got["area_fraction"] != pytest.approx((labels > 0).mean(), abs=1e-3)  # smoothed, cut
    with warnings.catch_warnings(record=True) as caught:  # the note says which switch, as a field
        warnings.simplefilter("always")
        cli_measure.measure_image(tmp_path / "labels.tif", **{**ARGS_2D, **SEG})
    (hint,) = [w.message for w in caught if getattr(w.message, "code", "") == "looks_like_labels"]
    assert hint.fields["switch"] == "--channel-is-labels"


def test_a_class_image_of_many_objects_per_class_is_the_mask_with_the_option(tmp_path):
    # Regression (r29 NL-P, R1): classes 0/1/2 with several blobs each were measured as a picture
    classes = np.zeros((128, 128), np.uint8)
    yy, xx = np.mgrid[:128, :128]
    for i, (cy, cx) in enumerate(((20, 20), (20, 70), (60, 30), (70, 90), (100, 40), (105, 100))):
        classes[(yy - cy) ** 2 + (xx - cx) ** 2 < 11**2] = 1 + i % 2
    tifffile.imwrite(tmp_path / "classes.tif", classes)
    truth = (classes > 0).mean()
    got, codes = _measure(tmp_path / "classes.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx(truth, abs=1e-12) and "read_as_mask" in codes
    got, codes = _measure(tmp_path / "classes.tif")
    assert got["area_fraction"] != pytest.approx(truth, abs=1e-3)
    assert "read_as_mask" not in codes and "looks_like_labels" in codes


def test_a_sparse_16_bit_intensity_image_is_thresholded_not_read_as_labels(tmp_path):
    # Regression (r29 NL-Q): a raw image times a mask (clear outside) was read as labels
    rng = np.random.default_rng(3)
    yy, xx = np.mgrid[:256, :256]
    mask = np.zeros((256, 256), bool)
    for cy, cx in rng.integers(20, 236, (5, 2)):
        mask |= (yy - cy) ** 2 + (xx - cx) ** 2 < 7**2
    raw = rng.integers(20000, 60000, (256, 256))
    tifffile.imwrite(tmp_path / "masked.tif", (raw * mask).astype(np.uint16))
    _, codes = _measure(tmp_path / "masked.tif")
    assert "read_as_mask" not in codes  # a hint is allowed, a reading is not
    got, codes = _measure(tmp_path / "masked.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx(mask.mean(), abs=1e-12)


def test_a_few_touching_cells_numbered_in_a_row_still_look_like_labels():
    # Regression (r29 N33): ids one apart over one or two touching pairs read as a photograph's bands
    assert qc.label_ids(_tiles(per_side=3)) == 9
    assert qc.label_ids(_tiles(per_side=6)) == 36


def test_a_label_image_with_a_negative_background_is_the_mask_of_what_is_above_it(tmp_path):
    # Regression (r29 N35): background -1 was thresholded as a photograph
    labels = _cells(64).astype(np.int32)
    labels[labels == 0] = -1
    tifffile.imwrite(tmp_path / "negative.tif", labels)
    got, codes = _measure(tmp_path / "negative.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx((labels > -1).mean(), abs=1e-12)
    assert "read_as_mask" in codes


def _label_notes(path) -> list:
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        cli_measure.measure_image(path, **{**ARGS_2D, **SEG, "channel_is_labels": True})
    return [w.message for w in caught if getattr(w.message, "code", "") == "read_as_mask"]


def _label_note(path) -> str:
    """The text of the note a label-image reading (``--channel-is-labels``) makes of a file."""
    (said,) = _label_notes(path)
    return str(said)


def _asks_right_channel(path) -> bool:
    """The note's ``right_channel`` field: a reader takes it, never parses the question out of the text."""
    (said,) = _label_notes(path)
    return said.fields["right_channel"]


def test_a_class_image_with_no_zero_takes_its_lowest_value_as_the_background(tmp_path):
    # Regression (r31 newlab NL-S): classes 1..3 (min 1) were all foreground, 100 %
    classes = np.ones((128, 128), np.uint8)
    classes[20:60, 20:100] = 2
    classes[70:120, 30:70] = 3
    tifffile.imwrite(tmp_path / "classes.tif", classes)
    got, _ = _measure(tmp_path / "classes.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx((classes > 1).mean(), abs=1e-12)
    said = _label_note(tmp_path / "classes.tif")
    assert "no pixel is 0: the lowest value, 1, was taken as background" in said
    assert "nearly every pixel" not in said  # 32 % foreground


def test_a_channel_that_is_nearly_all_foreground_asks_whether_it_is_the_right_channel(tmp_path):
    # Regression (r31 newlab NL-S): a picture given as labels (a wrong --channel) read 0.9997
    picture = np.random.default_rng(2).integers(100, 4000, (128, 128)).astype(np.uint16)
    tifffile.imwrite(tmp_path / "picture.tif", picture)
    got, _ = _measure(tmp_path / "picture.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx((picture > picture.min()).mean(), abs=1e-12)
    said = _label_note(tmp_path / "picture.tif")
    assert f"the lowest value, {picture.min()}, was taken as background" in said
    assert "nearly every pixel is a labelled object: is this the right channel?" in said
    assert _asks_right_channel(tmp_path / "picture.tif") is True


def test_a_picture_given_as_labels_asks_whether_it_is_the_right_channel(tmp_path):
    # Regression (r33 newlab NL-T): a sparse picture read 0.72 / a float picture 0.015 as labels,
    # with only the "as asked" note
    rng = np.random.default_rng(5)
    sparse = rng.poisson(0.9, (128, 128)).astype(np.uint16)  # many zeros, small counts: no objects
    tifffile.imwrite(tmp_path / "sparse.tif", sparse)
    said = _label_note(tmp_path / "sparse.tif")
    assert "do not look like numbered objects" in said and "nearly every pixel" not in said
    assert _asks_right_channel(tmp_path / "sparse.tif") is True
    floats = (rng.random((128, 128)) * (rng.random((128, 128)) > 0.98)).astype(np.float32)
    tifffile.imwrite(tmp_path / "floats.tif", floats)
    assert "do not look like numbered objects" in _label_note(tmp_path / "floats.tif")
    # numbered objects, and classes from 1, are what the switch is for: no question
    tifffile.imwrite(tmp_path / "cells.tif", _cells(64).astype(np.uint16))
    assert "right channel" not in _label_note(tmp_path / "cells.tif")
    assert _asks_right_channel(tmp_path / "cells.tif") is False


def test_a_void_below_zero_is_not_foreground_when_the_background_is_zero(tmp_path):
    # Regression (r31 newlab NL-S): a -1 void moved the floor to -1 and the 0 background counted
    labels = _cells(64).astype(np.int32)
    labels[:6] = -1  # a registration's void border
    tifffile.imwrite(tmp_path / "void.tif", labels)
    got, _ = _measure(tmp_path / "void.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx((labels > 0).mean(), abs=1e-12)
    said = _label_note(tmp_path / "void.tif")
    assert "every pixel above 0 is foreground" in said
    assert "no pixel is 0" not in said and "nearly every pixel" not in said


@pytest.mark.parametrize("switch", [False, True])
def test_a_two_valued_channel_is_a_mask_of_its_higher_value_with_or_without_the_switch(
    tmp_path, switch
):
    # Regression (r31 synthetic N39): a {5, 9} mask read as area 1.0 with the switch, every
    # value above 0 being foreground
    mask = _mask()
    tifffile.imwrite(tmp_path / "mask.tif", np.where(mask, 9, 5).astype(np.uint8))
    got, codes = _measure(tmp_path / "mask.tif", channel_is_labels=switch)
    assert got["area_fraction"] == pytest.approx(mask.mean(), abs=1e-12)
    assert "read_as_mask" in codes
    pair = np.array([[5, 9], [9, 5]])
    assert qc.read_as_mask(pair, channel_is_labels=switch).tolist() == [
        [False, True],
        [True, False],
    ]


def test_the_lowest_value_is_named_when_the_background_is_below_zero(tmp_path):
    labels = _cells(64).astype(np.int32)
    labels[labels == 0] = -1
    tifffile.imwrite(tmp_path / "negative.tif", labels)
    said = _label_note(tmp_path / "negative.tif")
    assert "no pixel is 0: the lowest value, -1, was taken as background" in said


def test_a_label_image_with_a_negative_background_gets_the_hint(tmp_path):
    # Regression (r31 synthetic N35/N40): `label_ids` needed a 0 background, so a -1 one (and a
    # -1 void beside a 0) got no hint, only "values go down to -1"
    for name, make in (
        ("background", lambda a: np.where(a == 0, -1, a)),
        ("void", lambda a: np.where(np.arange(a.shape[0])[:, None] < 6, -1, a)),
    ):
        labels = make(_cells(64).astype(np.int32))
        assert qc.label_ids(labels) == labels.max(), name
        tifffile.imwrite(tmp_path / f"{name}.tif", labels)
        _, codes = _measure(tmp_path / f"{name}.tif")
        assert "looks_like_labels" in codes and "read_as_mask" not in codes, name


def test_a_picture_with_an_offset_floor_or_a_deeper_negative_is_not_a_label_hint():
    rng = np.random.default_rng(5)
    assert qc.label_ids(rng.integers(100, 160, (64, 64)).astype(np.int32)) is None
    cells = _cells(64).astype(np.int32)
    assert qc.label_ids(np.where(cells == 0, -5, cells)) is None


def test_the_hint_names_the_switch_it_is_given():
    with pytest.warns(DataNote, match=r"say so \(seg.dead_is_labels\)"):
        qc.hint_labels(_cells(64), switch="seg.dead_is_labels")


def test_the_hint_names_the_option(tmp_path):
    tifffile.imwrite(tmp_path / "labels.tif", _cells(64))
    with pytest.warns(DataNote, match="--channel-is-labels"):
        cli_measure.measure_image(tmp_path / "labels.tif", **ARGS_2D, **SEG)


def test_labels_of_objects_under_16_px_are_a_mask_too(tmp_path):
    # Regression (r27 NL-O): 3 x 3 px objects were measured as intensity (75 % to 100 % low),
    # and the note blamed --min-size
    labels = np.zeros((128, 128), np.uint16)
    for i, (y, x) in enumerate(np.ndindex(7, 7), start=1):
        labels[10 + 16 * y : 13 + 16 * y, 10 + 16 * x : 13 + 16 * x] = i
    tifffile.imwrite(tmp_path / "puncta.tif", labels)
    got, codes = _measure(tmp_path / "puncta.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx((labels > 0).mean(), abs=1e-12)
    assert "read_as_mask" in codes and "size_limit" not in codes


def test_a_float_label_image_with_a_masked_border_is_a_mask(tmp_path):
    labels = _cells(64).astype(np.float32)
    labels[:, :30] = np.nan  # outside a registered field: neither foreground nor counted
    tifffile.imwrite(tmp_path / "masked.tif", labels)
    got, codes = _measure(tmp_path / "masked.tif", channel_is_labels=True)
    assert got["area_fraction"] == pytest.approx(np.nansum(labels > 0) / (256 * 226), abs=1e-12)
    assert "read_as_mask" in codes


def test_a_label_stack_is_measured_as_the_mask_of_its_ids_in_3d():
    labels = np.repeat(_labels()[None], 4, axis=0)
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": ["GFP"]}
    args = {"ch_override": None, "no_skeleton": True, "prune": False, "min_branch_length": 5.0}
    with pytest.warns(DataNote, match="read as a label image"):
        got, *_ = cli_measure.measure_loaded_volume(
            labels[None], meta, **args, **SEG, opening="ball", channel_is_labels=True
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
    assert qc.label_ids(_labels() + 1) is None  # ids do not start at 0: no background


def test_a_float_is_a_label_image_only_when_every_value_is_a_whole_number():
    labels = _labels()
    assert qc.label_ids(labels.astype(np.float32)) == 5
    assert qc.label_ids(labels.astype(np.float64)) == 5
    assert qc.label_ids(labels * np.float32(0.5)) is None  # 0.5, 1.0, 1.5 ...
    with_inf = labels.astype(np.float32)
    with_inf[0, 0] = np.inf
    assert qc.label_ids(with_inf) is None


def test_two_objects_are_a_label_image_and_one_id_is_a_mask():
    # Regression (r25 N25): a three-valued label image (0, 1, 2) was thresholded like a photograph
    two = _labels() * (_labels() < 3)
    assert qc.label_ids(two) == 2
    assert qc.label_ids(two // 2) is None  # one id: two values, a mask (`qc.two_values`)


def _micrograph(
    seed: int, peak: float, sigma: float, blobs: int = 40, dtype=np.uint8, size: int = 256
) -> np.ndarray:
    """Blobs with photon noise and a zero background, smoothed, then quantised to ``dtype``."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[:size, :size]
    scene = np.zeros((size, size))
    for _ in range(blobs):
        cy, cx = rng.integers(0, size, 2)
        r = rng.uniform(5, 18)
        scene += rng.uniform(0.3, 1.0) * np.exp(-((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * r**2))
    noisy = rng.poisson(scene / scene.max() * peak).astype(float)
    smooth = ndimage.gaussian_filter(noisy, sigma) if sigma else noisy
    return np.clip(np.rint(smooth), 0, np.iinfo(dtype).max).astype(dtype)


def _one_blob(peak: int, size: int = 256) -> np.ndarray:
    """A single smooth object, noise-free (rendered, or averaged down): one region a level."""
    yy, xx = np.mgrid[:size, :size]
    blob = peak * np.exp(-((yy - 130) ** 2 + (xx - 120) ** 2) / (2 * 40.0**2))
    return np.rint(blob).astype(np.uint8)


def _jpeg(path, picture: np.ndarray, quality: int) -> np.ndarray:
    Image.fromarray(picture).save(path, quality=quality)
    return np.array(Image.open(path))


PHOTOGRAPHS = {
    "dim_8bit_smoothed": lambda: _micrograph(0, 20, 1.5),
    "dim_8bit_smoothed_more": lambda: _micrograph(1, 8, 2.0),
    "dim_8bit_peak_5": lambda: _micrograph(2, 5, 2.0),
    "dim_8bit_peak_10": lambda: _micrograph(3, 10, 1.5),
    "dim_8bit_one_cell": lambda: _micrograph(4, 20, 2.0, blobs=1),
    "dim_8bit_two_cells": lambda: _micrograph(5, 8, 3.0, blobs=2),
    "twelve_bit_smoothed": lambda: _micrograph(6, 30, 2.0, dtype=np.uint16),
    "twelve_bit_dim": lambda: _micrograph(7, 60, 1.0, dtype=np.uint16),
    "smoothed_and_quantised": lambda: _one_blob(20),
    "vignetting_only": lambda: np.tile(np.linspace(0, 40, 256).round(), (256, 1)).astype(np.uint8),
}


@pytest.mark.parametrize("name", PHOTOGRAPHS)
def test_an_intensity_image_is_never_read_as_a_mask_of_ids(tmp_path, name):
    # Regression (r27 NL-M): dim smoothed 8-bit images were read as masks (area 0.14 -> 0.63)
    picture = PHOTOGRAPHS[name]()
    if picture.max() > qc.LABEL_CLASSES:  # fewer levels are a class image's as well: a hint
        assert qc.label_ids(picture) is None
    tifffile.imwrite(tmp_path / "photo.tif", picture)
    got, codes = _measure(tmp_path / "photo.tif")
    assert "read_as_mask" not in codes
    assert 0 < got["area_fraction"] < 1


def test_a_posterised_picture_gets_the_hint_and_is_thresholded(tmp_path):
    # four levels in large regions are a class image as well as a picture: the hint says both
    picture = _one_blob(4)
    assert qc.label_ids(picture) == 4
    tifffile.imwrite(tmp_path / "posterised.tif", picture)
    got, codes = _measure(tmp_path / "posterised.tif")
    assert "read_as_mask" not in codes and "looks_like_labels" in codes


JPEG_SOURCES = {
    "bright_micrograph": lambda: _micrograph(8, 200, 1.0),
    "dim_micrograph": lambda: _micrograph(9, 30, 1.0),
    "label_image": lambda: _cells(64).astype(np.uint8),  # no picture of ids is the ids
}


@pytest.mark.parametrize("quality", [1, 3, 5, 10, 25, 50, 75, 95])
@pytest.mark.parametrize("source", JPEG_SOURCES)
def test_a_lossy_jpeg_is_never_a_label_image(tmp_path, quality, source):
    assert qc.label_ids(_jpeg(tmp_path / "frame.jpg", JPEG_SOURCES[source](), quality)) is None


@pytest.mark.parametrize("quality", [10, 50])
@pytest.mark.parametrize("source", JPEG_SOURCES)
def test_a_lossy_jpeg_is_thresholded_not_read_as_a_mask(tmp_path, quality, source):
    # Regression (r27 NL-M): JPEG quality 10 of a micrograph was read as a mask (0.037 -> 0.995)
    _jpeg(tmp_path / "frame.jpg", JPEG_SOURCES[source](), quality)
    got, codes = _measure(tmp_path / "frame.jpg")
    assert "read_as_mask" not in codes and "lossy" in codes
    assert got["area_fraction"] < 0.9


def test_a_channel_of_no_numbers_is_no_label_image():
    # a boolean channel is a mask (two values), never a label image of ids
    assert qc.label_ids(np.zeros((8, 8), bool)) is None


def test_a_masked_16_bit_picture_is_never_hinted_as_a_label_image():
    # r35 newlab NL-U: a Poisson picture times a sparse mask has about one id to a pixel and one
    # pixel to a region, so it passed as "each in regions of its own" on some files and not others
    for seed, density in enumerate((0.04, 0.08, 0.12, 0.2)):
        rng = np.random.default_rng(seed)
        masked = rng.poisson(20000, (96, 96)) * (rng.random((96, 96)) < density)
        assert qc.label_ids(masked.astype(np.uint16)) is None, density
    assert qc.label_ids(_tiles(per_side=3)) == 9  # a region of several pixels is an object


def test_a_right_channel_question_names_the_channel_it_is_about():
    # r35 synthetic N49: with both Live/Dead switches on and only the dead one wrong, the note named no channel
    nearly_all = np.full((16, 16), 3, np.uint8)
    nearly_all[0, :2] = (0, 5)  # three values: not a mask
    with pytest.warns(DataNote) as caught:
        qc.read_as_mask(nearly_all, channel_is_labels=True, which="dead")
        qc.read_as_mask(nearly_all, channel_is_labels=True)
    assert [w.message.fields["channel"] for w in caught] == ["dead", None]  # type: ignore[union-attr]
    # the text says it too, so a reader of the note alone (Explore, the log) can tell the two apart (r38 synthetic N49)
    named, unnamed = (str(w.message) for w in caught)
    assert named.endswith("is the dead channel the right one?")
    assert unnamed.endswith("is this the right channel?")
    # and from its start (r40 synthetic L-1: both channels' lines opened "this channel was read ...")
    assert named.startswith("the dead channel was read as a label image")
    assert unnamed.startswith("this channel was read as a label image")
    # a two-valued mask, and a picture that looks like labels, name it too
    two = np.zeros((16, 16), np.uint8)
    two[4:8, 4:8] = 255
    labels = np.zeros((32, 32), np.uint16)
    for i in range(1, 5):
        labels[8 * (i - 1) + 2 : 8 * i - 2, 4:12] = i
    labels[0, 0] = 9  # not two values
    with pytest.warns(DataNote) as caught:
        qc.read_as_mask(two, which="live")
        qc.read_as_mask(labels, which="dead")
    said = [str(w.message) for w in caught]
    assert said[0].startswith("the live channel holds only two values")
    assert any(t.startswith("the dead channel looks like a label image") for t in said[1:])
    sparse = np.random.default_rng(5).poisson(0.9, (64, 64)).astype(np.uint16)
    with pytest.warns(DataNote, match="numbered objects.*: is the live channel the right one\\?"):
        qc.read_as_mask(sparse, channel_is_labels=True, which="live")

"""Tests for fluorostats.preprocess: channel selection, denoise, bg, auto-crop."""

from __future__ import annotations

import warnings

import numpy as np
import pytest

from fluorostats import notes, preprocess, report


# ---------------------------------------------------------------------------
# select_green_channel — name match, override (int/str), fallback heuristics
# ---------------------------------------------------------------------------


def test_select_green_channel_matches_name_pattern():
    arr = np.arange(3 * 4).reshape(3, 4)
    out = preprocess.select_green_channel(arr, ["DAPI", "Alexa 488", "PI"])
    np.testing.assert_array_equal(out, arr[1])


def test_select_green_channel_int_override():
    arr = np.arange(3 * 4).reshape(3, 4)
    out = preprocess.select_green_channel(arr, ["a", "b", "c"], override=2)
    np.testing.assert_array_equal(out, arr[2])


def test_select_green_channel_str_override():
    arr = np.arange(3 * 4).reshape(3, 4)
    out = preprocess.select_green_channel(arr, ["red", "myGreenLabel", "blue"], override="green")
    np.testing.assert_array_equal(out, arr[1])


def test_select_green_channel_int_override_out_of_range_raises():
    arr = np.zeros((2, 3))
    with pytest.raises(ValueError, match="out of range"):
        preprocess.select_green_channel(arr, ["a", "b"], override=5)


def test_select_green_channel_str_override_no_match_raises():
    arr = np.zeros((2, 3))
    with pytest.raises(ValueError, match="No channel matching"):
        preprocess.select_green_channel(arr, ["red", "blue"], override="green")


def test_select_green_channel_fallbacks_by_count():
    # No name match -> heuristic by channel count
    single = np.arange(4).reshape(1, 4)
    np.testing.assert_array_equal(preprocess.select_green_channel(single, ["x"]), single[0])

    rgb = np.arange(3 * 4).reshape(3, 4)
    np.testing.assert_array_equal(
        preprocess.select_green_channel(rgb, ["x", "y", "z"]), rgb[1]
    )  # index 1

    two = np.arange(2 * 4).reshape(2, 4)
    np.testing.assert_array_equal(preprocess.select_green_channel(two, ["x", "y"]), two[1])  # Ch2

    four = np.arange(4 * 4).reshape(4, 4)
    np.testing.assert_array_equal(
        preprocess.select_green_channel(four, ["a", "b", "c", "d"]), four[1]
    )  # RGBA green
    five = np.arange(20).reshape(5, 4)
    np.testing.assert_array_equal(preprocess.select_green_channel(five, list("abcde")), five[0])


# ---------------------------------------------------------------------------
# denoise — 2D and 3D per-slice
# ---------------------------------------------------------------------------


def test_denoise_2d_preserves_shape_and_range():
    img = np.random.default_rng(0).random((16, 16)) * 100
    out = preprocess.denoise(img, sigma=1.0)
    assert out.shape == img.shape
    # preserve_range keeps values in the original scale (not 0..1)
    assert out.max() > 1.0


def test_denoise_3d_blurs_each_slice():
    stack = np.random.default_rng(0).random((4, 16, 16)) * 100
    out = preprocess.denoise(stack, sigma=1.0)
    assert out.shape == stack.shape
    assert out.dtype == np.float64


# ---------------------------------------------------------------------------
# background_subtract — 2D and 3D stack
# ---------------------------------------------------------------------------


def test_background_subtract_2d():
    img = np.zeros((32, 32), dtype=np.float64)
    img[14:18, 14:18] = 200.0
    out = preprocess.background_subtract(img, radius=5)
    assert out.shape == img.shape
    assert out.max() > 0  # the bright feature survives top-hat


def test_background_subtract_3d_stack():
    stack = np.zeros((3, 32, 32), dtype=np.float64)
    stack[:, 14:18, 14:18] = 200.0
    out = preprocess.background_subtract(stack, radius=5)
    assert out.shape == stack.shape


# ---------------------------------------------------------------------------
# auto_crop — multichannel input, and no-border passthrough
# ---------------------------------------------------------------------------


def test_auto_crop_multichannel_trims_border():
    # Build a (C, Y, X) image with a uniform gray frame and a textured centre.
    img = np.zeros((2, 40, 40), dtype=np.float64)
    img[:, 8:32, 8:32] = np.random.default_rng(0).random((2, 24, 24)) * 255
    cropped, (y0, y1, x0, x1) = preprocess.auto_crop(img, margin=0)
    assert cropped.ndim == 3 and cropped.shape[0] == 2
    # A border was detected, so the crop is strictly smaller than the input.
    assert (y1 - y0) < 40 and (x1 - x0) < 40


def test_auto_crop_uniform_image_returns_unchanged():
    # Zero-variance everywhere -> no active rows/cols -> full-frame passthrough.
    img = np.zeros((20, 20), dtype=np.float64)
    out, coords = preprocess.auto_crop(img)
    assert out.shape == img.shape
    assert coords == (0, 20, 0, 20)


@pytest.mark.parametrize("shape", [(1, 512), (512, 1), (1, 1)])
def test_auto_crop_leaves_a_one_row_or_column_image_alone_without_a_numpy_warning(shape):
    # r38 synthetic N4: no line noise to measure along a single row, so "Mean of empty slice" leaked
    img = np.arange(np.prod(shape), dtype=np.float64).reshape(shape)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        out, coords = preprocess.auto_crop(img)
    assert out is img and coords == (0, shape[0], 0, shape[1])


# ---------------------------------------------------------------------------
# preprocess.py:169 — auto_crop y1 <= y0 (active band thinner than 2*margin)
# ---------------------------------------------------------------------------
def test_auto_crop_active_band_thinner_than_margin():
    # Mostly-uniform image with a thin active band of two adjacent rows.
    # margin large enough that active[0]+margin >= active[-1]-margin+1.
    img = np.zeros((20, 20), dtype=float)
    img[10, :] = np.arange(20)  # one high-variance row
    img[11, :] = np.arange(20)[::-1]  # a second adjacent high-variance row
    out, box = preprocess.auto_crop(img, margin=5)
    assert box == (0, 20, 0, 20)
    assert out.shape == img.shape


# Regression (release hardening): auto_crop trimmed `margin` off borderless images.
def test_auto_crop_leaves_borderless_image_untouched():
    """A full-frame (borderless) image must not be trimmed by `margin`."""
    img = np.random.default_rng(0).integers(0, 255, (50, 60)).astype(np.uint8)
    out, coords = preprocess.auto_crop(img, margin=5)
    assert out.shape == img.shape
    assert coords == (0, 50, 0, 60)


# Regression (release hardening): the borderless fix must still trim a real flat border.
def test_auto_crop_trims_a_real_border():
    img = np.zeros((50, 60), np.uint8)
    img[10:40, 12:48] = 200  # active interior, flat border
    out, _ = preprocess.auto_crop(img, margin=0)
    assert out.shape[0] < 50 and out.shape[1] < 60


def test_auto_crop_says_how_much_it_cropped():
    """A crop is never silent: a note of kind "cropped" says how much of the image went."""
    img = np.zeros((50, 60), np.uint8)
    img[10:40, 12:48] = np.random.default_rng(1).integers(1, 255, (30, 36))
    with pytest.warns(
        notes.DataNote, match=r"cropped 64 % of the image as a uniform border"
    ) as got:
        preprocess.auto_crop(img, margin=0)
    assert [w.message.code for w in got if isinstance(w.message, notes.DataNote)] == ["cropped"]
    assert [w.message.fields for w in got if isinstance(w.message, notes.DataNote)] == [
        {"cropped_pct": 64}
    ]


def test_auto_crop_is_silent_when_nothing_is_cropped():
    img = np.random.default_rng(0).integers(0, 255, (50, 60)).astype(np.uint8)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        preprocess.auto_crop(img, margin=5)


def _clusters_in_one_corner(background_sd: float) -> np.ndarray:
    """A 256 × 256 field: dense objects only in its top-left 60 %, empty sample elsewhere."""
    rng = np.random.default_rng(3)
    img = rng.normal(100.0, background_sd, (256, 256)) if background_sd else np.zeros((256, 256))
    for cy, cx in rng.integers(4, 150, (60, 2)):
        img[cy - 3 : cy + 4, cx - 3 : cx + 4] = 1000.0
    return img


def test_auto_crop_never_crops_noisy_empty_sample_around_clustered_objects():
    """Background around objects clustered in one corner is sample, not a microscope border."""
    img = _clusters_in_one_corner(20.0)
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # no "cropped" note either
        out, box = preprocess.auto_crop(img)
    assert box == (0, 256, 0, 256) and out.shape == img.shape


def test_auto_crop_never_crops_a_noise_free_image_with_empty_sample_between_clusters():
    """Noise-free empty sample between two clusters is as flat as the empty edges: padding
    cannot be told from it, so nothing is cropped."""
    img = np.zeros((256, 256))
    img[30:70, 30:70] = 1000.0
    img[150:190, 150:190] = 1000.0
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        out, box = preprocess.auto_crop(img)
    assert box == (0, 256, 0, 256) and out.shape == img.shape


@pytest.mark.parametrize("pad", [0.0, 128.0])
def test_auto_crop_crops_exactly_the_constant_padding_of_a_noisy_image(pad):
    img = _clusters_in_one_corner(20.0)
    img[200:, :] = pad  # bottom padding
    img[:, 230:] = pad  # right padding
    with pytest.warns(notes.DataNote, match="uniform border"):
        out, box = preprocess.auto_crop(img, margin=0)
    assert box == (0, 200, 0, 230) and out.shape == (200, 230)


def test_auto_crop_crops_near_constant_padding():
    """Padding that a compressor left a one-level jitter in is still a uniform border."""
    img = _clusters_in_one_corner(20.0)
    jitter = np.random.default_rng(4).integers(0, 2, (256, 20))
    img[:, :20] = 50.0 + jitter
    with pytest.warns(notes.DataNote, match="uniform border"):
        _, box = preprocess.auto_crop(img, margin=0)
    assert box == (0, 256, 20, 256)


def test_auto_crop_crops_black_padding_beside_a_dark_8_bit_sample():
    """A dark 8-bit sample whose background is mostly 0, as its padding is: each sample line
    still holds some signal, so the all-0 edge columns are padding and are cropped."""
    rng = np.random.default_rng(5)
    img = np.zeros((120, 200), np.uint8)
    img[:, 20:170] = (rng.random((120, 150)) < 0.15) * rng.integers(1, 6, (120, 150))
    img[40:60, 60:80] = 200
    with pytest.warns(notes.DataNote, match="uniform border"):
        _, box = preprocess.auto_crop(img, margin=0)
    assert box == (0, 120, 20, 170)


def _cells_on_zero(where: str) -> np.ndarray:
    """A 512 × 512 field of Poisson-bright cells, one in nearly every line, on a background clipped to exactly 0 (a
    confocal offset or a low-count detector), the cells placed ``where``."""
    rng = np.random.default_rng(7)
    img = np.zeros((512, 512))
    span = {
        "centre": ((96, 416), (96, 416)),
        "left": ((8, 504), (8, 200)),
        "sparse": ((8, 504), (8, 504)),
    }
    (ylo, yhi), (xlo, xhi) = span[where]
    for cy, cx in zip(rng.integers(ylo, yhi, 900), rng.integers(xlo, xhi, 900), strict=True):
        img[cy - 4 : cy + 5, cx - 4 : cx + 5] = rng.poisson(200, (9, 9))
    return img


@pytest.mark.parametrize("where", ["centre", "left", "sparse"])
def test_auto_crop_never_crops_a_zero_background_that_the_sample_itself_has(where):
    """Exactly-zero empty sample around centred, clustered or sparse cells is the sample's
    own background, not padding: nothing is cropped, and no note says otherwise."""
    img = _cells_on_zero(where)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        out, box = preprocess.auto_crop(img)
    assert box == (0, 512, 0, 512) and out.shape == img.shape


def test_auto_crop_never_crops_the_zero_background_around_one_round_object():
    """A spheroid on a zero background: the corners beside it are empty sample, kept."""
    yy, xx = np.mgrid[:200, :200]
    img = np.where((yy - 100) ** 2 + (xx - 100) ** 2 < 45**2, 300.0, 0.0)
    img += np.where(img > 0, np.random.default_rng(9).normal(0, 20, img.shape), 0.0)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        _, box = preprocess.auto_crop(img)
    assert box == (0, 200, 0, 200)


def test_auto_crop_still_crops_constant_padding_around_a_noisy_image():
    img = np.full((120, 140), 100.0)
    img[20:100, 30:110] = np.random.default_rng(8).normal(400, 30, (80, 80))
    with pytest.warns(notes.DataNote, match="uniform border"):
        _, box = preprocess.auto_crop(img, margin=0)
    assert box == (20, 100, 30, 110)


def test_select_green_channel():
    arr = np.zeros((2, 8, 8), np.float32)
    arr[1] = 5.0
    g = preprocess.select_green_channel(arr, ["Red", "GFP"])
    assert g.shape == (8, 8) and g.mean() == pytest.approx(5.0)


def test_green_channel_index_warns_only_when_guessing_by_position():
    import warnings

    from fluorostats.preprocess import green_channel_index

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert green_channel_index(["DAPI", "Alexa 488"], 2) == 1  # named
        assert green_channel_index([], 1) == 0  # single channel
        assert green_channel_index(["a", "b"], 2, override=0) == 0  # explicit
    with pytest.warns(RuntimeWarning, match="by position"):
        assert green_channel_index(["Ch1", "Ch2"], 2) == 1
    with pytest.warns(RuntimeWarning, match="by position"):
        assert green_channel_index([], 4) == 1  # RGBA -> green
    with pytest.warns(RuntimeWarning, match="by position"):
        assert green_channel_index([], 5) == 0


def test_a_channel_taken_because_the_others_are_nuclear_stains_is_a_note():
    """N7: [DAPI, an unlisted tracer] measured the tracer by elimination, said nowhere."""
    from fluorostats import notes

    with notes.collecting() as got:
        assert preprocess.green_channel_index(["DAPI", "AlexaFluor647-dextran"], 2) == 1
        assert preprocess.green_channel_index(["Hoechst", "Brightfield", "TRITC-x"], 3) == 2
    with notes.collecting():  # the one channel that is no nuclear stain or light
        assert preprocess.green_channel_index(["DAPI", "TRITC-dextran"], 2) == 1
        assert preprocess.green_channel_index(["Brightfield", "Ch2", "DAPI"], 3) == 1
    said = [w.message for w in got]
    assert [m.code for m in said] == ["channel_by_elimination"] * 2
    assert "channel 2 (AlexaFluor647-dextran) measured: the other channel is" in str(said[0])
    assert "the other channels are" in str(said[1])
    with notes.collecting() as got:  # named by its dye: nothing was left over
        assert preprocess.green_channel_index(["DAPI", "Alexa 488"], 2) == 1
    assert not got


@pytest.mark.parametrize("shape", [(2, 3, 8, 8), (8,)])
def test_denoise_refuses_other_than_2d_or_3d(shape):
    with pytest.raises(ValueError, match=r"2D \(Y, X\) image or a 3D \(Z, Y, X\)"):
        preprocess.denoise(np.zeros(shape))


def test_the_signal_channel_names_are_read_from_dyes_json():
    # cycle engine #15: one vocabulary of channel names, shared with the interface.
    import json
    from pathlib import Path

    from fluorostats import preprocess

    table = json.loads((Path(preprocess.__file__).with_name("dyes.json")).read_text("utf-8"))
    assert preprocess._GREEN_PATTERNS.pattern == "|".join(table["signal"])
    names = ["Alexa Fluor 488 Phalloidin", "DAPI"]  # by name, not position (1)
    assert preprocess.green_channel_index(names, 2) == 0


@pytest.mark.parametrize(
    ("names", "expected"),
    [
        (
            ["Phalloidin-647", "DAPI"],
            0,
        ),  # F-actin by its stain, never the nuclear stain by position
        (["AF568-phalloidin", "Hoechst"], 0),
    ],
)
def test_the_signal_is_never_a_nuclear_stain_while_a_name_says_otherwise(names, expected):
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")  # by name: nothing to announce
        assert preprocess.green_channel_index(names, len(names)) == expected


def test_a_signal_taken_by_position_passes_over_nuclear_stains_and_light():
    # three unnamed stains and DAPI where the position would fall: the first stain, said
    with pytest.warns(RuntimeWarning, match=r"measured channel 1 \(Ch1\), taken by position"):
        assert preprocess.green_channel_index(["Ch1", "DAPI", "Ch3"], 3) == 0


def test_background_radii_are_the_um_radius_in_pixels_of_each_axis():
    assert preprocess.background_radii(8.0, (3.7, 0.5, 0.5)) == (16, 16)
    assert preprocess.background_radii(8.0, (1.0, 2.0)) == (8, 4)  # y 1 µm, x 2 µm
    assert preprocess.background_radii(0.1, (1.0, 1.0)) == (1, 1)  # never below one pixel


def test_background_subtract_takes_an_ellipse_for_pixels_that_are_not_square():
    from skimage.morphology import ellipse, white_tophat

    img = np.random.default_rng(3).random((40, 50))
    np.testing.assert_array_equal(
        preprocess.background_subtract(img, radius=(3, 3)), preprocess.background_subtract(img, 3)
    )
    out = preprocess.background_subtract(img, radius=(2, 5))
    np.testing.assert_array_equal(out, white_tophat(img, footprint=ellipse(5, 2)))


@pytest.mark.parametrize("dtype", [np.float64, np.float32, np.uint16])
def test_background_subtract_equals_skimage_exactly(dtype):
    """The row-wise top-hat is skimage's own, bit for bit: disks and ellipses, footprints
    larger than the plane, ties, integer images, with and without a measured region."""
    from skimage.morphology import dilation, disk, ellipse, erosion, white_tophat

    rng = np.random.default_rng(4)
    for h, w, ry, rx in [
        (40, 50, 9, 9),
        (31, 23, 7, 12),
        (12, 60, 5, 2),
        (9, 7, 6, 6),
        (5, 40, 3, 25),
    ]:
        img = (rng.integers(0, 6, (h, w)) * 40).astype(dtype)  # many equal values
        fp = disk(ry) if ry == rx else ellipse(rx, ry)
        out = preprocess.background_subtract(img, radius=(ry, rx))
        assert out.dtype == img.dtype
        np.testing.assert_array_equal(out, white_tophat(img, footprint=fp))
        valid = rng.random((h, w)) > 0.2
        eroded = erosion(np.where(valid, img, img.max()), footprint=fp)
        expect = img - dilation(np.where(valid, eroded, img.min()), footprint=fp)
        got = preprocess.background_subtract(img, radius=(ry, rx), valid=valid)
        np.testing.assert_array_equal(got, expect)


def test_background_subtract_says_how_far_a_long_stack_has_got(monkeypatch, capsys):
    monkeypatch.setattr(preprocess, "PROGRESS_SECONDS", -1.0)
    # a library call says nothing of its own
    preprocess.background_subtract(np.zeros((2, 8, 8)), radius=2)
    assert capsys.readouterr().out == ""
    # a command asks, and is told
    with notes.about("A/s1.tif"), preprocess.reporting(report.say_progress):
        preprocess.background_subtract(np.zeros((2, 8, 8)), radius=2)
    assert capsys.readouterr().out.splitlines() == [
        "A/s1.tif: background removed from 1 of 2 planes",
        "A/s1.tif: background removed from 2 of 2 planes",
    ]

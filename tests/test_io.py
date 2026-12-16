"""Tests for io module: canonicalization and round-trip loading.

The proprietary loaders (.oib/.oif/.czi/.nd2/.lif) are NOT exercised here:
they require optional third-party deps plus real vendor files. Only the
core always-available formats (TIFF, PNG, NumPy) are round-tripped.
"""

import numpy as np
import pytest
import tifffile

from fluorostats import notes
from fluorostats.notes import DataNote

from fluorostats import io, io_vendors
from fluorostats.io import (
    load_volume,
    load_image,
    load_auto,
    supported_formats,
)


@pytest.fixture
def tmp_tiff_volume(tmp_path):
    """Create a synthetic 3-channel, 5-slice TIFF volume."""
    arr = np.random.default_rng(42).integers(0, 4095, (3, 5, 32, 32), dtype=np.uint16)
    path = tmp_path / "test_vol.tif"
    tifffile.imwrite(str(path), arr)
    return path, arr


@pytest.fixture
def tmp_tiff_2d(tmp_path):
    """Create a synthetic single-channel TIFF image."""
    arr = np.random.default_rng(42).integers(0, 255, (64, 64), dtype=np.uint8)
    path = tmp_path / "test_img.tif"
    tifffile.imwrite(str(path), arr)
    return path, arr


class TestLoadVolume:
    def test_tiff_volume_shape(self, tmp_tiff_volume):
        path, original = tmp_tiff_volume
        arr, meta = load_volume(path)
        # Should be canonicalized to (C, Z, Y, X)
        assert arr.ndim == 4
        assert arr.shape[0] == 3  # channels
        assert arr.shape[1] == 5  # z slices

    def test_tiff_volume_values_preserved(self, tmp_tiff_volume):
        path, original = tmp_tiff_volume
        arr, meta = load_volume(path)
        np.testing.assert_array_equal(arr, original)

    def test_metadata_has_required_keys(self, tmp_tiff_volume):
        path, _ = tmp_tiff_volume
        _, meta = load_volume(path)
        assert "voxel_size_um" in meta
        assert "channel_names" in meta
        assert len(meta["voxel_size_um"]) == 3
        assert len(meta["channel_names"]) == 3

    def test_unsupported_format_raises(self, tmp_path):
        path = tmp_path / "test.xyz"
        path.write_text("not an image")
        with pytest.raises(ValueError, match="Unsupported"):
            load_volume(path)


class TestLoadImage:
    def test_2d_grayscale_canonicalized(self, tmp_tiff_2d):
        path, original = tmp_tiff_2d
        arr, meta = load_image(path)
        assert arr.ndim == 3  # (C, Y, X)
        assert arr.shape[0] == 1
        assert arr.shape[1:] == original.shape

    def test_png_rgb_canonicalized(self, tmp_path):
        import imageio.v3 as iio

        rgb = np.random.default_rng(42).integers(0, 255, (48, 64, 3), dtype=np.uint8)
        path = tmp_path / "test.png"
        iio.imwrite(str(path), rgb)

        arr, meta = load_image(path)
        assert arr.ndim == 3
        assert arr.shape[0] == 3  # C first
        assert arr.shape[1:] == (48, 64)

    def test_npy_2d_image_roundtrip(self, tmp_path):
        arr2d = np.random.default_rng(0).random((40, 50)).astype(np.float32)
        path = tmp_path / "img2d.npy"
        np.save(str(path), arr2d)
        arr, meta = load_image(path)
        assert arr.shape == (1, 40, 50)
        assert meta["channel_names"] == ["Ch1"]
        assert len(meta["voxel_size_um"]) == 2


class TestNpyVolume:
    def test_npy_3d_volume_gets_channel_axis(self, tmp_path):
        vol = np.random.default_rng(0).random((6, 32, 32)).astype(np.float32)
        path = tmp_path / "vol3d.npy"
        np.save(str(path), vol)
        arr, meta = load_volume(path)
        # (Z, Y, X) -> (C=1, Z, Y, X)
        assert arr.shape == (1, 6, 32, 32)
        assert meta["format"] == "numpy"
        assert len(meta["voxel_size_um"]) == 3

    def test_npy_2d_raises_in_volume_loader(self, tmp_path):
        # 2D input to the volume canonicaliser becomes (1,1,Y,X)
        arr2d = np.random.default_rng(0).random((16, 16)).astype(np.float32)
        path = tmp_path / "flat.npy"
        np.save(str(path), arr2d)
        arr, _ = load_volume(path)
        assert arr.shape == (1, 1, 16, 16)


class TestLoadAuto:
    def test_load_auto_png_goes_2d(self, tmp_path):
        import imageio.v3 as iio

        rgb = np.random.default_rng(1).integers(0, 255, (24, 32, 3), dtype=np.uint8)
        path = tmp_path / "auto.png"
        iio.imwrite(str(path), rgb)
        arr, meta = load_auto(path)
        assert arr.ndim == 3 and arr.shape[0] == 3

    def test_load_auto_z1_volume_collapses_to_2d(self, tmp_path):
        # single-Z 3-channel TIFF -> load_auto should drop the Z axis
        arr = np.random.default_rng(2).integers(0, 4095, (2, 1, 20, 20), dtype=np.uint16)
        path = tmp_path / "z1.tif"
        tifffile.imwrite(str(path), arr, photometric="minisblack")
        out, meta = load_auto(path)
        assert out.ndim == 3  # (C, Y, X)
        assert len(meta["voxel_size_um"]) == 2

    def test_load_auto_multiz_volume_stays_3d(self, tmp_path):
        arr = np.random.default_rng(3).integers(0, 4095, (2, 4, 20, 20), dtype=np.uint16)
        path = tmp_path / "z4.tif"
        tifffile.imwrite(str(path), arr, photometric="minisblack")
        out, meta = load_auto(path)
        assert out.ndim == 4 and out.shape[1] == 4


class TestTiffMetadata:
    def test_ome_tiff_physical_sizes_parsed(self, tmp_path):
        arr = np.random.default_rng(0).integers(0, 4095, (2, 3, 16, 16), dtype=np.uint16)
        path = tmp_path / "ome.ome.tif"
        tifffile.imwrite(
            str(path),
            arr,
            ome=True,
            metadata={
                "axes": "CZYX",
                "PhysicalSizeX": 0.5,
                "PhysicalSizeY": 0.5,
                "PhysicalSizeZ": 2.0,
            },
        )
        _, meta = load_volume(path)
        assert meta["format"] == "ome_tiff"
        assert meta["voxel_size_um"] == (2.0, 0.5, 0.5)
        assert len(meta["channel_names"]) == 2

    def test_imagej_tiff_spacing_parsed(self, tmp_path):
        arr = np.random.default_rng(0).integers(0, 4095, (4, 16, 16), dtype=np.uint16)
        path = tmp_path / "ij.tif"
        tifffile.imwrite(str(path), arr, imagej=True, metadata={"spacing": 3.0, "unit": "um"})
        _, meta = load_volume(path)
        assert meta["format"] == "imagej_tiff"
        # z spacing picked up from the ImageJ metadata
        assert meta["voxel_size_um"][0] == 3.0


class TestCanonicalizeEdgeCases:
    def test_5d_volume_squeezed_to_czyx(self, tmp_path):
        # (T=1, C, Z, Y, X) -> canonicalize_volume drops the leading axis
        arr = np.random.default_rng(0).integers(0, 4095, (1, 2, 3, 16, 16), dtype=np.uint16)
        path = tmp_path / "vol5d.npy"
        np.save(str(path), arr)
        out, _ = load_volume(path)
        assert out.shape == (2, 3, 16, 16)

    def test_channel_last_volume_moved_to_front(self, tmp_path):
        # (Z, Y, X, C) with a large leading axis triggers moveaxis to (C,Z,Y,X)
        arr = np.random.default_rng(0).integers(0, 255, (20, 16, 16, 3), dtype=np.uint8)
        path = tmp_path / "chlast.npy"
        np.save(str(path), arr)
        out, _ = load_volume(path)
        assert out.shape[0] == 3  # channel moved to front


class TestSupportedFormatsAndDirs:
    def test_supported_formats_has_core_and_optional(self):
        fmts = supported_formats()
        assert fmts[".tif"] == "TIFF / OME-TIFF"
        assert fmts[".png"] == "PNG"
        assert fmts[".npy"] == "NumPy array"
        # Optional vendor formats are always listed (with or without a "requires" note)
        assert ".czi" in fmts and ".nd2" in fmts

    def test_non_keyence_directory_raises(self, tmp_path):
        d = tmp_path / "not_keyence"
        d.mkdir()
        (d / "readme.txt").write_text("nothing microscopy here")
        with pytest.raises(ValueError, match="Keyence"):
            load_volume(d)


# ---------------------------------------------------------------------------
# io.py:435 — OME channel-name append (valid Channel with a Name)
# ---------------------------------------------------------------------------


def test_the_note_names_the_pixel_size_and_the_z_step_when_both_are_missing(tmp_path):
    # r37 real-data N2: "Check the pixel size" alone, though the z-step is missing too
    p = tmp_path / "plain.tif"
    tifffile.imwrite(p, np.zeros((3, 8, 8), np.uint16), photometric="minisblack")
    with pytest.warns(DataNote) as caught:
        load_volume(p)
    said = next(str(w.message) for w in caught if "no z/y/x calibration" in str(w.message))
    assert said.endswith("Check the pixel size and z-step the microscope saved with the file.")


def test_voxel_size_source_records_defaulted_axes_and_warns(tmp_path):
    # A plain TIFF carries no calibration:
    # the defaulted axes are recorded and announced, never silently taken as microns.
    import warnings

    import tifffile

    p = tmp_path / "plain.tif"
    tifffile.imwrite(p, np.zeros((3, 8, 8), np.uint16), photometric="minisblack")  # 3 slices
    with pytest.warns(RuntimeWarning, match="no z/y/x calibration"):
        arr, meta = load_volume(p)
    assert arr.shape == (1, 3, 8, 8)
    assert meta["voxel_size_source"] == "z:default,y:default,x:default"
    assert meta["voxel_size_um"] == (1.0, 1.0, 1.0)

    ome = tmp_path / "ome.tif"
    tifffile.imwrite(
        ome,
        np.zeros((3, 8, 8), np.uint16),
        ome=True,
        metadata={"axes": "ZYX", "PhysicalSizeX": 0.5, "PhysicalSizeY": 0.5, "PhysicalSizeZ": 2.0},
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # fully calibrated: no warning
        warnings.filterwarnings(
            "ignore", ".*there is no contrast", DataNote
        )  # a zero-filled fixture
        _, meta2 = load_volume(ome)
    assert meta2["voxel_size_source"] == "z:file,y:file,x:file"


def test_image_without_calibration_warns_for_both_axes(tmp_path):
    import imageio.v3 as iio

    p = tmp_path / "a.png"
    iio.imwrite(p, np.zeros((8, 8), np.uint8))
    with pytest.warns(RuntimeWarning, match="no y/x calibration"):
        _, meta = load_image(p)
    assert meta["voxel_size_source"] == "y:default,x:default"


def test_loaders_announce_discarded_axes(tmp_path):
    # Extra leading axes (time points, scenes) are reduced to their first index:
    # that is announced, as is a z-stack being read as a 2D image.
    import tifffile

    p5 = tmp_path / "t5.npy"
    np.save(p5, np.zeros((2, 1, 3, 8, 8), np.float32))  # (T, C, Z, Y, X)
    with pytest.warns(RuntimeWarning, match="first of 2 entries"):
        arr, _ = load_volume(p5)
    assert arr.shape == (1, 3, 8, 8)

    p6 = tmp_path / "t6.npy"
    np.save(p6, np.zeros((2, 3, 1, 3, 8, 8), np.float32))
    with pytest.warns(RuntimeWarning, match="more than 4 non-singleton axes"):
        arr6, _ = load_volume(p6)
    assert arr6.shape == (1, 3, 8, 8)

    pz = tmp_path / "zstack.tif"
    tifffile.imwrite(pz, np.zeros((6, 8, 8), np.uint16))
    with pytest.warns(
        RuntimeWarning, match="6 planes are z-slices or channels; they are read as channels"
    ):
        img, _ = load_image(pz)
    assert img.shape == (6, 8, 8)


# ---------------------------------------------------------------------------
# Axis order comes from the file's axis labels, not from the array shape
# ---------------------------------------------------------------------------


def _two_channel(order: str, n_z: int, value: int = 7) -> np.ndarray:
    """A (Z, C, Y, X) or (C, Z, Y, X) stack whose channel 0 is 0 and channel 1 is `value`."""
    czyx = np.stack([np.zeros((n_z, 16, 16)), np.full((n_z, 16, 16), value)]).astype(np.uint16)
    return czyx if order == "CZYX" else czyx.transpose(1, 0, 2, 3)


@pytest.mark.parametrize("n_z", [5, 30])
def test_imagej_zcyx_hyperstack_channels_by_name(tmp_path, n_z):
    p = tmp_path / "ij.tif"
    tifffile.imwrite(p, _two_channel("ZCYX", n_z), imagej=True, metadata={"axes": "ZCYX"})
    arr, meta = load_volume(p)
    assert arr.shape == (2, n_z, 16, 16)
    assert (arr[0].mean(), arr[1].mean()) == (0, 7)
    assert len(meta["channel_names"]) == 2


def test_imagej_slice_labels_name_the_channels_only_of_one_plane_each(tmp_path):
    # r33 app-real N3: a two-channel picture's ImageJ Labels ("Live", "Dead") are its channel names
    two = _two_channel("CZYX", 1)[:, 0]
    p = tmp_path / "pair.tif"
    tifffile.imwrite(p, two, imagej=True, metadata={"axes": "CYX", "Labels": ["Live", "Dead"]})
    assert io.load_image(p)[1]["channel_names"] == ["Live", "Dead"]
    # a z-stack's labels name its planes, and a repeated label names nothing
    stack = tmp_path / "zc.tif"
    labels = [f"p{i}" for i in range(6)]
    tifffile.imwrite(
        stack, _two_channel("ZCYX", 3), imagej=True, metadata={"axes": "ZCYX", "Labels": labels}
    )
    assert load_volume(stack)[1]["channel_names"] == ["Ch1", "Ch2"]
    same = tmp_path / "same.tif"
    tifffile.imwrite(same, two, imagej=True, metadata={"axes": "CYX", "Labels": ["x", "x"]})
    assert io.load_image(same)[1]["channel_names"] == ["Ch1", "Ch2"]


@pytest.mark.parametrize("order", ["CZYX", "ZCYX"])
def test_ome_stack_channels_by_name(tmp_path, order):
    p = tmp_path / "s.ome.tif"
    tifffile.imwrite(p, _two_channel(order, 5), ome=True, metadata={"axes": order})
    arr, _ = load_volume(p)
    assert arr.shape == (2, 5, 16, 16)
    assert (arr[0].mean(), arr[1].mean()) == (0, 7)


def test_ome_time_series_keeps_first_time_point_by_name(tmp_path):
    p = tmp_path / "t.ome.tif"
    tzcyx = np.stack([_two_channel("ZCYX", 5), _two_channel("ZCYX", 5, value=9)])
    tifffile.imwrite(p, tzcyx, ome=True, metadata={"axes": "TZCYX"})
    with pytest.warns(
        RuntimeWarning, match="a time-lapse of 2 time points: only the first is measured"
    ):
        arr, _ = load_volume(p)
    assert arr.shape == (2, 5, 16, 16)
    assert (arr[0].mean(), arr[1].mean()) == (0, 7)


def test_ome_single_plane_multichannel_is_channels_not_z(tmp_path):
    p = tmp_path / "c.ome.tif"
    tifffile.imwrite(
        p,
        np.stack([np.full((16, 16), v, np.uint16) for v in (1, 2, 3)]),
        ome=True,
        metadata={"axes": "CYX"},
    )
    vol, _ = load_volume(p)
    assert vol.shape == (3, 1, 16, 16)
    arr, meta = load_auto(p)
    assert arr.shape == (3, 16, 16)
    assert [arr[c].mean() for c in range(3)] == [1, 2, 3]
    assert len(meta["voxel_size_um"]) == 2


def test_rgb_tiff_samples_become_channels(tmp_path):
    p = tmp_path / "rgb.tif"
    rgb = np.stack([np.full((64, 48), v, np.uint8) for v in (10, 20, 30)], -1)
    tifffile.imwrite(p, rgb, photometric="rgb")
    vol, _ = load_volume(p)
    assert vol.shape == (3, 1, 64, 48)
    arr, _ = load_auto(p)
    assert arr.shape == (3, 64, 48)
    assert [arr[c].mean() for c in range(3)] == [10, 20, 30]
    img, _ = load_image(p)
    np.testing.assert_array_equal(img, arr)


def test_unlabelled_tiff_keeps_shape_heuristic(tmp_path):
    # A plain TIFF has no axis names ('QQYX'), so the shape rule still applies.
    p = tmp_path / "plain.tif"
    tifffile.imwrite(p, np.zeros((20, 8, 8, 3), np.uint8), photometric="minisblack")
    with pytest.warns(RuntimeWarning, match="assuming channel-last"):
        arr, _ = load_volume(p)
    assert arr.shape == (3, 20, 8, 8)


# ---------------------------------------------------------------------------
# Physical-size units are converted to µm; unknown units are kept and flagged
# ---------------------------------------------------------------------------


def _ome_with_units(tmp_path, **sizes_and_units):
    p = tmp_path / "u.ome.tif"
    tifffile.imwrite(
        p, np.zeros((3, 8, 8), np.uint16), ome=True, metadata={"axes": "ZYX", **sizes_and_units}
    )
    return p


def test_ome_physical_size_units_converted_to_um(tmp_path):
    p = _ome_with_units(
        tmp_path,
        PhysicalSizeX=500,
        PhysicalSizeXUnit="nm",
        PhysicalSizeY=500,
        PhysicalSizeYUnit="nm",
        PhysicalSizeZ=0.002,
        PhysicalSizeZUnit="mm",
    )
    _, meta = load_volume(p)
    assert meta["voxel_size_um"] == pytest.approx((2.0, 0.5, 0.5))
    assert meta["voxel_size_source"] == "z:file,y:file,x:file"


def test_ome_unknown_unit_is_uncalibrated_and_named_never_taken_as_um(tmp_path):
    p = _ome_with_units(
        tmp_path,
        PhysicalSizeX=0.5,
        PhysicalSizeY=0.5,
        PhysicalSizeZ=3.0,
        PhysicalSizeZUnit="furlong",
    )
    with pytest.warns(
        DataNote,
        match="no z calibration found.*length unit 'furlong'.*along z are in slices, not µm",
    ) as caught:
        _, meta = load_volume(p)
    assert [w.message.code for w in caught if isinstance(w.message, DataNote)] == [
        "uncalibrated",
        "no_contrast",
    ]
    assert meta["voxel_size_um"] == (1.0, 0.5, 0.5)
    assert meta["voxel_size_source"] == "z:default,y:file,x:file"
    # r33 real-data N-1: only the z-step is missing, so the note names it, in slices, not a pixel size
    said = str(caught[0].message)
    assert "along z are in slices, not µm" in said
    assert said.endswith("Check the z-step the microscope saved with the file.")
    assert "per pixel" not in said


def test_the_uncalibrated_note_carries_the_unread_unit_as_a_field_in_the_run_record(tmp_path):
    # the app reads the unit from the record, never out of the note's text
    p = _ome_with_units(
        tmp_path,
        PhysicalSizeX=0.5,
        PhysicalSizeY=0.5,
        PhysicalSizeZ=3.0,
        PhysicalSizeZUnit="furlong",
    )
    with notes.recording():
        load_volume(p)
        (said,) = [n for n in notes.recorded() if n["code"] == "uncalibrated"]
    assert said["unit"] == "furlong"
    assert "furlong" in said["text"]
    # the axes it lacks and the size read on the others, so the app says "no z-step", never "no pixel size"
    assert said["axes"] == ["z"]
    assert said["read_um"] == {"y": 0.5, "x": 0.5}


def test_a_stack_with_only_the_z_step_missing_names_only_the_z_quantities(tmp_path):
    # r33 real-data N1: the in-plane size is read, so no area is in pixel units
    p = _ome_with_units(tmp_path, PhysicalSizeX=0.5, PhysicalSizeY=0.5)
    with notes.recording():
        load_volume(p)
        (said,) = [n for n in notes.recorded() if n["code"] == "uncalibrated"]
    assert said["axes"] == ["z"]
    assert "depths, volumes and lengths along z are in slices, not µm" in said["text"]
    assert "areas" not in said["text"] and "densities" not in said["text"]


def test_a_stack_with_no_in_plane_size_still_names_every_quantity(tmp_path):
    p = _ome_with_units(tmp_path, PhysicalSizeZ=3.0)
    with notes.recording():
        load_volume(p)
        (said,) = [n for n in notes.recorded() if n["code"] == "uncalibrated"]
    assert said["axes"] == ["y", "x"]
    assert "lengths, areas, volumes and densities along y/x are in pixels, not µm" in said["text"]


def test_an_uncalibrated_note_with_no_unit_to_name_carries_none(tmp_path):
    p = tmp_path / "plain.tif"
    tifffile.imwrite(p, np.arange(64, dtype=np.uint16).reshape(8, 8))
    with notes.recording():
        io.load_image(p)
        (said,) = [n for n in notes.recorded() if n["code"] == "uncalibrated"]
    assert "unit" not in said
    assert said["axes"] == ["y", "x"] and said["read_um"] == {}


def test_imagej_unknown_unit_leaves_every_axis_uncalibrated_and_named(tmp_path):
    p = tmp_path / "ij.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 1, 8, 8), np.uint16),
        imagej=True,
        resolution=(2.0, 2.0),
        metadata={"spacing": 2.0, "unit": "ell", "axes": "ZCYX"},
    )
    with pytest.warns(DataNote, match="no z/y/x calibration found.*length unit 'ell'"):
        _, meta = load_volume(p)
    assert meta["voxel_size_um"] == (1.0, 1.0, 1.0)
    assert meta["voxel_size_source"] == "z:default,y:default,x:default"


@pytest.mark.parametrize(
    "unit, um",
    [
        *[
            (f"{stem}{end}", um)
            for stem, um in (
                ("angstrom", 1e-4),
                ("nanometer", 1e-3),
                ("nanometre", 1e-3),
                ("micrometer", 1.0),
                ("micrometre", 1.0),
                ("millimeter", 1e3),
                ("millimetre", 1e3),
            )
            for end in ("", "s")
        ],
        ("\u00e5ngstr\u00f6m", 1e-4),
        ("\u00e5ngstr\u00f6ms", 1e-4),
        ("\u212b", 1e-4),
    ],
)
def test_common_spellings_of_a_length_unit_are_read(unit, um):
    from fluorostats import io_tiff

    assert io_tiff._length_um(1.0, unit, "z") == (pytest.approx(um), "file")


@pytest.mark.parametrize(
    "unit, um",
    [
        ("Micron", 1.0),
        ("Microns", 1.0),
        ("Micrometer", 1.0),
        ("MICROMETRES", 1.0),
        ("Nanometer", 1e-3),
        ("Nanometers", 1e-3),
        ("Angstrom", 1e-4),
        ("Angstroms", 1e-4),
        ("\u00c5ngstr\u00f6m", 1e-4),  # Å (A with a ring) first
        ("\u212bngstr\u00f6m", 1e-4),  # the angstrom sign first
        ("\u00c5", 1e-4),
        ("\u212b", 1e-4),
        ("\u00b5m", 1.0),  # the micro sign
        ("\u03bcm", 1.0),  # the Greek letter mu
    ],
)
def test_a_length_unit_is_read_whatever_its_case(unit, um):
    from fluorostats import io_tiff

    assert io_tiff._length_um(1.0, unit, "z") == (pytest.approx(um), "file")
    assert io_tiff._unread_unit(unit) == set()


@pytest.mark.parametrize("unit", ["Mm", "M", "PM", "Furlong"])
def test_a_short_symbol_in_another_case_is_not_taken_as_a_unit_it_is_not(unit):
    # "Mm" is the megametre (10^9 times "mm"): only the spelled-out names fold case
    from fluorostats import io_tiff

    assert io_tiff._length_um(1.0, unit, "z") is None
    assert io_tiff._unread_unit(unit) == {unit}


def test_channel_first_of_several_says_both_for_two_and_all_for_more():
    from fluorostats import preprocess

    for names, said in (
        (["Alexa 488", "GFP", "DAPI"], "both name a green dye"),
        (["Alexa 488", "GFP", "FITC"], "all name a green dye"),
    ):
        with pytest.warns(DataNote, match=said):
            preprocess.green_channel_index(names, len(names), None)


# ImageJ descriptions are ASCII: Fiji writes µm as the escape "\\u00B5m" or as "micron".
@pytest.mark.parametrize(
    "unit, z_um",
    [("nm", 2.0), ("micron", 2000.0), ("\\u00B5m", 2000.0), ("mm", 2e6), ("nanometer", 2.0)],
)
def test_imagej_spacing_unit_converted_to_um(tmp_path, unit, z_um):
    p = tmp_path / "ij.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 1, 8, 8), np.uint16),
        imagej=True,
        metadata={"spacing": 2000.0, "unit": unit, "axes": "ZCYX"},
    )
    _, meta = load_volume(p)
    assert meta["voxel_size_um"][0] == pytest.approx(z_um)
    assert meta["voxel_size_source"].startswith("z:file,")


@pytest.mark.parametrize("extra, said", [({}, "no length unit")])
def test_imagej_spacing_without_known_unit_is_flagged(tmp_path, extra, said):
    p = tmp_path / "ij.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 1, 8, 8), np.uint16),
        imagej=True,
        metadata={"spacing": 2.0, "axes": "ZCYX", **extra},
    )
    with pytest.warns(RuntimeWarning, match=said):
        _, meta = load_volume(p)
    assert meta["voxel_size_um"][0] == 2.0
    assert meta["voxel_size_source"].startswith("z:file-unit-unknown,")


def test_load_auto_single_plane_drops_z_from_calibration_record(tmp_path):
    import warnings

    p = tmp_path / "c.ome.tif"
    tifffile.imwrite(
        p,
        np.zeros((2, 8, 8), np.uint16),
        ome=True,
        metadata={"axes": "CYX", "PhysicalSizeX": 0.5, "PhysicalSizeY": 0.5},
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # x/y calibrated, z irrelevant: no warning
        warnings.filterwarnings(
            "ignore", ".*there is no contrast", DataNote
        )  # a zero-filled fixture
        arr, meta = load_auto(p)
    assert arr.shape == (2, 8, 8)
    assert meta["voxel_size_um"] == (0.5, 0.5)
    assert meta["voxel_size_source"] == "y:file,x:file"
    # read as a volume (or its layout only), one plane is never said to lack a z calibration
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        warnings.filterwarnings("ignore", ".*there is no contrast", DataNote)
        _, meta = load_volume(p)
        shape, layout = io.read_volume_layout(p)
    assert shape[1] == 1 and meta["voxel_size_source"].startswith("z:default,")
    assert layout["voxel_size_source"] == meta["voxel_size_source"]


def test_load_auto_falls_back_to_image_on_a_read_error_and_records_it(monkeypatch, tmp_path):
    # A .tif whose volume read fails as a read does falls back to load_image, noted.
    import tifffile

    arr = np.random.default_rng(0).integers(0, 255, (16, 16), dtype=np.uint8)
    path = tmp_path / "img.tif"
    tifffile.imwrite(str(path), arr)

    def boom(p):
        raise ValueError("forced volume failure")

    monkeypatch.setattr(io, "_read_volume", boom)
    with pytest.warns(DataNote, match="img.tif could not be read as a stack") as caught:
        out, meta = io.load_auto(path)
    assert out.shape == (1, 16, 16)
    assert any(getattr(w.message, "code", None) == "read_as_2d" for w in caught)


def test_load_auto_raises_a_reader_bug_instead_of_reading_2d(monkeypatch, tmp_path):
    # Regression (cycle engine #7): any exception, a reader's KeyError or a MemoryError
    # included, was retried as a 2D read, so a stack could come back as one plane.
    path = tmp_path / "img.tif"
    path.write_bytes(b"")

    def bug(p):
        raise KeyError("a reader bug")

    monkeypatch.setattr(io, "_read_volume", bug)
    with pytest.raises(KeyError, match="a reader bug"):
        io.load_auto(path)


def test_supported_formats_missing_optional_branch(monkeypatch):
    # Force _require to raise so the "requires: pip install" note is emitted.
    def _boom(pkg, extra):
        raise ImportError("missing")

    monkeypatch.setattr(io_vendors, "require", _boom)
    fmts = io.supported_formats()
    assert "requires" in fmts[".czi"]
    assert "requires" in fmts[".oib"]


def test_labelled_many_channels_one_slice_warns_without_changing_numbers(tmp_path):
    # tifffile writes a 3D imagej=True array without axes as channels=N; the header is
    # followed, but a likely mislabelled z-stack is announced.
    p = tmp_path / "zstack_as_channels.tif"
    data = np.arange(10 * 16 * 16, dtype=np.uint16).reshape(10, 16, 16)
    tifffile.imwrite(p, data, imagej=True)
    with pytest.warns(RuntimeWarning, match="declares 10 channels and one z-slice"):
        arr, _ = load_volume(p)
    assert arr.shape == (10, 1, 16, 16)
    np.testing.assert_array_equal(arr[:, 0], data)


def test_named_many_channels_one_slice_does_not_warn(tmp_path):
    # Regression: an OME file declaring 10 named channels was told it might be a
    # mislabelled z-stack; a file that names its channels is not one.
    p = tmp_path / "c10.ome.tif"
    names = [f"C:{i}" for i in range(10)]
    tifffile.imwrite(
        p,
        np.zeros((10, 8, 8), np.uint16),
        ome=True,
        metadata={"axes": "CYX", "Channel": {"Name": names}},
    )
    with pytest.warns(RuntimeWarning) as rec:
        arr, meta = load_volume(p)
    assert not [w for w in rec if "declares 10 channels" in str(w.message)]
    assert arr.shape == (10, 1, 8, 8) and meta["channel_names"] == names


def test_labelled_few_channels_one_slice_does_not_warn(tmp_path):
    import warnings

    p = tmp_path / "c3.ome.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 8, 8), np.uint16),
        ome=True,
        metadata={"axes": "CYX", "PhysicalSizeX": 0.5, "PhysicalSizeY": 0.5, "PhysicalSizeZ": 1.0},
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        warnings.filterwarnings(
            "ignore", ".*there is no contrast", DataNote
        )  # a zero-filled fixture
        arr, _ = load_volume(p)
    assert arr.shape == (3, 1, 8, 8)


# ---------------------------------------------------------------------------
# read_voxel_size: the calibration load_volume records, without the pixels
# ---------------------------------------------------------------------------


def _no_pixel_reads(monkeypatch):
    def refuse(*a, **k):
        raise AssertionError("pixel data was read")

    monkeypatch.setattr(tifffile.TiffPageSeries, "asarray", refuse)


@pytest.mark.parametrize("kind", ["imagej", "ome"])
def test_read_voxel_size_matches_load_volume_without_reading_pixels(tmp_path, monkeypatch, kind):
    p = tmp_path / f"{kind}.tif"
    data = np.zeros((3, 8, 8), np.uint16)
    if kind == "imagej":
        tifffile.imwrite(
            p,
            data,
            imagej=True,
            resolution=(2.0, 4.0),
            metadata={"axes": "ZYX", "spacing": 3.0, "unit": "micron"},
        )
    else:
        tifffile.imwrite(
            p,
            data,
            ome=True,
            metadata={
                "axes": "ZYX",
                "PhysicalSizeX": 0.5,
                "PhysicalSizeY": 0.25,
                "PhysicalSizeZ": 3.0,
            },
        )
    _, meta = load_volume(p)
    _no_pixel_reads(monkeypatch)
    size, source = io.read_voxel_size(p)
    assert (size, source) == (meta["voxel_size_um"], meta["voxel_size_source"])
    assert size == pytest.approx((3.0, 0.25, 0.5))
    assert source == "z:file,y:file,x:file"


def test_read_voxel_size_of_an_uncalibrated_tiff_warns(tmp_path):
    p = tmp_path / "plain.tif"
    tifffile.imwrite(p, np.zeros((3, 8, 8), np.uint16), photometric="minisblack")
    with pytest.warns(RuntimeWarning, match="no z/y/x calibration"):
        assert io.read_voxel_size(p) == ((1.0, 1.0, 1.0), "z:default,y:default,x:default")


def test_read_voxel_size_other_formats_are_not_implemented(tmp_path):
    p = tmp_path / "a.npy"
    np.save(p, np.zeros((3, 8, 8)))
    with pytest.raises(NotImplementedError, match="use load_volume"):
        io.read_voxel_size(p)


@pytest.mark.parametrize("suffix", [".oib", ".oif", ".czi", ".nd2", ".lif"])
def test_load_image_reads_one_plane_of_volume_formats_and_refuses_stacks(
    tmp_path, monkeypatch, suffix
):
    # Formats read only as volumes go through their volume reader (they once fell
    # through to imageio, "Could not find a backend"): one z plane is a 2D image.
    planes = {"n": 1}

    def volume(path):
        meta = {
            "voxel_size_um": (2.0, 0.5, 0.25),
            "channel_names": ["a", "b"],
            "_read_axes": {"z", "y", "x"},
        }
        return np.arange(2 * planes["n"] * 12, dtype=np.uint16).reshape(2, planes["n"], 3, 4), meta

    monkeypatch.setitem(io.FORMATS, suffix, io.Format("vendor", volume, None))
    p = tmp_path / f"x{suffix}"
    arr, meta = load_image(p)
    assert arr.shape == (2, 3, 4) and arr[1, 2, 3] == 23
    assert meta["voxel_size_um"] == (0.5, 0.25) and meta["voxel_size_source"] == "y:file,x:file"
    assert suffix in io.IMAGE_SUFFIXES and suffix not in io.IMAGE_ONLY_SUFFIXES
    planes["n"] = 5
    with pytest.raises(
        ValueError, match=r"z-stack of 5 planes, not a 2D image; measure it with the 3D network"
    ):
        load_image(p)


def test_a_length_is_a_count_only_when_no_file_gave_its_axis_a_size():
    # a pixel taken as 1 µm is a pixel count, a plane a slice count: the run says its lengths so
    given = {"voxel_size_source": "z:file,y:default,x:default"}
    plain = {"voxel_size_source": "z:default,y:default,x:default"}
    assert io.length_unit([plain, plain], "z") == "slices"  # along z a depth is never pixels
    assert io.length_unit([plain, given], "z") == "µm"  # one file's z-step is a real length
    assert io.length_unit([given, plain], "y") == "px"  # while its pixel size is none
    assert io.length_unit([], "z") == "µm"  # no file, nothing to call pixels
    assert io.length_unit([{}], "x") == "µm"  # a file that says nothing of its sources
    # no z-step but the in-plane size known (read, or given for the run): the same slice count
    in_plane = {"voxel_size_source": "z:default,y:user,x:user"}
    assert io.length_unit([in_plane, in_plane], "z") == "slices"
    assert io.length_unit([in_plane, plain], "z") == "slices"
    assert io.length_unit([in_plane], "y") == "µm"

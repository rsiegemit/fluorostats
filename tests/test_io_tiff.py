"""TIFF metadata parser tests: OME-XML and ImageJ calibration."""

import types
import warnings

import numpy as np
import pytest
import tifffile

from fluorostats.notes import DataNote

from fluorostats import io, io_tiff


def test_ome_metadata_parse_error():
    # announced like the CZI path: the channel names and calibration are lost
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": []}
    with pytest.warns(
        RuntimeWarning, match="OME-XML .voxel size and channel names. could not be read"
    ):
        out = io_tiff._parse_ome_metadata("<not valid xml", meta)
    assert out is meta


def test_imagej_metadata_unparseable_spacing_warns():
    # spacing present but non-float -> announced, defaults kept
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": []}
    with pytest.warns(RuntimeWarning, match="'notanumber' is not a nonzero number"):
        out = io_tiff._parse_imagej_metadata({"spacing": "notanumber"}, meta)
    assert out["voxel_size_um"] == (1.0, 1.0, 1.0)


def test_ome_metadata_channel_name_append():
    ome_xml = (
        '<OME xmlns="http://www.openmicroscopy.org/Schemas/OME/2016-06">'
        '<Image><Pixels PhysicalSizeX="0.5" PhysicalSizeY="0.5" PhysicalSizeZ="2.0">'
        '<Channel Name="EGFP"/>'
        '<Channel Fluor="mCherry"/>'
        "</Pixels></Image></OME>"
    )
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": []}
    out = io_tiff._parse_ome_metadata(ome_xml, meta)
    assert out["channel_names"] == ["EGFP", "mCherry"]
    assert out["voxel_size_um"] == (2.0, 0.5, 0.5)
    assert meta == {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": []}  # not mutated


def test_ome_metadata_without_pixels_returns_meta_unchanged():
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": []}
    assert io_tiff._parse_ome_metadata("<OME><Image/></OME>", meta) == meta


def test_imagej_metadata_returns_new_dict():
    meta = {"voxel_size_um": (1.0, 0.5, 0.5), "channel_names": []}
    out = io_tiff._parse_imagej_metadata({"spacing": 2.0, "unit": "micron"}, meta)
    assert out["voxel_size_um"] == (2.0, 0.5, 0.5)
    assert meta == {"voxel_size_um": (1.0, 0.5, 0.5), "channel_names": []}
    assert io_tiff._parse_imagej_metadata({}, meta) is meta


@pytest.mark.parametrize("unit, scale", [("micron", 1.0), ("nm", 1e-3)])
def test_imagej_xy_resolution_is_read_with_its_unit(tmp_path, unit, scale):
    """ImageJ stores x/y pixel size as resolution tags (pixels per `unit`)."""
    p = tmp_path / "ij.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 8, 8), np.uint16),
        imagej=True,
        resolution=(2.0, 4.0),
        metadata={"axes": "ZYX", "spacing": 3.0, "unit": unit},
    )
    vol, meta = io.load_volume(p)
    assert meta["voxel_size_um"] == pytest.approx((3.0 * scale, 0.25 * scale, 0.5 * scale))
    assert meta["voxel_size_source"] == "z:file,y:file,x:file"
    # a 2D image is one plane: a z-stack is refused as one (r15 hardcoded G9)
    plane = tmp_path / "plane.tif"
    tifffile.imwrite(
        plane,
        np.zeros((8, 8), np.uint16),
        imagej=True,
        resolution=(2.0, 4.0),
        metadata={"unit": unit},
    )
    img, imeta = io.load_image(plane)
    assert imeta["voxel_size_um"] == pytest.approx((0.25 * scale, 0.5 * scale))
    assert imeta["voxel_size_source"] == "y:file,x:file"


def test_imagej_resolution_without_a_unit_is_not_calibration(tmp_path):
    """No unit is ImageJ's uncalibrated 'pixel': the tags say nothing about µm."""
    p = tmp_path / "ij.tif"
    tifffile.imwrite(p, np.zeros((8, 8), np.uint16), imagej=True, resolution=(2.0, 4.0))
    with pytest.warns(RuntimeWarning, match="no y/x calibration"):
        img, imeta = io.load_image(p)
    assert imeta["voxel_size_um"] == (1.0, 1.0)


@pytest.mark.parametrize(
    "tags",
    [
        {},
        {
            "XResolution": types.SimpleNamespace(value=(0, 1)),
            "YResolution": types.SimpleNamespace(value=(0, 1)),
        },
    ],
)
def test_imagej_xy_missing_or_zero_resolution_is_not_calibration(tags):
    tif = types.SimpleNamespace(pages=[types.SimpleNamespace(tags=tags)])
    assert io_tiff._imagej_xy_um(tif, {"unit": "micron"}) is None


def test_ome_unnamed_channel_keeps_its_position(tmp_path):
    # Regression: an empty Name used to be dropped, so 'GFP' moved to channel 0 and
    # the signal channel was labelled 'Ch2'.
    p = tmp_path / "unnamed.ome.tif"
    data = np.zeros((2, 3, 8, 8), np.uint16)
    data[1] = 5
    tifffile.imwrite(p, data, ome=True, metadata={"axes": "CZYX", "Channel": {"Name": ["", "GFP"]}})
    with pytest.warns(RuntimeWarning, match="calibration"):
        arr, meta = io.load_volume(p)
    assert meta["channel_names"] == ["Ch1", "GFP"]
    assert arr[meta["channel_names"].index("GFP")].max() == 5


def test_2d_ome_tiff_reads_calibration_and_channel_names(tmp_path):
    # Regression: the 2D reader read only ImageJ y/x, so a 2D OME-TIFF loaded with
    # 1.0 µm pixels and positional names while load_auto gave the file's values.
    p = tmp_path / "cyx.ome.tif"
    data = np.zeros((2, 8, 8), np.uint16)
    data[1] = 5
    tifffile.imwrite(
        p,
        data,
        ome=True,
        metadata={
            "axes": "CYX",
            "PhysicalSizeX": 0.25,
            "PhysicalSizeY": 0.25,
            "Channel": {"Name": ["DAPI", "GFP"]},
        },
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # fully calibrated in y/x: no warning
        warnings.filterwarnings(
            "ignore", ".*there is no contrast", DataNote
        )  # a zero-filled fixture
        arr, meta = io.load_image(p)
    assert meta["voxel_size_um"] == (0.25, 0.25)
    assert meta["voxel_size_source"] == "y:file,x:file"
    assert meta["channel_names"] == ["DAPI", "GFP"]
    assert meta["format"] == "ome_tiff"
    assert arr[meta["channel_names"].index("GFP")].max() == 5
    _, auto_meta = io.load_auto(p)
    assert {k: auto_meta[k] for k in meta} == meta


@pytest.mark.parametrize("spacing", [0.0, float("nan")])
def test_imagej_zero_spacing_is_not_calibration(tmp_path, spacing):
    # Regression: spacing 0 was taken as the z voxel size, labelled 'file'.
    p = tmp_path / "ij.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 8, 8), np.uint16),
        imagej=True,
        resolution=(2.0, 2.0),
        metadata={"axes": "ZYX", "spacing": spacing, "unit": "um"},
    )
    with pytest.warns(RuntimeWarning, match="not a nonzero number"):
        vol, meta = io.load_volume(p)
    assert meta["voxel_size_um"] == (1.0, 0.5, 0.5)
    assert meta["voxel_size_source"] == "z:default,y:file,x:file"
    with pytest.warns(RuntimeWarning, match="not a nonzero number"):
        assert io.read_voxel_size(p) == ((1.0, 0.5, 0.5), "z:default,y:file,x:file")


def test_imagej_inch_unit_is_converted(tmp_path):
    # Regression: 'inch' (ImageJ's unit for DPI-tagged images) was kept as µm.
    p = tmp_path / "inch.tif"
    tifffile.imwrite(
        p, np.zeros((8, 9), np.uint8), imagej=True, metadata={"unit": "inch"}, resolution=(72, 72)
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        warnings.filterwarnings(
            "ignore", ".*there is no contrast", DataNote
        )  # a zero-filled fixture
        _, meta = io.load_image(p)
    assert meta["voxel_size_um"] == pytest.approx((25400 / 72, 25400 / 72))
    assert meta["voxel_size_source"] == "y:file,x:file"


def _ome_rgb(path, shape, axes):
    """OME RGB file whose channel c, sample s holds the value 10 * c + s."""
    a = np.zeros(shape, np.uint8)
    for c in range(2):
        for s in range(3):
            a[c, ..., s] = 10 * c + s
    tifffile.imwrite(
        path,
        a,
        ome=True,
        photometric="rgb",
        metadata={"axes": axes, "Channel": {"Name": ["DAPI", "GFP"]}},
    )


@pytest.mark.parametrize(
    "load, shape, axes",
    [
        (io.load_volume, (2, 3, 8, 9, 3), "CZYXS"),
        (io.load_image, (2, 8, 9, 3), "CYXS"),
    ],
)
def test_ome_rgb_channel_names_follow_their_samples(tmp_path, load, shape, axes):
    # Regression: the samples were expanded channel-major but the names were not, so
    # 'GFP' named DAPI's second sample and GFP's data was under Ch4-Ch6.
    p = tmp_path / "rgb.ome.tif"
    _ome_rgb(p, shape, axes)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # uncalibrated
        arr, meta = load(p)
    assert meta["channel_names"] == [f"{n}[{s}]" for n in ("DAPI", "GFP") for s in range(3)]
    assert [int(arr[i].max()) for i in range(6)] == [10 * c + s for c in range(2) for s in range(3)]


def test_imagej_negative_spacing_gives_its_magnitude(tmp_path):
    # A stack acquired top-down has a negative spacing; it was read as -2.0 µm.
    p = tmp_path / "ij.tif"
    tifffile.imwrite(
        p,
        np.zeros((3, 8, 8), np.uint16),
        imagej=True,
        resolution=(2.0, 2.0),
        metadata={"axes": "ZYX", "spacing": -2.0, "unit": "um"},
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        warnings.filterwarnings(
            "ignore", ".*there is no contrast", DataNote
        )  # a zero-filled fixture
        _, meta = io.load_volume(p)
    assert meta["voxel_size_um"] == (2.0, 0.5, 0.5)
    assert meta["voxel_size_source"] == "z:file,y:file,x:file"


def test_ome_reading_the_first_of_several_series_is_announced(tmp_path):
    # Regression: only the first OME Image was read, without a word.
    p = tmp_path / "two.ome.tif"
    with tifffile.TiffWriter(p, ome=True) as tif:
        for value in (1, 2):
            tif.write(np.full((3, 8, 8), value, np.uint16), metadata={"axes": "ZYX"})
    with pytest.warns(RuntimeWarning, match="two.ome.tif: reading the first of 2 series only"):
        vol, _ = io.load_volume(p)
    assert vol.shape == (1, 3, 8, 8) and vol.max() == 1
    with (
        pytest.warns(RuntimeWarning, match="the first of 2 series only"),
        pytest.raises(ValueError, match="z-stack of 3 planes"),
    ):
        io.load_image(p)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"imagej": True, "metadata": {"axes": "ZYX", "spacing": 2.0, "unit": "um", "zunit": "ell"}},
        {"imagej": True, "metadata": {"axes": "ZYX", "spacing": 0.0, "unit": "um"}},
        {
            "ome": True,
            "metadata": {"axes": "ZYX", "PhysicalSizeZ": 2.0, "PhysicalSizeZUnit": "ell"},
        },
    ],
)
def test_2d_read_does_not_warn_about_the_z_spacing(tmp_path, kwargs):
    # Regression: load_image parsed the z spacing it then discards, and warned about it.
    p = tmp_path / "zstack.tif"
    tifffile.imwrite(p, np.zeros((5, 8, 8), np.uint16), resolution=(2.0, 2.0), **kwargs)
    with warnings.catch_warnings(record=True) as rec, pytest.raises(ValueError, match="z-stack"):
        warnings.simplefilter("always")
        io.load_image(p)  # refused as a z-stack (r15 hardcoded G9), and silent on its z spacing
    assert not [w for w in rec if "z voxel size" in str(w.message) or "spacing" in str(w.message)]
    with pytest.warns(RuntimeWarning, match="z voxel size|spacing|length unit .ell."):
        io.load_volume(p)  # the volume read still says it


# ---------------------------------------------------------------------------
# Damaged files: refused in plain words, never read as part of themselves
# ---------------------------------------------------------------------------


def _imagej_stack(path, z=6):
    vol = np.arange(z * 16 * 16, dtype=np.uint16).reshape(z, 16, 16)
    tifffile.imwrite(path, vol, imagej=True, metadata={"spacing": 2.0, "unit": "um", "axes": "ZYX"})
    return path


@pytest.mark.parametrize("keep", [1 / 3, 0.9])
def test_a_truncated_tiff_is_refused_not_read_as_fewer_slices(tmp_path, keep):
    # cut in the page chain (1/3) or inside the last plane's data (0.9)
    good = _imagej_stack(tmp_path / "good.tif").read_bytes()
    cut = tmp_path / "cut.tif"
    cut.write_bytes(good[: int(len(good) * keep)])
    for load in (io.load_volume, io.load_image):
        with pytest.raises(ValueError, match="cut.tif: the file is truncated or damaged"):
            load(cut)


def test_a_plain_tiff_with_a_broken_page_chain_is_refused(tmp_path):
    good = tmp_path / "plain.tif"
    tifffile.imwrite(
        good, np.zeros((4, 16, 16), np.uint16), photometric="minisblack", metadata=None
    )
    data = good.read_bytes()
    cut = tmp_path / "cut.tif"
    cut.write_bytes(data[: len(data) - 40])  # the last page's IFD is cut short
    with pytest.raises(ValueError, match="truncated or damaged"):
        io.load_volume(cut)


def test_a_tiff_cut_inside_its_only_plane_is_refused(tmp_path):
    good = tmp_path / "one.tif"
    tifffile.imwrite(good, np.ones((64, 64), np.uint16), metadata=None)
    cut = tmp_path / "cut.tif"
    cut.write_bytes(good.read_bytes()[:-100])
    with pytest.raises(
        ValueError, match="cut.tif: the file is truncated or damaged .its data runs"
    ):
        io.load_image(cut)


def test_a_compressed_tiff_cut_inside_its_last_plane_is_refused(tmp_path):
    # compressed planes are not one contiguous block: each page's data is checked
    good = tmp_path / "z.tif"
    rng = np.random.default_rng(0)
    data = rng.integers(0, 4000, (3, 64, 64), dtype=np.uint16)
    tifffile.imwrite(good, data, compression="zlib", photometric="minisblack", metadata=None)
    cut = tmp_path / "cut.tif"
    cut.write_bytes(good.read_bytes()[:-100])
    with pytest.raises(
        ValueError, match="cut.tif: the file is truncated or damaged .its data runs"
    ):
        io.load_volume(cut)


def test_an_imagej_header_counting_more_images_than_there_are_is_damage():
    series = types.SimpleNamespace(shape=(2, 4, 4), axes="ZYX", size=32)
    tif = types.SimpleNamespace(pages=[], series=[series], imagej_metadata={"images": 5})
    assert io_tiff._damage(tif, []) == "its ImageJ header counts 5 images; 2 are there"


@pytest.mark.parametrize(
    "logged",
    [  # tifffile words a broken page chain differently from one release to the next
        "<tifffile.TiffPages @8> invalid page offset 196904",
        "<tifffile.TiffPages @8> invalid offset to page 4 @3240 raised error('unpack requires')",
    ],
)
def test_a_broken_page_chain_is_damage_in_every_wording_tifffile_logs(logged):
    tif = types.SimpleNamespace(pages=[])
    assert io_tiff._damage(tif, [logged]) == logged.split("> ", 1)[1]


def test_a_tiff_tifffile_cannot_parse_is_damaged(tmp_path, monkeypatch):
    path = tmp_path / "x.tif"
    path.write_bytes(b"II*\x00")

    def broken(_):
        raise tifffile.TiffFileError("corrupted IFD structure")

    monkeypatch.setattr(io_tiff.tifffile, "TiffFile", broken)
    with pytest.raises(
        ValueError, match=r"x.tif: the file is truncated or damaged \(corrupted IFD"
    ):
        io.load_volume(path)


def test_a_tiff_whose_first_page_cannot_be_found_is_damaged_not_foreign(tmp_path):
    bad = tmp_path / "bad.tif"
    bad.write_bytes(b"II*\x00" + (10**9).to_bytes(4, "little") + bytes(64))
    with pytest.raises(ValueError, match="bad.tif: the file is truncated or damaged"):
        io.load_volume(bad)


def test_an_empty_file_and_a_text_file_are_named_in_plain_words(tmp_path):
    empty, text = tmp_path / "empty.tif", tmp_path / "text.tif"
    empty.write_bytes(b"")
    text.write_text("this is text, not an image\n")
    with pytest.raises(ValueError, match=r"empty.tif: the file is empty \(0 bytes\)"):
        io.load_volume(empty)
    with pytest.raises(ValueError, match="text.tif: not a TIFF file"):
        io.load_image(text)


def test_a_complete_tiff_still_reads_every_slice(tmp_path):
    vol, _ = io.load_volume(_imagej_stack(tmp_path / "good.tif"))
    assert vol.shape == (1, 6, 16, 16)


@pytest.mark.parametrize(
    ("shape", "kw"),
    [
        (
            (6, 2, 16, 20),
            {"imagej": True, "metadata": {"axes": "ZCYX", "spacing": 2.0, "unit": "um"}},
        ),
        ((3, 4, 2, 16, 20), {"ome": True, "metadata": {"axes": "TZCYX", "PhysicalSizeX": 0.5}}),
        ((16, 20, 3), {"photometric": "rgb"}),
        ((5, 16, 20), {}),
        ((1, 16, 20), {"imagej": True, "metadata": {"axes": "ZYX"}}),
    ],
)
def test_the_layout_read_from_the_header_is_the_one_the_pixels_load_with(
    tmp_path, monkeypatch, shape, kw
):
    """`read_volume_layout` reads no pixel and gives the shape and meta `load_volume` gives."""
    p = tmp_path / "s.tif"
    tifffile.imwrite(p, np.arange(np.prod(shape), dtype=np.uint16).reshape(shape), **kw)
    data, meta = io.load_volume(p)

    def no_pixels(*_a, **_k):
        raise AssertionError("a pixel was read")

    monkeypatch.setattr(tifffile.TiffPageSeries, "asarray", no_pixels)
    monkeypatch.setattr(tifffile.TiffFile, "asarray", no_pixels)
    shape_read, meta_read = io.read_volume_layout(p)
    assert shape_read == data.shape and meta_read["dtype"] == "uint16"
    for key in ("voxel_size_um", "voxel_size_source", "channel_names", "time_points"):
        assert meta_read.get(key) == meta.get(key)


def test_a_header_read_refuses_what_a_load_refuses_and_leaves_other_formats_to_the_pixels(tmp_path):
    (tmp_path / "empty.tif").write_bytes(b"")
    with pytest.raises(ValueError, match="the file is empty"):
        io.read_volume_layout(tmp_path / "empty.tif")
    (tmp_path / "junk.tif").write_bytes(b"not a tiff")
    with pytest.raises(ValueError, match="not a TIFF file"):
        io.read_volume_layout(tmp_path / "junk.tif")
    np.save(tmp_path / "a.npy", np.zeros((2, 4, 4)))
    for other in (tmp_path / "a.npy", tmp_path):  # a vendor format, a folder export
        with pytest.raises(NotImplementedError):
            io.read_volume_layout(other)


def test_tifffiles_own_log_lines_never_reach_the_console_raw(tmp_path, capfd):
    """r15 walk N2: "<tifffile.TiffPages @…> …" is said as the file's refusal, never raw."""
    import logging

    logging.getLogger("tifffile").error("<tifffile.TiffPages @8> invalid offset to first page")
    bad = tmp_path / "bad.tif"
    bad.write_bytes(b"II*\x00" + (99999).to_bytes(4, "little") + bytes(8))
    with pytest.raises(ValueError, match="bad.tif: the file is truncated or damaged"):
        io.load_volume(bad)
    assert "tifffile" not in capfd.readouterr().err


# ---------------------------------------------------------------------------
# Calibration of TIFF flavours other than OME and ImageJ (gen-engine S14, S15)
# ---------------------------------------------------------------------------


def _open_tiff(**flavours):
    """An open-TIFF stand-in carrying only the metadata `_tiff_volume_meta` reads."""
    page = types.SimpleNamespace(resolutionunit=tifffile.RESUNIT.INCH, resolution=(72.0, 72.0))
    base = {
        "ome_metadata": None,
        "imagej_metadata": None,
        "lsm_metadata": None,
        "stk_metadata": None,
        "pages": [page],
    }
    return types.SimpleNamespace(**{**base, **flavours})


def test_zeiss_lsm_voxel_size_is_read_in_metres():
    lsm = {"VoxelSizeX": 0.415e-6, "VoxelSizeY": 0.415e-6, "VoxelSizeZ": 2.0e-6}
    meta = io_tiff._tiff_volume_meta(_open_tiff(lsm_metadata=lsm))
    assert meta["voxel_size_um"] == pytest.approx((2.0, 0.415, 0.415))
    assert meta["_read_axes"] == {"z", "y", "x"}
    assert meta["format"] == "lsm"


def test_metamorph_stk_calibration_is_read_with_its_unit():
    stk = {"XCalibration": 0.65, "YCalibration": 0.65, "CalibrationUnits": "um"}
    meta = io_tiff._tiff_volume_meta(_open_tiff(stk_metadata=stk))
    assert meta["voxel_size_um"] == pytest.approx((1.0, 0.65, 0.65))
    assert meta["_read_axes"] == {"y", "x"}
    assert meta["format"] == "stk"


def test_an_uncalibrated_metamorph_stk_stays_uncalibrated():
    stk = {"XCalibration": 1.0, "YCalibration": 1.0, "CalibrationUnits": "pixel"}
    meta = io_tiff._tiff_volume_meta(_open_tiff(stk_metadata=stk))
    assert "_read_axes" not in meta
    assert meta["format"] == "stk"


@pytest.mark.parametrize(
    ("unit", "per_unit", "um"),
    [
        (tifffile.RESUNIT.CENTIMETER, 25_000.0, 0.4),  # LAS X / NIS-Elements "Export TIFF"
        (tifffile.RESUNIT.MILLIMETER, 2_000.0, 0.5),
        (tifffile.RESUNIT.MICROMETER, 0.5, 2.0),
    ],
)
def test_a_plain_tiff_resolution_in_a_length_unit_is_calibration(tmp_path, unit, per_unit, um):
    p = tmp_path / "export.tif"
    tifffile.imwrite(
        p, np.zeros((3, 8, 8), np.uint16), resolution=(per_unit, per_unit), resolutionunit=unit
    )
    _, meta = io.load_volume(p)
    assert meta["voxel_size_um"][1:] == pytest.approx((um, um))
    assert meta["voxel_size_source"] == "z:default,y:file,x:file"


@pytest.mark.parametrize("unit", [tifffile.RESUNIT.INCH, tifffile.RESUNIT.NONE])
def test_a_plain_tiff_resolution_in_inches_or_no_unit_is_not_calibration(tmp_path, unit):
    # 72 dpi is most writers' default, not a pixel size
    p = tmp_path / "export.tif"
    tifffile.imwrite(p, np.zeros((8, 8), np.uint16), resolution=(72, 72), resolutionunit=unit)
    _, meta = io.load_image(p)
    assert meta["voxel_size_source"] == "y:default,x:default"


@pytest.mark.parametrize("suffix", [".lsm", ".stk"])
def test_lsm_and_stk_files_are_read_as_tiffs(tmp_path, suffix):
    vol = np.arange(5 * 8 * 8, dtype=np.uint16).reshape(5, 8, 8)
    for name in (f"scan{suffix}", "scan.tif"):
        tifffile.imwrite(tmp_path / name, vol)
    arr, _ = io.load_volume(tmp_path / f"scan{suffix}")
    np.testing.assert_array_equal(arr, io.load_volume(tmp_path / "scan.tif")[0])
    assert suffix in io.VOLUME_SUFFIXES


@pytest.mark.parametrize(("suffix", "export"), [(".oir", "OME-TIFF"), (".ims", "TIFF")])
def test_formats_no_installed_reader_opens_are_refused_naming_an_export(tmp_path, suffix, export):
    p = tmp_path / f"scan{suffix}"
    p.write_bytes(b"\0" * 16)
    for load in (io.load_volume, io.load_image):
        with pytest.raises(ValueError, match=f"cannot read {suffix}.*{export}"):
            load(p)

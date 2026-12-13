"""A 2D image read of a TIFF whose planes are z-slices or unlabelled (r15 hardcoded G3, G9)."""

import warnings

import numpy as np
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import io
from fluorostats.cli import cli
from fluorostats.io_canonical import planes
from fluorostats.notes import DataNote


@pytest.fixture
def two_planes(tmp_path):
    """A TIFF of two unlabelled planes (tifffile's QYX), plane 1 brighter."""
    p = tmp_path / "two.tif"
    tifffile.imwrite(p, np.stack([np.zeros((16, 16)), np.full((16, 16), 9)]).astype(np.uint16))
    assert tifffile.TiffFile(p).series[0].axes == "QYX"
    return p


def test_unset_planes_of_a_2d_image_are_read_as_channels_and_said(two_planes):
    with pytest.warns(
        RuntimeWarning, match="its 2 planes are z-slices or channels; they are read as channels"
    ):
        img, meta = io.load_image(two_planes)
    assert img.shape == (2, 16, 16)
    assert img[1].mean() == 9
    assert meta["channel_names"] == ["Ch1", "Ch2"]


def test_planes_said_to_be_channels_are_read_so_without_a_note(two_planes):
    with planes("channels"), warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        img, _ = io.load_image(two_planes)
    assert img.shape == (2, 16, 16)
    assert not [w for w in said if "z-slices or channels" in str(w.message)]


def test_planes_said_to_be_z_are_refused_as_a_z_stack(two_planes):
    with (
        planes("z"),
        pytest.raises(
            ValueError,
            match=r"two.tif is a z-stack of 2 planes, not a 2D image; measure it with the 3D network",
        ),
    ):
        io.load_image(two_planes)


def test_a_labelled_z_stack_tiff_is_refused_as_a_2d_image(tmp_path):
    p = tmp_path / "zyx.tif"
    tifffile.imwrite(p, np.zeros((5, 16, 16), np.uint16), imagej=True, metadata={"axes": "ZYX"})
    with pytest.raises(ValueError, match=r"zyx.tif is a z-stack of 5 planes, not a 2D image"):
        io.load_image(p)
    assert io.load_volume(p)[0].shape == (1, 5, 16, 16)


def test_quant2d_help_says_how_it_reads_unlabelled_planes():
    said = " ".join(
        CliRunner().invoke(cli, ["quant2d", "--help"], terminal_width=400).output.split()
    )
    assert "Unset: channels, said in the run's notes" in said
    assert "Unset: z-slices" not in said
    three = " ".join(
        CliRunner().invoke(cli, ["quant3d", "--help"], terminal_width=400).output.split()
    )
    assert "Unset: z-slices, said in the run's notes" in three


def test_unlabelled_planes_read_unasked_are_a_recorded_note(two_planes):
    """r15 correctness N2: the board and Methods say a reading nobody chose."""
    with pytest.warns(DataNote) as said:
        io.load_volume(two_planes)
        io.load_image(two_planes)
    codes = [
        (w.message.code, "two.tif" in str(w.message))
        for w in said
        if "z-slices or channels" in str(w.message)
    ]
    assert codes == [("planes_unsaid", True), ("planes_unsaid", True)]
    with planes("z"), warnings.catch_warnings(record=True) as asked:
        warnings.simplefilter("always")
        io.load_volume(two_planes)
    assert not [
        w for w in asked if isinstance(w.message, DataNote) and w.message.code == "planes_unsaid"
    ]


@pytest.mark.parametrize("planes_are", ["z", "channels"])
def test_quant2d_refuses_planes_answered_as_z_and_measures_channels(tmp_path, planes_are):
    """r15 correctness N1: planes said to be z-slices are never measured as a channel."""
    rng = np.random.default_rng(0)
    for c in "AB":
        (tmp_path / "in" / c).mkdir(parents=True)
        for i in range(2):
            pic = (rng.random((3, 32, 32)) * 1000).astype(np.uint16)
            tifffile.imwrite(tmp_path / "in" / c / f"s{i}.tif", pic, photometric="minisblack")
    out = tmp_path / "out"
    args = ["--input", str(tmp_path / "in"), "--output", str(out), "--planes", planes_are]
    ran = CliRunner().invoke(cli, ["quant2d", *args, "--workers", "1"])
    if planes_are == "z":
        assert ran.exit_code != 0
        assert (
            "s0.tif is a z-stack of 3 planes, not a 2D image" in (out / "failures.csv").read_text()
        )
        assert not (out / "per_file.csv").exists()
    else:
        assert ran.exit_code == 0, ran.output
        assert "(3, 32, 32)" in (out / "per_file.csv").read_text()


def test_depth_refuses_planes_read_as_channels_as_a_single_plane(two_planes):
    """r15 walk-ood N21: said as quant3d says it, never as a λ fit short of slices."""
    from fluorostats import depth_batch

    with planes("channels"), warnings.catch_warnings():
        warnings.simplefilter("ignore")
        vol, meta = io.load_volume(two_planes)
    assert vol.shape[1] == 1
    with pytest.raises(ValueError, match=r"^two.tif: a single 2D plane, not a z-stack") as refused:
        depth_batch.analyse_volume(vol, meta, None, {}, "two.tif")
    assert "λ fit" not in str(refused.value)


def test_a_colour_z_stack_of_unnamed_planes_is_no_2d_image(tmp_path):
    """Its colour samples are its channels, so its unnamed planes are left to the shape rule,
    which refuses it as a 2D image."""
    p = tmp_path / "rgb.tif"
    tifffile.imwrite(p, np.zeros((6, 16, 16, 3), np.uint8), photometric="rgb")
    assert tifffile.TiffFile(p).series[0].axes == "QYXS"
    with pytest.raises(ValueError, match="measure it with a 3D analysis"):
        io.load_image(p)

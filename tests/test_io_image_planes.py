"""Reading a TIFF whose planes are z-slices or unlabelled: as a 2D image, as a volume
(z until someone says otherwise, asked about in the GUI, said with --planes on the
command line and kept in the run's record), and a z-stack refused by a 2D analysis."""

import json
import warnings
from urllib.parse import unquote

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


def _planes_file(path, n: int = 4) -> None:
    # one blob per plane, each in its own place: as channels, a picture of 4 signals
    arr = np.zeros((n, 32, 32), np.uint16)
    for i in range(n):
        arr[i, 4 + 6 * i : 9 + 6 * i, 4:28] = 1000 + 100 * i
    tifffile.imwrite(path, arr, metadata=None, photometric="minisblack")  # read as IYX


def _said(caught) -> list[str]:
    return [str(w.message) for w in caught if "planes are z-slices or channels" in str(w.message)]


def test_unlabelled_planes_are_z_until_said_and_marked_for_asking(tmp_path):
    f = tmp_path / "q.tif"
    _planes_file(f)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        arr, meta = io.load_volume(f)
    assert arr.shape == (1, 4, 32, 32) and meta["unlabelled_planes"] == 4
    # named for its file and recorded, as every note on the data is (r15 correctness N2, walk N18)
    [said] = _said(caught)
    assert said.endswith(
        "/q.tif: the file does not say whether its 4 planes are z-slices or channels; they are "
        "read as z-slices of one stack (nothing said otherwise)."
    )
    with warnings.catch_warnings(record=True) as caught, planes("channels"):
        warnings.simplefilter("always")
        arr, meta = io.load_volume(f)
    assert arr.shape == (4, 1, 32, 32) and meta["unlabelled_planes"] == 4
    # an answer given is no note the run records, yet the console still names the file (r15 walk N18)
    assert _said(caught)[0].endswith(
        "/q.tif: the file does not say whether its 4 planes are z-slices or channels; they are read as channels, as asked."
    )
    with warnings.catch_warnings(record=True) as caught, planes("z"):
        warnings.simplefilter("always")
        assert io.load_volume(f)[0].shape == (1, 4, 32, 32)
    assert _said(caught)[0].endswith("read as z-slices of one stack.")
    # many planes are a z-stack: read as z, never asked about
    many = tmp_path / "many.tif"
    _planes_file(many, 12)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        assert "unlabelled_planes" not in io.load_volume(many)[1]


def test_the_command_line_reads_planes_as_said_and_records_it(tmp_path):
    root = tmp_path / "in"
    for cond in ("Plain", "Treated"):
        (root / cond).mkdir(parents=True)
        for i in range(2):
            _planes_file(root / cond / f"s{i}.tif")
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(root), "--output", str(out), "--no-plots", "--workers", "1"]
    ran = CliRunner().invoke(
        cli, [*args, "--no-overlays", "--planes", "channels", "--channel", "2"]
    )
    assert ran.exit_code == 0, ran.output
    record = json.loads((out / "run_config.json").read_text())
    assert record["planes"] == "channels"
    refused = CliRunner().invoke(cli, ["quant2d", "--planes", "rows"])
    assert refused.exit_code == 2 and "'rows' is not one of 'z', 'channels'" in refused.output


def test_the_gui_asks_and_reads_every_view_of_the_file_as_answered(tmp_path):
    pytest.importorskip("fastapi")
    from gui_data import served

    env = served(tmp_path)
    c, root = env["client"], env["root"]
    f = root / "q.tif"
    _planes_file(f, 7)
    meta = c.get("/api/stack/meta", params={"path": str(f)}).json()
    assert (meta["shape"][:2], meta["unlabelled_planes"], meta["planes"]) == ([1, 7], 7, None)
    head = c.post("/api/stack/headers", json={"paths": [str(f)]}).json()[0]
    assert head["imaging"]["unlabelled_planes"] == 7 and head["imaging"]["planes"] is None
    said = c.post("/api/stack/planes", json={"paths": [str(f)], "planes": "channels"})
    assert said.status_code == 200 and said.json()["planes"] == "channels"
    meta = c.get("/api/stack/meta", params={"path": str(f)}).json()
    assert (meta["shape"][:2], meta["planes"]) == ([7, 1], "channels")
    assert any("read as channels, as asked" in w for w in meta["warnings"])
    head = c.post("/api/stack/headers", json={"paths": [str(f)]}).json()[0]
    assert head["imaging"]["shape"][:2] == [7, 1]
    # the answer rides with how the file was imaged, header and picture alike, so Run never
    # asks again about a file answered in Explore (r15 walk N15)
    assert head["imaging"]["planes"] == "channels"
    thumb = c.get("/api/stack/thumb", params={"path": str(f)})
    assert json.loads(unquote(thumb.headers["X-Imaging"]))["planes"] == "channels"
    refused = c.post("/api/stack/planes", json={"paths": [str(f)], "planes": "rows"})
    assert refused.status_code == 422
    outside = c.post("/api/stack/planes", json={"paths": [str(tmp_path)], "planes": "z"})
    assert outside.status_code in (403, 404)


# ---------------------------------------------------------------------------
# 2D coverage refuses a z-stack in the app's words, not a library call's
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("suffix", [".oib", ".czi"])
def test_a_z_stack_in_a_2d_analysis_is_refused_without_naming_a_function(
    tmp_path, monkeypatch, suffix
):
    def volume(path):
        meta = {
            "voxel_size_um": (2.0, 0.5, 0.25),
            "channel_names": ["a"],
            "_read_axes": {"z", "y", "x"},
        }
        return np.zeros((1, 5, 3, 4), np.uint16), meta

    monkeypatch.setitem(io.FORMATS, suffix, io.Format("vendor", volume, None))
    with pytest.raises(ValueError, match=r"z-stack of 5") as refused:
        io.load_image(tmp_path / f"stack{suffix}")
    said = str(refused.value)
    assert "load_volume" not in said and "quant3d" not in said and "quant2d" not in said
    assert "3D network and coverage" in said  # the analysis that does measure a z-stack

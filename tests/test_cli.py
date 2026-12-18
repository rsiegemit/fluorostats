"""Tests for fluorostats.cli. The smoke tests exercise the quant2d / quant3d pipelines end to end.

These drive io -> preprocess -> segment -> metrics -> report -> qc -> plots in
one pass, so they guard the whole command path (previously 0% covered)."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from cli_data import blob_2d, blob_3d, make_dataset
from fluorostats import parallel
from fluorostats.cli import cli, _parse_channel


def test_cli_quant2d(tmp_path):
    make_dataset(tmp_path / "in", blob_2d)
    res = CliRunner().invoke(
        cli, ["quant2d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "out")]
    )
    assert res.exit_code == 0, res.output
    df = pd.read_csv(tmp_path / "out" / "per_file.csv")
    assert len(df) == 6 and df["area_fraction"].between(0, 1).all()
    assert set(pd.read_csv(tmp_path / "out" / "per_condition.csv")["condition"]) == {
        "Glass",
        "Hollow",
    }
    assert (tmp_path / "out" / "plots" / "pvalues.csv").exists()


def test_cli_quant3d(tmp_path):
    make_dataset(tmp_path / "in", blob_3d)
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-skeleton",
        ],
    )
    assert res.exit_code == 0, res.output
    assert list((tmp_path / "out").rglob("*.csv"))
    # each row records which channel was measured and where its calibration came from
    df = pd.read_csv(tmp_path / "out" / "per_file.csv")
    assert {"voxel_size_source", "channel_used"} <= set(df.columns)
    assert df["voxel_size_source"].str.contains("default").all()  # synthetic TIFFs
    assert df["channel_used"].iloc[0].startswith("0")


def test_cli_quant3d_downsample_xy_pools_every_channel_and_records_it(tmp_path):
    make_dataset(tmp_path / "in", blob_3d)
    base = ["quant3d", "--input", str(tmp_path / "in"), "--no-skeleton", "--no-plots"]
    full = CliRunner().invoke(cli, [*base, "--output", str(tmp_path / "full")])
    pooled = CliRunner().invoke(
        cli, [*base, "--output", str(tmp_path / "pooled"), "--downsample-xy", "2"]
    )
    assert full.exit_code == 0 and pooled.exit_code == 0, pooled.output
    a = pd.read_csv(tmp_path / "full" / "per_file.csv")
    b = pd.read_csv(tmp_path / "pooled" / "per_file.csv")
    # the measured grid: 48 x 48 pixels pooled 2 x 2, each pixel twice as wide
    assert set(a["shape"]) == {"(1, 8, 48, 48)"} and set(b["shape"]) == {"(1, 8, 24, 24)"}
    assert set(b["voxel_size_um"]) == {"(1.0, 2.0, 2.0)"}
    # a 2 x 2 average keeps the bright square, so the measured share barely moves
    assert np.allclose(a["volume_fraction"], b["volume_fraction"], atol=0.05)
    config = json.loads((tmp_path / "pooled" / "run_config.json").read_text())
    assert config["downsample_xy"] == 2
    assert json.loads((tmp_path / "full" / "run_config.json").read_text())["downsample_xy"] == 1


def test_pooled_volume_is_unchanged_at_one_and_pools_each_channel():
    from fluorostats.cli_measure import pooled_volume

    arr = np.arange(2 * 3 * 5 * 6, dtype=np.uint16).reshape(2, 3, 5, 6)
    meta = {"voxel_size_um": (2.0, 0.5, 0.25), "channel_names": ["a", "b"]}
    assert pooled_volume(arr, meta, 1) == (arr, meta)
    pooled, scaled = pooled_volume(arr, meta, 2)
    assert pooled.shape == (2, 3, 2, 3) and pooled.dtype == np.float32
    assert pooled[1, 2, 0, 0] == arr[1, 2, :2, :2].mean()  # the odd row is cropped
    assert scaled["voxel_size_um"] == (2.0, 1.0, 0.5) and scaled["downsample_xy"] == 2
    assert meta["voxel_size_um"] == (2.0, 0.5, 0.25)  # the caller's metadata is not changed


def test_cli_formats():
    res = CliRunner().invoke(cli, ["formats"])
    assert res.exit_code == 0
    assert "[x] .tif" in res.output
    # fluorostats is not on PyPI: the hint installs the readers into a checkout or
    # on their own, never "pip install fluorostats[...]" (a command that fails).
    hints = [line for line in res.output.splitlines() if "pip install" in line]
    assert hints and not any("pip install fluorostats" in h or '"fluorostats[' in h for h in hints)
    assert any('-e ".[all]"' in h for h in hints) and any("readlif" in h for h in hints)


@pytest.mark.parametrize("flags", [["--prune"], ["--min-branch-length", "3"]])
def test_pruning_options_with_no_skeleton_are_a_usage_error(tmp_path, flags):
    # Regression (C5): --prune / --min-branch-length were silently ignored under
    # --no-skeleton.
    make_dataset(tmp_path / "in", blob_3d)
    args = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "out")]
    res = CliRunner().invoke(cli, args + ["--no-skeleton", *flags])
    assert res.exit_code == 2 and "--no-skeleton" in res.output
    assert not (tmp_path / "out").exists()


# ---------------------------------------------------------------------------
# quant3d with --bg-radius > 0  (line 144)
# ---------------------------------------------------------------------------


def test_quant3d_bg_radius(tmp_path):
    """quant3d with --bg-radius should run background_subtract and exit 0."""
    d = tmp_path / "in" / "cond"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_3d(0))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--bg-radius",
            "5",
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert json.loads((tmp_path / "out" / "run_config.json").read_text())["bg_radius"] == 5
    assert len(pd.read_csv(tmp_path / "out" / "per_file.csv")) == 1


# ---------------------------------------------------------------------------
# quant3d without --no-skeleton  (line 155)
# ---------------------------------------------------------------------------


def test_quant3d_with_skeleton(tmp_path):
    """quant3d without --no-skeleton exercises the skeleton_metrics branch."""
    d = tmp_path / "in" / "cond"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_3d(1))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    row = pd.read_csv(tmp_path / "out" / "per_file.csv").iloc[0]
    # measured (a number, possibly 0), not left blank as with --no-skeleton
    assert row[["total_length_um", "n_branches", "n_junctions"]].notna().all()


# ---------------------------------------------------------------------------
# cli_quant._write_plots_and_pvalues early return when single condition
# ---------------------------------------------------------------------------


def test_quant3d_single_condition_no_plots(tmp_path):
    """Single-condition run with --no-plots hits the early return in _write_plots_and_pvalues."""
    d = tmp_path / "in" / "Glass"
    d.mkdir(parents=True)
    for i in range(3):
        tifffile.imwrite(d / f"s{i}.tif", blob_3d(i))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert not (tmp_path / "out" / "plots").exists()
    assert pd.read_csv(tmp_path / "out" / "per_condition.csv")["condition"].tolist() == ["Glass"]


def test_quant2d_single_condition_no_plots(tmp_path):
    """quant2d single condition triggers _write_plots_and_pvalues early return."""
    d = tmp_path / "in" / "Glass"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_2d(0))
    res = CliRunner().invoke(
        cli,
        [
            "quant2d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert not (tmp_path / "out" / "plots").exists()
    assert pd.read_csv(tmp_path / "out" / "per_condition.csv")["condition"].tolist() == ["Glass"]


# ---------------------------------------------------------------------------
# _parse_channel: None, int, str  (lines 368-371)
# ---------------------------------------------------------------------------


def test_parse_channel_none():
    assert _parse_channel(None) is None


def test_parse_channel_int_string():
    assert _parse_channel("1") == 1
    assert isinstance(_parse_channel("1"), int)


def test_parse_channel_name_string():
    result = _parse_channel("green")
    assert result == "green"
    assert isinstance(result, str)


def test_cli_quant3d_channel_int(tmp_path):
    """--channel 0 (integer) is accepted by the CLI."""
    d = tmp_path / "in" / "cond"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_3d(3))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--channel",
            "0",
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert pd.read_csv(tmp_path / "out" / "per_file.csv")["channel_used"].tolist() == ["0 (Ch1)"]


def test_cli_quant3d_channel_name(tmp_path):
    """--channel with a name string reaches _parse_channel's str branch (returns str not int).

    The channel may not match in the test tiff; we verify the code path through
    _parse_channel is exercised (returns a str) and the CLI doesn't crash on the
    argument parse itself — the ValueError from mismatched channel name is a
    runtime error, not a CLI parse error.
    """
    # _parse_channel("Ch1") returns "Ch1" — test the str-return path directly
    result = _parse_channel("Ch1")
    assert isinstance(result, str)
    assert result == "Ch1"

    # Also confirm the CLI accepts a string value for --channel (no argument-parse error)
    d = tmp_path / "in" / "cond"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_3d(4))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--channel",
            "Ch1",  # matches the auto-named channel in a single-channel tiff
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert pd.read_csv(tmp_path / "out" / "per_file.csv")["channel_used"].tolist() == ["0 (Ch1)"]


@pytest.mark.parametrize(
    "opt,val",
    [("--threshold-scale", "0"), ("--min-size", "-1"), ("--sigma", "-0.5"), ("--bg-radius", "-3")],
)
def test_cli_rejects_out_of_range_options(tmp_path, opt, val):
    (tmp_path / "in").mkdir()
    for cmd in ("quant2d", "quant3d"):
        res = CliRunner().invoke(
            cli, [cmd, "--input", str(tmp_path / "in"), "--output", str(tmp_path / "out"), opt, val]
        )
        assert res.exit_code == 2 and "Invalid value" in res.output


def test_no_skeleton_leaves_skeleton_columns_blank_not_zero(tmp_path):
    # Regression: --no-skeleton wrote 0 into the skeleton columns, which were then
    # summarised, plotted and Mann-Whitney-tested as if they had been measured.

    make_dataset(tmp_path / "in", blob_3d)
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-skeleton",
            "--no-overlays",
        ],
    )
    assert res.exit_code == 0, res.output
    df = pd.read_csv(tmp_path / "out" / "per_file.csv")
    for col in (
        "total_length_um",
        "n_branches",
        "n_junctions",
        "n_junction_nodes",
        "mean_branch_length_um",
    ):
        assert df[col].isna().all()
    assert df["volume_fraction"].notna().all()
    plots_dir = tmp_path / "out" / "plots"
    assert list(plots_dir.glob("volume_fraction_*"))
    assert not list(plots_dir.glob("total_length_um_*"))
    metrics = pd.read_csv(plots_dir / "pvalues.csv")["metric"].tolist()
    assert "volume_fraction" in metrics and "total_length_um" not in metrics


def test_quant2d_records_calibration_crop_box_and_um2_cluster_areas(tmp_path, monkeypatch):
    # quant2d dropped the loader's pixel size and the auto-crop box, so the µm² cluster
    # areas never reached any output.
    from fluorostats import io as iq_io

    make_dataset(tmp_path / "in", blob_2d)
    load_image = iq_io.load_image

    def calibrated(path):
        arr, meta = load_image(path)
        return arr, {**meta, "voxel_size_um": (0.5, 0.5), "voxel_size_source": "y:file,x:file"}

    args = ["quant2d", "--input", str(tmp_path / "in"), "--no-overlays", "--no-plots"]
    assert CliRunner().invoke(cli, args + ["--output", str(tmp_path / "raw")]).exit_code == 0
    raw = pd.read_csv(tmp_path / "raw" / "per_file.csv")
    assert (raw["voxel_size_um"] == "(1.0, 1.0)").all()
    assert (raw["voxel_size_source"] == "y:default,x:default").all()
    # no file has a pixel size: no column says µm² for a number of pixels (r17 S4)
    assert not [c for c in raw.columns if c.endswith("_um2")]
    assert raw["auto_crop_box"].str.fullmatch(r"\[\d+:\d+, \d+:\d+\]").all()

    monkeypatch.setattr(iq_io, "load_image", calibrated)
    cal_args = ["--output", str(tmp_path / "cal"), "--no-auto-crop", "--workers", "1"]
    res = CliRunner().invoke(cli, args + cal_args)  # one process: the patch applies
    assert res.exit_code == 0, res.output
    cal = pd.read_csv(tmp_path / "cal" / "per_file.csv")
    assert (cal["voxel_size_um"] == "(0.5, 0.5)").all()
    assert (cal["voxel_size_source"] == "y:file,x:file").all()
    assert np.allclose(cal["mean_cluster_area_um2"], 0.25 * cal["mean_cluster_area_px"])
    assert np.allclose(cal["median_cluster_area_um2"], 0.25 * cal["median_cluster_area_px"])
    assert cal["auto_crop_box"].isna().all()  # not cropped
    # the existing columns keep their order; the record columns follow them
    from fluorostats import report

    assert list(cal.columns[:-6]) == [
        "file",
        "condition",
        "replicate",
        "shape",
        "channel_used",
        *report.METRICS_2D,
    ]
    assert cal.columns[-1] == "path"  # last, as a manifest run's


def test_quant2d_reads_single_plane_vendor_images_and_refuses_stacks(tmp_path, monkeypatch):
    # quant2d skipped .czi/.oib/.nd2/.lif, so single-plane vendor images needed quant3d.
    import sys
    from importlib.machinery import ModuleSpec

    from test_io_vendors_czi import _make_fake_czifile as fake_czifile

    def _make_fake_czifile(xml, arr):  # with a spec: run_config.json's reader check finds it
        fake = fake_czifile(xml, arr)
        fake.__spec__ = ModuleSpec("czifile", None)
        return fake

    xml = "<root><Distance Id='X'><Value>5e-7</Value></Distance></root>"
    for cond in ("A", "B"):
        (tmp_path / "in" / cond).mkdir(parents=True)
        (tmp_path / "in" / cond / "s.czi").write_bytes(b"CZI")
    args = [
        "quant2d",
        "--input",
        str(tmp_path / "in"),
        "--no-overlays",
        "--no-plots",
        "--workers",
        "1",
    ]  # the patched reader does not reach worker processes
    plane = blob_2d(1)[None, None]  # (C, Z, Y, X) with one plane
    monkeypatch.setitem(sys.modules, "czifile", _make_fake_czifile(xml, plane))
    res = CliRunner().invoke(cli, [*args, "--output", str(tmp_path / "one")])
    assert res.exit_code == 0, res.output
    df = pd.read_csv(tmp_path / "one" / "per_file.csv")
    assert list(df["file"]) == ["s.czi", "s.czi"] and (df["area_fraction"] > 0.1).all()
    assert (df["voxel_size_um"] == "(1.0, 0.5)").all()  # y from the x pixel size, as load_volume
    stack = np.zeros((1, 3, 64, 64), np.uint16)
    monkeypatch.setitem(sys.modules, "czifile", _make_fake_czifile(xml, stack))
    res = CliRunner().invoke(cli, [*args, "--output", str(tmp_path / "stack")])
    assert res.exit_code == 1
    assert "s.czi: s.czi is a z-stack of 3 planes, not a 2D image" in res.output


def test_quant2d_defaults_measure_large_cells_as_they_are(tmp_path):
    """gen-engine M4: a 15 px top-hat by default read four 60 px cells (20 µm cells at a 20x
    objective) as 2.3 times their area; with background subtraction off by default the same
    cells read their true area whatever the magnification."""
    yy, xx = np.mgrid[:256, :256]
    img = np.full((256, 256), 100.0)
    for cy, cx in ((64, 64), (64, 192), (192, 64), (192, 192)):
        img[(yy - cy) ** 2 + (xx - cx) ** 2 <= 30**2] = 1000.0
    img += np.random.default_rng(0).normal(0, 20, img.shape)
    (tmp_path / "in" / "A").mkdir(parents=True)
    tifffile.imwrite(tmp_path / "in" / "A" / "cells.tif", img.astype(np.uint16))
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "out")]
    res = CliRunner().invoke(cli, [*args, "--no-plots", "--no-overlays", "--workers", "1"])
    assert res.exit_code == 0, res.output
    truth = 4 * np.pi * 30**2 / img.size
    measured = pd.read_csv(tmp_path / "out" / "per_file.csv")["area_fraction"].iloc[0]
    assert measured == pytest.approx(truth, abs=0.01)


@pytest.mark.parametrize("cmd,default", [("quant2d", "[default: 0"), ("quant3d", "[default: 0")])
def test_help_states_defaults_and_result_changing_options(cmd, default):
    text = " ".join(CliRunner().invoke(cli, [cmd, "--help"]).output.split())
    assert (
        "Background correction: a white top-hat's disk radius in pixels; 0 = off" in text
        and default in text
    )
    for opt in ("--channel", "--min-size", "--sigma", "--bg-radius", "--threshold-scale"):
        help_line = text.split(opt, 1)[1].split(" --", 1)[0]
        assert "(changes results)" in help_line, opt


@pytest.mark.parametrize(
    "args, expected",
    [([], "ball"), (["--opening", "disk"], "disk"), (["--opening", "none"], "none")],
)
def test_quant3d_opening_reaches_segmentation(tmp_path, monkeypatch, args, expected):
    """--opening picks segment_channel's salt-noise opening (default ball) and is recorded."""
    from fluorostats import segment

    seen = []
    real = segment.segment_channel
    monkeypatch.setattr(
        segment, "segment_channel", lambda img, **k: seen.append(k["opening"]) or real(img, **k)
    )
    d = tmp_path / "in" / "cond"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_3d(0))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-skeleton",
            "--no-plots",
            "--no-overlays",
            *args,
        ],
    )
    assert res.exit_code == 0, res.output
    assert seen == [expected]
    assert json.loads((tmp_path / "out" / "run_config.json").read_text())["opening"] == expected


def test_quant3d_opening_choices_and_help():
    from fluorostats.segment import OPENINGS

    res = CliRunner().invoke(cli, ["quant3d", "--help"])
    text = " ".join(res.output.split())
    assert "--opening" in text and "(changes results)" in text.split("--opening")[1]
    assert all(name in text.split("--opening")[1][:400] for name in OPENINGS)
    bad = CliRunner().invoke(cli, ["quant3d", "--input", ".", "--output", "o", "--opening", "cube"])
    assert bad.exit_code == 2


def test_cli_quant3d_condition_from_grandparent(tmp_path):
    """--condition-from grandparent works end-to-end."""
    # structure: in/parent/cond_A/s0.tif
    d = tmp_path / "in" / "cond_A" / "sub"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "s0.tif", blob_3d(0))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--condition-from",
            "grandparent",
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert pd.read_csv(tmp_path / "out" / "per_file.csv")["condition"].tolist() == ["cond_A"]


def test_cli_quant3d_condition_from_filename(tmp_path):
    """--condition-from filename works end-to-end."""
    d = tmp_path / "in" / "sub"
    d.mkdir(parents=True)
    tifffile.imwrite(d / "replicate01.tif", blob_3d(2))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--condition-from",
            "filename",
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert pd.read_csv(tmp_path / "out" / "per_file.csv")["condition"].tolist() == ["replicate01"]


def test_quant3d_measures_a_keyence_folder_as_one_volume(tmp_path):
    # Regression: inputs were found by suffix only, so every *_CHF slice of a Keyence
    # BZ-X folder was measured as its own sample and counted as a replicate.
    for cond, tubes in (("Glass", ("tube1", "tube2")), ("Hollow", ("tube3",))):
        for ti, tube in enumerate(tubes):
            d = tmp_path / "in" / cond / tube
            d.mkdir(parents=True)
            vol = blob_3d(ti)
            for zi in range(vol.shape[0]):
                tifffile.imwrite(
                    d / f"Image_Z{zi + 1:03d}_CHF.bz.ome.tif", np.stack([vol[zi], vol[zi] // 2])
                )
    tifffile.imwrite(tmp_path / "in" / "Hollow" / "plain.tif", blob_3d(5))
    res = CliRunner().invoke(
        cli,
        [
            "quant3d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "out"),
            "--no-skeleton",
            "--no-plots",
        ],
    )
    assert res.exit_code == 0, res.output
    assert "Found 4 volume file(s)" in res.output
    df = pd.read_csv(tmp_path / "out" / "per_file.csv")
    assert df[["file", "condition"]].values.tolist() == [
        ["tube1", "Glass"],
        ["tube2", "Glass"],
        ["plain.tif", "Hollow"],
        ["tube3", "Hollow"],
    ]
    assert (df.loc[df["file"] != "plain.tif", "shape"] == "(2, 8, 48, 48)").all()
    assert (tmp_path / "out" / "overlays" / "Glass" / "tube1_overlay.png").exists()


@pytest.mark.parametrize("cmd", ["quant2d", "quant3d"])
def test_condition_modes_come_from_one_registry(cmd):
    from fluorostats.cli import CONDITION_FROM

    option = next(p for p in cli.commands[cmd].params if p.name == "condition_from")
    assert (
        list(option.type.choices) == list(CONDITION_FROM) == ["parent", "grandparent", "filename"]
    )


def test_rerun_removes_stale_overlays_and_writes_run_config_last(tmp_path, monkeypatch):
    # Regression: overlays of files no longer in the input survived a rerun, and
    # run_config.json was written before measuring, so a run that failed part-way left a
    # folder claiming the new configuration over the old run's tables.
    from fluorostats import cli as cli_mod

    make_dataset(tmp_path / "in", blob_2d)
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out), "--no-plots"]
    assert CliRunner().invoke(cli, args).exit_code == 0
    assert (out / "overlays" / "Glass" / "s2_overlay.png").exists()
    (out / "overlays" / "Glass" / "notes.png").write_bytes(b"x")  # not the tool's

    (tmp_path / "in" / "Glass" / "s2.tif").unlink()
    res = CliRunner().invoke(cli, args)
    assert res.exit_code == 0, res.output
    assert not (out / "overlays" / "Glass" / "s2_overlay.png").exists()
    assert "s2_overlay.png (not produced by this run)" in res.output
    assert "s1_overlay.png" not in res.output  # rewritten, not removed
    assert (out / "overlays" / "Glass" / "notes.png").exists()
    assert json.loads((out / "run_config.json").read_text())["threshold"] == "li"

    def fail(*a, **k):
        raise RuntimeError("reporting failed")

    monkeypatch.setattr(cli_mod.cli_quant, "report_and_plot", fail)
    res = CliRunner().invoke(cli, args)
    assert isinstance(res.exception, RuntimeError)
    marker = {"tool": "quant2d", "status": "incomplete"}  # not the new configuration
    assert json.loads((out / "run_config.json").read_text()) == marker


def test_cli_plots_are_drawn_in_the_house_theme(tmp_path, monkeypatch):
    from fluorostats import cli_quant

    themes = []
    monkeypatch.setattr(cli_quant.pubfig, "apply_style", lambda theme, **kw: themes.append(theme))
    df = pd.DataFrame({"condition": ["a", "a", "b", "b"], "volume_fraction": [1.0, 2, 3, 4]})
    cli_quant.draw_plots_and_pvalues(df, ["volume_fraction"], tmp_path)
    assert themes == ["house"]


def test_a_calibrated_runs_cluster_areas_are_plotted_in_um2_as_the_tables_hold_them(tmp_path):
    # Regression (r31 newlab): the plots of a calibrated run drew px² only
    from fluorostats import cli_quant

    px = [10.0, 12.0, 14.0, 20.0, 22.0, 24.0]
    df = pd.DataFrame(
        {
            "condition": ["a", "a", "a", "b", "b", "b"],
            "area_fraction": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
            "mean_cluster_area_px": px,
            "median_cluster_area_px": px,
            "mean_cluster_area_um2": [0.25 * v for v in px],
            "median_cluster_area_um2": [float("nan")] * 6,  # no file has a µm² value: px² stays
        }
    )
    metrics = ["area_fraction", "mean_cluster_area_px", "median_cluster_area_px"]
    cli_quant.draw_plots_and_pvalues(df, metrics, tmp_path)
    assert (tmp_path / "mean_cluster_area_um2_box.png").exists()
    assert not list(tmp_path.glob("mean_cluster_area_px*"))
    assert (tmp_path / "median_cluster_area_px_box.png").exists()
    assert not list(tmp_path.glob("median_cluster_area_um2*"))
    # the tests stay the pixel columns' (one family: a twin would move every q)
    assert set(pd.read_csv(tmp_path / "pvalues.csv")["metric"]) == set(metrics)


def test_plots_are_saved_for_the_measures_the_run_switched_on(tmp_path):
    # the board charts the measures a run switched on, so the run folder holds their plots
    # like the usual measures' (r29 real-data N8)
    from fluorostats import cli_quant

    df = pd.DataFrame(
        {
            "condition": ["a", "a", "a", "b", "b", "b"],
            "volume_fraction": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
            "nn_mean_distance_um": [5.0, 6.0, 7.0, 8.0, 9.0, 10.0],
            "clark_evans_r": [float("nan")] * 6,  # measured in no file: no plot
        }
    )
    cli_quant.draw_plots_and_pvalues(df, ["volume_fraction"], tmp_path)
    for measure in ("volume_fraction", "nn_mean_distance_um"):
        assert (tmp_path / f"{measure}_bar.png").exists()
        assert (tmp_path / f"{measure}_box.png").exists()
    assert not list(tmp_path.glob("clark_evans_r*"))


def test_min_branch_length_default_is_the_skeleton_default():
    # SIN-2: the CLI typed 5.0 where skeleton defines DEFAULT_MIN_BRANCH_LENGTH_UM.
    from fluorostats import cli as cli_mod, skeleton

    option = next(p for p in cli.commands["quant3d"].params if p.name == "min_branch_length")
    assert option.default is skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM
    assert "skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM" in Path(cli_mod.__file__).read_text(
        encoding="utf-8"
    )


def test_empty_files_are_left_out_up_front_and_recorded_under_several_workers(tmp_path):
    # a 0-byte PNG once failed the whole run with workers > 1 (r14 corr H-B); a preview beside
    # an empty raw stack is the only copy, so it is measured (r14 corr L-d)
    import imageio.v3 as iio

    root = tmp_path / "in"
    for ci, cond in enumerate(("A", "B")):
        (root / cond).mkdir(parents=True)
        for i in range(3):
            iio.imwrite(root / cond / f"s{i}.png", blob_2d(10 * ci + i))
    (root / "B" / "empty.png").write_bytes(b"")
    (root / "C").mkdir()
    (root / "C" / "raw.tif").write_bytes(b"")
    for i in range(2):
        iio.imwrite(root / "C" / f"preview{i}.png", blob_2d(30 + i))
    out = tmp_path / "out"
    res = CliRunner().invoke(
        cli,
        ["quant2d", "--input", str(root), "--output", str(out), "--no-plots", "--workers", "2"],
    )
    assert res.exit_code == 0, res.output
    said = "Left out 2 empty file(s) (0 bytes), with nothing to read: B/empty.png, C/raw.tif"
    assert said in res.output
    df = pd.read_csv(out / "per_file.csv")
    measured = ["preview0.png", "preview1.png", *[f"s{i}.png" for i in range(3)] * 2]
    assert sorted(df["file"]) == sorted(measured)
    record = json.loads((out / "run_config.json").read_text())
    assert record["left_out_auto"] == [
        {"file": str((root / f).resolve()), "why": "empty"} for f in ("B/empty.png", "C/raw.tif")
    ]
    assert not (out / "failures.csv").exists()
    # the interface names every file in --conditions, the empty one too
    groups = [
        {"name": c, "stacks": [{"path": f"in/{c}/{f.name}"} for f in sorted((root / c).iterdir())]}
        for c in ("A", "B")
    ]
    (tmp_path / "conditions.json").write_text(json.dumps({"groups": groups}))
    res = CliRunner().invoke(
        cli,
        [
            "quant2d",
            "--input",
            str(root),
            "--output",
            str(tmp_path / "named"),
            "--no-plots",
            "--workers",
            "2",
            "--conditions",
            str(tmp_path / "conditions.json"),
        ],
    )
    assert res.exit_code == 0, res.output
    assert len(pd.read_csv(tmp_path / "named" / "per_file.csv")) == 6


@pytest.mark.parametrize("kind", ["depth", "viability", "domains"])
@pytest.mark.parametrize(
    "error",
    [
        PermissionError(13, "Permission denied"),
        ImportError("no reader"),
        parallel.WorkerLost("a worker process was stopped from outside"),
    ],
)
def test_a_manifest_command_reports_an_unreadable_file_without_a_traceback(
    tmp_path, monkeypatch, kind, error
):
    # cycle orch #3: only ValueError was a clean message; the rest ended in a traceback
    import importlib

    def fail(*_):
        raise error

    monkeypatch.setattr(importlib.import_module(f"fluorostats.{kind}_batch"), "run", fail)
    manifest = tmp_path / "m.json"
    manifest.write_text("{}")
    res = CliRunner().invoke(cli, [kind, str(manifest)])
    assert res.exit_code == 1 and res.output.startswith("Error: ")
    assert str(error) in res.output and res.exception.__class__ is SystemExit


def test_a_quant_run_whose_worker_was_killed_says_so_without_a_traceback(tmp_path, monkeypatch):
    # a worker killed from outside (an out-of-memory killer, a watchdog) ended in a traceback
    # the interface called "an error of its own"
    from fluorostats import cli_measure

    def lost(*_):
        raise parallel.WorkerLost("a worker process was stopped from outside")

    monkeypatch.setattr(cli_measure.parallel, "map_stacks", lost)
    data = tmp_path / "in" / "A"
    data.mkdir(parents=True)
    for i in range(2):
        tifffile.imwrite(data / f"s{i}.tif", np.full((4, 16, 16), 10 + i, np.uint16))
    res = CliRunner().invoke(
        cli, ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "out")]
    )
    assert res.exit_code == 1 and "Error: a worker process was stopped from outside" in res.output
    assert res.exception.__class__ is SystemExit

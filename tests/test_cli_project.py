"""Tests for fluorostats.cli_project: ``fluorostats project``."""

from __future__ import annotations

import json

import numpy as np
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import notes, projections, pubfig
from fluorostats.cli import cli
from gui_data import XY_UM, write_stack
from test_cli_figures import MAGIC, assert_figure


def run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


def blob_stack(path):
    """A calibrated 2-channel (Z=8, 48x48 px at XY_UM µm) stack with a bright block."""
    vol = np.random.default_rng(0).uniform(0, 40, (8, 48, 48))
    vol[2:6, 12:36, 12:36] += 900
    return write_stack(path, vol, channels=2)


@pytest.fixture
def stack(tmp_path):
    (tmp_path / "data").mkdir()
    return blob_stack(tmp_path / "data" / "s.tif")


def test_default_panels_and_their_outputs(tmp_path, stack):
    out = tmp_path / "panels"
    # a 2-channel stack with no channel names: which one was taken is said (ERR-2)
    with pytest.warns(notes.DataNote, match="taken by position"):
        res = run("project", stack, "--output", out, "--scalebar", 50)
    assert res.exit_code == 0, res.output
    panels = ["mip", "grid", "depth", "layers"]  # livedead needs --dead-channel
    for panel in panels:
        assert_figure(out, panel)
    assert not (out / "livedead.png").exists()
    lines = res.output.splitlines()
    written = [line.removeprefix("Wrote ") for line in lines if line.startswith("Wrote ")]
    assert written == [str(out / f"{p}.{e}") for p in panels for e in MAGIC] + [
        str(out / "run_config.json")
    ]
    record = json.loads((out / "run_config.json").read_text())
    assert record["tool"] == "project" and record["panels"] == panels


def test_livedead_overlay_clip_and_gamma_reach_the_renderers(tmp_path, stack, monkeypatch):
    seen = {}
    for name in ("live_dead_mip", "mip_overlay", "depth_coded_mip"):
        real = getattr(projections, name)

        def spy(*a, _name=name, _real=real, **kw):
            seen[_name] = (a, kw)
            return _real(*a, **kw)

        monkeypatch.setattr(projections, name, spy)
    res = run(
        "project", stack, "--output", tmp_path / "p", "--panel", "livedead", "--panel", "mip",
        "--panel", "depth", "--dead-channel", 1, "--channel", 0, "--overlay",
        "--clip", 2, 98, "--gamma", 0.5, "--scalebar", 0,
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    args, kw = seen["live_dead_mip"]
    assert args[1] is not None and kw == {"percentile_clip": (2.0, 98.0), "gamma": 0.5}
    assert seen["depth_coded_mip"][1] == kw
    mask = seen["mip_overlay"][0][1]
    assert mask.dtype == bool and mask[3, 24, 24] and not mask[0, 0, 0]
    assert sorted(p.name for p in (tmp_path / "p").glob("*.png")) == [
        "depth.png",
        "livedead.png",
        "mip.png",
    ]


def test_scale_bar_is_drawn_from_the_calibrated_pixel_size(tmp_path, stack, monkeypatch):
    bars = []
    monkeypatch.setattr(pubfig, "scalebar", lambda ax, px, label: bars.append((px, label)))
    res = run("project", stack, "--output", tmp_path / "p", "--panel", "layers", "--scalebar", 60)
    assert res.exit_code == 0, res.output
    assert bars == [(60 / XY_UM, "60 µm")] * 2  # top and bottom layer


@pytest.mark.parametrize(
    "width_px, pixel_um, bar_um",
    [(48, 1.0, 10), (48, 2.5, 20), (32, 0.05, 0.2), (1024, 0.5, 100), (2048, 1.24, 500)],
)
def test_the_default_scale_bar_is_the_longest_round_length_within_a_quarter_of_the_field(
    tmp_path, monkeypatch, width_px, pixel_um, bar_um
):
    # Regression (r31 newlab): the default 100 µm bar stopped a 48 µm field with a usage error
    path = tmp_path / "field.tif"
    tifffile.imwrite(
        path,
        np.random.default_rng(0).uniform(1, 40, (2, 16, width_px)).astype(np.float32),
        imagej=True,
        resolution=(1 / pixel_um, 1 / pixel_um),
        metadata={"spacing": 1.0, "unit": "um", "axes": "ZYX"},
    )
    bars = []
    monkeypatch.setattr(pubfig, "scalebar", lambda ax, px, label: bars.append((px, label)))
    res = run("project", path, "--output", tmp_path / "p", "--panel", "mip")
    assert res.exit_code == 0, res.output
    assert bars == [(pytest.approx(bar_um / pixel_um), f"{bar_um:g} µm")]


def test_no_scale_bar_without_a_pixel_size(tmp_path, monkeypatch):
    (tmp_path / "data").mkdir()
    tifffile.imwrite(tmp_path / "data" / "u.tif", np.ones((4, 16, 16), np.uint16))
    bars = []
    monkeypatch.setattr(pubfig, "scalebar", lambda *a: bars.append(a))
    res = run("project", tmp_path / "data" / "u.tif", "--output", tmp_path / "p", "--panel", "mip")
    assert res.exit_code == 0, res.output
    assert (
        bars == [] and "No scale bar" in res.output
    )  # stderr, mixed into output by every click version


@pytest.mark.parametrize(
    "extra, message",
    [
        (["--panel", "livedead"], "needs --dead-channel"),
        (["--clip", 50, 10], "LOW < HIGH"),
        (["--channel", 7], "--channel: Channel index 7"),
        (["--dead-channel", "PI"], "--dead-channel: No channel matching 'PI'"),
        (["--scalebar", 500], "not shorter than the image (120 µm)"),
    ],
)
def test_bad_panels_channels_and_display_options_are_refused(tmp_path, stack, extra, message):
    res = run("project", stack, "--output", tmp_path / "p", *extra)
    assert res.exit_code == 2 and message in res.output, res.output
    assert not (tmp_path / "p").exists()


def test_output_beside_the_stack_and_a_foreign_folder_are_refused(tmp_path, stack):
    res = run("project", stack, "--output", tmp_path / "data")
    assert res.exit_code == 2 and "next to the input" in res.output
    (tmp_path / "other").mkdir()
    (tmp_path / "other" / "mip.png").write_bytes(b"x")
    res = run("project", stack, "--output", tmp_path / "other")
    assert res.exit_code == 2 and "no run_config.json" in res.output
    # a rerun with fewer panels removes the earlier run's other panels
    assert run("project", stack, "--output", tmp_path / "p").exit_code == 0
    res = run("project", stack, "--output", tmp_path / "p", "--panel", "depth")
    assert res.exit_code == 0 and "Removed stale" in res.output
    assert not (tmp_path / "p" / "mip.png").exists()


def test_an_unreadable_stack_is_an_error(tmp_path):
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "x.txt").write_text("no image")
    res = run("project", tmp_path / "data" / "x.txt", "--output", tmp_path / "p")
    assert res.exit_code == 1 and "cannot read" in res.output


@pytest.mark.parametrize("command", ["project", "render"])
def test_a_setting_in_um_on_an_uncalibrated_stack_is_noted(tmp_path, command):
    # the segmentation settings page promises the um_in_pixels note for render and project too
    (tmp_path / "data").mkdir()
    vol = np.random.default_rng(0).uniform(0, 40, (6, 32, 32))
    vol[1:5, 8:24, 8:24] += 900
    tifffile.imwrite(tmp_path / "data" / "u.tif", vol.astype(np.uint16))
    extra = ["--overlay"] if command == "project" else []
    out = tmp_path / "o"
    res = run(command, tmp_path / "data" / "u.tif", "--output", out, "--bg-radius-um", 5, *extra)
    assert res.exit_code == 0, res.output
    record = json.loads((out / "run_config.json").read_text())
    (said,) = [n for n in record["notes"] if n["code"] == "um_in_pixels"]
    assert said["settings"] == ["bg_radius_um"] and said["axes"] == ["y", "x"]


def test_help_lists_the_panels():
    res = run("project", "--help")
    assert res.exit_code == 0
    assert all(p in res.output for p in ("mip", "livedead", "grid", "depth", "layers"))

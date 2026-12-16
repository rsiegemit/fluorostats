"""Tests for fluorostats.cli_render: ``fluorostats render``."""

from __future__ import annotations

import json

import pytest
from click.testing import CliRunner

from fluorostats import cli_options, cli_render, notes, render3d
from fluorostats.cli import cli
from gui_data import XY_UM, Z_UM
from test_cli_figures import MAGIC, assert_figure
from test_cli_project import blob_stack


def run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


@pytest.fixture
def stack(tmp_path):
    (tmp_path / "data").mkdir()
    return blob_stack(tmp_path / "data" / "s.tif")


def test_isosurface_voxels_and_mesh_are_written(tmp_path, stack):
    out = tmp_path / "r"
    # a 2-channel stack with no channel names: which one was taken is said (ERR-2)
    with pytest.warns(notes.DataNote, match="taken by position"):
        res = run(
            "render", stack, "--output", out, "--draw", "voxels", "--draw", "isosurface",
            "--mesh", "obj", "--scalebar", 50, "--downsample", 1, 2, 2,
        )  # fmt: skip
    assert res.exit_code == 0, res.output
    assert_figure(out, "isosurface")
    assert_figure(out, "voxels")
    obj = (out / "isosurface.obj").read_text().splitlines()
    assert obj[0].startswith("#") and any(ln.startswith("f ") for ln in obj)
    lines = res.output.splitlines()
    written = [line.removeprefix("Wrote ") for line in lines if line.startswith("Wrote ")]
    assert written == [str(out / f"{k}.{e}") for k in ("isosurface", "voxels") for e in MAGIC] + [
        str(out / "isosurface.obj"),
        str(out / "run_config.json"),
    ]
    record = json.loads((out / "run_config.json").read_text())
    assert record["tool"] == "render" and record["threshold"] == "otsu"
    assert record["voxel_size_um"] == pytest.approx([Z_UM, XY_UM, XY_UM])


def test_options_reach_render3d_on_the_micrometre_grid(tmp_path, stack, monkeypatch):
    seen = {}
    real = render3d.save_isosurface

    def spy(mask, paths, voxel, **kw):
        seen.update(kw, mask=mask, voxel=voxel)
        return real(mask, paths, voxel, **kw)

    monkeypatch.setitem(
        cli_render.RENDERS, "isosurface", (spy, cli_render.RENDERS["isosurface"][1])
    )
    res = run(
        "render", stack, "--output", tmp_path / "r", "--theme", "dark", "--smooth", 2, "--flat",
        "--color", "gold", "--downsample", 1, 2, 2, "--scalebar", 0, "--title", "T",
        "--style", "compact",
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    assert seen["voxel"] == pytest.approx((Z_UM, XY_UM, XY_UM))
    assert seen["mask"][3, 24, 24] and not seen["mask"][0, 0, 0]
    assert {k: seen[k] for k in ("style", "smooth_iter", "shade", "color", "scalebar_um")} == {
        "style": "dark",
        "smooth_iter": 2,
        "shade": False,
        "color": "gold",
        "scalebar_um": None,
    }
    assert seen["downsample"] == (1, 2, 2) and seen["title"] == "T"
    assert not (tmp_path / "r" / "voxels.png").exists()


def test_render_shares_quant3d_segmentation_options():
    def options(command):
        return {p.name: (p.default, getattr(p, "help", None)) for p in cli.commands[command].params}

    quant3d, render = options("quant3d"), options("render")
    shared = ["channel", *cli_options.SEGMENTATION_KEYWORDS]
    assert {n: render[n] for n in shared} == {n: quant3d[n] for n in shared}


@pytest.mark.parametrize(
    "extra, code, message",
    [
        (["--color", "notacolour"], 2, "not a colour"),
        (["--channel", "GFP"], 2, "--channel: No channel matching 'GFP'"),
        (["--mesh", "stl", "--min-size", 10**7], 1, "no mesh to export: the mask is empty"),
    ],
)
def test_bad_options_and_an_empty_mesh_are_refused(tmp_path, stack, extra, code, message):
    res = run("render", stack, "--output", tmp_path / "r", *extra)
    assert res.exit_code == code and message in res.output, res.output
    assert not (tmp_path / "r").exists()


def test_output_beside_the_stack_is_refused(tmp_path, stack):
    res = run("render", stack, "--output", tmp_path / "data")
    assert res.exit_code == 2 and "next to the input" in res.output


def test_a_folder_another_render_wrote_is_reused_and_its_mesh_removed(tmp_path, stack):
    out = tmp_path / "r"
    assert run("render", stack, "--output", out, "--mesh", "stl").exit_code == 0
    assert (out / "isosurface.stl").read_text().startswith("solid")
    res = run("render", stack, "--output", out)
    assert res.exit_code == 0 and "Removed stale" in res.output
    assert not (out / "isosurface.stl").exists()


def test_help_names_the_renders_and_mesh_formats():
    text = " ".join(run("render", "--help").output.split())
    assert "isosurface" in text and "voxels" in text and "[obj|stl]" in text

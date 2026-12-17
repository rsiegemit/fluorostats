"""Named presets (`fluorostats.presets`): --preset fills a command's settings, anything given
wins, the run records it, and the µm options a preset uses equal their voxel equivalents."""

import json

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import presets
from fluorostats.cli import cli

SPACING = (2.0, 0.5, 0.5)  # z, y, x µm


def _stack(path):
    """Two touching nuclei on a hazy, uneven floor, calibrated (ImageJ)."""
    grid = np.indices((12, 48, 64)).astype(float) * np.array(SPACING).reshape(3, 1, 1, 1)
    img = 20 + 5 * grid[2]  # haze rising across x
    for dx in (-3.0, 3.0):
        c = (12.0, 12.0, 16.0 + dx)
        img = img + 1000 * np.exp(-sum((g - ci) ** 2 for g, ci in zip(grid, c)) / (2 * 2.5**2))
    meta = {"spacing": SPACING[0], "unit": "um", "axes": "ZYX"}
    tifffile.imwrite(
        path, img.astype(np.float32), imagej=True, resolution=(2.0, 2.0), metadata=meta
    )


def _run(tmp_path, name, *args):
    folder = tmp_path / "in" / "A"
    if not folder.exists():
        folder.mkdir(parents=True)
        _stack(folder / "s.tif")
    out = tmp_path / name
    base = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(out), "--no-plots"]
    res = CliRunner().invoke(cli, [*base, "--no-overlays", "--no-skeleton", *args])
    assert res.exit_code == 0, res.output
    config = json.loads((out / "run_config.json").read_text())
    return pd.read_csv(out / "per_file.csv").iloc[0], config.get("params", config)


def test_every_preset_names_options_its_commands_take():
    for name, preset in presets.PRESETS.items():
        assert presets.NO_PRESET not in presets.PRESETS
        for command in preset.commands:
            options = {p.name for p in cli.commands[command].params}
            assert set(preset.settings) <= options, name
        assert preset.evidence and preset.summary and preset.label


def test_the_dense_nuclei_preset_fills_the_settings_and_is_recorded(tmp_path):
    row, config = _run(tmp_path, "preset", "--preset", "dense_nuclei")
    assert config["preset"] == "dense_nuclei"
    assert {k: config[k] for k in presets.PRESETS["dense_nuclei"].settings} == (
        presets.PRESETS["dense_nuclei"].settings
    )
    spelled = [f"--{k.replace('_', '-')}" for k in ("threshold", "opening", "split_seeds")]
    values = ["consensus", "none", "distance"]
    numbers = {"threshold-scale": 1.0, "sigma": 0.0, "bg-radius-um": 8.0, "min-size-um3": 50.0}
    numbers |= {"split-min-distance-um": 1.0}
    args = [a for pair in zip(spelled, values) for a in pair]
    args += [a for k, v in numbers.items() for a in (f"--{k}", str(v))]
    by_hand, _ = _run(tmp_path, "by_hand", *args)
    for column in ("volume_fraction", "n_objects", "median_eq_diameter_um"):
        assert row[column] == by_hand[column]


def test_an_option_given_with_a_preset_wins(tmp_path):
    _, config = _run(tmp_path, "over", "--preset", "dense_nuclei", "--threshold", "otsu")
    assert config["threshold"] == "otsu" and config["bg_radius_um"] == 8.0
    _, plain = _run(tmp_path, "plain")
    assert plain["preset"] == presets.NO_PRESET and plain["threshold"] == "otsu"


def test_the_um_options_equal_their_voxel_equivalents(tmp_path):
    """8 µm at 0.5 µm pixels is a 16-pixel top-hat; 50 µm³ of 0.5 µm³ voxels is 100 voxels."""
    by_um, _ = _run(
        tmp_path, "um", "--bg-radius-um", "8", "--min-size-um3", "50", "--count-objects"
    )
    by_px, _ = _run(tmp_path, "px", "--bg-radius", "16", "--min-size", "100", "--count-objects")
    for column in ("volume_fraction", "n_objects"):
        assert by_um[column] == by_px[column]
    both = CliRunner().invoke(
        cli,
        ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "x")]
        + ["--bg-radius", "4", "--bg-radius-um", "8"],
    )
    assert both.exit_code != 0


def test_help_names_each_preset_and_where_it_was_chosen():
    text = " ".join(CliRunner().invoke(cli, ["quant3d", "--help"]).output.split())
    assert "dense_nuclei: Dense nuclei (spheroids), chosen on the CellTouch MaCS" in text


@pytest.mark.parametrize("command", ["quant2d", "render", "project"])
def test_presets_are_offered_only_where_they_apply(command):
    assert "preset" not in {p.name for p in cli.commands[command].params}

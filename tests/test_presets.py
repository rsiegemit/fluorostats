"""Named presets (`fluorostats.presets`): --preset fills a command's settings, anything given
wins, the run records it, and the µm options a preset uses equal their voxel equivalents."""

import json
import warnings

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
    assert presets.NO_PRESET not in presets.PRESETS
    for name, preset in presets.PRESETS.items():
        for command, settings in preset.settings.items():
            options = {p.name for p in cli.commands[command].params}
            assert set(settings) <= options, (name, command)
        assert set(preset.derived) <= set(preset.settings)
        assert preset.evidence and preset.summary and preset.label


def test_the_dense_nuclei_preset_fills_the_settings_and_is_recorded(tmp_path):
    row, config = _run(tmp_path, "preset", "--preset", "dense_nuclei")
    assert config["preset"] == "dense_nuclei"
    dense = presets.PRESETS["dense_nuclei"].settings["quant3d"]
    assert {k: config[k] for k in dense} == dense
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


@pytest.mark.parametrize("command", ["render", "project", "viability", "depth"])
def test_presets_are_offered_only_where_they_apply(command):
    assert "preset" not in {p.name for p in cli.commands[command].params}


def test_a_3d_size_limit_carries_to_2d_as_the_section_of_an_equal_volume_sphere():
    assert presets.section_area_um2(50.0) == 16.4  # d = (300 / π)^(1/3) = 4.57 µm
    assert presets.PRESETS["dense_nuclei"].settings["quant2d"]["min_size_um2"] == 16.4
    assert "16.4 µm²" in presets.PRESETS["dense_nuclei"].derived["quant2d"]


def _plane(path):
    """The middle plane of `_stack`, a 2D calibrated image."""
    _stack(path.parent / "s3.tif")
    plane = tifffile.imread(path.parent / "s3.tif")[6]
    (path.parent / "s3.tif").unlink()
    tifffile.imwrite(path, plane, imagej=True, resolution=(2.0, 2.0), metadata={"unit": "um"})


def _run2d(tmp_path, name, *args):
    folder = tmp_path / "in2" / "A"
    if not folder.exists():
        folder.mkdir(parents=True)
        _plane(folder / "s.tif")
    out = tmp_path / name
    base = ["quant2d", "--input", str(tmp_path / "in2"), "--output", str(out), "--no-plots"]
    res = CliRunner().invoke(cli, [*base, "--no-overlays", "--no-auto-crop", *args])
    assert res.exit_code == 0, res.output
    config = json.loads((out / "run_config.json").read_text())
    return pd.read_csv(out / "per_file.csv").iloc[0], config


def test_the_dense_nuclei_preset_fills_quant2d_with_its_2d_values(tmp_path):
    row, config = _run2d(tmp_path, "p", "--preset", "dense_nuclei")
    dense = presets.PRESETS["dense_nuclei"].settings["quant2d"]
    assert config["preset"] == "dense_nuclei" and {k: config[k] for k in dense} == dense
    args = ["--threshold", "consensus", "--threshold-scale", "1", "--sigma", "0", "--opening"]
    args += [
        "none",
        "--bg-radius-um",
        "8",
        "--min-size-um2",
        "16.4",
        "--split-min-distance-um",
        "1",
    ]
    by_hand, _ = _run2d(tmp_path, "h", *args)
    for column in ("area_fraction", "n_objects"):
        assert row[column] == by_hand[column]


def test_a_2d_size_limit_in_um2_is_the_pixels_it_converts_to(tmp_path):
    """16.4 µm² of 0.25 µm² pixels is 66 pixels (rounded up)."""
    by_um, _ = _run2d(tmp_path, "um", "--min-size-um2", "16.4", "--count-objects")
    by_px, _ = _run2d(tmp_path, "px", "--min-size", "66", "--count-objects")
    assert (
        by_um["n_objects"] == by_px["n_objects"]
        and by_um["area_fraction"] == by_px["area_fraction"]
    )


@pytest.mark.parametrize("command", ["quant3d", "quant2d"])
def test_the_app_turns_a_chosen_preset_into_its_command_line_option(command):
    pytest.importorskip("fastapi")
    from fluorostats.gui.jobs import option_args

    assert option_args(command, {"preset": "dense_nuclei"}) == ["--preset", "dense_nuclei"]


def test_a_preset_runs_on_a_chosen_device_with_the_same_results(tmp_path):
    row, config = _run(tmp_path, "auto", "--preset", "dense_nuclei")
    on_cpu, cpu_config = _run(tmp_path, "cpu", "--preset", "dense_nuclei", "--device", "cpu")
    assert cpu_config["preset"] == "dense_nuclei"
    for column in ("volume_fraction", "n_objects"):
        assert row[column] == on_cpu[column]


def test_settings_in_um_on_a_file_with_no_pixel_size_say_they_counted_pixels():
    from fluorostats import cli_measure
    from fluorostats.notes import DataNote

    plain = {"voxel_size_um": (1.0, 1.0), "voxel_size_source": "y:default,x:default"}
    with pytest.warns(DataNote, match="bg_radius_um, min_size_um2 were counted in pixels"):
        cli_measure.note_um_in_pixels(
            plain, {"bg_radius_um": 8.0, "min_size_um2": 16.4, "sigma": 1}
        )
    mask = np.zeros((20, 20), bool)
    mask[5:15, 3:17] = True
    with pytest.warns(DataNote, match="split_min_distance_um, seed_sigma_um were counted"):
        cli_measure.object_labels(mask, plain, 1.0, 1, seeds="log:2.0", image=mask * 1.0)
    calibrated = {"voxel_size_um": (0.5, 0.5), "voxel_size_source": "y:file,x:file"}
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        cli_measure.note_um_in_pixels(calibrated, {"bg_radius_um": 8.0})
        cli_measure.note_um_in_pixels(plain, {"bg_radius_um": 0.0, "sigma": 2})

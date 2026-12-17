"""Named presets (`fluorostats.presets`): --preset fills a command's settings, anything given
wins, the run records it, and the µm options a preset uses equal their voxel equivalents."""

import json
import re

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import cli_units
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


def test_no_preset_text_names_a_file_of_the_repository():
    """A preset's evidence and derivation reach a manuscript's Methods and ``--help``: they cite
    the data and the paper, never a path in this repository (or on anyone's computer)."""
    for preset in presets.PRESETS.values():
        for text in (preset.evidence, preset.summary, *preset.derived.values()):
            assert not re.search(r"\.csv\b|\.json\b|benchmarks/|/Users/|/home/", text), text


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
    refined = ["--split-flood", "intensity", "--extent-local-otsu-um", "3", "--split-core-fraction"]
    refined += ["0.3", "--object-opening", "plane", "--z-trim", "0.2"]
    by_hand, _ = _run(tmp_path, "by_hand", *args, *refined)
    for column in ("volume_fraction", "n_objects", "median_eq_diameter_um"):
        assert row[column] == by_hand[column]


def test_the_preset_with_its_refinement_off_is_the_previous_preset(tmp_path):
    """Every new option at its disabling value: the labels of the preset before v2 (its
    settings given by hand, the new options left at their defaults), byte for byte."""
    off = ["--split-flood", "distance", "--object-opening", "none", "--z-trim", "0"]
    _run(tmp_path, "off", "--preset", "dense_nuclei", "--save-labels", *off)
    before = ["--threshold", "consensus", "--opening", "none", "--threshold-scale", "1"]
    before += ["--sigma", "0", "--bg-radius-um", "8", "--min-size-um3", "50"]
    _run(tmp_path, "before", *before, "--split-min-distance-um", "1", "--save-labels")
    labels = [(tmp_path / d / "labels" / "A" / "s.tif").read_bytes() for d in ("off", "before")]
    assert labels[0] == labels[1]
    tables = [(tmp_path / d / "objects.csv").read_bytes() for d in ("off", "before")]
    assert tables[0] == tables[1]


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


def _um_notes(meta, settings, group=""):
    from fluorostats import notes

    with notes.collecting() as got:
        cli_units.note_um_in_pixels(meta, settings, group)
    return [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]


def test_settings_in_um_on_a_file_with_no_pixel_size_say_they_counted_pixels():
    plain = {"voxel_size_um": (1.0, 1.0), "voxel_size_source": "y:default,x:default"}
    (note,) = _um_notes(plain, {"bg_radius_um": 8.0, "min_size_um2": 16.4, "sigma": 1})
    assert str(note) == (
        "the file has no pixel size, so --bg-radius-um, --min-size-um2 were measured with "
        "1 µm per pixel assumed, not in the sample (the 16.4 µm² size limit came to 17 px); "
        "give the pixel size to measure them in the sample."
    )  # an image has no slices to name (r40 NL-B)
    assert note.fields == {
        "settings": ["bg_radius_um", "min_size_um2"],
        "axes": ["y", "x"],
        "size_um2": 16.4,
        "size_voxels": 17,
    }
    calibrated = {"voxel_size_um": (0.5, 0.5), "voxel_size_source": "y:file,x:file"}
    assert not _um_notes(calibrated, {"bg_radius_um": 8.0})
    assert not _um_notes(plain, {"bg_radius_um": 0.0, "sigma": 2})


def test_a_stack_with_only_z_calibrated_says_the_size_limit_it_applied():
    """r40 NL-A: z 2 µm, no pixel size: 50 µm³ is 25 voxels, and the note says so."""
    z_only = {"voxel_size_um": (2.0, 1.0, 1.0), "voxel_size_source": "z:file,y:default,x:default"}
    (note,) = _um_notes(z_only, {"min_size_um3": 50.0, "bg_radius_um": 8.0})
    assert note.fields["axes"] == ["y", "x"] and note.fields["size_voxels"] == 25
    assert "no pixel size" in str(note) and "per pixel assumed" in str(note)
    assert "(the 50 µm³ size limit came to 25 voxels)" in str(note) and "slice" not in str(note)


def test_a_stack_with_only_xy_calibrated_notes_the_z_its_um_settings_assumed():
    """r40 NL-A: 0.4 µm in-plane, no z-step: the size limit and split read z at 1 µm per
    slice (313 voxels), so they are noted; the background radius is in-plane only."""
    xy_only = {"voxel_size_um": (1.0, 0.4, 0.4), "voxel_size_source": "z:default,y:file,x:file"}
    (note,) = _um_notes(
        xy_only, {"min_size_um3": 50.0, "bg_radius_um": 8.0, "split_min_distance_um": 1.0}
    )
    assert note.fields["settings"] == ["min_size_um3", "split_min_distance_um"]
    assert note.fields["axes"] == ["z"] and note.fields["size_voxels"] == 313
    assert str(note).startswith("the file has no z-step, so --min-size-um3, ")
    assert "1 µm per slice assumed" in str(note) and "give the z-step" in str(note)
    assert not _um_notes(xy_only, {"bg_radius_um": 8.0})
    bare = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "z:default,y:default,x:default"}
    (both,) = _um_notes(bare, {"local_block_um": 10.0}, "seg")
    assert "no pixel size or z-step, so seg.local_block_um was measured with 1 µm per pixel " in (
        str(both)
    )
    assert "and per slice assumed" in str(both) and "pixel size and z-step to measure it" in (
        str(both)
    )


def test_one_note_per_file_names_the_split_with_the_segmentation(tmp_path):
    """r40 NL-B: the segmentation's and the split's settings in µm are one note per file."""
    from fluorostats import cli_measure, notes

    plain = {"voxel_size_um": (1.0, 1.0), "voxel_size_source": "y:default,x:default"}
    assert cli_units.um_split_settings(0.0, "distance") == {}
    assert cli_units.um_split_settings(1.0, "hmax:0.1") == {
        "split_min_distance_um": 1.0,
        "seed_sigma_um": 0,
    }
    mask = np.zeros((20, 20), bool)
    mask[5:15, 3:17] = True
    with notes.collecting() as got:
        cli_measure.object_labels(mask, plain, 1.0, 1, seeds="log:2.0", image=mask * 1.0)
    assert not got  # the measuring function says it, with the segmentation's
    folder = tmp_path / "in" / "A"
    folder.mkdir(parents=True)
    tifffile.imwrite(folder / "p.tif", (np.indices((40, 40)).sum(0) % 7 * 100).astype(np.uint16))
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out), "--no-plots"]
    res = CliRunner().invoke(cli, [*args, "--no-overlays", "--preset", "dense_nuclei"])
    assert res.exit_code == 0, res.output
    config = json.loads((out / "run_config.json").read_text())
    said = [n for n in config["notes"] if n["code"] == "um_in_pixels"]
    assert len(said) == 1 and said[0]["settings"] == [
        "bg_radius_um",
        "min_size_um2",
        "split_min_distance_um",
    ]

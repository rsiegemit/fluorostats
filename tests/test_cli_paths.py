"""Tests for fluorostats.cli_paths: condition labels from paths (the quant commands
using cli_paths end to end are tested in test_cli.py and test_cli_outputs.py)."""

import click
import pytest

from fluorostats.cli_paths import find_files, find_inputs, get_condition, leave_out


def test_get_condition_grandparent(tmp_path):
    """grandparent mode returns parent.parent.name."""
    p = tmp_path / "GrandCond" / "subfolder" / "img.tif"
    p.parent.mkdir(parents=True)
    p.touch()
    assert get_condition(p, "grandparent") == "GrandCond"


def test_get_condition_filename(tmp_path):
    """filename mode returns file stem."""
    p = tmp_path / "somegroup" / "replicate01.tif"
    p.parent.mkdir()
    p.touch()
    assert get_condition(p, "filename") == "replicate01"


@pytest.mark.parametrize("name", ["Ctrl_1.ome.tif", "Ctrl_1.ome.tiff", "Ctrl_1.OME.TIF"])
def test_get_condition_filename_drops_the_whole_ome_suffix(tmp_path, name):
    # Regression (C4): Path.stem strips only ".tif", so the label was "Ctrl_1.ome".
    assert get_condition(tmp_path / name, "filename") == "Ctrl_1"


def test_find_files_skips_the_planes_of_an_oif_companion_folder(tmp_path):
    # Regression (F8): the per-plane TIFFs in "<name>.oif.files" were measured as
    # samples of their own (a spurious condition "Z-03.oif.files" with 18 replicates).
    (tmp_path / "Z-03.oif").write_bytes(b"")
    planes = tmp_path / "Z-03.oif.files"
    planes.mkdir()
    for i in range(3):
        (planes / f"s_C001Z00{i}.tif").write_bytes(b"")
    orphan = tmp_path / "other.oif.files"  # no other.oif beside it: its files stay
    orphan.mkdir()
    (orphan / "a.tif").write_bytes(b"")
    found = find_files(tmp_path, {".oif", ".tif"})
    assert found == [tmp_path / "Z-03.oif", orphan / "a.tif"]


def test_find_inputs_leaves_out_previews_beside_raw_stacks_and_earlier_outputs(tmp_path):
    # Regression (M4): a PNG render beside its .oib was measured as a sample of its own,
    # and an earlier run's overlays inside the input folder were read as images.
    mixed, pngs, old = tmp_path / "A", tmp_path / "B", tmp_path / "A" / "results"
    for d in (mixed, pngs, old / "overlays"):
        d.mkdir(parents=True)
    for f in (mixed / "s1.oib", mixed / "s1.png", mixed / "s2 render.JPG", pngs / "p.png"):
        f.write_bytes(b"x")
    (old / "run_config.json").write_text("{}")
    (old / "overlays" / "s1_overlay.png").write_bytes(b"x")
    found, left_out = find_inputs(tmp_path, {".oib", ".png", ".jpg"})
    assert found == [mixed / "s1.oib", pngs / "p.png"]  # a folder of images only keeps them
    assert left_out == [
        old / "overlays" / "s1_overlay.png",
        mixed / "s1.png",
        mixed / "s2 render.JPG",
    ]
    # the input folder itself may be a run folder: only folders below it are earlier outputs
    (pngs / "run_config.json").write_text("{}")
    assert find_inputs(pngs, {".png"}) == ([pngs / "p.png"], [])
    assert find_inputs(tmp_path, {".oib"}) == ([mixed / "s1.oib"], [])


def _touch(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.touch()
    return path


def test_files_named_by_leave_out_are_not_samples_and_are_named(tmp_path, capsys):
    files = [_touch(tmp_path / "A" / n) for n in ("blank.tif", "s1.tif")]
    files += [_touch(tmp_path / "B" / "s1.tif"), _touch(tmp_path / "B" / "no fluo.tif")]
    named = [tmp_path / "B" / "no fluo.tif", tmp_path / "A" / ".." / "A" / "blank.tif"]
    samples, left = leave_out(files, tmp_path, named)
    assert left == [tmp_path / "A" / "blank.tif", tmp_path / "B" / "no fluo.tif"]
    assert samples == [tmp_path / "A" / "s1.tif", tmp_path / "B" / "s1.tif"]
    out = capsys.readouterr().out
    assert "Left out 2 files (--leave-out)" in out and "  A/blank.tif" in out


def test_files_named_like_blanks_stay_samples_unless_named(tmp_path):
    # never guessed from a name: a "Control" condition of "Control 1", "Control 2" is samples
    files = [_touch(tmp_path / "Control" / f"Control {i}.tif") for i in (1, 2)]
    files += [_touch(tmp_path / "A" / "blank.tif")]
    assert leave_out(files, tmp_path, []) == (files, [])


def test_leave_out_refuses_a_file_that_is_not_an_input(tmp_path):
    files = [_touch(tmp_path / "in" / "A" / "s1.tif")]
    stray = _touch(tmp_path / "elsewhere" / "blank.tif")
    with pytest.raises(click.UsageError, match="is not one of the files found in"):
        leave_out(files, tmp_path / "in", [stray])

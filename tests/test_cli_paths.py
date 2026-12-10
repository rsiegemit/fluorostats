"""Tests for fluorostats.cli_paths: condition labels from paths (the quant commands
using cli_paths end to end are tested in test_cli.py and test_cli_outputs.py)."""

import re
from pathlib import Path

import pytest

from fluorostats.cli_paths import BLANK_NAME, find_files, find_inputs, get_condition, split_blanks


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
        f.write_bytes(b"")
    (old / "run_config.json").write_text("{}")
    (old / "overlays" / "s1_overlay.png").write_bytes(b"")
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


def test_files_named_as_blanks_are_not_samples(tmp_path):
    files = [_touch(tmp_path / "A" / n) for n in ("blank.tif", "s1.tif", "No-fluo 2.tif")]
    files += [_touch(tmp_path / "B" / "s1.tif")]
    samples, blanks = split_blanks(sorted(files), "parent")
    assert blanks == [tmp_path / "A" / "No-fluo 2.tif", tmp_path / "A" / "blank.tif"]
    assert samples == [tmp_path / "A" / "s1.tif", tmp_path / "B" / "s1.tif"]


def test_a_condition_of_only_blank_named_files_keeps_them_as_samples(tmp_path):
    # e.g. a "Control" condition whose files are all named "control N": they are its
    # samples, not the blanks of samples that are not there
    files = [_touch(tmp_path / "Control" / f"control {i}.tif") for i in (1, 2)]
    files += [_touch(tmp_path / "Treated" / "treated 1.tif")]
    assert split_blanks(files, "parent") == (files, [])
    assert split_blanks(files, "filename") == (files, [])


def test_the_blank_name_rule_is_the_interfaces_rule():
    # one rule for what a blank is called (SIN-2): the GUI's fill uses the same one
    ts = Path(__file__).parents[1] / "gui" / "src" / "features" / "library" / "libraryModel.ts"
    rule = re.search(r"isBlankName = .*?/(.+)/i\.test", ts.read_text(encoding="utf-8"))
    assert rule is not None and rule.group(1) == BLANK_NAME.pattern
    assert BLANK_NAME.flags & re.IGNORECASE

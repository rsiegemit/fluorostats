"""Conditions read from file names (`sample_names`, ``--condition-from filename``)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import cli_conditions
from fluorostats import sample_names
from fluorostats.cli import cli

CASES = json.loads((Path(__file__).parent / "sample_names_cases.json").read_text("utf-8"))


@pytest.mark.parametrize("case", CASES["cases"], ids=lambda c: ", ".join(c["files"]) or "none")
def test_the_package_splits_names_as_the_interface_does(case):
    # the interface's sampleNames.test.ts holds splitByName to the same cases
    split = sample_names.split_by_name(case["files"], case.get("each", 2))
    assert (None if split is None else [[n, ps] for n, ps in split]) == case["split"]


def test_a_name_keeps_its_condition_words():
    assert sample_names.group_of_stem("12 h (2)") == "12 h"
    assert sample_names.group_of_stem("Sample_A_rep1") == "Sample_A"
    assert sample_names.stem_of("/d/s1.ome.tif") == "s1"


def test_each_folder_is_split_by_its_own_names(tmp_path):
    a = [tmp_path / "x" / n for n in ("GelA_1.tif", "GelA_2.tif", "GelB_1.tif", "GelB_2.tif")]
    b = [tmp_path / "y" / n for n in ("a1.tif", "b7.tif")]
    of = cli_conditions.name_conditions([*a, *b])
    assert [cli_conditions.get_condition(f, of) for f in a] == ["GelA", "GelA", "GelB", "GelB"]
    # names that make no two conditions of two files: each file its own, as before
    assert [cli_conditions.get_condition(f, of) for f in b] == ["a1", "b7"]


def test_a_name_held_by_one_file_is_a_stray_said_and_never_one_condition_for_the_folder(tmp_path):
    # r35 real-data N5: "12 h" held one stack, so the whole folder was one condition, unsaid
    names = ("4h_1", "4h_2", "72 h (1)", "72 h (2)", "12 h (2)")
    files = [tmp_path / f"{n}.tif" for n in names]
    with pytest.warns(RuntimeWarning, match=r"12 h \(2\)\.tif: no other file is named '12 h'"):
        of = cli_conditions.name_conditions(files)
    assert [cli_conditions.get_condition(f, of) for f in files] == ["4h"] * 2 + ["72 h"] * 2 + [
        "12 h"
    ]
    # still no split when only one name holds two files
    assert sample_names.split_by_name(["A_1.tif", "A_2.tif", "B_1.tif", "C_1.tif"]) is None


def test_a_file_named_like_a_blank_is_no_replicate_and_stands_alone(tmp_path):
    # one name that is no replicate of another made every file a condition of its own
    names = ("Ctrl_1", "Ctrl_2", "Drug_1", "Drug_2", "no fluo 1")
    files = [tmp_path / f"{n}.tif" for n in names]
    of = cli_conditions.name_conditions(files)
    assert [cli_conditions.get_condition(f, of) for f in files] == [
        *["Ctrl"] * 2,
        *["Drug"] * 2,
        "no fluo 1",
    ]
    # the shared rule leaves a name of one file a condition of its own beside the groups (a stray)
    assert dict(sample_names.split_by_name([f.name for f in files]))["no fluo"] == ["no fluo 1.tif"]


def _blob(seed: int) -> np.ndarray:
    img = np.zeros((48, 48), np.uint16)
    rng = np.random.default_rng(seed)
    for y, x in rng.integers(6, 40, size=(4, 2)):
        img[y - 3 : y + 3, x - 3 : x + 3] = 1000
    return img


def test_condition_from_filename_groups_replicates(tmp_path):
    # gen-engine S17: GelA_1 … GelB_2 were four conditions of n = 1, no tests
    folder = tmp_path / "in"
    folder.mkdir()
    for i, name in enumerate(("GelA_1", "GelA_2", "GelB_1", "GelB_2")):
        tifffile.imwrite(folder / f"{name}.tif", _blob(i))
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(folder), "--output", str(out), "--no-plots"]
    res = CliRunner().invoke(cli, [*args, "--condition-from", "filename"])
    assert res.exit_code == 0, res.output
    assert "Conditions from the file names: GelA (2 files), GelB (2 files)" in res.output
    assert pd.read_csv(out / "per_file.csv")["condition"].tolist() == ["GelA"] * 2 + ["GelB"] * 2
    record = json.loads((out / "run_config.json").read_text("utf-8"))
    assert {c: [Path(p).name for p in ps] for c, ps in record["conditions_by_name"].items()} == {
        "GelA": ["GelA_1.tif", "GelA_2.tif"],
        "GelB": ["GelB_1.tif", "GelB_2.tif"],
    }


def test_a_dot_before_the_replicate_number_is_a_separator_as_a_hyphen_is():
    # Regression (r19 newlab NL8): "Ctrl.3" was the condition "Ctrl.", beside "Ctrl1", "Ctrl2"
    names = ["Ctrl.3.tif", "Ctrl1.tif", "Ctrl2.tif", "Drug.3.tif", "Drug-1.tif", "Drug-2.tif"]
    split = sample_names.split_by_name(names)
    assert split is not None
    assert {c: sorted(ps) for c, ps in split} == {
        "Ctrl": sorted(names[:3]),
        "Drug": sorted(names[3:]),
    }


def _flat_folder(root: Path, names) -> Path:
    folder = root / "in"
    folder.mkdir()
    for i, name in enumerate(names):
        tifffile.imwrite(folder / f"{name}.tif", _blob(i))
    return folder


def _quant2d(root: Path, folder: Path, *extra: str):
    args = ["quant2d", "--input", str(folder), "--output", str(root / "out"), "--no-plots"]
    return CliRunner().invoke(cli, [*args, *extra])


def test_a_flat_folder_pooled_into_one_condition_hints_at_the_split_its_names_make(tmp_path):
    # Regression (r25 NL-L): Ctrl_A .. Drug_C were one condition, no word of --condition-from
    folder = _flat_folder(tmp_path, [f"{g}_{r}" for g in ("Ctrl", "Drug") for r in "ABC"])
    res = _quant2d(tmp_path, folder)
    assert res.exit_code == 0, res.output
    assert "Ctrl (3 files), Drug (3 files)" in res.output
    assert "--condition-from filename" in res.output


def test_a_stray_name_is_said_only_when_the_names_split_the_folder(tmp_path, recwarn):
    # r37 app-real N2: the default run (one condition) said a stray was "a condition of its own"
    names = [f"{g}_{r}" for g in ("A", "B") for r in "123"] + ["odd one"]
    res = _quant2d(tmp_path, _flat_folder(tmp_path, names))
    assert res.exit_code == 0, res.output
    assert "All 7 files are one condition" in res.output
    assert not [w for w in recwarn if "condition of its own" in str(w.message)]
    split = _quant2d(tmp_path, tmp_path / "in", "--condition-from", "filename", "--overwrite")
    assert split.exit_code == 0, split.output
    stray = [w for w in recwarn if "condition of its own" in str(w.message)]
    assert len(stray) == 1 and "odd one.tif" in str(stray[0].message)


@pytest.mark.parametrize(
    "names, extra",
    [
        (["Gel_1", "Gel_2", "Gel_3"], ()),  # one group of names: one condition is right
        (["Ctrl_A", "Ctrl_B", "Drug_A", "Drug_B"], ("--condition-from", "filename")),  # it split
    ],
)
def test_no_hint_when_the_names_make_one_condition_or_were_already_split(tmp_path, names, extra):
    res = _quant2d(tmp_path, _flat_folder(tmp_path, names), *extra)
    assert res.exit_code == 0, res.output
    assert "--condition-from filename" not in res.output


def test_condition_from_filename_says_when_every_condition_holds_one_file(tmp_path):
    folder = tmp_path / "in"
    folder.mkdir()
    for i, name in enumerate(("a1", "b7", "c3")):
        tifffile.imwrite(folder / f"{name}.tif", _blob(i))
    args = ["quant2d", "--input", str(folder), "--output", str(tmp_path / "out"), "--no-plots"]
    res = CliRunner().invoke(cli, [*args, "--condition-from", "filename"])
    assert res.exit_code == 0, res.output
    assert "Every condition holds one file" in res.output
    assert "--conditions" in res.output


def _session_folders(root: Path, folders, names) -> Path:
    folder = root / "in"
    for day in folders:
        (folder / day).mkdir(parents=True)
        for i, name in enumerate(names):
            tifffile.imwrite(folder / day / f"{name}.tif", _blob(i))
    return folder


@pytest.mark.parametrize("folders", [("2026-03-01", "2026-03-08"), ("batch 1", "batch 2")])
def test_session_folders_hint_at_the_split_the_file_names_make(tmp_path, folders):
    # Regression (r29 N34): Ctrl_1 .. Drug_2 under two date folders ranked the dates, no word of it
    folder = _session_folders(tmp_path, folders, ("Ctrl_1", "Ctrl_2", "Drug_1", "Drug_2"))
    res = _quant2d(tmp_path, folder)
    assert res.exit_code == 0, res.output
    assert f"{folders[0]}, {folders[1]}" in res.output
    assert "Ctrl (4 files), Drug (4 files)" in res.output
    assert "--condition-from filename" in res.output


@pytest.mark.parametrize(
    "names",
    [
        ("s1", "s2", "s3"),
        ("1", "2", "3"),
        ("rep1", "rep2", "rep3"),
        ("sample1", "sample2", "sample3"),
        ("a1", "a2", "a3"),
    ],
)
def test_no_hint_when_the_names_only_say_which_sample_each_is(tmp_path, names):
    # s1, s2, s3 (sample1, a1 ...) in each batch folder were offered as three conditions
    res = _quant2d(tmp_path, _session_folders(tmp_path, ("Session 1", "Session 2"), names))
    assert res.exit_code == 0, res.output
    assert "their names read as" not in res.output


def test_plate_wells_on_each_plate_are_offered_as_conditions(tmp_path):
    # a capital row letter and column (A1, A2) is a well, the same treatment on every plate
    res = _quant2d(tmp_path, _session_folders(tmp_path, ("Plate 1", "Plate 2"), ("A1", "A2", "A3")))
    assert res.exit_code == 0, res.output
    assert "their names read as A1 (2 files), A2 (2 files), A3 (2 files) (each plate" in res.output


def test_plate_wells_of_several_rows_are_each_a_condition(tmp_path):
    # owner's decision: A1, A2 and B1 were pooled by row (A, B), as in v0.10.2;
    # each well is a condition of its own, and the hint says how to group a row or column
    res = _quant2d(tmp_path, _session_folders(tmp_path, ("batch 1", "batch 2"), ("A1", "A2", "B1")))
    assert res.exit_code == 0, res.output
    assert (
        "their names read as A1 (2 files), A2 (2 files), B1 (2 files) (each plate well a condition "
        "of its own; if a row or column of the plate is one condition, name the conditions with "
        "--conditions)." in res.output
    )


def test_no_hint_when_the_folders_name_what_was_done(tmp_path):
    folder = _session_folders(tmp_path, ("Ctrl", "Drug"), ("WT_1", "WT_2", "KO_1", "KO_2"))
    res = _quant2d(tmp_path, folder)
    assert res.exit_code == 0, res.output
    assert "--condition-from filename" not in res.output


REPLICATE_WORDS = json.loads(
    (Path(__file__).parent / "replicate_words_cases.json").read_text("utf-8")
)


@pytest.mark.parametrize(("name", "session"), REPLICATE_WORDS["session"])
def test_a_folder_name_that_says_when_or_which_batch_is_no_condition(name, session):
    # the interface's sampleNamesSession.test.ts holds namesASession to the same cases
    assert sample_names.names_a_session(name) is session


@pytest.mark.parametrize(("folders", "session"), REPLICATE_WORDS["sessions"])
def test_sibling_folders_that_say_when_or_which_batch_are_no_conditions(folders, session):
    # the interface's sampleNamesSession.test.ts holds namesSessions to the same cases
    assert sample_names.names_sessions(folders) is session


@pytest.mark.parametrize(("word", "is_replicate"), REPLICATE_WORDS["word"])
def test_a_file_name_word_that_says_which_replicate_is_no_condition(word, is_replicate):
    # the interface's sampleNames.test.ts holds isNotCondition to the same cases
    assert bool(sample_names._NOT_CONDITION.match(word)) is is_replicate


@pytest.mark.parametrize(("name", "is_level"), REPLICATE_WORDS["level"])
def test_a_folder_level_name_that_says_which_replicate_or_day_is_no_condition(name, is_level):
    # the interface's guess of the level that names the conditions reads the same words
    assert sample_names.names_a_level(name) is is_level

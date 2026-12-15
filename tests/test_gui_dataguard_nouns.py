"""The word the data guard names the folders below a folder by: what it can tell, never a guess."""

from __future__ import annotations

from pathlib import Path

import pytest

pytest.importorskip("fastapi")

from fastapi import HTTPException  # noqa: E402

from fluorostats.gui.dataguard import data_holder, guard  # noqa: E402


@pytest.fixture
def home(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    (tmp_path / "work").mkdir()
    monkeypatch.setattr(Path, "home", lambda: home)
    return home


def _files(folder: Path, *names: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    for name in names:
        (folder / name).write_bytes(b"\0")  # an empty file holds nothing (r15 ood N22)
    return folder


def test_a_single_chain_of_folders_down_to_the_stacks_is_named_a_folder(home):
    # r15 depth walk L-b: Lib/DS A/Cond 1/rep/x.oib named "the dataset “Cond 1”" for DS A and
    # "the dataset “DS A”" for Lib: nothing beside them tells a dataset from a condition
    lib = home / "x" / "Lib"
    _files(lib / "DS A" / "Cond 1" / "rep", "x.oib")
    held = data_holder((lib / "DS A" / "run").resolve(), [home.resolve()])
    assert held == ((lib / "DS A").resolve(), "the folder “Cond 1”")
    held = data_holder((lib / "run").resolve(), [home.resolve()])
    assert held == (lib.resolve(), "the folder “DS A”")


def test_the_sub_folders_a_run_reads_as_its_conditions_are_named_conditions(home):
    # r15 depth walk L-b: a root run as conditions A and B (each with stacks and a table)
    # was named "the datasets “A” and “B”" when the run's results were kept in it
    root = home / "x" / "edge"
    folders = [_files(root / c, "s0.tif", "s1.tif", "notes.csv") for c in "AB"]
    with pytest.raises(HTTPException) as e:
        guard(root / "run", folders, home.parent / "work", roots=[home])
    assert "which holds the conditions “A” and “B”," in e.value.detail["message"]
    # asked about the folder alone (no run, as the folder chooser does), the same: folders that each
    # hold stacks directly are what a fill reads as the root's conditions, a table beside them or not
    # (r29 walk-extrusion L-b)
    held = data_holder((root / "run").resolve(), [home.resolve()])
    assert held == (root.resolve(), "the conditions “A” and “B”")

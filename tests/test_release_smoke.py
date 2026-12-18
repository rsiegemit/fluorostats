"""The real-data release smoke (scripts/release_smoke.py) on a small synthetic table: a
run passes only when it exits cleanly, its numbers match, and no file appears in the
folders it reads."""

from __future__ import annotations

import importlib.util
import json
import os
import sys
from pathlib import Path

import pytest

pytest.importorskip("fastapi")  # the smoke builds commands with the app's own job code

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "release_smoke.py"
SRC = Path(__file__).resolve().parents[1] / "src"


@pytest.fixture(scope="module")
def smoke():
    spec = importlib.util.spec_from_file_location("release_smoke", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules["release_smoke"] = module  # dataclasses look their module up
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def table(tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    rows = ["group,value"] + [f"A,{v}" for v in (1, 2, 3)] + [f"B,{v}" for v in (4, 5, 6)]
    path = data / "values.csv"
    path.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return path


def pairs_run(table: Path, p: float) -> dict:
    return {
        "name": "pairs",
        "kind": "stats",
        "spec": {"input": str(table), "params": {"group": "group", "analyses": ["pairs"]}},
        "watch": [str(table.parent)],
        "expect": [
            {"file": "pairwise.csv", "where": {"metric": "value"}, "column": "p", "value": p},
            {"file": "pairwise.csv", "where": {"test": "Mann*"}, "agg": "count", "value": 1},
        ],
    }


def run_smoke(smoke, tmp_path, monkeypatch, runs) -> int:
    monkeypatch.setenv("PYTHONPATH", str(SRC))  # the runs import this checkout
    config = tmp_path / "realdata.json"
    config.write_text(json.dumps({"runs": runs}), encoding="utf-8")
    return smoke.main(["--config", str(config), "--jobs", "1"])


def test_a_run_whose_numbers_match_passes(smoke, table, tmp_path, monkeypatch):
    # exact two-sided Mann-Whitney, 3 against 3 with no overlap: p = 2 / C(6, 3)
    assert run_smoke(smoke, tmp_path, monkeypatch, [pairs_run(table, 0.1)]) == 0


def test_a_run_whose_number_moved_fails(smoke, table, tmp_path, monkeypatch, capsys):
    assert run_smoke(smoke, tmp_path, monkeypatch, [pairs_run(table, 0.2)]) == 1
    assert "expected 0.2" in capsys.readouterr().out


def test_a_run_that_cannot_run_fails_and_its_dependants_are_not_run(
    smoke, table, tmp_path, monkeypatch, capsys
):
    broken = {**pairs_run(table, 0.1), "spec": {"input": str(table.parent / "missing.csv")}}
    after = {**pairs_run(table, 0.1), "name": "after", "after": "pairs"}
    assert run_smoke(smoke, tmp_path, monkeypatch, [broken, after]) == 1
    out = capsys.readouterr().out
    assert "exit " in out and "'pairs' did not pass" in out


def test_a_missing_config_runs_nothing(smoke, tmp_path):
    assert smoke.main(["--config", str(tmp_path / "none.json")]) == 2


def test_a_file_that_appears_in_a_watched_folder_is_reported(smoke, tmp_path):
    folder = tmp_path / "data"
    (folder / "sub").mkdir(parents=True)
    (folder / "sub" / "stack.tif").write_bytes(b"1")
    os.utime(folder / "sub", ns=(0, 0))  # a directory's mtime ticks coarsely: not the same tick
    before = smoke.snapshot(folder)
    (folder / "sub" / "results").mkdir()
    (folder / "sub" / "results" / "out.csv").write_text("x", encoding="utf-8")
    changes = smoke.snapshot_changes(before, smoke.snapshot(folder))
    assert "new: sub/results" in changes and "new: sub/results/out.csv" in changes
    assert "changed: sub" in changes  # the folder's own mtime moved


def test_a_changed_file_in_a_watched_folder_is_reported(smoke, tmp_path):
    folder = tmp_path / "data"
    folder.mkdir()
    stack = folder / "stack.tif"
    stack.write_bytes(b"1")
    before = smoke.snapshot(folder)
    stack.write_bytes(b"12")
    assert smoke.snapshot_changes(before, smoke.snapshot(folder)) == ["changed: stack.tif"]


def test_the_folders_a_run_reads_include_each_input_folder_outermost_only(smoke, tmp_path):
    (tmp_path / "data" / "A").mkdir(parents=True)
    stack = tmp_path / "data" / "A" / "a.tif"
    stack.write_bytes(b"1")
    run = {"spec": {"manifest": {"groups": [{"stacks": [{"path": str(stack)}]}]}}}
    assert smoke.watched_folders(run) == [stack.parent.resolve()]
    run["watch"] = [str(tmp_path / "data")]
    assert smoke.watched_folders(run) == [(tmp_path / "data").resolve()]


def test_the_output_of_an_earlier_run_is_substituted(smoke, tmp_path):
    spec = {"input": "{out:depth}/auc_per_stack.csv", "params": {"order": ["a"]}}
    got = smoke.substitute(spec, {"depth": tmp_path / "o"})
    assert got == {"input": f"{tmp_path / 'o'}/auc_per_stack.csv", "params": {"order": ["a"]}}


def test_a_mean_expectation_averages_the_matching_rows(smoke, tmp_path):
    (tmp_path / "t.csv").write_text("g,x\nA,1\nA,3\nB,9\n", encoding="utf-8")
    e = {"file": "t.csv", "where": {"g": "A"}, "column": "x", "agg": "mean", "value": 2.0}
    assert smoke.check_expectation(tmp_path, e) is None
    assert "2 matching rows" in smoke.check_expectation(tmp_path, {**e, "agg": "one"})


def test_the_work_folder_may_not_overlap_the_data(smoke, tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    run = {"name": "r", "kind": "stats", "spec": {}, "watch": [str(data)]}
    with pytest.raises(SystemExit, match="overlap"):
        smoke.run_all([run], data / "work", sys.executable, 1)

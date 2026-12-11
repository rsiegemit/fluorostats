"""The guard that keeps every GUI write out of the folders the user opened as data."""

from __future__ import annotations

import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath

import pandas as pd
import pytest

pytest.importorskip("fastapi")

from fastapi import HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui_defaults import APP_NAME  # noqa: E402
from fluorostats.gui.dataguard import (  # noqa: E402
    DATA_FOLDER,
    data_folder_of,
    dataset_roots,
    guard,
    input_folders,
    inside,
    manifest_paths,
    refusal,
    run_data_folders,
    stack_folders,
)
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import domains_manifest, make_tree  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


def test_inside_is_by_whole_names_and_includes_the_folder_itself():
    data = PurePosixPath("/lab/Sample A")
    assert inside(PurePosixPath("/lab/Sample A"), data)  # equal
    assert inside(PurePosixPath("/lab/Sample A/results/run 2"), data)  # inside
    assert not inside(PurePosixPath("/lab/Sample A 2"), data)  # a sibling sharing a prefix
    assert not inside(PurePosixPath("/lab"), data)  # above it
    assert not inside(PurePosixPath("/lab/Sample B/x"), data)  # a sibling's folder


def test_windows_paths_compare_as_windows_does():
    data = PureWindowsPath(r"C:\Lab\Gel Data")
    work = PureWindowsPath(r"C:\Users\me\.fluorostats")
    assert data_folder_of(PureWindowsPath(r"c:\lab\gel data\results"), [data], work) == data
    assert data_folder_of(PureWindowsPath("C:/Lab/Gel Data"), [data], work) == data
    assert data_folder_of(PureWindowsPath(r"C:\Lab\Gel Data 2"), [data], work) is None
    assert data_folder_of(PureWindowsPath(r"D:\Lab\Gel Data\x"), [data], work) is None
    # the app's own runs are always written, even inside a folder that holds data
    assert data_folder_of(work / "jobs" / "1", [PureWindowsPath(r"C:\Users\me")], work) is None


def test_guard_refuses_inside_or_equal_with_a_plain_remedy(tmp_path):
    data, work = tmp_path / "Lab Gel Dextran", tmp_path / "work"
    (data / "results").mkdir(parents=True)
    work.mkdir()
    for out in (data, data / "results" / "run statistics"):
        with pytest.raises(HTTPException) as e:
            guard(out, [data], work)
        assert e.value.status_code == 409
        detail = e.value.detail
        assert detail["reason"] == DATA_FOLDER and detail["folder"] == str(data.resolve())
        assert "never writes into your data without asking" in detail["message"]
        # the answer the question offers, by the name the interface gives the app's own folder
        assert f"Keep the files in ‘{APP_NAME} runs’, choose a folder" in detail["message"]
        assert str(tmp_path) not in detail["message"]  # names, never whole paths
    assert refusal(PurePosixPath("/d/x"), PurePosixPath("/d/x")).startswith("‘x’ is a folder")
    assert refusal(PurePosixPath("/d/x/y"), PurePosixPath("/d/x")).startswith("‘y’ is inside ‘x’,")
    # a sibling, the app's own folder, no output at all, and a folder the user confirmed pass
    guard(tmp_path / "Lab Gel Dextran results", [data], work)
    guard(work / "jobs" / "1" / "output", [data, tmp_path], work)
    guard(None, [data], work)
    guard(data / "results" / "mine", [data], work, confirmed=str(data / "results" / "mine"))
    with pytest.raises(HTTPException):  # a confirmation is for the folder it named only
        guard(data / "results" / "other", [data], work, confirmed=str(data / "results" / "mine"))


def test_a_folder_holding_stacks_or_tables_is_data_whoever_reads_it(tmp_path):
    """Another dataset is data too: the output's folder and those above it, up to the roots,
    are refused when they hold image stacks or tables, naming that folder and what it holds."""
    other, work = tmp_path / "Sample B", tmp_path / "work"
    (other / "deeper").mkdir(parents=True)
    work.mkdir()
    for i in range(12):
        (other / f"s{i}.tif").write_bytes(b"")
    (other / "samples.csv").write_text("x\n")
    (other / "notes.txt").write_text("")
    for out in (other, other / "results", other / "deeper" / "run"):
        with pytest.raises(HTTPException) as e:
            guard(out, [], work, roots=[tmp_path])
        detail = e.value.detail
        assert detail["reason"] == DATA_FOLDER and detail["folder"] == str(other.resolve())
        held = "holds 12 image stacks and 1 table, and FluoroStats never writes into your data"
        assert "‘Sample B’" in detail["message"] and held in detail["message"]
        assert "reads its data from" not in detail["message"]
        if out != other:
            assert f"‘{out.name}’ is inside ‘Sample B’, which holds" in detail["message"]
        assert str(tmp_path) not in detail["message"]
    one = tmp_path / "Sample C"
    one.mkdir()
    (one / "plate.xlsx").write_bytes(b"")
    with pytest.raises(HTTPException) as e:
        guard(one, [], work, roots=[tmp_path])
    assert e.value.detail["message"].startswith("‘Sample C’ holds 1 table,")
    # a results folder's tables are a run's, not data; its stacks (if any) would be
    run = tmp_path / "results" / "run1"
    run.mkdir(parents=True)
    (run / "run_config.json").write_text("{}")
    (run / "per_stack.csv").write_text("x\n")
    guard(run, [], work, roots=[tmp_path])
    (run / "mask.tif").write_bytes(b"")
    with pytest.raises(HTTPException):
        guard(run / "again", [], work, roots=[tmp_path])
    # outside the roots nothing is looked at; the work folder and a confirmed folder pass
    guard(other / "out", [], work, roots=[tmp_path / "elsewhere"])
    guard(work / "jobs" / "1", [], work, roots=[tmp_path])
    (work / "s.tif").write_bytes(b"")
    guard(work / "jobs" / "1", [], work, roots=[tmp_path])
    guard(other / "out", [], work, confirmed=str(other / "out"), roots=[tmp_path])
    # the folder the run reads keeps its own words, before any folder it does not read
    with pytest.raises(HTTPException) as e:
        guard(other / "out", [other], work, roots=[tmp_path])
    assert "a folder this run reads its data from" in e.value.detail["message"]
    guard(tmp_path / "empty" / "out", [], work, roots=[tmp_path])  # nothing there yet


def test_a_one_condition_experiment_never_writes_into_its_dataset_unasked(client, tmp_path):
    """edge/conditions_1: the stacks lie in the one condition's folder, the folder above it is
    their dataset (as the interface names it) and holds no stack itself: saving there asks."""
    _, _, p = client
    lib = tmp_path / "library"
    dataset = lib / "edge" / "conditions_1"
    cond = dataset / "Only condition"
    cond.mkdir(parents=True)
    settings = GuiSettings.create([lib], tmp_path / "work2")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    for name in ("s1.tif", "s2.tif"):
        (cond / name).write_bytes(Path(p["a1"]).read_bytes())
    manifest = domains_manifest(p)
    manifest["groups"] = [
        {"name": "Only condition", "stacks": [{"label": "s1", "path": str(cond / "s1.tif")}]}
    ]
    out = str(dataset)
    run = {"kind": "domains", "manifest": manifest, "output_dir": out}
    assert "a folder this run reads its data from" in _refused(c.post("/api/jobs", json=run))
    folder = {"kind": "quant3d", "input_dir": str(cond), "output_dir": str(dataset / "results")}
    _refused(c.post("/api/jobs", json=folder))
    assert sorted(x.name for x in dataset.iterdir()) == ["Only condition"]
    ok = c.post("/api/jobs", json={**run, "confirm_output": out})
    assert ok.status_code == 201


def test_a_catch_all_folder_in_home_is_not_a_dataset(tmp_path, monkeypatch):
    home = tmp_path / "home"
    downloads, work = home / "Downloads", tmp_path / "work"
    (downloads / "Projects").mkdir(parents=True)
    work.mkdir()
    (downloads / "stray.csv").write_text("x\n")
    monkeypatch.setattr(Path, "home", lambda: home)
    guard(downloads / "Projects" / "results", [], work, roots=[home])
    (downloads / "Projects" / "s.tif").write_bytes(b"")
    with pytest.raises(HTTPException) as e:
        guard(downloads / "Projects" / "results", [], work, roots=[home])
    assert e.value.detail["folder"] == str((downloads / "Projects").resolve())


def test_a_dataset_kept_in_home_is_data_as_a_whole_and_the_catch_all_stays_exempt(
    tmp_path, monkeypatch
):
    home, work = tmp_path / "home", tmp_path / "work"
    for place in ("Gel study", "Downloads"):
        for condition in ("Control", "Treated"):
            (home / place / condition).mkdir(parents=True)
            (home / place / condition / "s.tif").write_bytes(b"")
    work.mkdir()
    monkeypatch.setattr(Path, "home", lambda: home)
    # the dataset a stack lies in is its folder of conditions, kept directly in home too: a
    # run reading one condition refuses the whole dataset's folder, as one in a library
    assert dataset_roots([home / "Gel study" / "Control"], (home,)) == [home / "Gel study"]
    with pytest.raises(HTTPException) as e:
        guard(home / "Gel study" / "results", [home / "Gel study"], work, roots=[home])
    assert e.value.detail["folder"] == str(home / "Gel study")
    # the system's own place there is still no dataset, and a table straight in it asks no one
    assert dataset_roots([home / "Downloads" / "Control"], (home,)) == [
        home / "Downloads" / "Control"
    ]
    (home / "Downloads" / "stray.csv").write_text("x\n")
    guard(home / "Downloads" / "results", [], work, roots=[home])


def test_guard_sees_through_links(tmp_path):
    data, work = tmp_path / "data", tmp_path / "work"
    data.mkdir()
    work.mkdir()
    link = tmp_path / "shortcut"
    link.symlink_to(data, target_is_directory=True)
    with pytest.raises(HTTPException):
        guard(link / "out", [data], work)  # through a link into the data
    with pytest.raises(HTTPException):
        guard(data / "out", [link], work)  # the data named by a link
    guard(link / "out", [data], work, confirmed=str(data / "out"))  # one folder, two names


def test_the_data_folders_of_an_experiment_and_of_a_command(tmp_path):
    root = tmp_path / "Lab Gel Dextran"
    for c in ("A", "B"):
        (root / c).mkdir(parents=True)
        (root / c / "s.tif").write_bytes(b"")
    stacks = [root / "A" / "s.tif", root / "B" / "s.tif"]
    r = root.resolve()
    assert stack_folders(stacks) == [r / "A", r / "B", r]
    assert stack_folders(stacks[:1]) == [r / "A"]
    # a table in an opened results folder: its run's folder and the results folder around it
    run = root / "results" / "depth run"
    run.mkdir(parents=True)
    (run / "per_stack.csv").write_text("x\n")
    assert input_folders([run / "per_stack.csv"]) == [r / "results" / "depth run", r / "results"]
    assert input_folders([run]) == [r / "results" / "depth run", r / "results"]  # a run folder
    # never the whole home folder or drive, which would ask for every folder in it
    home = Path.home().resolve()
    assert input_folders([home / "x.csv"]) == []
    assert stack_folders([Path("/a.tif"), home / "b.tif"]) == []
    m = {"groups": [{"stacks": [{"path": "/a"}, "junk", {"path": 3}], "background": "/b"},
                    {"stacks": None, "background": ["/c", 4]}, "junk"]}  # fmt: skip
    assert manifest_paths(m) == ["/a", "/b", "/c"]
    assert manifest_paths({"groups": "x"}) == [] and manifest_paths({}) == []


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp_path / "work")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    return c, root, paths


def _refused(r) -> str:
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["reason"] == DATA_FOLDER
    return r.json()["detail"]["message"]


def test_a_side_run_on_an_opened_results_folder_never_writes_beside_it_unasked(client):
    c, root, _ = client
    run = root / "analysis" / "results" / "depth run"
    run.mkdir(parents=True)
    table = run / "per_stack.csv"
    pd.DataFrame({"condition": ["A", "A", "B", "B"], "auc": [1.0, 1.1, 2.0, 2.1]}).to_csv(table)
    body = {"kind": "stats", "input_file": str(table), "params": {"metrics": ["auc"]}}
    beside = str(run.parent / "depth run statistics")
    assert "‘depth run statistics’ is inside ‘results’" in _refused(
        c.post("/api/jobs", json={**body, "output_dir": beside})
    )
    _refused(c.post("/api/jobs", json={**body, "output_dir": str(run / "stats")}))
    assert not Path(beside).exists() and sorted(p.name for p in run.parent.iterdir()) == [
        "depth run"
    ]
    # left empty: with the app's runs; confirmed in a dialog that named it: there
    own = c.post("/api/jobs", json=body)
    assert own.status_code == 201 and Path(own.json()["output_dir"]).is_relative_to(
        c.app.state.settings.workdir
    )
    there = c.post("/api/jobs", json={**body, "output_dir": beside, "confirm_output": beside})
    assert there.status_code == 201 and there.json()["output_dir"] == beside


def test_runs_and_saved_experiments_ask_before_writing_into_their_data(client):
    c, root, p = client
    manifest = domains_manifest(p)
    _refused(
        c.post(
            "/api/jobs",
            json={"kind": "domains", "manifest": manifest, "output_dir": str(root / "out")},
        )
    )
    _refused(
        c.post(
            "/api/jobs",
            json={"kind": "quant3d", "input_dir": str(root / "B"), "output_dir": str(root / "B")},
        )
    )
    # a condition beside the one analysed lies in the same dataset, which the run reads
    other = _refused(
        c.post(
            "/api/jobs",
            json={"kind": "quant3d", "input_dir": str(root / "B"), "output_dir": str(root / "A")},
        )
    )
    assert other.startswith("‘A’ is inside ‘data’, a folder this run reads its data from")
    save = {"kind": "domains", "manifest": manifest, "path": str(root / "mine.json")}
    said = _refused(c.post("/api/manifests/save", json=save))
    assert "a folder this experiment reads its data from" in said
    assert said.endswith("Choose another place for the file, or confirm that you want it there.")
    assert not (root / "mine.json").exists()
    saved = c.post("/api/manifests/save", json={**save, "confirm_output": str(root)})
    assert saved.status_code == 200 and json.loads((root / "mine.json").read_text())


def test_the_data_a_run_read_is_the_data_of_every_table_it_wrote(tmp_path):
    data = tmp_path / "Sample A"
    for c in ("A", "B"):
        (data / c).mkdir(parents=True)
    d = data.resolve()
    run = tmp_path / "work" / "viability run"
    run.mkdir(parents=True)
    table = run / "per_stack.csv"
    table.write_text("x\n")
    config = {
        "tool": "viability",
        "resolved": {"groups": [{"stacks": [{"path": str(data / "A" / "s.tif")}]}]},
        "files_read": {"stacks": [str(data / "B" / "s.tif")], "output_dir": str(run)},
    }
    (run / "run_config.json").write_text(json.dumps(config))
    assert run_data_folders([table]) == [d / "A", d / "B", d]
    assert run_data_folders([run]) == [d / "A", d / "B", d]  # the run's folder itself
    # a folder analysed (input_dir), backgrounds and a quantification's files
    files = {"files": [str(data / "A" / "s.tif")], "backgrounds": [str(data / "b.tif")]}
    (run / "run_config.json").write_text(
        json.dumps({"input_dir": str(data), "files_read": {**files, "output_dir": str(run)}})
    )
    assert run_data_folders([table]) == [d, d / "A"]
    # a table of a table: the command's run reads its source run's data too
    cmp = tmp_path / "work" / "cmp"
    cmp.mkdir()
    (cmp / "pairwise.csv").write_text("x\n")
    (cmp / "run_config.json").write_text(json.dumps({"files_read": {"table": str(table)}}))
    assert run_data_folders([cmp / "pairwise.csv"]) == [d, d / "A"]
    # a loop of records ends; no record, an unreadable one or odd values: nothing
    loop = {"files_read": {"table": str(cmp / "pairwise.csv")}}
    (run / "run_config.json").write_text(json.dumps(loop))
    assert run_data_folders([cmp / "pairwise.csv"]) == []
    (run / "run_config.json").write_text("{not json")
    assert run_data_folders([table]) == []
    (run / "run_config.json").write_text(json.dumps({"files_read": ["x"], "input_dir": 3}))
    assert run_data_folders([table]) == []
    (run / "run_config.json").write_text(json.dumps([1]))
    assert run_data_folders([table]) == []
    assert run_data_folders([tmp_path / "nowhere" / "t.csv"]) == []


def test_a_command_on_a_runs_table_never_writes_into_the_runs_data_unasked(client):
    c, root, p = client
    run = c.app.state.settings.workdir / "viability run"
    run.mkdir(parents=True)
    table = run / "viability_per_stack.csv"
    pd.DataFrame({"group": ["A", "A", "B", "B"], "dead": [1.0, 1.1, 2.0, 2.1]}).to_csv(table)
    stacks = [{"path": p["a1"]}, {"path": p["b1"]}]
    config = {"tool": "viability", "resolved": {"groups": [{"stacks": stacks}]}}
    (run / "run_config.json").write_text(json.dumps(config))
    body = {"kind": "stats", "input_file": str(table), "params": {"metrics": ["dead"]}}
    into = str(root / "cmp")
    assert "‘cmp’ is inside ‘data’" in _refused(
        c.post("/api/jobs", json={**body, "output_dir": into})
    )
    _refused(c.post("/api/jobs", json={**body, "output_dir": str(root / "A")}))
    assert not (root / "cmp").exists()
    work = str(c.app.state.settings.workdir / "cmp")
    assert c.post("/api/jobs", json={**body, "output_dir": work}).status_code == 201
    there = c.post("/api/jobs", json={**body, "output_dir": into, "confirm_output": into})
    assert there.status_code == 201 and there.json()["output_dir"] == into

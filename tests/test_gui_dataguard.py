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

from fluorostats.gui import create_app, dataguard  # noqa: E402
from fluorostats.gui_defaults import APP_NAME  # noqa: E402
from fluorostats.gui.dataguard import (  # noqa: E402
    DATA_FOLDER,
    data_folder_of,
    dataset_roots,
    guard,
    guard_new_outputs,
    input_folders,
    inside,
    manifest_paths,
    refusal,
    run_data_folders,
    spec_folders,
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
        assert f"Keep the files in “{APP_NAME} runs”, choose a folder" in detail["message"]
        assert str(tmp_path) not in detail["message"]  # names, never whole paths
    assert refusal(PurePosixPath("/d/x"), PurePosixPath("/d/x")).startswith("“x” is a folder")
    assert refusal(PurePosixPath("/d/x/y"), PurePosixPath("/d/x")).startswith("“y” is inside “x”,")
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
        (other / f"s{i}.tif").write_bytes(b"\0")
    (other / "samples.csv").write_text("x\n")
    (other / "notes.txt").write_text("")
    for out in (other, other / "results", other / "deeper" / "run"):
        with pytest.raises(HTTPException) as e:
            guard(out, [], work, roots=[tmp_path])
        detail = e.value.detail
        assert detail["reason"] == DATA_FOLDER and detail["folder"] == str(other.resolve())
        held = "holds 12 image stacks and 1 table, and FluoroStats never writes into your data"
        assert "“Sample B”" in detail["message"] and held in detail["message"]
        assert "reads its data from" not in detail["message"]
        if out != other:
            assert f"“{out.name}” is inside “Sample B”, which holds" in detail["message"]
        assert str(tmp_path) not in detail["message"]
    one = tmp_path / "Sample C"
    one.mkdir()
    (one / "plate.xlsx").write_bytes(b"\0")
    with pytest.raises(HTTPException) as e:
        guard(one, [], work, roots=[tmp_path])
    assert e.value.detail["message"].startswith("“Sample C” holds 1 table,")
    # a results folder's tables are a run's, not data; it is asked about as another run's
    # results all the same (r13 walk-2 L8)
    run = tmp_path / "results" / "run1"
    run.mkdir(parents=True)
    (run / "run_config.json").write_text("{}")
    (run / "per_stack.csv").write_text("x\n")
    with pytest.raises(HTTPException) as e:
        guard(run / "again", [], work, roots=[tmp_path])
    assert "which holds the results of another run," in e.value.detail["message"]
    # outside the roots nothing is looked at; the work folder and a confirmed folder pass
    guard(other / "out", [], work, roots=[tmp_path / "elsewhere"])
    guard(work / "jobs" / "1", [], work, roots=[tmp_path])
    (work / "s.tif").write_bytes(b"\0")
    guard(work / "jobs" / "1", [], work, roots=[tmp_path])
    guard(other / "out", [], work, confirmed=str(other / "out"), roots=[tmp_path])
    # the folder the run reads keeps its own words, before any folder it does not read
    with pytest.raises(HTTPException) as e:
        guard(other / "out", [other], work, roots=[tmp_path])
    assert "a folder this run reads its data from" in e.value.detail["message"]
    guard(tmp_path / "empty" / "out", [], work, roots=[tmp_path])  # nothing there yet


def test_a_one_condition_experiment_never_writes_into_its_dataset_unasked(client, tmp_path):
    """edge/conditions_1: the stacks lie in one folder, their dataset (as the interface names it);
    the folder above holds it and no stack itself: saving there asks."""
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
    # the dataset is not empty, so "conditions_1 2" is written beside it: asked about all the same
    assert "“conditions_1 2” is inside “edge”" in _refused(c.post("/api/jobs", json=run))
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
    (downloads / "Projects" / "s.tif").write_bytes(b"\0")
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
            (home / place / condition / "s.tif").write_bytes(b"\0")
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


@pytest.fixture
def home(tmp_path, monkeypatch):
    """A synthetic home folder (the one ``Path.home()`` names), beside the app's work folder."""
    home = tmp_path / "home"
    home.mkdir()
    (tmp_path / "work").mkdir()
    monkeypatch.setattr(Path, "home", lambda: home)
    return home


def _stacks(folder: Path, *names: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    for name in names or ("s1.tif", "s2.tif"):
        (folder / name).write_bytes(b"\0")
    return folder


def _asked(home: Path, out: Path, folder: Path) -> str:
    """The question the guard asks instead of writing ``out``: it names ``folder`` as the data."""
    with pytest.raises(HTTPException) as e:
        guard(out, [], home.parent / "work", roots=[home])
    detail = e.value.detail
    assert e.value.status_code == 409 and detail["reason"] == DATA_FOLDER
    assert detail["folder"] == str(folder.resolve())
    assert "never writes into your data without asking" in detail["message"]
    assert str(home) not in detail["message"]  # names, never whole paths
    return detail["message"]


def _free(home: Path, out: Path, **kw) -> None:
    guard(out, [], home.parent / "work", roots=[home], **kw)


def test_a_dataset_root_whose_conditions_are_folders_is_data_all_through(home):
    """Round-12 walk H1a: a dataset kept in home with Ctrl/ and Drug/ holds no file of its own,
    so a run wrote 13 files beside its conditions without asking."""
    root = home / "Gel study"
    for condition in ("Ctrl", "Drug"):
        _stacks(root / condition)
    (root / "slides.pptx").write_bytes(b"\0")
    said = _asked(home, root, root)
    assert said.startswith("“Gel study” holds the conditions “Ctrl” and “Drug”, and FluoroStats")
    said = _asked(home, root / "FluoroStats depth 2026-12-11 125419 v0a5", root)
    assert said.startswith(
        "“FluoroStats depth 2026-12-11 125419 v0a5” is inside “Gel study”, which "
    )
    assert "which holds the conditions “Ctrl” and “Drug”, and FluoroStats never writes" in said
    _asked(home, root / "results" / "run 1", root)  # anywhere inside the dataset
    _asked(home, root / "Ctrl" / "run", root / "Ctrl")  # the nearest folder that holds stacks
    _stacks(root / "Only", "s.tif")
    assert "the conditions “Ctrl”, “Drug” and “Only”," in _asked(home, root / "x", root)


def test_a_dataset_of_many_conditions_without_a_stack_at_its_top_is_data(home, tmp_path):
    """Round-12 walk H1: 11 condition folders and a slide deck, no stack at the top."""
    root = tmp_path / "lab" / "Gel set"
    for i in range(1, 12):
        _stacks(root / f"Cond {i:02d}", "s.tif")
    (root / "talk.pptx").write_bytes(b"\0")
    out = root / "FluoroStats depth 2026-12-11 122204 lgzt"
    with pytest.raises(HTTPException) as e:
        guard(out, [], tmp_path / "work", roots=[tmp_path / "lab"])
    message = e.value.detail["message"]
    assert "which holds the conditions “Cond 01”, “Cond 02”, “Cond 03” and 8 more," in message
    assert e.value.detail["folder"] == str(root.resolve())


def test_nested_layouts_are_data_down_to_the_folders_holding_stacks(home):
    """replicate / condition / day: the stacks lie three levels below the dataset's root."""
    root = home / "Lab Gel Nested"
    for rep in ("rep 1", "rep 2"):
        for condition in ("Ctrl", "Drug"):
            for day in ("day 1", "day 2"):
                _stacks(root / rep / condition / day)
    said = _asked(home, root / "FluoroStats depth", root)
    assert "which holds the folders “rep 1” and “rep 2”," in said
    # inside the dataset, the nearest folder that holds data is named, whatever it is called
    rep = root / "rep 1"
    assert "which holds the folders “Ctrl” and “Drug”," in _asked(home, rep / "run", rep)
    _asked(home, rep / "Ctrl" / "run", rep / "Ctrl")
    _asked(home, rep / "Ctrl" / "day 1" / "run", rep / "Ctrl" / "day 1")


def test_a_library_of_datasets_is_data_where_a_run_is_made_in_it(home):
    """Round-12 walk H1b: the picker offered the first root, a library of 47 datasets."""
    library = home / "Experiments"
    for i in range(5):
        for condition in ("Ctrl", f"Dose {i}"):
            _stacks(library / f"Dataset {i}" / condition)
    said = _asked(home, library / "FluoroStats depth", library)
    assert "which holds the datasets “Dataset 0”, “Dataset 1”, “Dataset 2” and 2 more," in said
    assert _asked(home, library, library).startswith("“Experiments” holds the datasets “Dataset 0”")
    # a dataset in it is data all through; a folder of the library's own, beside them, is not
    _asked(home, library / "Dataset 3" / "results" / "run", library / "Dataset 3")
    _free(home, library / "results" / "cmp")
    one = home / "Solo"  # one folder of stacks: a dataset of its own, a singular noun
    _stacks(one / "Cond", "s.tif")
    assert "which holds the dataset “Cond”," in _asked(home, one / "x", one)


def test_another_runs_results_are_asked_about_and_a_folder_of_tables_is_no_dataset(home):
    # Regression (r13 walk-2 L8): a results folder opened as its own root was not data, so a
    # run was saved among another run's results silently; (L7) folders of results tables were
    # named "datasets"
    results = home / "Stats copy"
    results.mkdir()
    (results / "run_config.json").write_text("{}", encoding="utf-8")
    (results / "pvalues.csv").write_text("a,p\n1,0.5\n", encoding="utf-8")
    said = _asked(home, results / "new run", results)
    assert said.startswith(
        "“new run” is inside “Stats copy”, which holds the results of another run,"
    )
    outputs = home / "All results"
    for name in ("first", "second"):
        (outputs / name).mkdir(parents=True)
        (outputs / name / "table.csv").write_text("a\n1\n", encoding="utf-8")
    _stacks(outputs / "stacks")
    said = _asked(home, outputs / "run", outputs)
    assert "holds the dataset “stacks” and the folders “first” and “second”," in said


def test_a_system_place_is_data_only_for_the_stacks_loose_in_it(home):
    desktop = home / "Desktop"
    _stacks(desktop / "Lab Gel Own" / "Ctrl")  # a dataset kept on the desktop
    (desktop / "stray.csv").write_text("x\n")
    _free(home, desktop / "FluoroStats depth")  # it holds datasets, and is none itself
    _free(home, desktop)
    _asked(home, desktop / "Lab Gel Own" / "run", desktop / "Lab Gel Own")
    _stacks(desktop, *(f"loose {i}.tif" for i in range(6)))
    said = _asked(home, desktop / "FluoroStats depth", desktop)
    assert said.startswith("“FluoroStats depth” is inside “Desktop”, which holds 6 image stacks,")
    _asked(home, desktop, desktop)
    schreibtisch = home / "Schreibtisch"  # the same place, by its name in another language
    _stacks(schreibtisch / "Versuch" / "Kontrolle")
    _free(home, schreibtisch / "FluoroStats depth")
    _asked(home, schreibtisch / "Versuch" / "run", schreibtisch / "Versuch")


def test_a_folder_right_in_home_that_holds_stacks_or_tables_is_data(home):
    """Every folder directly in home was exempt: a dataset kept there wrote beside itself."""
    study = _stacks(home / "Gel study", "a.tif", "b.tif")
    assert "holds 2 image stacks" in _asked(home, study / "FluoroStats depth", study)
    (home / "Gel table").mkdir()
    (home / "Gel table" / "samples.csv").write_text("x\n")
    assert "holds 1 table" in _asked(home, home / "Gel table" / "run", home / "Gel table")


def test_what_holds_no_data_still_asks_nothing(home, tmp_path):
    library = home / "Experiments"
    for condition in ("Ctrl", "Drug"):
        _stacks(library / "Gel study" / condition)
    work = tmp_path / "work"
    _free(home, home / "FluoroStats depth")  # the home folder itself is too wide to be data
    _free(home, home / "Scratch" / "run")  # a fresh folder: nothing there yet
    (home / "Scratch").mkdir()
    _free(home, home / "Scratch" / "run")  # an empty one
    _free(home, work / "jobs" / "1")  # the app's own runs
    _stacks(work, "kept.tif")
    guard(work / "jobs" / "1", [], work, roots=[home, work])  # wherever they are
    guard(tmp_path / "elsewhere" / "scratch", [], work, roots=[home])  # outside every root
    empty = tmp_path / "opened"  # an empty folder opened as a root is no data until it holds some
    empty.mkdir()
    guard(empty / "run", [], work, roots=[empty])
    guard(empty, [], work, roots=[empty])
    old = _stacks(empty / "results" / "old run", "mask.tif")
    (old / "run_config.json").write_text("{}")
    guard(empty / "run", [], work, roots=[empty])  # a run's folder is no condition
    out = library / "Gel study" / "mine"  # what the user confirmed is written, whatever it is
    _asked(home, out, library / "Gel study")
    _free(home, out, confirmed=str(out))
    _free(home, library / "FluoroStats depth", confirmed=str(library / "FluoroStats depth"))


def test_the_search_below_a_folder_is_bounded(home, monkeypatch):
    big = home / "Projects"
    for i in range(6):
        (big / f"part {i}").mkdir(parents=True)
    _stacks(big / "part 5" / "Ctrl", "s.tif")
    _asked(home, big / "run", big)
    monkeypatch.setattr(dataguard, "LOOKED_AT", 3)  # the sixth folder is past those looked at
    _free(home, big / "run")
    monkeypatch.setattr(dataguard, "LOOKED_AT", 200)
    monkeypatch.setattr(dataguard, "DEEP", 1)  # and the stacks are a level deeper than looked at
    _free(home, big / "run")


def test_a_run_and_a_saved_experiment_ask_before_a_dataset_held_in_folders(tmp_path):
    lib = tmp_path / "library"
    for condition in ("Ctrl", "Drug"):
        _stacks(lib / "Gel study" / condition)
    settings = GuiSettings.create([lib], tmp_path / "work")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    gel = lib / "Gel study"
    mine = str(gel / "FluoroStats depth 2026-12-11 125419 v0a5")
    run = {"kind": "quant3d", "input_dir": str(lib / "Gel study" / "Ctrl"), "output_dir": mine}
    r = c.post("/api/jobs", json=run)
    assert r.status_code == 409 and r.json()["detail"]["folder"] == str(gel)
    assert not Path(mine).exists()
    # asked as an answer, the question logs no failed request in the browser (r15 quant walk S4)
    r = c.post("/api/jobs", json=run, headers={"X-Refusal-As-Answer": "1"})
    assert r.status_code == 200 and r.headers["X-Refusal-As-Answer"] == "409"
    assert r.json()["detail"]["folder"] == str(gel) and not Path(mine).exists()
    (gel / "Ctrl" / "gone.oif").write_text("x")  # an OIF without its data folder
    r = c.get(
        "/api/stack/meta",
        params={"path": str(gel / "Ctrl" / "gone.oif")},
        headers={"X-Refusal-As-Answer": "1"},
    )
    assert r.status_code == 200 and r.headers["X-Refusal-As-Answer"] == "422"
    body = {"kind": "domains", "manifest": {"groups": []}, "path": str(lib / "set.json")}
    r = c.post("/api/manifests/save", json=body)  # the library itself: the picker's first root
    assert (
        r.status_code == 409 and "holds the dataset “Gel study”," in r.json()["detail"]["message"]
    )
    assert not (lib / "set.json").exists()
    saved = c.post("/api/manifests/save", json={**body, "confirm_output": str(lib)})
    assert saved.status_code == 200 and (lib / "set.json").is_file()


def test_the_folder_chooser_is_told_which_folders_are_data(tmp_path):
    lib = tmp_path / "library"
    for condition in ("Ctrl", "Drug"):
        _stacks(lib / "Gel study" / condition)
    (lib / "scratch").mkdir()
    settings = GuiSettings.create([lib], tmp_path / "work")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token

    def said(folder: Path) -> dict:
        r = c.get("/api/data-folder", params={"path": str(folder)})
        assert r.status_code == 200, r.text
        return r.json()

    gel = lib / "Gel study"
    assert said(gel) == {"folder": str(gel), "holds": "the conditions “Ctrl” and “Drug”"}
    assert said(gel / "Ctrl") == {"folder": str(gel / "Ctrl"), "holds": "2 image stacks"}
    assert said(lib) == {"folder": str(lib), "holds": "the dataset “Gel study”"}
    assert said(lib / "scratch") == {"folder": None, "holds": None}
    assert said(settings.workdir) == {"folder": None, "holds": None}  # the app's own runs
    assert c.get("/api/data-folder", params={"path": str(tmp_path)}).status_code >= 400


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
        (root / c / "s.tif").write_bytes(b"\0")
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
    assert "“depth run statistics” is inside “results”" in _refused(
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
    # (cycle server #6) "A" is not empty, so "A 2" is written: the very folder asked about
    assert other.startswith("“A 2” is inside “data”, a folder this run reads its data from")
    # agreeing to the folder asked for agrees to the one written for it
    body = {"kind": "quant3d", "input_dir": str(root / "B"), "output_dir": str(root / "A")}
    r = c.post("/api/jobs", json={**body, "confirm_output": str(root / "A")})
    assert r.status_code == 201 and r.json()["output_dir"] == str(root / "A 2")
    c.app.state.jobs.cancel(r.json()["id"])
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
    assert "“cmp” is inside “data”" in _refused(
        c.post("/api/jobs", json={**body, "output_dir": into})
    )
    _refused(c.post("/api/jobs", json={**body, "output_dir": str(root / "A")}))
    assert not (root / "cmp").exists()
    work = str(c.app.state.settings.workdir / "cmp")
    assert c.post("/api/jobs", json={**body, "output_dir": work}).status_code == 201
    there = c.post("/api/jobs", json={**body, "output_dir": into, "confirm_output": into})
    assert there.status_code == 201 and there.json()["output_dir"] == into


def test_folders_of_2d_images_are_data_in_every_format_the_app_reads(home, monkeypatch):
    """(r13 ood H1): a dataset of PNG images, loose PNGs in Pictures and JPEG/BMP folders were not
    data, so runs and saved experiments were written among them without asking."""
    monkeypatch.setenv("HOME", str(home))
    root = home / "Gel images"
    for condition in ("Ctrl", "Drug"):
        _stacks(root / condition, f"{condition}_1.png", f"{condition}_2.png", f"{condition}_3.png")
    assert "which holds the conditions “Ctrl” and “Drug”," in _asked(home, root / "run", root)
    said = _asked(home, root / "Ctrl" / "run", root / "Ctrl")
    assert "which holds 3 images," in said
    for suffix in (".jpg", ".jpeg", ".bmp", ".JPG"):
        loose = _stacks(home / "Scans" / suffix.strip("."), f"a{suffix}")
        assert "holds 1 image," in _asked(home, loose / "run", loose)
    tiff = _stacks(home / "Tiffs", "a.tiff", "b.tif", "c.png", "d.csv")
    said = _asked(home, tiff / "run", tiff)
    assert "which holds 2 image stacks, 1 image and 1 table," in said
    pictures = _stacks(home / "Pictures", *(f"shot {i}.png" for i in range(6)))
    assert "which holds 6 images," in _asked(home, pictures / "exp", pictures)
    _asked(home, pictures, pictures)
    # a run's own figures are its results, not data: it is asked about as another run's results
    run = _stacks(home / "Old run", "fig.png", "plot.jpg")
    (run / "run_config.json").write_text("{}")
    assert "which holds the results of another run," in _asked(home, run / "again", run)


def test_folders_of_microscope_files_the_app_cannot_read_are_data(home):
    """(r13 ood L18): a folder of Imaris files was not data."""
    raw = home / "Raw"
    for condition in ("Ctrl", "Drug"):
        _stacks(raw / condition, "a.ims", "b.lsm")
    # (r15 ood N10) folders of them are the dataset's conditions, not datasets of their own
    said = _asked(home, raw / "run", raw)
    assert "holds the conditions “Ctrl” and “Drug”, and FluoroStats never" in said
    assert "holds 2 microscope files," in _asked(home, raw / "Ctrl" / "x", raw / "Ctrl")
    notes = _stacks(
        home / "Notes", "a.txt", "b.pdf"
    )  # nothing a microscope writes or the app reads
    _free(home, notes / "run")


def test_empty_files_hold_nothing_and_a_one_plane_tiff_is_an_image(home):
    """(r15 ood N22, L10): a 0-byte TIFF and PNG were counted as a stack and an image, and a 2D
    TIFF was "1 image stack"."""
    import numpy as np
    import tifffile

    zero = _stacks(home / "Zero" / "A", "s1.tif", "s2.tif", "s3.tif")
    (zero / "empty.tif").write_bytes(b"")
    (zero / "empty.png").write_bytes(b"")
    assert "which holds 3 image stacks, and" in _asked(home, zero / "run", zero)
    only_empty = home / "Blank"
    only_empty.mkdir()
    (only_empty / "a.tif").write_bytes(b"")
    _free(home, only_empty / "run")
    mixed = _stacks(home / "Mixed" / "Ctrl", "a.png", "b.png", "c.png")
    tifffile.imwrite(mixed / "d.tif", np.zeros((8, 8), np.uint8))
    assert "which holds 4 images, and" in _asked(home, mixed / "run", mixed)
    tifffile.imwrite(mixed / "e.tif", np.zeros((5, 8, 8), np.uint8), photometric="minisblack")
    assert "which holds 1 image stack and 4 images," in _asked(home, mixed / "run", mixed)


def test_a_dataset_behind_many_folders_or_far_down_is_found(home):
    """(r13 ood L16): a dataset after 250 empty folders, and one five folders down, were missed."""
    many = home / "Many"
    for k in range(250):
        (many / f"a{k:03d}").mkdir(parents=True)
    for condition in ("Ctrl", "Drug"):
        _stacks(many / "zz dataset" / condition, "s.tif")
    assert "which holds the dataset “zz dataset”," in _asked(home, many / "run", many)
    deep = home / "Deep"
    for condition in ("Ctrl", "Drug"):
        _stacks(deep / "l1" / "l2" / "l3" / "l4" / condition, "s.tif")
    _asked(home, deep / "run", deep)


def test_a_library_inside_a_folder_is_named_as_a_library(home):
    """(r13 ood L17): a folder holding a library and a dataset named the library a dataset."""
    top = home / "Projects"
    for condition in ("Ctrl", "Drug"):
        _stacks(top / "lib" / "ds one" / condition, "s.tif")
        _stacks(top / "lib" / "ds two" / condition, "s.tif")
        _stacks(top / "pngs" / condition, "s.png")
    said = _asked(home, top / "run", top)
    assert "which holds the dataset “pngs” and the library “lib”," in said
    for condition in ("Ctrl", "Drug"):
        _stacks(top / "lib2" / "ds" / condition, "s.tif")
    said = _asked(home, top / "run", top)
    assert "which holds the dataset “pngs” and the libraries “lib” and “lib2”," in said


def test_runs_and_saved_experiments_ask_before_a_folder_of_images(client):
    """(r13 ood H1) through the API: a run kept in a PNG dataset and an experiment saved among
    its images ask first, and the chooser says what the folder holds."""
    c, root, p = client
    pngs = root / "pngs"
    for condition in ("Ctrl", "Drug"):
        _stacks(pngs / condition, "1.png", "2.png")
    run = {"kind": "quant3d", "input_dir": str(root / "B"), "output_dir": str(pngs / "Ctrl" / "r")}
    assert "“r” is inside “Ctrl”, which holds 2 images," in _refused(c.post("/api/jobs", json=run))
    assert not (pngs / "Ctrl" / "r").exists()
    save = {"kind": "domains", "manifest": domains_manifest(p), "path": str(pngs / "e.json")}
    _refused(c.post("/api/manifests/save", json=save))
    assert not (pngs / "e.json").exists()
    said = c.get("/api/data-folder", params={"path": str(pngs / "Drug")}).json()
    assert said == {"folder": str(pngs / "Drug"), "holds": "2 images"}


def test_each_new_folder_of_a_repeat_or_rerun_is_asked_about_by_name(tmp_path):
    """(r13 ood M1): a run agreed into a dataset spread its repeats and re-runs beside it."""
    data = tmp_path / "Gel study"
    for condition in ("Ctrl", "Drug"):
        _stacks(data / condition, "s.tif")
    settings = GuiSettings.create([tmp_path], tmp_path / "work")
    stack = str(data / "Ctrl" / "s.tif")
    manifest = {"groups": [{"stacks": [{"path": stack}]}]}
    assert (
        spec_folders({"manifest": manifest})
        == spec_folders(manifest)
        == [(data / "Ctrl").resolve()]
    )
    assert spec_folders({"input_dir": str(data)}) == [data.resolve()]
    assert spec_folders({"input": stack}) == [(data / "Ctrl").resolve(), data.resolve()]
    news = [data / "run 2", data / "run 3", None]
    with pytest.raises(HTTPException) as e:
        guard_new_outputs(news, manifest, settings, confirmed=[str(data / "run")])
    detail = e.value.detail
    assert e.value.status_code == 409 and detail["reason"] == DATA_FOLDER
    assert detail["outputs"] == [str((data / "run 2").resolve()), str((data / "run 3").resolve())]
    with pytest.raises(HTTPException) as e:
        guard_new_outputs(news, manifest, settings, confirmed=detail["outputs"][:1])
    assert e.value.detail["outputs"] == detail["outputs"][1:]
    guard_new_outputs(news, manifest, settings, confirmed=detail["outputs"])
    guard_new_outputs([settings.workdir / "x", None], manifest, settings)  # the app's own runs
    elsewhere = tmp_path / "scratch"
    elsewhere.mkdir()
    guard_new_outputs([elsewhere / "x"], {"input_dir": str(data)}, settings)
    # a repeat on another folder reads that one too
    with pytest.raises(HTTPException):
        guard_new_outputs([elsewhere / "x"], {}, settings, reads=[elsewhere])


def test_a_condition_kept_in_one_replicate_folder_is_named_a_condition(home):
    """(r14 walk-2 L-b): library → dataset → condition → one replicate folder named each condition
    of a dataset in the library a library, and the datasets in it libraries."""
    library = home / "Experiments"
    for dataset in ("Gel study", "Other work"):
        for condition in ("Ctrl", "Drug"):
            _stacks(library / dataset / condition / "rep", "s.tif")
    said = _asked(home, library / "Gel study" / "run", library / "Gel study")
    assert "which holds the conditions “Ctrl” and “Drug”," in said
    said = _asked(home, library / "run", library)
    assert "which holds the datasets “Gel study” and “Other work”," in said
    # each condition's replicates in folders of their own: still asked, never named a library
    for dataset in ("Gel study", "Other work"):
        for condition in ("Ctrl", "Drug"):
            _stacks(library / dataset / condition / "rep 2", "s.tif")
    said = _asked(home, library / "Gel study" / "run", library / "Gel study")
    assert "library" not in said

"""A results folder no job of the app ran (opened from disk) repeated at other values of
one setting, from its run record: what it ran read back, refused in plain words when an
input is gone, each repeat written among FluoroStats's runs, never beside the folder."""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.repeats import MissingInput, gone_folder, recorded_options, relocated  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from fluorostats.gui.sweeps import IS_REPEAT, NOT_WHOLE  # noqa: E402
from gui_data import domains_manifest, droplets, make_tree, write_stack  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


def client(roots: list[Path], work: Path) -> TestClient:
    settings = GuiSettings.create(roots, work)
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    return c


def listing(folder: Path) -> list[str]:
    return sorted(str(p.relative_to(folder)) for p in folder.rglob("*"))


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # subprocesses import this checkout
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    paths["a2"] = write_stack(root / "A" / "a2.tif", droplets(3, factor=1.2))
    paths["b3"] = write_stack(root / "B" / "b3.tif", droplets(4))
    results = tmp_path / "results"  # runs opened from disk: no job of the app ran them
    results.mkdir()
    return {"root": root, "paths": paths, "results": results, "tmp": tmp_path}


def run_elsewhere(env, body: dict, name: str) -> Path:
    """A run made by another app (its own work folder), moved where the user keeps runs."""
    other = client([env["root"]], env["tmp"] / "elsewhere")
    r = other.post("/api/jobs", json=body)
    assert r.status_code == 201, r.text
    job = other.app.state.jobs.wait(r.json()["id"], timeout=300)
    assert job.record, job.error
    return Path(shutil.move(job.output_dir, env["results"] / name))


def test_a_manifest_run_opened_from_disk_is_repeated_among_the_apps_runs(env):
    p = env["paths"]
    m = domains_manifest(p)
    m["groups"][0]["stacks"].append({"label": "a2", "path": p["a2"]})
    m["groups"][1]["stacks"].append({"label": "b3", "path": p["b3"]})
    # named by its record's title, never the folder a script wrote it to (r13 walk-1 M-k)
    m["title"] = "Gel run"
    folder = run_elsewhere(env, {"kind": "domains", "manifest": m}, "registered_output")
    c = client([env["root"], env["results"]], env["tmp"] / "work")
    assert c.get("/api/run/repeat", params={"path": str(folder)}).json() == {
        "why": None,
        "folder": None,
        "folder_why": None,
        "missing": None,
    }
    data, beside = listing(env["root"]), listing(env["results"])
    # its values are checked as they are typed, from its record (r15 ood N11)
    check = {"path": str(folder), "setting": "enrich"}
    said = c.post("/api/sweep/check", json={**check, "values": [-1]}).json()["problem"]
    assert said == "-1 is below what brighter than surroundings by accepts"
    assert c.post("/api/sweep/check", json={**check, "values": [1.3]}).json() == {"problem": None}
    r = c.post("/api/run/sweep", json={"path": str(folder), "setting": "enrich", "values": [1.3]})
    assert r.status_code == 201, r.text
    [child] = r.json()
    assert child["label"] == "Gel run · Brighter than surroundings by 1.3"
    assert child["sweep"] == {"setting": "enrich", "value": 1.3, "parent": str(folder)}
    work = (env["tmp"] / "work").resolve()
    assert Path(child["output_dir"]).resolve().is_relative_to(work)
    assert c.app.state.jobs.wait(child["id"], timeout=300).status == "succeeded"
    record = json.loads((Path(child["output_dir"]) / "run_config.json").read_text())
    assert record["resolved"]["params"]["enrich"] == 1.3
    assert [g["name"] for g in record["resolved"]["groups"]] == ["A", "B"]
    # nothing written into the data or beside the opened run
    assert listing(env["root"]) == data and listing(env["results"]) == beside
    # read back as one sweep from the opened folder
    body = c.post("/api/sweep", json={"path": str(folder)}).json()
    assert [x["value"] for x in body["runs"]] == [1.3, 1.5]


def test_a_manifest_run_whose_data_moved_asks_for_the_folder_once(env):
    # Regression (paper M4): an opened depth/domains run whose data folder moved said
    # "cannot be repeated" with one raw clause per stack and blank, and no way to point at it
    p = env["paths"]
    folder = run_elsewhere(env, {"kind": "domains", "manifest": domains_manifest(p)}, "Gel run")
    record = json.loads((folder / "run_config.json").read_text())
    why = {p["a2"]: "left out by you"}
    (folder / "run_config.json").write_text(json.dumps({**record, "left_out_why": why}))
    moved = env["root"].rename(env["tmp"] / "data moved")
    c = client([env["tmp"]], env["tmp"] / "work")
    said = c.get("/api/run/repeat", params={"path": str(folder)}).json()
    assert said["missing"] == str(env["root"])
    assert said["why"].startswith("the 2 stacks and 1 blank this run read in ")
    # a folder that does not hold them keeps the way to choose another (r13 walk-6 M3)
    empty = env["tmp"] / "empty"
    empty.mkdir()
    wrong = c.get("/api/run/repeat", params={"path": str(folder), "input": str(empty)}).json()
    assert wrong["missing"] == str(env["root"]) and wrong["why"].endswith("choose another folder")
    now = c.get("/api/run/repeat", params={"path": str(folder), "input": str(moved)}).json()
    assert now["why"] is None and now["missing"] is None
    body = {"path": str(folder), "setting": "enrich", "values": [1.3], "input_dir": str(moved)}
    r = c.post("/api/run/sweep", json=body)
    assert r.status_code == 201, r.text
    [child] = r.json()
    assert child["left_out_why"] == why  # what the run left out stays out, with why
    held = json.loads((c.app.state.jobs.dir(child["id"]) / "manifest.json").read_text())
    assert held["groups"][0]["stacks"][0]["path"] == str(moved / "A" / "a1.tif")


def test_the_folder_gone_is_the_highest_missing_one(tmp_path):
    here = tmp_path / "here"
    here.mkdir()
    (here / "kept.tif").write_text("")
    assert gone_folder([str(here / "kept.tif")]) is None  # nothing gone
    assert gone_folder([str(here / "lost.tif")]) is None  # a file gone from a folder still there
    deep = tmp_path / "gone" / "A" / "x.tif"
    assert gone_folder([str(deep), str(tmp_path / "gone" / "B" / "y.tif")]) == tmp_path / "gone"
    assert gone_folder([str(deep)]) == tmp_path / "gone"  # the highest folder gone
    assert gone_folder(["relative/x.tif", str(deep)]) is None  # no folder in common
    # a list of blanks is followed too, and a folder spec's own folder
    held = {
        "input_dir": str(tmp_path / "gone"),
        "groups": [{"name": "A", "background": [str(deep)], "stacks": [str(deep)]}],
    }
    with pytest.raises(MissingInput):
        relocated(held, (tmp_path,))
    (here / "A").mkdir()
    (here / "A" / "x.tif").write_text("")
    out = relocated(held, (tmp_path,), str(here))
    assert out["input_dir"] == str(here) and out["groups"][0]["background"] == [
        str(here / "A" / "x.tif")
    ]
    assert out["groups"][0]["stacks"] == [str(here / "A" / "x.tif")]


def test_blanks_shared_by_several_groups_are_counted_once(tmp_path):
    # Regression (r13 paper N1): 6 blanks shared by 4 conditions were said as "24 blanks"
    gone = tmp_path / "gone"
    blanks = [str(gone / f"blank{i}.tif") for i in range(2)]
    groups = [{"name": n, "background": blanks, "stacks": [str(gone / n / "s.tif")]} for n in "ABC"]
    with pytest.raises(MissingInput) as said:
        relocated({"groups": groups}, (tmp_path,))
    assert str(said.value).startswith("the 3 stacks and 2 blanks this run read in ")
    assert "” are no longer there" in str(said.value)


def test_one_file_gone_is_said_in_the_singular():
    """(cycle server, prose) "the 1 stack this run read in “gone” are no longer there"."""
    with pytest.raises(MissingInput) as said:
        relocated({"groups": [{"name": "A", "stacks": ["/gone/A/s.tif"]}]}, (Path("/"),))
    assert str(said.value) == (
        "the 1 stack this run read in “gone” is no longer there: choose where that folder is now"
    )


@pytest.mark.parametrize("grouped", [False, True])
def test_a_folder_run_opened_from_disk_is_repeated_with_its_own_options(env, grouped):
    p = env["paths"]
    body: dict = {
        "kind": "quant3d",
        "input_dir": str(env["root"]),
        "params": {"threshold_scale": 0.8, "no_overlays": False},  # shown as "Save overlays"
    }
    if grouped:
        body["groups"] = [
            {"name": "A", "stacks": [{"path": p["a1"]}, {"path": p["a2"]}]},
            {"name": "B", "stacks": [{"path": p["b1"]}, {"path": p["b3"]}]},
        ]
    else:
        body["params"]["leave_out"] = [p["blank"]]
    folder = run_elsewhere(env, body, "Net run")
    c = client([env["root"], env["results"]], env["tmp"] / "work")
    said = c.get("/api/run/repeat", params={"path": str(folder)}).json()
    # an experiment whose conditions are not its folder's own is not repeated on other folders
    assert said == (
        {"why": None, "folder": None, "folder_why": NOT_WHOLE, "missing": None}
        if grouped
        else {"why": None, "folder": str(env["root"]), "folder_why": None, "missing": None}
    )
    r = c.post("/api/run/sweep", json={"path": str(folder), "setting": "bogus", "values": [1]})
    assert r.status_code == 422 and "not a setting this analysis can be repeated at" in r.text
    r = c.post(
        "/api/run/sweep",
        json={"path": str(folder), "setting": "threshold_scale", "values": [0.7, 0.8]},
    )
    assert r.status_code == 201, r.text
    [child] = r.json()  # its own value is not run again
    spec = json.loads((c.app.state.jobs.dir(child["id"]) / "spec.json").read_text())
    want = {"threshold_scale": 0.7, "no_overlays": False}
    assert spec["params"] == (want if grouped else {**want, "leave_out": [p["blank"]]})
    assert ("groups" in spec) == grouped
    job = c.app.state.jobs.wait(child["id"], timeout=300)
    assert job.record and Path(job.output_dir).resolve().is_relative_to(
        (env["tmp"] / "work").resolve()
    )
    record = json.loads((Path(job.output_dir) / "run_config.json").read_text())
    assert record["threshold_scale"] == 0.7 and record["no_overlays"] is True


def write_record(folder: Path, **record) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "run_config.json").write_text(json.dumps(record))
    return folder


def test_a_run_that_cannot_be_repeated_says_why(env):
    res = env["results"]
    c = client([env["root"], res], env["tmp"] / "work")
    stack = write_stack(res / "gone.tif", droplets(5))
    resolved = {"groups": [{"name": "A", "stacks": [{"label": "g", "path": stack}]}]}
    cases = {
        res / "empty": "has no readable run record",
        write_record(res / "stats", tool="stats"): "only an analysis of conditions",
        write_record(res / "repeat", tool="domains", sweep={"setting": "enrich"}): IS_REPEAT,
        write_record(res / "marker", tool="domains", status="incomplete"): "did not record",
        write_record(res / "nofolder", tool="quant3d"): "did not record",
        write_record(res / "manifest", tool="domains", resolved=resolved): "gone.tif",
        write_record(
            res / "folder gone", tool="quant3d", input_dir=str(res / "nowhere")
        ): "“nowhere” is not there: choose where the stacks are now",
        write_record(
            res / "grouped",
            tool="quant3d",
            input_dir=str(res),
            conditions="/old/conditions.json",
            resolved=resolved,
        ): "gone.tif, a stack it read, is not there",
        write_record(
            res / "bad value", tool="quant3d", input_dir=str(env["root"]), threshold_scale=-1
        ): "threshold_scale",
        write_record(res / "outside", tool="quant3d", input_dir="/"): "/",
    }
    (res / "empty").mkdir()
    os.remove(stack)
    for folder, why in cases.items():
        said = c.get("/api/run/repeat", params={"path": str(folder)}).json()
        assert said["why"] is not None and why in said["why"], (folder.name, said)
        r = c.post(
            "/api/run/sweep",
            json={"path": str(folder), "setting": "threshold_scale", "values": [0.5]},
        )
        assert r.status_code in (403, 422), (folder.name, r.text)
    # a manifest stack outside the folders the app may read
    outside = {"groups": [{"name": "A", "stacks": [{"label": "x", "path": "/etc/hosts"}]}]}
    folder = write_record(res / "far", tool="domains", resolved=outside)
    assert "outside" in c.get("/api/run/repeat", params={"path": str(folder)}).json()["why"]


@pytest.mark.parametrize("grouped", [False, True])
def test_an_older_run_whose_folder_moved_is_repeated_on_the_folder_chosen_now(env, grouped):
    # Regression (walk S17, walk-2 M3): an older results folder (its record names no analysis
    # and no status; its input folder since moved) offered no Repeat at all
    p = env["paths"]
    gone = env["tmp"] / "moved away"
    record = {
        "input_dir": str(gone),
        "condition_from": "parent",
        "threshold_scale": 0.9,
        "no_skeleton": False,
        "input_path": str(gone),  # keys an older version recorded beside the options
        "ch_override": None,
    }
    if grouped:
        rel = [Path(p[k]).relative_to(env["root"]) for k in ("a1", "b1")]
        record["conditions"] = "/old/conditions.json"
        record["resolved"] = {
            "groups": [
                {"name": n, "stacks": [{"label": n, "path": str(gone / r)}]}
                for n, r in zip("AB", rel)
            ]
        }
    folder = write_record(env["results"] / "Older results", **record)
    (folder / "per_file.csv").write_text("file,condition,volume_fraction\n")
    c = client([env["root"], env["results"], env["tmp"]], env["tmp"] / "work")
    said = c.get("/api/run/repeat", params={"path": str(folder)}).json()
    assert (
        said["why"]
        == f"the input folder “{gone.name}” is not there: choose where the stacks are now"
    )
    assert said["missing"] == str(gone)
    moved = {"path": str(folder), "input": str(env["root"])}
    now = c.get("/api/run/repeat", params=moved).json()
    assert now["why"] is None and now["missing"] is None
    body = {"path": str(folder), "input_dir": str(env["root"]), "setting": "threshold_scale"}
    r = c.post("/api/run/sweep", json={**body, "values": [0.7]})
    assert r.status_code == 201, r.text
    [child] = r.json()
    spec = json.loads((c.app.state.jobs.dir(child["id"]) / "spec.json").read_text())
    assert spec["input_dir"] == str(env["root"]) and spec["params"]["threshold_scale"] == 0.7
    if grouped:  # each stack found at its place in the folder chosen
        stacks = [s["path"] for g in spec["groups"] for s in g["stacks"]]
        assert stacks == [p["a1"], p["b1"]]
    job = c.app.state.jobs.wait(child["id"], timeout=300)
    assert job.record, job.error
    # a folder chosen that does not hold the stacks says which is missing
    empty = env["tmp"] / "empty"
    empty.mkdir()
    there = c.get("/api/run/repeat", params={**moved, "input": str(empty)}).json()["why"]
    assert ("a stack it read, is not there" if grouped else None) == (
        there and there.split(", ", 1)[1]
    )


def test_what_a_run_worked_out_from_its_manifest_is_not_given_back_as_a_field(env):
    """A record's resolved manifest holds what the run derived (a depth run's ``windows``):
    the repeat gives back only the manifest's own fields, so the driver takes it."""
    c = client([env["root"], env["results"]], env["tmp"] / "work")
    resolved = {**domains_manifest(env["paths"]), "windows": [[0, 50]], "output_dir": "/old"}
    folder = write_record(env["results"] / "derived", tool="domains", resolved=resolved)
    assert c.get("/api/run/repeat", params={"path": str(folder)}).json()["why"] is None
    old = write_record(env["results"] / "old", x=1)  # from before records named their analysis
    assert (
        "does not say which analysis"
        in c.get("/api/run/repeat", params={"path": str(old)}).json()["why"]
    )


def test_a_folder_runs_record_gives_back_its_changed_options():
    record = {
        "threshold": "otsu",  # the default: not given again
        "threshold_scale": 0.7,
        "no_overlays": True,  # shown inverted ("Save overlay images")
        "channel": None,
        "workers": 3,
        "conditions": "/x/conditions.json",
        "pruning": True,  # not an option
        "blanks_left_out": ["/d/blank.tif"],
    }
    assert recorded_options("quant3d", record) == {
        "threshold_scale": 0.7,
        "no_overlays": False,
        "leave_out": ["/d/blank.tif"],
    }
    assert recorded_options("quant3d", {"blanks_left_out": []}) == {}


def test_a_job_id_never_names_a_path_outside_the_jobs_folder(env, monkeypatch):
    """(cycle server #3) /sweep/check read ``<jobs>/<job>/spec.json`` before asking whether
    the job is one: an id such as "../../x" read a file outside the jobs folder."""
    c = client([env["root"]], env["tmp"] / "work")
    jobs = c.app.state.jobs
    outside = env["tmp"] / "x"
    outside.mkdir()
    (outside / "spec.json").write_text('{"params": {}}')
    read: list[Path] = []
    real = Path.read_text
    monkeypatch.setattr(Path, "read_text", lambda p, *a, **k: read.append(p) or real(p, *a, **k))
    for job in ("../../x", "..", "a/b", ""):
        with pytest.raises(ValueError, match="no job"):
            jobs.dir(job)
        r = c.post("/api/sweep/check", json={"job": job, "setting": "enrich", "values": [2]})
        assert r.json() == {"problem": None}
    assert not [p for p in read if p.name == "spec.json"]

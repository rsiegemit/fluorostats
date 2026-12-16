"""GUI jobs: a folder analysis run on an experiment's conditions (its groups, written
as quant --conditions), checked before it starts."""

from __future__ import annotations

import json
import os

import pandas as pd
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.jobs import cli_args, count_stacks  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import make_tree  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # subprocesses import this checkout
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"root": root, "paths": paths, "client": client}


def test_a_folder_analysis_runs_on_the_experiments_conditions(env):
    c, p, root = env["client"], env["paths"], env["root"]
    groups = [
        {"name": "Late", "color": "#3584c9", "stacks": [{"label": "b1", "path": p["b1"]}, {"path": p["a1"]}]},
        {"name": "Early", "control": True, "color": "#5e5a54", "stacks": [{"path": p["b2"]}]},
    ]  # fmt: skip
    params = {"no_overlays": True, "no_plots": True, "no_skeleton": True, "workers": "1"}
    body = {"kind": "quant3d", "input_dir": str(root), "groups": groups, "params": params}
    r = c.post("/api/jobs", json={**body, "left_out": [p["blank"]]})
    assert r.status_code == 201, r.text
    assert r.json()["total"] == 3 and r.json()["left_out"] == [p["blank"]]
    job = c.app.state.jobs.wait(r.json()["id"], timeout=300)
    assert job.status == "succeeded", c.get(f"/api/jobs/{job.id}/log").json()["text"]
    per_file = pd.read_csv(os.path.join(job.output_dir, "per_file.csv"))
    # the blank in the folder is never measured: the conditions name only their stacks
    assert list(zip(per_file["condition"], per_file["file"])) == [
        ("Late", "b1.tif"),
        ("Late", "a1.tif"),
        ("Early", "b2.tif"),
    ]
    config = json.loads(open(os.path.join(job.output_dir, "run_config.json")).read())
    assert [g["name"] for g in config["resolved"]["groups"]] == ["Late", "Early"]


@pytest.mark.parametrize(
    "kind, groups, said",
    [
        ("depth", [], "Dye penetration with depth needs an experiment file."),
        ("quant2d", [], "the experiment has no conditions with stacks"),
        ("quant2d", [{"name": "A", "stacks": []}], "every condition needs a name and at least one stack"),
        ("quant2d", [{"stacks": [{"path": "x"}]}], "every condition needs a name"),
        ("quant2d", [{"name": "A", "stacks": ["x"]}], "is not a stack in"),
        ("quant2d", [{"name": "A", "stacks": [{"path": "/elsewhere/x.tif"}]}], "is not a stack in"),
    ],
)  # fmt: skip
def test_an_experiments_conditions_are_checked_before_the_run(env, kind, groups, said):
    body = {"kind": kind, "input_dir": str(env["root"]), "groups": groups}
    r = env["client"].post("/api/jobs", json=body)
    assert r.status_code in (400, 422) and said in r.text
    assert env["client"].get("/api/jobs").json() == []


def test_only_the_quant_analyses_take_an_experiments_conditions(env):
    groups = [{"name": "A", "stacks": [{"path": env["paths"]["a1"]}]}]
    from fastapi import HTTPException

    from fluorostats.gui.routes import JobIn, _folder_groups

    with pytest.raises(HTTPException, match="does not take an experiment's conditions"):
        _folder_groups(JobIn(kind="viability", groups=groups), env["root"])


def test_cli_args_write_the_conditions_beside_the_job(tmp_path):
    groups = [{"name": "A", "stacks": [{"path": "/d/a.tif"}]}]
    spec = {"input_dir": "/d", "groups": groups, "params": {}}
    args = cli_args("quant2d", tmp_path, tmp_path / "out", spec)
    assert args[-2:] == ["--conditions", str(tmp_path / "conditions.json")]
    assert json.loads((tmp_path / "conditions.json").read_text()) == {"groups": groups}
    assert count_stacks("quant2d", spec) == 1
    # an extra field is recorded, not measured: never a stack the progress waits for
    extra = [{"name": "A", "stacks": [{"path": "/d/a.tif"}, {"path": "/d/b.tif", "role": "aux"}]}]
    assert count_stacks("quant2d", {**spec, "groups": extra}) == 1


def test_a_linked_stack_in_the_folder_is_a_stack_of_it(env, tmp_path):
    # a link inside the analysed folder to a file elsewhere FluoroStats may read: the run reads it through the link
    c, p, root = env["client"], env["paths"], env["root"]
    elsewhere = root.parent / "elsewhere"
    elsewhere.mkdir()
    target = elsewhere / "a1 copy.tif"
    target.write_bytes(open(p["a1"], "rb").read())
    folder = root / "linked"
    folder.mkdir()
    (folder / "x.tif").symlink_to(target)
    os.symlink(p["b1"], folder / "y.tif")
    groups = [
        {"name": "A", "stacks": [{"path": str(folder / "x.tif")}, {"path": str(folder / "y.tif")}]}
    ]
    settings = GuiSettings.create([root, elsewhere], tmp_path / "work2")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    from fluorostats.gui.routes import JobIn, _folder_groups

    assert _folder_groups(JobIn(kind="quant2d", groups=groups), folder) == groups
    # a link to a file FluoroStats may not read is refused in words, by name
    hidden = tmp_path / "hidden"
    hidden.mkdir()
    (hidden / "z.tif").write_bytes(b"0")
    (folder / "z.tif").symlink_to(hidden / "z.tif")
    body = {
        "kind": "quant2d",
        "input_dir": str(folder),
        "groups": [{"name": "A", "stacks": [{"path": str(folder / "z.tif")}]}],
    }
    r = client.post("/api/jobs", json=body)
    assert r.status_code == 403 and "z.tif" in r.text and str(hidden) not in r.text
    assert c.get("/api/jobs").json() == []

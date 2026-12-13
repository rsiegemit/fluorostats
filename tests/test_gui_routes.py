"""GUI routes: a depth run whose blank cannot be used is refused before it starts,
each problem pinned to its condition."""

from __future__ import annotations

import numpy as np
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.routes import blank_problems  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import SHAPE, droplets, write_stack  # noqa: E402


def test_a_depth_run_with_an_all_zero_blank_is_refused_naming_the_condition(tmp_path):
    root = tmp_path / "data"
    root.mkdir()
    blank = write_stack(root / "blank.tif", np.full(SHAPE, 100.0))
    zero = write_stack(root / "zero blank.tif", np.zeros(SHAPE))
    stack = write_stack(root / "s1.tif", droplets(1))
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    groups = [
        {"name": "Normal", "background": blank, "stacks": [{"label": "a", "path": stack}]},
        {"name": "All zero", "background": zero, "stacks": [{"label": "b", "path": stack}]},
    ]
    r = client.post("/api/jobs", json={"kind": "depth", "manifest": {"groups": groups}})
    assert r.status_code == 422
    (problem,) = r.json()["detail"]["problems"]
    assert problem.startswith("group 'All zero': blank zero blank.tif: no slice has a mean > 0")
    assert client.get("/api/jobs").json() == []  # nothing was queued


def test_the_pre_check_says_what_the_run_would_refuse_and_passes_a_blank_of_another_size(
    tmp_path,
):
    root = tmp_path / "data"
    root.mkdir()
    zero = write_stack(root / "zero blank.tif", np.zeros(SHAPE))
    small = write_stack(root / "small blank.tif", np.full((SHAPE[0], 8, 8), 100.0))
    stack = write_stack(root / "s1.tif", droplets(1))
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token

    def check(background, path=stack):
        groups = [{"name": "A", "background": background, "stacks": [{"label": "a", "path": path}]}]
        body = {"kind": "depth", "manifest": {"groups": groups}}
        return client.post("/api/manifests/validate", json=body).json()

    zeroed = check(zero)
    assert not zeroed["ok"]
    assert zeroed["problems"][0].startswith("group 'A': blank zero blank.tif: no slice")
    assert check(small) == {"ok": True, "problems": []}  # used, and disclosed by the run
    outside = tmp_path / "elsewhere.tif"
    outside.write_bytes(b"")
    (refused,) = check(small, str(outside))["problems"]
    assert refused.startswith("group 'A': ") and "elsewhere.tif" in refused


def test_only_depth_runs_check_their_blanks_up_front():
    assert blank_problems("domains", {"groups": [{"name": "A", "background": "/nope.tif"}]}) == []


def test_a_manifest_naming_a_stack_by_a_relative_path_is_refused(tmp_path, monkeypatch):
    """(cycle server #7) A relative path was checked against the check's own temporary folder
    and run from the job's: what was confined was not what the run read. A manifest sent to
    the server has no folder of its own, so every stack and blank is named by its whole path."""
    root = tmp_path / "data"
    root.mkdir()
    stack = write_stack(root / "s1.tif", droplets(1))
    blank = write_stack(root / "blank.tif", np.full(SHAPE, 100.0))
    monkeypatch.chdir(root)  # the relative paths are there, read from here
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    group = {"name": "A", "background": "blank.tif", "stacks": [{"label": "a", "path": "s1.tif"}]}
    r = client.post("/api/jobs", json={"kind": "depth", "manifest": {"groups": [group]}})
    assert r.status_code == 422, r.text
    assert r.json()["detail"]["problems"] == [
        f"“{name}” is not a whole path: name each stack and blank by its full path"
        for name in ("s1.tif", "blank.tif")
    ]
    assert client.get("/api/jobs").json() == []  # nothing was queued
    group = {**group, "background": blank, "stacks": [{"label": "a", "path": stack}]}
    r = client.post("/api/jobs", json={"kind": "depth", "manifest": {"groups": [group]}})
    assert r.status_code == 201, r.text
    client.app.state.jobs.cancel(r.json()["id"])

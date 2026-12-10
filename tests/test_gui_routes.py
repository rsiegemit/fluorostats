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


def test_only_depth_runs_check_their_blanks_up_front():
    assert blank_problems("domains", {"groups": [{"name": "A", "background": "/nope.tif"}]}) == []

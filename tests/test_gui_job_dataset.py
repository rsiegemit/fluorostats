"""A run's dataset is the folder its experiment was filled from, never one condition's
folder that happens to hold every stack (r15 Live/Dead R15-11)."""

from __future__ import annotations

import os

import pytest

pytest.importorskip("fastapi")

from gui_data import served  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


def _run(c, manifest, **extra) -> dict:
    body = {"kind": "depth", "manifest": manifest, "params": {"workers": "1"}, **extra}
    r = c.post("/api/jobs", json=body)
    assert r.status_code == 201, r.text
    job = r.json()
    c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})  # let it end
    return job


def test_a_one_condition_run_is_named_after_the_folder_it_was_filled_from(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # the job imports this checkout
    env = served(tmp_path)
    c, root = env["client"], env["root"]
    only = {"auc_windows_um": ["full"], "groups": [{"name": "B", "stacks": [{"label": "b1", "path": env["paths"]["b1"]}]}]}  # fmt: skip
    assert _run(c, only)["source"] == str(root / "B")
    assert _run(c, only, dataset=str(root))["source"] == str(root)
    # a folder that does not hold the stacks names nothing
    assert _run(c, only, dataset=str(root / "A"))["source"] == str(root / "B")

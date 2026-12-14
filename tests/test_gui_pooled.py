"""Conditions that pool same-named folders of different parents (fluorostats.gui.pooled)."""

from __future__ import annotations

import pytest

pytest.importorskip("fastapi")

from gui_data import served  # noqa: E402


def _stacks(root, folders):
    out = {}
    for rel in folders:
        (root / rel).mkdir(parents=True, exist_ok=True)
        (root / rel / "s1.tif").write_bytes(b"x")
        out[rel] = str(root / rel / "s1.tif")
    return out


def test_a_condition_holding_same_named_folders_is_named_with_its_folders_apart(tmp_path):
    env = served(tmp_path)
    p = _stacks(env["root"], ["Ctrl/day 1", "Drug A/day 1", "Ctrl/day 7"])
    conditions = [
        {"name": "day 1", "paths": [p["Ctrl/day 1"], p["Drug A/day 1"]]},
        {"name": "day 7", "paths": [p["Ctrl/day 7"]]},
    ]
    res = env["client"].post("/api/conditions/pooled", json={"conditions": conditions})
    found = res.json()
    assert res.status_code == 200, found
    assert [f["condition"] for f in found] == ["day 1"]
    assert [(g["name"], g["paths"]) for g in found[0]["folders"]] == [
        ("Ctrl/day 1", [p["Ctrl/day 1"]]),
        ("Drug A/day 1", [p["Drug A/day 1"]]),
    ]


def test_folders_of_other_names_in_one_condition_are_no_pool(tmp_path):
    env = served(tmp_path)
    p = _stacks(env["root"], ["Ctrl/day 1", "Drug A/day 7"])
    conditions = [{"name": "mixed", "paths": list(p.values())}]
    assert (
        env["client"].post("/api/conditions/pooled", json={"conditions": conditions}).json() == []
    )


def test_no_stacks_are_no_pool(tmp_path):
    env = served(tmp_path)
    conditions = [{"name": "empty", "paths": []}]
    assert (
        env["client"].post("/api/conditions/pooled", json={"conditions": conditions}).json() == []
    )

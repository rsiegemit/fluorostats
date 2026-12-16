"""A Live/Dead time-lapse measured per time point: a manifest's stack names its
``time_point``, as a depth manifest's does, so time can be the condition or each time
point a sample; the GUI and the command line run the same file to the same tables."""

from __future__ import annotations

import json
import os

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats.cli import cli

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")
SIZE = 32
# the side of the live square at each time point
LIVE_SIDES = (6, 10, 14)


def _frame(t: int, shift: int) -> np.ndarray:
    """One time point (Z, C, Y, X): a bright live square of side LIVE_SIDES[t] and a
    fixed dead square on a flat background."""
    vol = np.full((3, 2, SIZE, SIZE), 20, np.uint16)
    side = LIVE_SIDES[t]
    vol[:, 0, 2 + shift : 2 + shift + side, 2 : 2 + side] = 2000
    vol[:, 1, 24:28, 24:28] = 2000
    return vol


def _lapse(path, shift: int) -> None:
    data = np.stack([_frame(t, shift) for t in range(len(LIVE_SIDES))])
    tifffile.imwrite(path, data, imagej=True, metadata={"axes": "TZCYX"})


def _manifest(root, by_time: bool) -> dict:
    files = {c: [root / f"{c}{i}.tif" for i in range(2)] for c in ("ctrl", "heat")}
    for c, paths in files.items():
        for i, p in enumerate(paths):
            _lapse(p, i + (c == "heat"))
    ts = range(len(LIVE_SIDES))
    if by_time:  # time as the condition: each file once in every time point's condition
        groups = [
            {
                "name": f"{c} t{t + 1}",
                "stacks": [
                    {"label": f"{c} {i + 1}", "path": str(p), "time_point": t}
                    for i, p in enumerate(paths)
                ],
            }
            for c, paths in files.items()
            for t in ts
        ]
    else:  # each time point a sample of its file's condition
        groups = [
            {
                "name": c,
                "stacks": [
                    {"label": f"{c} {i + 1} t{t + 1}", "path": str(p), "time_point": t}
                    for i, p in enumerate(paths)
                    for t in ts
                ],
            }
            for c, paths in files.items()
        ]
    seg = {"method": "otsu", "min_size": 4}
    return {"live_channel": 0, "dead_channel": 1, "seg": seg, "groups": groups}


@pytest.mark.parametrize("by_time", [True, False])
def test_a_live_dead_time_lapse_runs_per_time_point_on_the_command_line(tmp_path, by_time):
    manifest = tmp_path / "m.json"
    manifest.write_text(json.dumps(_manifest(tmp_path, by_time)))
    out = tmp_path / "out"
    r = CliRunner().invoke(
        cli, ["viability", str(manifest), "--output", str(out), "--workers", "1"]
    )
    assert r.exit_code == 0, r.output
    table = pd.read_csv(out / "viability_per_stack.csv")
    assert len(table) == 12
    # recomputed apart: each time point written as a file of its own, run with no time_point
    alone = _manifest(tmp_path, by_time)
    for g in alone["groups"]:
        for st in g["stacks"]:
            name = f"{st['label']} {g['name']}.tif".replace(" ", "_")
            frames = tifffile.imread(st["path"])
            tifffile.imwrite(
                tmp_path / name, frames[st.pop("time_point")], imagej=True,
                metadata={"axes": "ZCYX"},
            )  # fmt: skip
            st["path"] = str(tmp_path / name)
    manifest.write_text(json.dumps(alone))
    ref_out = tmp_path / "ref"
    r = CliRunner().invoke(
        cli, ["viability", str(manifest), "--output", str(ref_out), "--workers", "1"]
    )
    assert r.exit_code == 0, r.output
    ref = pd.read_csv(ref_out / "viability_per_stack.csv")
    measured = ["live_cov_frac", "dead_cov_frac", "viability_area", "n_live", "n_dead"]
    pd.testing.assert_frame_equal(
        table[["group", "stack", *measured]], ref[["group", "stack", *measured]]
    )
    # and the live square grows with time, so each row measured its own time point
    per_t = table.groupby(table["group"].str[-1] if by_time else table["stack"].str[-1])
    assert per_t["live_cov_frac"].mean().is_monotonic_increasing
    codes = {n["code"] for n in json.loads((out / "run_config.json").read_text())["notes"]}
    assert ("time_points_as_conditions" if by_time else "time_points_as_samples") in codes


def test_a_gui_live_dead_time_lapse_run_matches_the_command_line(tmp_path, monkeypatch):
    pytest.importorskip("fastapi")
    from gui_data import served

    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # the job imports this checkout
    env = served(tmp_path)
    c, root = env["client"], env["root"]
    (root / "lapse").mkdir()
    manifest = _manifest(root / "lapse", by_time=True)
    r = c.post(
        "/api/jobs", json={"kind": "viability", "manifest": manifest, "params": {"workers": "1"}}
    )
    assert r.status_code == 201, r.text
    job = r.json()
    c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})
    done = c.get(f"/api/jobs/{job['id']}").json()
    assert done["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    work = tmp_path / "work"
    gui_out = next(p.parent for p in work.rglob("run_config.json"))
    kept = next(work.rglob("manifest.json"))
    cli_out = tmp_path / "cli"
    args = ["viability", str(kept), "--output", str(cli_out), "--workers", "1"]
    ran = CliRunner().invoke(cli, args)
    assert ran.exit_code == 0, ran.output
    for name in ("viability_per_stack.csv", "viability_group_summary.csv", "contrasts.csv"):
        assert (gui_out / name).read_bytes() == (cli_out / name).read_bytes(), name

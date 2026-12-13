"""How a GUI run read its files (a time-lapse's maximum over time, a pixel size given)
goes into the experiment file it keeps and its record, so the command line runs that
file again to the same numbers with no extra option (r14 ood N2)."""

from __future__ import annotations

import json
import os

import numpy as np
import pytest
import tifffile
from click.testing import CliRunner

pytest.importorskip("fastapi")

from fluorostats.cli import cli  # noqa: E402
from gui_data import served  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


def _lapse(path, scale: float) -> None:
    # the brightest time point is the last: the maximum over time differs from the first
    z = np.exp(-np.arange(8) / 3.0)[:, None, None] * np.ones((8, 16, 16))
    lapse = np.stack([z * 1000 * scale * (t + 1) + 50 * t for t in range(3)]).astype(np.uint16)
    tifffile.imwrite(path, lapse, imagej=True, metadata={"axes": "TZYX"})


def test_a_time_lapse_run_keeps_its_reading_and_runs_again_from_its_file(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # the job imports this checkout
    env = served(tmp_path)
    c, root = env["client"], env["root"]
    groups = []
    for name, scale in (("Lapse A", 1.0), ("Lapse B", 2.0)):
        (root / name).mkdir()
        for i in range(2):
            _lapse(root / name / f"s{i}.tif", scale + i / 10)
        groups.append(
            {
                "name": name,
                "stacks": [
                    {"label": f"s{i}", "path": str(root / name / f"s{i}.tif")} for i in range(2)
                ],
            }
        )
    manifest = {"auc_windows_um": [[0, 4]], "groups": groups}
    params = {"workers": "1", "time_points": "max", "pixel_size_um": "0.5"}
    r = c.post("/api/jobs", json={"kind": "depth", "manifest": manifest, "params": params})
    assert r.status_code == 201, r.text
    job = r.json()
    c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})
    done = c.get(f"/api/jobs/{job['id']}").json()
    assert done["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    out = tmp_path / "work"
    gui_out = next(p.parent for p in out.rglob("run_config.json"))
    record = json.loads((gui_out / "run_config.json").read_text())
    assert record["time_points"] == "max" and record["pixel_size_um"] == 0.5
    kept = next(out.rglob("manifest.json"))
    saved = json.loads(kept.read_text())
    assert (saved["time_points"], saved["pixel_size_um"]) == ("max", 0.5)
    # the command line, given only the experiment file, measures as the GUI did
    cli_out = tmp_path / "cli"
    ran = CliRunner().invoke(cli, ["depth", str(kept), "--output", str(cli_out), "--workers", "1"])
    assert ran.exit_code == 0, ran.output
    for name in ("auc_per_stack.csv", "depth_profiles_long.csv"):
        gui_csv = (gui_out / name).read_bytes()
        assert gui_csv == (cli_out / name).read_bytes(), name
    # an option given on the command line stands over the file's
    first = tmp_path / "first"
    args = ["depth", str(kept), "--output", str(first), "--workers", "1", "--time-points", "first"]
    assert CliRunner().invoke(cli, [*args, "--pixel-size-um", "0.25"]).exit_code == 0
    assert (first / "auc_per_stack.csv").read_bytes() != (
        cli_out / "auc_per_stack.csv"
    ).read_bytes()
    record = json.loads((first / "run_config.json").read_text())
    assert "time_points" not in record and record["pixel_size_um"] == 0.25
    # and its experiment as recorded is the one that ran, so it runs again to these numbers
    # (r15 correctness N5)
    assert "time_points" not in record["resolved"] and record["resolved"]["pixel_size_um"] == 0.25


def test_a_manifest_refuses_a_reading_it_cannot_take(tmp_path):
    from fluorostats.manifest import reading_of, reading_problems

    bad = {"time_points": "each", "pixel_size_um": -1, "z_step_um": "2", "planes": "rows"}
    assert reading_problems(bad) == [
        "time_points must be one of ('first', 'max'), got 'each'",
        "planes must be one of ('z', 'channels'), got 'rows'",
        "pixel_size_um must be a positive number (µm), got -1",
        "z_step_um must be a positive number (µm), got '2'",
    ]
    assert reading_of(bad) == {} and reading_of([]) == {}
    assert reading_of({"time_points": "max", "z_step_um": 2}) == {
        "time_points": "max",
        "z_step_um": 2,
    }
    # a file that is no JSON leaves the options as given; its driver names the problem
    broken = tmp_path / "m.json"
    broken.write_text("{", encoding="utf-8")
    ran = CliRunner().invoke(cli, ["depth", str(broken), "--output", str(tmp_path / "o")])
    assert ran.exit_code == 1 and "Error" in ran.output


# r15 walk-6 R15-1: a run of every time point (each stack naming its time_point) kept
# `time_points: "first"` from the form's default, so its record said "First time point"
def test_a_run_of_each_time_point_says_so_in_its_file_and_record(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # the job imports this checkout
    env = served(tmp_path)
    c, root = env["client"], env["root"]
    groups = []
    for name, scale in (("Lapse A", 1.0), ("Lapse B", 2.0)):
        (root / name).mkdir()
        _lapse(root / name / "s.tif", scale)
        stacks = [
            {"label": f"s t{t}", "path": str(root / name / "s.tif"), "time_point": t}
            for t in range(3)
        ]
        groups.append({"name": name, "stacks": stacks})
    manifest = {"auc_windows_um": [[0, 4]], "groups": groups}
    params = {"workers": "1", "time_points": "first"}
    r = c.post("/api/jobs", json={"kind": "depth", "manifest": manifest, "params": params})
    assert r.status_code == 201, r.text
    job = r.json()
    c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})
    done = c.get(f"/api/jobs/{job['id']}").json()
    assert done["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    out = tmp_path / "work"
    kept = json.loads(next(out.rglob("manifest.json")).read_text())
    assert "time_points" not in kept  # each stack names the time point it measures
    record = json.loads(next(out.rglob("run_config.json")).read_text())
    assert record["time_points"] == "each"
    # the command line, given that file, records it so too
    cli_out = tmp_path / "cli"
    ran = CliRunner().invoke(
        cli, ["depth", str(next(out.rglob("manifest.json"))), "--output", str(cli_out)]
    )
    assert ran.exit_code == 0, ran.output
    assert json.loads((cli_out / "run_config.json").read_text())["time_points"] == "each"


def test_only_a_stack_naming_its_time_point_makes_a_run_of_each_time_point():
    from fluorostats.manifest import names_time_points

    for m in (None, [], {"groups": None}, {"groups": ["x", {"stacks": None}]}):
        assert not names_time_points(m)
    assert not names_time_points({"groups": [{"stacks": [{"path": "a"}]}]})
    assert names_time_points({"groups": [{"stacks": [{"path": "a", "time_point": 0}]}]})

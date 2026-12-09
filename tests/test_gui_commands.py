"""GUI table and stack commands (stats, power, figure, project, render): their
settings read from the click commands, and jobs that run them."""

from __future__ import annotations

import os

import click
import pandas as pd
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats import cli_figures, cli_project, table_stats  # noqa: E402
from fluorostats.cli import cli  # noqa: E402
from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.commands import (  # noqa: E402
    ANALYSIS_LABELS,
    FIGURE_KINDS,
    PANEL_LABELS,
    commands,
    variant_problem,
)
from fluorostats.gui.forms import Text, click_param, option_default  # noqa: E402
from fluorostats.gui.jobs import cli_args, option_args  # noqa: E402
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
    table = root / "samples.csv"
    pd.DataFrame(
        {
            "group": ["A"] * 4 + ["B"] * 4,
            "day": [1, 1, 2, 2] * 2,
            "area": [1.0, 1.2, 1.1, 1.3, 2.0, 2.2, 2.1, 2.4],
            "count": [3, 4, 3, 5, 6, 7, 8, 6],
        }
    ).to_csv(table, index=False)
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"root": root, "paths": paths, "client": client, "table": table}


def _run(c, body: dict) -> dict:
    r = c.post("/api/jobs", json=body)
    assert r.status_code == 201, r.text
    job = r.json()
    c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})
    return c.get(f"/api/jobs/{job['id']}").json()


def test_every_choice_and_kind_has_words():
    assert set(ANALYSIS_LABELS) == set(table_stats.ANALYSES)
    assert set(FIGURE_KINDS) == set(cli_figures.KINDS)
    assert set(PANEL_LABELS) == set(cli_project.PANELS)


def test_command_settings_come_from_the_click_options():
    by_id = {c.id: c for c in commands()}
    assert list(by_id) == ["stats", "power", "figure", "project", "render"]
    stats = {p.name: p for p in by_id["stats"].params}
    assert stats["analyses"].kind == "choices" and stats["analyses"].default == ["pairs"]
    assert stats["metrics"].kind == "metrics" and stats["metrics"].default == []
    assert stats["strata"].needs == "analyses=stratified" and stats["factor"].kind == "column"
    assert stats["where"].kind == "filters" and stats["where"].default == []
    assert "overwrite" not in stats
    assert by_id["stats"].column_defaults == {"group": list(table_stats.GROUP_COLUMNS)}
    power = {p.name: p for p in by_id["power"].params}
    assert power["reference"].kind == "group" and power["ns"].default == "4,6,8,10,12,15,20"
    assert power["where"].kind == "filters"
    render = {p.name: p for p in by_id["render"].params}
    assert render["downsample"].kind == "numbers" and render["downsample"].count == 3
    assert render["shade"].default is True and render["mesh"].choices == ["obj", "stl"]
    assert render["threshold"].default == "otsu"  # quant3d's segmentation defaults
    # past ±90 the render turns over, as a camera taken from the 3D view does
    assert (render["elev"].min, render["elev"].max) == (-180, 180)
    project = {p.name: p for p in by_id["project"].params}
    assert project["clip"].count == 2 and project["clip"].default is None
    assert project["threshold"].needs == "overlay=true" and project["threshold"].advanced
    strip = {v.id: v for v in by_id["figure"].variants}["strip"]
    assert strip.defaults == {"group": "condition"} and "metric" in strip.takes
    assert "style" in strip.takes and by_id["figure"].input == "table"


def test_option_defaults_and_plain_text_options():
    group = cli.commands["stats"].params[2]
    assert option_default(group) is None
    clip = next(p for p in cli.commands["project"].params if p.name == "clip")
    assert option_default(clip) is None
    option = click.Option(["--pair"], nargs=2, type=float, default=(1.0, 2.0))
    assert option_default(option) == [1.0, 2.0]
    plain = click_param(click.Option(["--name"], default="x"), Text("Name", "A name."))
    assert plain.kind == "text" and plain.default == "x"


def test_option_args_repeat_and_spread_list_values():
    args = option_args("stats", {"metrics": ["area", "count"], "analyses": ["pairs", "welch"]})
    assert args == ["--metric", "area", "--metric", "count", "--analysis", "pairs", "--analysis", "welch"]  # fmt: skip
    assert option_args("project", {"clip": [1, 99], "gamma": None}) == ["--clip", "1", "99"]
    assert option_args("render", {"shade": False, "mesh": "stl"}) == ["--flat", "--mesh", "stl"]
    assert option_args("stats", {"metrics": []}) == []
    where = option_args("power", {"where": ["role=primary", "day=1"]})
    assert where == ["--where", "role=primary", "--where", "day=1"]
    with pytest.raises(ValueError, match="2 values"):
        option_args("project", {"clip": [1]})
    with pytest.raises(ValueError, match="a list of values"):
        option_args("stats", {"metrics": "area"})
    with pytest.raises(ValueError, match="a single value"):
        option_args("stats", {"seed": [1]})


def test_cli_args_of_a_figure_job(tmp_path):
    spec = {"input": "/t.csv", "variant": "box", "params": {"metric": ["area"]}}
    args = cli_args("figure", tmp_path, tmp_path / "out", spec)
    assert args == ["figure", "box", "/t.csv", "--output", str(tmp_path / "out"), "--metric", "area"]  # fmt: skip
    assert variant_problem("figure", "box") is None and variant_problem("stats", None) is None
    assert "needs a kind" in variant_problem("figure", None)
    assert "takes no kind" in variant_problem("stats", "box")


def test_commands_and_palette_endpoints(env):
    c = env["client"]
    assert [x["id"] for x in c.get("/api/commands").json()][:2] == ["stats", "power"]
    palette = c.get("/api/palette").json()
    assert {"name": "sky", "hex": "#56B4E9"} in palette
    assert all(s["name"] != "lgrey" for s in palette)


def test_stats_and_power_jobs_write_their_tables(env):
    c, root, table = env["client"], env["root"], env["table"]
    params = {"metrics": ["area"], "analyses": ["pairs", "welch"]}
    job = _run(c, {"kind": "stats", "input_file": str(table), "params": params,
                   "output_dir": str(root / "stats")})  # fmt: skip
    assert job["status"] == "succeeded" and job["done"] == 2  # one line per comparison
    pairwise = pd.read_csv(root / "stats" / "pairwise.csv")
    assert list(pairwise["metric"]) == ["area"] and (root / "stats" / "welch.csv").exists()
    run = c.get("/api/run", params={"path": str(root / "stats")}).json()
    assert run["tool"] == "stats"
    power = {"ns": "4,6", "n_boot": 50, "fdr": True}
    job = _run(c, {"kind": "power", "input_file": str(table), "params": power})
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    summary = pd.read_csv(os.path.join(job["output_dir"], "power_summary.csv"))
    assert set(summary["metric"]) == {"area", "count", "day"}


def test_figure_project_and_render_jobs(env):
    c, table, paths = env["client"], env["table"], env["paths"]
    figure = {"kind": "figure", "variant": "box", "input_file": str(table),
              "params": {"group": "group", "metric": ["area"]}}  # fmt: skip
    job = _run(c, figure)
    assert job["status"] == "succeeded"
    run = c.get("/api/run", params={"path": job["output_dir"]}).json()
    kinds = {f["name"]: f["kind"] for f in run["files"]}
    assert kinds["box_area.svg"] == "vector" and kinds["box_area.png"] == "image"
    job = _run(c, {"kind": "project", "input_file": paths["b2"], "params": {"panels": ["mip"]}})
    assert job["status"] == "succeeded"
    assert os.path.exists(os.path.join(job["output_dir"], "mip.png"))
    render = {"mesh": "stl", "threshold_scale": 0.5, "downsample": [1, 2, 2]}
    job = _run(c, {"kind": "render", "input_file": paths["b1"], "params": render})
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    run = c.get("/api/run", params={"path": job["output_dir"]}).json()
    assert {"isosurface.stl": "mesh"}.items() <= {
        f["name"]: f["kind"] for f in run["files"]
    }.items()


def test_command_jobs_refuse_bad_input(env, tmp_path):
    c, table = env["client"], str(env["table"])
    assert c.post("/api/jobs", json={"kind": "stats"}).status_code == 400
    r = c.post("/api/jobs", json={"kind": "stats", "input_file": str(env["root"] / "no.csv")})
    assert r.status_code == 404
    outside = tmp_path / "outside.csv"
    outside.write_text("a\n1\n")
    assert (
        c.post("/api/jobs", json={"kind": "stats", "input_file": str(outside)}).status_code == 403
    )
    r = c.post("/api/jobs", json={"kind": "figure", "input_file": table})
    assert r.status_code == 422 and "needs a kind" in r.json()["detail"]
    r = c.post("/api/jobs", json={"kind": "stats", "input_file": table, "params": {"nope": 1}})
    assert r.status_code == 422 and "nope" in r.json()["detail"]

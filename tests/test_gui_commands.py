"""GUI table and stack commands (stats, power, figure, project, render): their
settings read from the click commands, and jobs that run them."""

from __future__ import annotations

import json
import os
from pathlib import Path

import click
import numpy as np
import pandas as pd
import pytest
import tifffile

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats import cli_figures, cli_methods, cli_project, cli_stats, table_stats  # noqa: E402
from fluorostats import depth_batch, domains_batch, report, viability_batch  # noqa: E402
from fluorostats.cli import cli  # noqa: E402
from fluorostats.cli_quant import QUANT_OUTPUTS  # noqa: E402
from click.testing import CliRunner  # noqa: E402

_cli = cli
from fluorostats.gui.catalog import catalog  # noqa: E402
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


def test_the_catalog_names_each_commands_output_files_from_the_command_itself():
    """The GUI reads which files a command writes, and their titles, from the catalog."""
    by_id = {c.id: c for c in commands()}
    stats = by_id["stats"].outputs
    # each table once, under the first analysis that writes it (pairs writes omnibus.csv too)
    assert [o.file for o in stats] == list(cli_stats.STATS_OUTPUTS[:-1])
    assert {o.analysis for o in stats} == set(table_stats.ANALYSES) - {"omnibus"}
    titles = {o.file: o.title for o in stats}
    assert titles[report.OMNIBUS_FILE] == "Across all conditions"
    assert titles["pairwise.csv"] == "Every pair of conditions"
    # the pairs option says it also runs Kruskal-Wallis with 3+ groups, so an unticked
    # "only whether any differs" never reads as the test being off
    assert "Kruskal–Wallis" in ANALYSIS_LABELS["pairs"]
    assert titles["bootstrap_mean.csv"] == "Group means, with 95% bootstrap intervals"
    assert [o.file for o in by_id["power"].outputs] == [
        f for f in cli_stats.POWER_OUTPUTS if f.endswith(".csv")
    ]
    assert by_id["figure"].outputs == []
    agreement = [*cli_methods.AGREEMENT_TABLES, *cli_methods.AGREEMENT_EXTRA_TABLES]
    assert [o.file for o in by_id["agreement"].outputs] == agreement
    validate = [*cli_methods.VALIDATE_TABLES, *cli_methods.BATCH_TABLES]
    assert [o.file for o in by_id["validate"].outputs] == validate
    # a join's one table is named, so its Summary and Tables tab find joined.csv in the catalog
    assert [(o.file, o.title, o.analysis) for o in by_id["join"].outputs] == [
        (cli_methods.JOINED_TABLE, "The two tables, joined", None)
    ]


def test_the_interfaces_command_outputs_fixture_is_what_the_server_serves():
    """gui/src/test/commandOutputs.json: each command's output files as `GET /api/commands`
    serves them, which the interface's tests build the catalog they mock from."""
    fixture = Path(__file__).parents[1] / "gui" / "src" / "test" / "commandOutputs.json"
    served = {c.id: [o.model_dump() for o in c.outputs] for c in commands()}
    assert json.loads(fixture.read_text(encoding="utf-8")) == served


def test_the_catalog_names_each_analysis_output_files_from_its_driver():
    """Every analysis serves its tables by role, from the constants its driver writes them by."""
    by_id = {a.id: a for a in catalog()}
    assert by_id["domains"].outputs == domains_batch.OUTPUT_FILES
    assert by_id["depth"].outputs == depth_batch.OUTPUT_FILES
    assert by_id["viability"].outputs == viability_batch.OUTPUT_FILES
    assert by_id["quant3d"].outputs == by_id["quant2d"].outputs == QUANT_OUTPUTS
    for a in by_id.values():
        assert {"per_sample", "comparisons"} <= set(a.outputs), a.id


def test_command_settings_come_from_the_click_options():
    by_id = {c.id: c for c in commands()}
    assert list(by_id) == ["stats", "power", "figure", "agreement", "join", "validate", "project", "render"]  # fmt: skip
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
    assert strip.defaults == {"group": "condition", "center": "median"} and "metric" in strip.takes
    assert "where" in strip.takes and "percent" in strip.takes
    assert "style" in strip.takes and by_id["figure"].input == "table"


def test_figure_kinds_name_the_columns_they_cannot_draw_without():
    figure = next(c for c in commands() if c.id == "figure")
    kinds = {v.id: v for v in figure.variants}
    assert kinds["lollipop"].required == ["label", "value"]  # its interval is optional
    assert kinds["forest"].required == ["label", "value", "low", "high"]
    assert kinds["heatmap"].required == ["rows", "value"]
    # a figure of groups cannot be drawn without a measure (the command says "--metric is required")
    assert all("metric" in kinds[k].required for k in ("strip", "box", "modality"))
    assert all(set(v.required) <= set(v.takes) for v in figure.variants)
    # an empty Labels falls back on the kind's own column, then on metric (pairwise.csv)
    assert figure.column_defaults["label"] == ["metric"]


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


def test_an_edited_vocabulary_file_reaches_the_interface_without_a_rebuild(
    env, tmp_path, monkeypatch
):
    # the interface reads the package's vocabulary files (dyes, blank words, units, measures, the
    # condition palette) at start-up
    import shutil

    from fluorostats.gui import routes

    for name in (
        "dyes.json",
        "blank_words.json",
        "units.json",
        "measures.json",
        "condition_colors.json",
    ):
        shutil.copy(routes.PACKAGE_DIR / name, tmp_path / name)
    c = env["client"]
    served = c.get("/api/vocabulary").json()
    assert set(served) == {"dyes", "blank_words", "units", "measures", "condition_colors"}
    assert (
        served["dyes"]["live"]["dyes"][0] == "calcein"
        and "blanks?" in served["blank_words"]["blank"]
    )
    words = json.loads((tmp_path / "blank_words.json").read_text(encoding="utf-8"))
    (tmp_path / "blank_words.json").write_text(
        json.dumps({**words, "blank": [*words["blank"], "leerprobe"]}), encoding="utf-8"
    )
    measures = json.loads((tmp_path / "measures.json").read_text(encoding="utf-8"))
    mine = {"label": "Sample score", "format": "number", "help": "A lab's own measure."}
    (tmp_path / "measures.json").write_text(
        json.dumps({**measures, "measures": {**measures["measures"], "my_score": mine}}),
        encoding="utf-8",
    )
    palette = json.loads((tmp_path / "condition_colors.json").read_text(encoding="utf-8"))
    (tmp_path / "condition_colors.json").write_text(
        json.dumps({**palette, "series": ["#123456", *palette["series"][1:]]}), encoding="utf-8"
    )
    monkeypatch.setattr(routes, "PACKAGE_DIR", tmp_path)
    now = c.get("/api/vocabulary").json()
    assert "leerprobe" in now["blank_words"]["blank"]
    assert now["measures"]["measures"]["my_score"] == mine
    assert now["condition_colors"]["series"][0] == "#123456"


def test_stats_and_power_jobs_write_their_tables(env):
    c, root, table = env["client"], env["root"], env["table"]
    params = {"metrics": ["area"], "analyses": ["pairs", "welch"]}
    job = _run(c, {"kind": "stats", "input_file": str(table), "params": params,
                   "output_dir": str(root / "stats"), "confirm_output": str(root / "stats")})  # fmt: skip
    assert job["status"] == "succeeded" and job["done"] == 2  # one line per comparison
    pairwise = pd.read_csv(root / "stats" / "pairwise.csv")
    assert list(pairwise["metric"]) == ["area"] and (root / "stats" / "welch.csv").exists()
    run = c.get("/api/run", params={"path": str(root / "stats")}).json()
    assert run["tool"] == "stats"
    # a measure's validity filter goes to that measure alone
    own = {"metrics": ["area"], "measure_where": ["area:day!=-1"]}
    job = _run(c, {"kind": "stats", "input_file": str(table), "params": own})
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    record = json.loads((Path(job["output_dir"]) / "run_config.json").read_text())
    assert record["measure_where"] == ["area:day!=-1"]
    power = {"ns": "4,6", "n_boot": 50, "fdr": True}
    job = _run(c, {"kind": "power", "input_file": str(table), "params": power})
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    summary = pd.read_csv(os.path.join(job["output_dir"], "power_summary.csv"))
    assert set(summary["metric"]) == {"area", "count", "day"}


def test_a_reusable_job_is_run_once_per_input_and_settings(env, tmp_path):
    """Plan sample size asks for the same simulation each time it opens: a job sent
    with ``reuse`` gives back the earlier one with the same input and settings (running
    or finished), never a duplicate; other settings, or a failed earlier one, run anew."""
    c, table = env["client"], env["table"]
    body = {"kind": "power", "input_file": str(table), "reuse": True,
            "params": {"ns": "4,6", "n_boot": 20, "metrics": ["area"]}}  # fmt: skip
    first = _run(c, body)
    assert first["status"] == "succeeded"
    again = c.post("/api/jobs", json=body).json()
    assert again["id"] == first["id"]
    # the same settings in another order are the same job
    swapped = {**body, "params": dict(reversed(list(body["params"].items())))}
    assert c.post("/api/jobs", json=swapped).json()["id"] == first["id"]
    other = c.post("/api/jobs", json={**body, "params": {**body["params"], "ns": "4,8"}}).json()
    assert other["id"] != first["id"]
    fresh = c.post("/api/jobs", json={**body, "reuse": False}).json()
    assert fresh["id"] not in (first["id"], other["id"])
    n = len(c.get("/api/jobs").json())
    # a reused job survives a restart of the server (its key is saved with it)
    settings = GuiSettings.create([env["root"]], tmp_path / "work")
    later = TestClient(create_app(settings), base_url="http://localhost")
    later.headers[TOKEN_HEADER] = settings.token
    assert later.post("/api/jobs", json=body).json()["id"] == first["id"]
    assert len(later.get("/api/jobs").json()) == n
    for job in later.get("/api/jobs").json():  # let the queue finish before tmp_path goes
        later.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})
    # a failed one is not reused
    broken = {**body, "params": {**body["params"], "metrics": ["no_such_column"]}}
    failed = _run(c, broken)
    assert failed["status"] == "failed"
    assert c.post("/api/jobs", json=broken).json()["id"] != failed["id"]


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


def test_agreement_validate_and_trend_settings():
    by_id = {c.id: c for c in commands()}
    agreement = {p.name: p for p in by_id["agreement"].params}
    assert [agreement[n].kind for n in ("method_a", "method_b", "by")] == [
        "metric",
        "metric",
        "column",
    ]
    # Run waits for both methods (M5): the command cannot run without them
    assert agreement["method_b"].required and not agreement["by"].required
    assert agreement["where"].kind == "filters" and by_id["agreement"].input == "table"
    validate = {p.name: p for p in by_id["validate"].params}
    assert validate["truth"].kind == "file" and by_id["validate"].input == "labels"
    assert (validate["iou"].default, validate["iou"].lowest, validate["iou"].highest) == (0.5, 0, 1)
    stats = {p.name: p for p in by_id["stats"].params}
    assert stats["order"].kind == "order" and stats["order"].needs == "analyses=trend"
    assert "trend" in stats["analyses"].choices


def test_cli_args_put_the_second_input_after_the_first(tmp_path):
    spec = {"input": "/p.tif", "params": {"truth": "/t.tif", "iou": 0.7}}
    args = cli_args("validate", tmp_path, tmp_path / "o", spec)
    assert args == ["validate", "/p.tif", "/t.tif", "--output", str(tmp_path / "o"), "--iou", "0.7"]  # fmt: skip
    spec = {"manifest": {"groups": []}, "params": {"workers": "2"}}
    assert cli_args("depth", tmp_path, tmp_path / "o", spec)[-2:] == ["--workers", "2"]
    # the manifest names the folder the run writes, so its record does too (L5)
    kept = json.loads((tmp_path / "manifest.json").read_text())
    assert kept == {"groups": [], "output_dir": str(tmp_path / "o")}


def test_join_job_adds_a_second_tables_columns_for_agreement(env, tmp_path):
    """Manual counts are added to a per-sample table in the GUI, then agreement runs on it."""
    c, root, table = env["client"], env["root"], env["table"]
    join = {p.name: p for p in next(x for x in commands() if x.id == "join").params}
    assert join["other"].kind == "table" and join["keys"].kind == "columns"
    manual = root / "manual.csv"
    pd.DataFrame({"group": ["A", "B"], "day": [1, 2], "hand": [3.0, 6.5]}).to_csv(
        manual, index=False
    )
    body = {
        "kind": "join",
        "input_file": str(table),
        "params": {"other": str(manual), "keys": ["group", "day"]},
    }
    job = _run(c, body)
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    joined = pd.read_csv(os.path.join(job["output_dir"], "joined.csv"))
    assert list(joined["hand"]) == [3.0, 3.0, 6.5, 6.5]  # A day 1 (two rows), B day 2 (two rows)
    run = c.get("/api/run", params={"path": job["output_dir"]}).json()
    assert run["tool"] == "join"
    # every table the catalog says a join writes is in the run, and the record says what the Summary reads
    named = {o.file for o in next(x for x in commands() if x.id == "join").outputs}
    assert named and named <= {f["name"] for f in run["files"]}
    # 4 of the table's 8 rows match a row of the manual counts
    assert (run["config"]["rows_matched"], run["config"]["rows_unmatched"]) == (4, 4)
    outside = tmp_path / "elsewhere.csv"
    manual.rename(outside)
    r = c.post("/api/jobs", json={**body, "params": {"other": str(outside), "keys": ["group"]}})
    assert r.status_code == 403  # the second table is confined to the roots like the first


def test_agreement_validate_and_trend_jobs(env):
    c, root, table = env["client"], env["root"], env["table"]
    params = {"method_a": "area", "method_b": "count", "by": "group", "where": ["day=1"]}
    job = _run(c, {"kind": "agreement", "input_file": str(table), "params": params})
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    summary = pd.read_csv(os.path.join(job["output_dir"], "agreement.csv"))
    assert list(summary["subset"]) == ["all rows", "A", "B"] and list(summary["n"]) == [4, 2, 2]
    run = c.get("/api/run", params={"path": job["output_dir"]}).json()
    assert run["tool"] == "agreement"
    # two groups are their comparison, never a trend (`stats_trend.MIN_GROUPS`): refused in words
    trend = {"analyses": ["trend"], "order": "B, A", "metrics": ["area"]}
    job = _run(c, {"kind": "stats", "input_file": str(table), "params": trend})
    log = c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    assert job["status"] == "failed" and "--order needs at least 3 groups" in log
    labels = root / "labels.tif"
    tifffile.imwrite(labels, np.pad(np.ones((4, 4), np.uint8), 4))
    body = {"kind": "validate", "input_file": str(labels), "params": {"truth": str(labels)}}
    job = _run(c, body)
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    assert pd.read_csv(os.path.join(job["output_dir"], "validation.csv")).loc[0, "f1"] == 1.0


def test_a_second_input_must_be_given_and_lie_in_the_roots(env, tmp_path):
    c, root = env["client"], env["root"]
    labels = root / "labels.tif"
    tifffile.imwrite(labels, np.zeros((8, 8), np.uint8))
    job = {"kind": "validate", "input_file": str(labels)}
    assert c.post("/api/jobs", json=job).status_code == 400
    outside = tmp_path / "outside.tif"
    tifffile.imwrite(outside, np.zeros((8, 8), np.uint8))
    r = c.post("/api/jobs", json={**job, "params": {"truth": str(outside)}})
    assert r.status_code == 403
    r = c.post("/api/jobs", json={**job, "params": {"truth": str(root / "none.tif")}})
    assert r.status_code == 404


def test_manifest_jobs_refuse_an_unknown_job_option(env):
    groups = [{"name": "A", "stacks": [{"path": env["paths"]["b1"], "label": "b1"}]}]
    r = env["client"].post(
        "/api/jobs", json={"kind": "depth", "manifest": {"groups": groups}, "params": {"x": 1}}
    )
    assert r.status_code == 422 and "x" in r.json()["detail"]


def _click_limits(p: click.Parameter) -> tuple:
    return getattr(p.type, "min", None), getattr(p.type, "max", None)


def _click_open(p: click.Parameter) -> tuple:
    return getattr(p.type, "min_open", False), getattr(p.type, "max_open", False)


def _inside(lo, hi):
    """A value strictly between two limits (either may be None)."""
    if lo is None and hi is None:
        return 1
    if lo is None:
        return hi - 1
    if hi is None:
        return lo + 1
    return (lo + hi) / 2


def test_open_limits_refuse_their_end_in_the_form_and_the_server():
    """Where the command line needs a value strictly above (or below) a limit, e.g.
    a sensitivity > 0, the form says so and the server refuses the limit itself
    before a job starts; the value just inside is accepted."""
    from fluorostats.gui.catalog import catalog

    every = [(a.id, a.params) for a in catalog()] + [(c.id, c.params) for c in commands()]
    refused = 0
    for kind, params in every:
        options = {p.name: p for p in cli.commands[kind].params}
        for p in params:
            if p.kind not in ("number", "integer") or p.name not in options:
                continue
            assert (p.lowest_open, p.highest_open) == _click_open(options[p.name]), (kind, p.name)
            for end, is_open in ((p.lowest, p.lowest_open), (p.highest, p.highest_open)):
                if end is None:
                    continue
                if is_open:
                    with pytest.raises(ValueError, match=p.name):
                        option_args(kind, {p.name: end})
                    refused += 1
                else:
                    assert option_args(kind, {p.name: end})[-1] == str(end), (kind, p.name)
            assert option_args(kind, {p.name: _inside(p.lowest, p.highest)}), (kind, p.name)
    assert refused >= 12
    with pytest.raises(ValueError, match="threshold_scale"):
        option_args("quant3d", {"threshold_scale": -1})


def test_manifest_positive_settings_are_open_at_zero():
    """The manifest drivers need these numbers > 0, so 0 itself is refused in the form."""
    from fluorostats.gui.catalog import catalog

    open_low = {
        (a.id, p.name)
        for a in catalog()
        if a.input == "manifest"
        for p in a.params
        if p.lowest_open
    }
    assert ("domains", "enrich") in open_low and ("viability", "threshold_scale") in open_low
    assert ("domains", "smooth_sigma_um") in open_low
    assert ("depth", "fit_r2_threshold") not in open_low  # [0, 1] inclusive
    assert ("viability", "min_size") not in open_low


def test_every_setting_accepts_what_the_command_line_accepts():
    """A slider's range is a convenience: a typed value may be anything the command
    accepts, so each numeric setting's limits are the click option's own."""
    from fluorostats.gui.catalog import catalog

    every = [(a.id, a.params) for a in catalog()] + [(c.id, c.params) for c in commands()]
    checked = 0
    for kind, params in every:
        options = {p.name: p for p in cli.commands[kind].params}
        for p in params:
            if p.kind in ("number", "integer", "numbers") and p.name in options:
                assert (p.lowest, p.highest) == _click_limits(options[p.name]), (kind, p.name)
                checked += 1
    assert checked > 40
    split = next(
        p
        for p in next(a for a in catalog() if a.id == "quant3d").params
        if p.name == "split_min_distance_um"
    )
    assert (split.max, split.highest) == (30.0, None)  # the slider stops; the value need not


def test_manifest_settings_accept_what_the_manifest_accepts():
    """The manifest analyses' numbers are checked by their drivers, not click: each
    setting's limits are those of the driver's check (`manifest`, `domains_batch`,
    `viability_batch`)."""
    from fluorostats.gui.catalog import catalog

    expected = {
        ("domains", "enrich"): (0, None),  # every segment_domains number: positive
        ("domains", "min_diameter_um"): (0, None),
        ("domains", "min_signal_fraction"): (0, None),
        ("domains", "n_sigma"): (0, None),
        ("domains", "background_sigma_um"): (0, None),
        ("domains", "split_min_distance_um"): (0, None),
        ("domains", "large_diameter_um"): (0, None),
        ("domains", "downsample_xy"): (1, None),
        ("domains", "smooth_sigma_um"): (0, None),
        ("depth", "n_surface"): (1, None),
        ("depth", "fit_r2_threshold"): (0, 1),
        ("viability", "min_diameter_um"): (0, None),
        ("viability", "threshold_scale"): (0, None),
        ("viability", "bg_radius_um"): (0, None),
        ("viability", "local_block_um"): (0, None),
    }
    got = {
        (a.id, p.name): (p.lowest, p.highest)
        for a in catalog()
        if a.input == "manifest"
        for p in a.params
        if p.kind in ("number", "integer", "numbers")
    }
    assert got == expected


def test_every_required_setting_is_marked_so_the_dialogs_hold_run_until_it_is_set(tmp_path):
    """A catalog guard: each click argument or required option, and each option the CLI
    refuses to run without (stratified's --stratum, srh's --factor, trend's --order, power's
    --reference past two groups), is a required setting the dialog checks before Run."""
    by_id = {c.id: {p.name: p for p in c.params} for c in commands()}
    for cid, params in by_id.items():
        for p in _cli.commands[cid].params:
            if p.name in params and getattr(p, "required", False):
                assert params[p.name].required, (cid, p.name)
    table = tmp_path / "t.csv"
    pd.DataFrame({"group": list("AABBCC"), "x": [1.0, 2, 3, 4, 5, 6]}).to_csv(table, index=False)
    for analysis, setting, flag in (
        ("stratified", "strata", "--stratum"),
        ("srh", "factor", "--factor"),
        ("trend", "order", "--order"),
    ):
        args = ["stats", str(table), "--analysis", analysis, "--output", str(tmp_path / analysis)]
        res = CliRunner().invoke(_cli, args)
        assert res.exit_code != 0 and flag in res.output, res.output
        p = by_id["stats"][setting]
        assert p.required and p.needs == f"analyses={analysis}"
    res = CliRunner().invoke(_cli, ["power", str(table), "--output", str(tmp_path / "pw")])
    assert res.exit_code != 0 and "--reference" in res.output
    assert by_id["power"]["reference"].needed_above_groups == 2
    assert by_id["validate"]["batch"].fixed and by_id["validate"]["truth"].required
    assert by_id["validate"]["truth"].folder_when == "batch=true"
    assert by_id["validate"]["against"].kind == "folder"
    assert by_id["stats"]["strata"].flag == "--stratum" and by_id["validate"]["truth"].flag is None


def test_validate_refuses_an_intensity_image_and_scores_a_whole_folder(env, tmp_path):
    c, root = env["client"], env["root"]
    raw = root / "raw.tif"
    tifffile.imwrite(raw, np.random.default_rng(0).integers(1, 4000, (32, 32), dtype=np.uint16))
    labels = root / "labels.tif"
    tifffile.imwrite(labels, np.pad(np.ones((4, 4), np.uint8), 4))
    r = c.post("/api/jobs", json={"kind": "validate", "input_file": str(raw), "params": {"truth": str(labels)}})  # fmt: skip
    assert (
        r.status_code == 422 and "raw.tif is an intensity image, not labels" in r.json()["detail"]
    )
    bad = root / "bad.tif"
    bad.write_bytes(b"not a tiff")  # left to the command to refuse, as before
    r = c.post("/api/jobs", json={"kind": "validate", "input_file": str(bad), "params": {"truth": str(labels)}})  # fmt: skip
    assert r.status_code == 201
    pred, truth = root / "pred" / "A", root / "truth"
    pred.mkdir(parents=True)
    truth.mkdir()
    for name in ("a", "b"):
        tifffile.imwrite(pred / f"{name}.tif", np.pad(np.ones((4, 4), np.uint8), 4))
        tifffile.imwrite(truth / f"{name}_mask.tif", np.pad(np.ones((4, 4), np.uint8), 4))
    params = {"truth": str(truth), "batch": True, "against": str(root / "pred")}
    job = _run(c, {"kind": "validate", "input_file": str(root / "pred"), "params": params})
    assert job["status"] == "succeeded", c.get(f"/api/jobs/{job['id']}/log").json()["text"]
    assert len(pd.read_csv(os.path.join(job["output_dir"], "validation.csv"))) == 2
    assert os.path.isfile(os.path.join(job["output_dir"], "validation_paired.csv"))
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    r = c.post("/api/jobs", json={"kind": "validate", "input_file": str(root / "pred"), "params": {**params, "against": str(outside)}})  # fmt: skip
    assert r.status_code == 403  # --against is confined to the roots like the inputs
    gone = {**params, "against": str(root / "none")}
    r = c.post("/api/jobs", json={"kind": "validate", "input_file": str(root / "pred"), "params": gone})  # fmt: skip
    assert r.status_code == 404


# The input table's own columns, which the command tables carry through (not theirs to name).
_INPUT_COLUMNS = {"area", "count", "day", "manual"}


def _command_columns(tmp_path) -> dict[str, list[str]]:
    """Every table the table commands write, by file name, with its columns (the input's left out)."""
    rng = np.random.default_rng(0)
    table = tmp_path / "t.csv"
    df = pd.DataFrame(
        {
            "group": np.repeat(["A", "B", "C"], 6),
            "day": np.tile([1, 2], 9),
            "area": rng.normal(10, 2, 18),
            "count": rng.normal(5, 1, 18),
        }
    )
    df.to_csv(table, index=False)
    other = tmp_path / "o.csv"
    df[["group", "day"]].assign(manual=1.0).drop_duplicates().to_csv(other, index=False)
    labels = np.zeros((20, 20), np.uint16)
    labels[2:8, 2:8] = 1
    for d in ("p", "truth"):
        (tmp_path / d).mkdir()
        tifffile.imwrite(tmp_path / d / "a.tif", labels)
    stats = ["stats", table, "--stratum", "day", "--factor", "day", "--order", "A,B,C"]
    stats += ["--n-boot", "100", *[f"--analysis={a}" for a in table_stats.ANALYSES]]
    runs = [
        stats,
        ["power", table, "--reference", "A", "--n-boot", "50", "--ns", "3,4"],
        ["agreement", table, "--a", "area", "--b", "count", "--by", "group", "--ratio"],
        ["agreement", table, "--a", "area", "--b", "count", "--also", "day"],
        ["join", table, other, "--on", "group", "--on", "day"],
        ["validate", tmp_path / "p", tmp_path / "truth", "--batch", "--against", tmp_path / "p"],
    ]
    out: dict[str, list[str]] = {}
    for i, args in enumerate(runs):
        folder = tmp_path / f"out{i}"
        res = CliRunner().invoke(_cli, [*map(str, args), "--output", str(folder)])
        assert res.exit_code == 0, res.output
        for f in sorted(folder.glob("*.csv")):
            out[f.name] = [c for c in pd.read_csv(f).columns if c not in _INPUT_COLUMNS]
    return dict(sorted(out.items()))


def test_the_interfaces_command_columns_fixture_is_what_the_commands_write(tmp_path):
    """gui/src/test/commandColumns.json: every column the table commands write, which the
    interface's dictionary must name (columnNames.test.ts)."""
    fixture = os.path.join(os.path.dirname(__file__), os.pardir, "gui", "src", "test")
    with open(os.path.join(fixture, "commandColumns.json"), encoding="utf-8") as f:
        assert json.load(f) == _command_columns(tmp_path)

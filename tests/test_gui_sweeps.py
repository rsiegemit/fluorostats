"""Setting sweeps (one run repeated at other values of a setting, read back as one
table), the sweep record in manifests and run records, and the ground-truth pairs and
label-image flags the GUI shows."""

from __future__ import annotations

import json
import os

import numpy as np
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats import domains_batch, manifest, report, stats, viability_batch  # noqa: E402
from fluorostats.gui import create_app, sweeps  # noqa: E402
from fluorostats.gui.forms import Param  # noqa: E402
from fluorostats.gui.jobs import Job  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import domains_manifest, make_tree, write_stack, droplets  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # subprocesses import this checkout
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    paths["a2"] = write_stack(root / "A" / "a2.tif", droplets(3, factor=1.2))
    paths["b3"] = write_stack(root / "B" / "b3.tif", droplets(4))
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"root": root, "paths": paths, "client": client}


def two_by_two(paths):
    m = domains_manifest(paths)
    m["groups"][0]["stacks"].append({"label": "a2", "path": paths["a2"]})
    m["groups"][1]["stacks"].append({"label": "b3", "path": paths["b3"]})
    return m


def test_a_sweep_repeats_a_run_at_each_value_and_reads_back_as_one_table(env):
    c = env["client"]
    jobs = c.app.state.jobs
    out = env["root"] / "runs" / "enrich"
    r = c.post(
        "/api/jobs",
        json={
            "kind": "domains",
            "label": "Gels",
            "manifest": two_by_two(env["paths"]),
            "output_dir": str(out),
        },
    )
    parent = jobs.wait(r.json()["id"], timeout=300)
    assert parent.status == "succeeded"
    # the run's own value (the default 1.5) is not run again; a repeat is never repeated
    r = c.post(
        f"/api/jobs/{parent.id}/sweep", json={"setting": "enrich", "values": [1.3, 1.5, 2.0, 1.3]}
    )
    assert r.status_code == 201, r.text
    started = r.json()
    assert [j["sweep"]["value"] for j in started] == [1.3, 2.0]
    assert [j["label"] for j in started] == [
        "Gels · Brighter than surroundings by 1.3",
        "Gels · Brighter than surroundings by 2",
    ]
    assert started[0]["output_dir"] == str(out.with_name("enrich enrich 1.3"))
    for j in started:
        assert jobs.wait(j["id"], timeout=300).status == "succeeded"
    record = json.loads((out.with_name("enrich enrich 1.3") / "run_config.json").read_text())
    assert record["sweep"] == {"setting": "enrich", "value": 1.3, "parent": str(out)}
    assert record["resolved"]["params"]["enrich"] == 1.3
    assert "sweep" not in json.loads((out / "run_config.json").read_text())
    again = c.post(
        f"/api/jobs/{started[0]['id']}/sweep", json={"setting": "enrich", "values": [3.0]}
    )
    assert again.status_code == 422 and "itself a repeat" in again.text

    # from the parent or from a repeat, the same sweep
    for folder in (out, out.with_name("enrich enrich 2")):
        s = c.post("/api/sweep", json={"path": str(folder), "order": ["B", "A", "gone"]})
        assert s.status_code == 200, s.text
        body = s.json()
        assert [r["value"] for r in body["runs"]] == [1.3, 1.5, 2.0]
        assert [r["parent"] for r in body["runs"]] == [False, True, False]
        assert body["conditions"] == ["B", "A"]
        assert body["measures"] == list(domains_batch.CONTRAST_METRICS)
        assert body["label"] == "Brighter than surroundings by" and body["unit"] == "×"
    # the means are the run's own: its per-stack table, per condition
    per_stack = __import__("pandas").read_csv(out / "domains_per_stack.csv")
    mean_b = per_stack.loc[per_stack["group"] == "B", "volume_fraction"].mean()
    got = [
        m
        for m in body["means"]
        if m["value"] == 1.5 and m["condition"] == "B" and m["measure"] == "volume_fraction"
    ]
    assert got[0]["mean"] == pytest.approx(mean_b) and got[0]["n"] == 2
    # the run's own tests (a pair per measure it could test), per value
    assert {x["value"] for x in body["contrasts"]} == {1.3, 1.5, 2.0}
    assert {x["measure"] for x in body["contrasts"]} <= set(domains_batch.CONTRAST_METRICS)
    assert {t["value"] for t in body["trends"]} == {1.3, 1.5, 2.0}
    # each trend's p corrected over the run's measures at its value (Benjamini-Hochberg)
    at = [t for t in body["trends"] if t["value"] == 1.5]
    want = stats.bh_fdr([float("nan") if t["p"] is None else t["p"] for t in at])
    for t, q in zip(at, want):
        assert t["q"] == (None if q != q else pytest.approx(q))
    assert all(m["censored"] == 0 for m in body["means"])

    none = c.post("/api/sweep", json={"path": env["paths"]["run"]})
    assert none.status_code == 422 and "not been repeated" in none.text


def test_a_sweep_is_refused_with_the_reason(env):
    c = env["client"]
    jobs = c.app.state.jobs
    assert (
        c.post("/api/jobs/nope/sweep", json={"setting": "enrich", "values": [1.0]}).status_code
        == 404
    )
    folder = jobs.submit("quant2d", {"input_dir": str(env["root"]), "params": {}}, None, "q")
    r = c.post(f"/api/jobs/{folder.id}/sweep", json={"setting": "min_size", "values": [3]})
    assert r.status_code == 422 and "analysis of conditions" in r.text
    job = jobs.submit("domains", {"manifest": two_by_two(env["paths"]), "params": {}}, None, "d")
    for body, words in [
        ({"setting": "surface", "values": [1]}, "not a number setting"),
        ({"setting": "enrich", "values": []}, "give 1 to"),
        ({"setting": "enrich", "values": [0.0]}, "below what"),
        ({"setting": "enrich", "values": list(np.arange(13) + 2.0)}, "give 1 to"),
    ]:
        r = c.post(f"/api/jobs/{job.id}/sweep", json=body)
        assert r.status_code == 422 and words in r.text, (body, r.text)
    (jobs.dir(job.id) / "manifest.json").unlink()
    r = c.post(f"/api/jobs/{job.id}/sweep", json={"setting": "enrich", "values": [2.0]})
    assert r.status_code == 422 and "manifest is gone" in r.text
    jobs.cancel(job.id)
    jobs.cancel(folder.id)


def param(**kw) -> Param:
    return Param(**{"name": "n", "label": "Size", "help": "", "kind": "number", **kw})


def test_values_are_checked_against_what_the_setting_accepts():
    assert (
        sweeps.check_value(param(lowest=0, lowest_open=True), 0) == "0 is below what size accepts"
    )
    assert sweeps.check_value(param(highest=1), 2) == "2 is above what size accepts"
    assert (
        sweeps.check_value(param(highest=1, highest_open=True), 1) == "1 is above what size accepts"
    )
    assert sweeps.check_value(param(kind="integer"), 1.5) == "1.5 is not a valid size"
    assert sweeps.check_value(param(), float("nan")) == "nan is not a valid size"
    assert sweeps.check_value(param(lowest=0, highest=3), 2) is None


def test_a_value_is_written_where_the_setting_lives():
    top = param(kind="integer", name="n_surface")
    m = sweeps.with_value({"output_dir": "x", "groups": [], "sweep": {}}, top, 3.0, "/p")
    assert m == {
        "groups": [],
        "n_surface": 3,
        "sweep": {"setting": "n_surface", "value": 3, "parent": "/p"},
    }
    nested = param(name="enrich", group="params", default=1.5)
    assert sweeps.with_value({"params": None}, nested, 2.0, "/p")["params"] == {"enrich": 2.0}
    assert sweeps.setting_value({"params": "bad"}, nested) == 1.5
    assert sweeps.setting_value({"params": {"enrich": 2}}, nested) == 2


def test_the_sweep_record_is_checked_and_recorded(tmp_path):
    ok = {"sweep": {"setting": "enrich", "value": 1.3, "parent": "/runs/a"}}
    assert manifest.sweep_problems({}) == []
    assert manifest.sweep_problems(ok) == []
    assert manifest.sweep_problems({"sweep": 1}) == [
        "sweep must be an object with setting, value, parent, got 1"
    ]
    assert manifest.sweep_problems({"sweep": {"setting": 2, "value": "x", "other": 1}}) == [
        "sweep: unknown field 'other' (allowed: setting, value, parent)",
        "sweep.parent is missing",
        "setting must be a string, got 2",
        "sweep.value must be a number, got 'x'",
    ]
    assert "sweep" in domains_batch.FIELDS and "sweep" in viability_batch.FIELDS
    assert "sweep" in manifest.DEPTH_FIELDS
    report.write_run_config(tmp_path, {}, {"resolved": ok}, tool="domains")
    assert json.loads((tmp_path / "run_config.json").read_text())["sweep"] == ok["sweep"]


def test_unreadable_records_and_numbers(tmp_path):
    with pytest.raises(ValueError, match="no readable run record"):
        sweeps._record(tmp_path)
    (tmp_path / "run_config.json").write_text("[1]")
    with pytest.raises(ValueError, match="no readable run record"):
        sweeps._record(tmp_path)
    assert sweeps._num("x") is None and sweeps._num(float("inf")) is None
    assert sweeps.measures_of("depth", ["auc_normalized_0_100um", "lambda_um", "other"]) == [
        "auc_normalized_0_100um",
        "lambda_um",
    ]
    job = Job(
        id="a", kind="depth", label="", created=0, output_dir="x", sweep={"parent": str(tmp_path)}
    )
    assert sweeps._family([job], tmp_path, None) == (str(tmp_path), [job])


def test_a_depth_sweep_counts_only_accepted_fits(tmp_path):
    import pandas as pd

    rows = pd.DataFrame(
        {
            "group": ["A"] * 3,
            "role": ["primary", "primary", "aux"],
            "lambda_um": [1, 2, 3],
            "lambda_fit_ok": [1, 0, 1],
        }
    )
    assert list(sweeps._samples(rows, "lambda_um")["lambda_um"]) == [1]
    assert len(sweeps._samples(rows.drop(columns="role"), "auc")) == 3
    # λ beyond the stack is counted apart, primary samples only
    rows["lambda_censored"] = ["above", "below", "above"]
    assert sweeps._censored(rows, "lambda_um", "A") == 1
    assert sweeps._censored(rows, "auc", "A") == 0
    assert sweeps._censored(rows.drop(columns="lambda_censored"), "lambda_um", "A") == 0

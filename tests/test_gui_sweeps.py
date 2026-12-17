"""Setting sweeps (one run repeated at other values of a setting, read back as one
table), the sweep record in manifests and run records, and the ground-truth pairs and
label-image flags the GUI shows."""

from __future__ import annotations

import json
from pathlib import Path
import os

import numpy as np
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats import domains_batch, manifest, report, stats, stats_trend  # noqa: E402
from fluorostats import viability_batch  # noqa: E402
from fluorostats.gui import create_app, sweep_read, sweeps  # noqa: E402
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


def finished(jobs, job_id: str) -> Job:
    """A job once it has ended. One that did not succeed, or is still running after the
    wait, fails the test with its status, error and log, so a failure names its cause."""
    try:
        job = jobs.wait(job_id, timeout=300)
    except TimeoutError:
        pytest.fail(f"job {job_id} still running after 300 s; log:\n{jobs.log(job_id)[0][-3000:]}")
    assert job.status == "succeeded", f"{job.status}: {job.error}\n{jobs.log(job_id)[0][-3000:]}"
    return job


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
            "confirm_output": str(out),
        },
    )
    assert r.status_code == 201, r.text
    parent = finished(jobs, r.json()["id"])
    # the run's own value (the default 1.5) is not run again; a repeat is never repeated
    sweep = {"setting": "enrich", "values": [1.3, 1.5, 2.0, 1.3]}
    # (r13 ood M1) the run's folder was agreed to, inside the data; its repeats' folders beside
    # it are asked about by name, every one, and agreeing to the run's own never covers them
    for agreed in ([], [str(out)]):
        r = c.post(f"/api/jobs/{parent.id}/sweep", json={**sweep, "confirm_output": agreed})
        assert r.status_code == 409 and r.json()["detail"]["reason"] == "data_folder", r.text
    named = r.json()["detail"]["outputs"]
    assert [Path(o).name for o in named] == [
        "enrich · Brighter than surroundings by 1.3",
        "enrich · Brighter than surroundings by 2",
    ]
    assert sorted(p.name for p in out.parent.iterdir()) == ["enrich"]
    part = c.post(f"/api/jobs/{parent.id}/sweep", json={**sweep, "confirm_output": named[:1]})
    assert part.status_code == 409 and part.json()["detail"]["outputs"] == named[1:]
    r = c.post(f"/api/jobs/{parent.id}/sweep", json={**sweep, "confirm_output": named})
    assert r.status_code == 201, r.text
    started = r.json()
    assert [j["sweep"]["value"] for j in started] == [1.3, 2.0]
    assert [j["label"] for j in started] == [
        "Gels · Brighter than surroundings by 1.3",
        "Gels · Brighter than surroundings by 2",
    ]
    assert started[0]["output_dir"] == str(
        out.with_name("enrich · Brighter than surroundings by 1.3")
    )
    for j in started:
        finished(jobs, j["id"])
    record = json.loads(
        (
            out.with_name("enrich · Brighter than surroundings by 1.3") / "run_config.json"
        ).read_text()
    )
    assert record["sweep"] == {"setting": "enrich", "value": 1.3, "parent": str(out)}
    assert record["resolved"]["params"]["enrich"] == 1.3
    assert "sweep" not in json.loads((out / "run_config.json").read_text())
    again = c.post(
        f"/api/jobs/{started[0]['id']}/sweep", json={"setting": "enrich", "values": [3.0]}
    )
    assert again.status_code == 422 and "itself a repeat" in again.text

    # from the parent or from a repeat, the same sweep
    for folder in (out, out.with_name("enrich · Brighter than surroundings by 2")):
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


@pytest.mark.parametrize("grouped", [False, True])
def test_a_folder_analysis_is_repeated_and_read_back_as_a_sweep(env, grouped):
    """3D network and coverage, on a folder or on the experiment's conditions (--conditions),
    repeated at other values of one of its settings: its own options at each value, read back
    from its per-file table and its tests (pvalues.csv), from the parent or a repeat."""
    import pandas as pd

    c, p = env["client"], env["paths"]
    jobs = c.app.state.jobs
    # FluoroStats' own folder for its runs: a folder analysis never writes inside what it reads
    spec = {"kind": "quant3d", "label": "Net", "input_dir": str(env["root"])}
    if grouped:
        groups = [
            {"name": "A", "stacks": [{"path": p["a1"]}, {"path": p["a2"]}]},
            {"name": "B", "stacks": [{"path": p["b1"]}, {"path": p["b3"]}]},
        ]
        spec["groups"] = groups
    else:
        spec["params"] = {"leave_out": [p["blank"]]}
    r = c.post("/api/jobs", json=spec)
    assert r.status_code == 201, r.text
    parent = jobs.wait(r.json()["id"], timeout=300)
    assert parent.record  # finished (a folder run's 2D image is skipped: incomplete, not failed)
    out = Path(parent.output_dir)
    r = c.post(f"/api/jobs/{parent.id}/sweep", json={"setting": "threshold_scale", "values": [0.8]})
    assert r.status_code == 201, r.text
    child = r.json()[0]
    assert child["sweep"] == {"setting": "threshold_scale", "value": 0.8, "parent": str(out)}
    assert jobs.wait(child["id"], timeout=300).record
    record = json.loads(
        (out.with_name(f"{out.name} · Sensitivity 0.8") / "run_config.json").read_text()
    )
    assert record["threshold_scale"] == 0.8
    for folder in (out, out.with_name(f"{out.name} · Sensitivity 0.8")):
        body = c.post("/api/sweep", json={"path": str(folder)}).json()
        assert [r["value"] for r in body["runs"]] == [0.8, 0.9]  # the run's own, the default
        assert body["tool"] == "quant3d" and body["setting"] == "threshold_scale"
        assert set(body["conditions"]) == {"A", "B"}
    per_file = pd.read_csv(out / "per_file.csv")
    mean_a = per_file.loc[per_file["condition"] == "A", "volume_fraction"].mean()
    got = [
        m
        for m in body["means"]
        if m["value"] == 0.9 and m["condition"] == "A" and m["measure"] == "volume_fraction"
    ]
    assert got[0]["mean"] == pytest.approx(mean_a)
    assert {x["value"] for x in body["contrasts"]} == {0.8, 0.9}


@pytest.mark.parametrize(
    ("params", "setting", "value", "counted_by_parent"),
    [
        ({"split_min_distance_um": 1.0}, "split_min_distance_um", 0, True),  # split 1 -> 0
        ({"split_seeds": "log", "seed_sigma_um": 2.0}, "split_seeds", "distance", True),
        ({}, "split_min_distance_um", 1.0, False),  # split 0 -> 1: the repeat counts, the run not
    ],
)
def test_a_sweep_whose_repeats_made_other_measures_compares_the_shared_ones(
    env, params, setting, value, counted_by_parent
):
    """r41 NL-F: a repeat that counted no objects (counting turned off beside a run that
    split) made the sweep unreadable ('n_objects'); its shared measures are compared, and
    the others said, by the values that lack them."""
    c, p = env["client"], env["paths"]
    jobs = c.app.state.jobs
    spec = {"kind": "quant3d", "label": "Split", "input_dir": str(env["root"])}
    spec["params"] = {"leave_out": [p["blank"]], **params}
    r = c.post("/api/jobs", json=spec)
    assert r.status_code == 201, r.text
    parent = jobs.wait(r.json()["id"], timeout=300)
    assert parent.record
    r = c.post(f"/api/jobs/{parent.id}/sweep", json={"setting": setting, "values": [value]})
    assert r.status_code == 201, r.text
    assert jobs.wait(r.json()[0]["id"], timeout=300).record
    got = c.post("/api/sweep", json={"path": parent.output_dir})
    assert got.status_code == 200, got.text
    body = got.json()
    child = next(run["value"] for run in body["runs"] if not run["parent"])
    mine = next(run["value"] for run in body["runs"] if run["parent"])
    counted, uncounted = (mine, child) if counted_by_parent else (child, mine)
    assert body["unshared"]["n_objects"] == [uncounted]
    # r42: compared among the values that made it, never dropped from every value
    assert "n_objects" in body["measures"] + body["separate"]
    assert {m["value"] for m in body["means"] if m["measure"] == "n_objects"} == {counted}
    assert "volume_fraction" in body["measures"]
    assert len({m["value"] for m in body["means"] if m["measure"] == "volume_fraction"}) == 2


def test_a_sweep_is_refused_with_the_reason(env):
    c = env["client"]
    jobs = c.app.state.jobs
    assert (
        c.post("/api/jobs/nope/sweep", json={"setting": "enrich", "values": [1.0]}).status_code
        == 404
    )
    table = env["root"] / "t.csv"
    table.write_text("group,v\nA,1\nB,2\n")
    folder = jobs.submit("stats", {"input": str(table), "params": {}}, None, "s")
    r = c.post(f"/api/jobs/{folder.id}/sweep", json={"setting": "n_boot", "values": [3]})
    assert r.status_code == 422 and "analysis of conditions" in r.text
    quant = jobs.submit("quant3d", {"input_dir": str(env["root"]), "params": {}}, None, "q")
    (jobs.dir(quant.id) / "spec.json").unlink()  # a run from before its settings were kept
    r = c.post(f"/api/jobs/{quant.id}/sweep", json={"setting": "min_size", "values": [3]})
    assert r.status_code == 422 and "settings are gone" in r.text
    jobs.cancel(quant.id)
    job = jobs.submit("domains", {"manifest": two_by_two(env["paths"]), "params": {}}, None, "d")
    for body, words in [
        ({"setting": "surface", "values": [1]}, "not a choice of"),
        ({"setting": "channel", "values": [1]}, "not a setting this analysis"),
        ({"setting": "enrich", "values": []}, "Give 1 to"),
        ({"setting": "enrich", "values": [0.0]}, "below what"),
        ({"setting": "enrich", "values": list(np.arange(13) + 2.0)}, "Give 1 to"),
    ]:
        r = c.post(f"/api/jobs/{job.id}/sweep", json=body)
        assert r.status_code == 422 and words in r.text, (body, r.text)
    (jobs.dir(job.id) / "manifest.json").unlink()
    r = c.post(f"/api/jobs/{job.id}/sweep", json={"setting": "enrich", "values": [2.0]})
    assert r.status_code == 422 and "settings are gone" in r.text
    jobs.cancel(job.id)
    jobs.cancel(folder.id)


def test_a_value_the_stacks_cannot_hold_is_refused_in_words_before_any_run(env, tmp_path):
    """(r13 ood M2): 50 surface slices on 40-slice stacks ran and was reported as a value."""
    c = env["client"]
    jobs = c.app.state.jobs
    job = jobs.submit("domains", {"manifest": two_by_two(env["paths"]), "params": {}}, None, "d")
    r = c.post(f"/api/jobs/{job.id}/sweep", json={"setting": "downsample_xy", "values": [2, 96]})
    assert r.status_code == 422, r.text
    assert "96 is not less than the narrowest stack, 96 pixels across" in r.text
    jobs.cancel(job.id)
    p = env["paths"]
    depth = {"groups": [{"name": "A", "stacks": [{"path": p["a1"]}, {"path": p["a2"]}]}]}
    job = jobs.submit("depth", {"manifest": depth, "params": {}}, None, "z")
    for values, words in [
        ([5, 50], "50 is more than the 24 slices of the shallowest stack"),
        ([24], "24 is every one of the 24 slices of the shallowest stack"),
    ]:
        r = c.post(f"/api/jobs/{job.id}/sweep", json={"setting": "n_surface", "values": values})
        assert r.status_code == 422 and words in r.text, r.text
        assert "can be at most 23 here" in r.text
    assert len(jobs.list()) == 2  # nothing started
    # (r15 ood N11, L26) asked as the values are typed: the same refusal, answered (200), nothing started
    check = {"job": job.id, "setting": "n_surface"}
    r = c.post("/api/sweep/check", json={**check, "values": [2, 50]})
    assert r.status_code == 200 and "50 is more than the 24 slices" in r.json()["problem"]
    assert c.post("/api/sweep/check", json={**check, "values": [2, 5]}).json()["problem"] is None
    said = c.post("/api/sweep/check", json={**check, "values": []}).json()["problem"]
    assert said.startswith("Give 1 to")
    for other in ({"job": "nope"}, {"job": job.id, "setting": "bogus"}, {"setting": "n_surface"}):
        r = c.post("/api/sweep/check", json={**check, **other, "values": [2]})
        assert r.status_code == 200 and r.json()["problem"] is None, other  # left to Start
    assert len(jobs.list()) == 2
    jobs.cancel(job.id)
    # a folder run's stacks are its folder's; none read from its header: nothing is known
    folder = {"input_dir": str(env["root"]), "params": {"leave_out": [p["blank"]]}}
    assert sweeps.smallest_sizes("quant3d", folder) == (24, 96)
    pngs = tmp_path / "pngs"
    pngs.mkdir()
    (pngs / "a.png").write_bytes(b"")
    (pngs / "b.tif").write_bytes(b"not a tiff")
    gone = {"groups": [{"stacks": [{"path": str(pngs / "a.png")}, {"path": str(pngs / "b.tif")}]}]}
    assert sweeps.smallest_sizes("depth", gone) is None
    assert sweeps.smallest_sizes("depth", {}) is None
    n_surface = sweeps.sweep_param("depth", "n_surface")
    assert sweeps.fits_stacks(n_surface, 50, None) is None
    assert sweeps.fits_stacks(n_surface, "x", (24, 96)) is None
    assert sweeps.fits_stacks(n_surface, 23, (24, 96)) is None
    assert sweeps.fits_stacks(sweeps.sweep_param("quant3d", "sigma"), 95, (24, 96)) is None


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


def test_a_repeat_at_another_preset_sets_what_that_preset_fills():
    # r40 H2: a repeat at None kept every value the preset had filled, so it ran the preset again
    from fluorostats.gui import sweep_start
    from fluorostats.gui.catalog import analysis

    defaults = {p.name: p.default for p in analysis("quant3d").params}
    dense = sweep_start.with_preset("quant3d", {**defaults}, "dense_nuclei")
    assert dense["bg_radius_um"] == 8.0 and dense["min_size_um3"] == 50.0
    edited = {**dense, "preset": "dense_nuclei", "split_min_distance_um": 2.0}
    none = sweep_start.with_preset("quant3d", edited, "none")
    assert {k: v for k, v in none.items() if k != "preset"} == {
        k: v for k, v in defaults.items() if k != "preset"
    }
    held = {"input_dir": "/d", "params": edited}
    spec = sweep_start._repeat_spec("quant3d", held, sweeps.sweep_param("quant3d", "preset"), "none", "/p")  # fmt: skip
    assert spec["params"]["preset"] == "none" and spec["params"]["bg_radius_um"] == 0.0
    assert spec["sweep"] == {"setting": "preset", "value": "none", "parent": "/p"}


def test_a_switch_the_catalog_marks_is_swept_off_and_on(tmp_path):
    """(r14 walk-2 L-j): a depth run could not be repeated without its background floor."""
    floor = sweeps.sweep_param("depth", "fit_offset")
    assert floor.kind == "choice" and floor.choices == sweeps.SWITCH
    assert sweeps.check_value(floor, "on") is None and sweeps.check_value(floor, True) is not None
    m = sweeps.with_value({"groups": []}, floor, "on", "/p")
    assert m["fit_offset"] is True and m["sweep"] == {"setting": "fit_offset", "value": "on", "parent": "/p"}  # fmt: skip
    assert sweeps.with_value({}, floor, "off", "/p")["fit_offset"] is False
    assert sweeps.setting_value({"fit_offset": True}, floor) == "on"
    assert sweeps.setting_value({}, floor) == "off"  # the default
    assert sweeps._places(floor, ["off", "on"]) == ("choice", ["off", "on"], ["off", "on"])
    assert sweeps.repeat_folder(tmp_path / "run", floor, "on").name.endswith(
        "Fit a background floor on"
    )
    # a switch the catalog does not mark is never swept (Welch t-tests change no measure)
    with pytest.raises(ValueError, match="not a setting this analysis can be repeated at"):
        sweeps.sweep_param("depth", "parametric")


def test_the_sweep_record_is_checked_and_recorded(tmp_path):
    ok = {"sweep": {"setting": "enrich", "value": 1.3, "parent": "/runs/a"}}
    assert manifest.sweep_problems({}) == []
    assert manifest.sweep_problems(ok) == []
    assert manifest.sweep_problems({"sweep": 1}) == [
        "sweep must be an object with setting, value, parent, got 1"
    ]
    assert manifest.sweep_problems({"sweep": {"setting": 2, "value": [1], "other": 1}}) == [
        "sweep: unknown field 'other' (allowed: setting, value, parent)",
        "sweep.parent is missing",
        "setting must be a string, got 2",
        "sweep.value must be a number or a choice, got [1]",
    ]
    assert "sweep" in domains_batch.FIELDS and "sweep" in viability_batch.FIELDS
    assert "sweep" in manifest.DEPTH_FIELDS
    report.write_run_config(tmp_path, {}, {"resolved": ok}, tool="domains")
    assert json.loads((tmp_path / "run_config.json").read_text())["sweep"] == ok["sweep"]


def test_unreadable_records_and_numbers(tmp_path):
    with pytest.raises(ValueError, match="no readable run record"):
        sweeps.run_record(tmp_path)
    (tmp_path / "run_config.json").write_text("[1]")
    with pytest.raises(ValueError, match="no readable run record"):
        sweeps.run_record(tmp_path)
    assert sweep_read._num("x") is None and sweep_read._num(float("inf")) is None
    assert sweeps.measures_of("depth", ["auc_normalized_0_100um", "lambda_um", "other"]) == [
        "auc_normalized_0_100um",
        "lambda_um",
    ]

    def job(i: str, setting: str, created: float) -> Job:
        sweep = {"parent": str(tmp_path), "setting": setting, "value": 1}
        return Job(id=i, kind="depth", label="", created=created, output_dir=i, sweep=sweep)

    a, b, c = job("a", "n_surface", 0), job("b", "surface", 2), job("c", "n_surface", 1)
    assert sweeps._family([a], tmp_path, None) == (str(tmp_path), [a])
    # a run repeated at two settings is two sweeps: the parent shows the newest, a repeat its own
    assert sweeps._family([a, b, c], tmp_path, None) == (str(tmp_path), [b])
    assert sweeps._family([a, b, c], Path("c"), c.sweep) == (str(tmp_path), [a, c])
    assert sweeps._family([], tmp_path, None) == (str(tmp_path), [])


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
    assert list(sweep_read._samples(rows, "lambda_um")["lambda_um"]) == [1]
    assert len(sweep_read._samples(rows.drop(columns="role"), "auc")) == 3
    # λ beyond the stack is counted apart, primary samples only
    rows["lambda_censored"] = ["above", "below", "above"]
    assert sweep_read._censored(rows, "lambda_um", "A") == 1
    assert sweep_read._censored(rows, "auc", "A") == 0
    assert sweep_read._censored(rows.drop(columns="lambda_censored"), "lambda_um", "A") == 0


def bench(root: Path, names: tuple[str, ...]) -> dict[str, Path]:
    """Folders of 2D images, each beside its ground truth (``… raw`` / ``… labels``),
    the objects dimmer in each later folder."""
    import tifffile

    yy, xx = np.indices((64, 64))
    out = {}
    for k, name in enumerate(names):
        folder = root / "bench" / name
        folder.mkdir(parents=True)
        for i in range(2):
            truth = np.zeros((64, 64), np.uint16)
            for n, (cy, cx) in enumerate([(16, 16), (16, 46), (46, 30)], start=1):
                truth[(yy - cy - i) ** 2 + (xx - cx) ** 2 <= 36] = n
            rng = np.random.default_rng(i + 10 * k)
            image = 100 + (truth > 0) * (900 / (1 + k)) + rng.normal(0, 20, truth.shape)
            tifffile.imwrite(folder / f"cell {i} raw.tif", image.astype(np.uint16))
            tifffile.imwrite(folder / f"cell {i} labels.tif", truth)
        out[name] = folder
    return out


QUICK = {"no_overlays": True, "no_plots": True, "save_labels": True, "pixel_size_um": "0.5"}


def scored_run(c, folder: Path, truth: Path):
    """A 2D run on ``folder`` that saved its objects, scored against ``truth``."""
    jobs = c.app.state.jobs
    spec = {"kind": "quant2d", "label": "Nuclei", "input_dir": str(folder), "params": QUICK}
    r = c.post("/api/jobs", json=spec)
    assert r.status_code == 201, r.text
    run = jobs.wait(r.json()["id"], timeout=300)
    assert run.status == "succeeded" and run.labels, jobs.log(run.id)[0]
    params = {"truth": str(truth), "batch": True, "pair_by": "stem"}
    score = {"kind": "validate", "input_file": run.output_dir, "params": params}
    r = c.post("/api/jobs", json=score)
    assert r.status_code == 201, r.text
    assert jobs.wait(r.json()["id"], timeout=300).status == "succeeded"
    return run


def test_a_run_is_repeated_at_each_threshold_method_and_each_repeat_scored(env):
    """A choice setting (the threshold method): one repeat per method, each scored
    against the run's own ground truth once it has finished, read back by place and name."""
    c = env["client"]
    jobs = c.app.state.jobs
    folder = bench(env["root"], ("f00",))["f00"]
    run = scored_run(c, folder, folder)
    asked = {"setting": "threshold", "values": ["li", "otsu", "triangle"], "score": True}
    r = c.post(f"/api/jobs/{run.id}/sweep", json=asked)
    assert r.status_code == 201, r.text
    started = r.json()
    # li (the default) is the run's own; each repeat is followed by its score, which waits for it
    assert [j["kind"] for j in started] == ["quant2d", "validate", "quant2d", "validate"]
    assert started[1]["after"] == started[0]["id"] and started[1]["total"] is None
    assert started[0]["label"] == "Nuclei · Signal threshold Otsu (most images)"
    assert started[1]["label"] == f"Score against ground truth: {started[0]['label']}"
    assert started[1]["output_dir"] == started[0]["output_dir"] + "_scores"
    # Regression (walk-5 L13): named in words, as its job, never "run_threshold-otsu"
    assert (
        Path(started[0]["output_dir"]).name
        == f"{Path(run.output_dir).name} · Signal threshold Otsu (most images)"
    )
    for j in started:
        assert jobs.wait(j["id"], timeout=300).status == "succeeded", jobs.log(j["id"])[0]
    assert jobs.get(started[1]["id"]).total == 2  # counted once the repeat wrote its labels
    body = c.post("/api/sweep", json={"path": started[2]["output_dir"]}).json()
    assert body["kind"] == "choice" and body["setting"] == "threshold"
    # in the setting's own order of its choices: otsu, li, triangle
    assert [r["value"] for r in body["runs"]] == [0.0, 1.0, 2.0]
    assert len(body["names"]) == 3 and [r["parent"] for r in body["runs"]] == [False, True, False]
    assert all(r["score"] == "succeeded" for r in body["runs"])
    f1 = {s["value"]: s["mean"] for s in body["scores"] if s["measure"] == "f1"}
    assert set(f1) == {0.0, 1.0, 2.0} and all(0 <= v <= 1 for v in f1.values())
    assert {s["n"] for s in body["scores"]} == {2}


def test_a_folder_run_is_repeated_on_other_folders_against_each_folders_truth(env):
    c = env["client"]
    jobs = c.app.state.jobs
    folders = bench(env["root"], ("f00", "f25", "f50"))
    run = scored_run(c, folders["f00"], folders["f00"])
    values = [str(folders["f50"]), str(folders["f25"]), str(folders["f00"])]
    asked = {"setting": "input_dir", "values": values, "score": True}
    # folders are checked by Start, never as typed (none is typed)
    said = c.post(
        "/api/sweep/check", json={"job": run.id, "setting": "input_dir", "values": values}
    )
    assert said.json() == {"problem": None}
    r = c.post(f"/api/jobs/{run.id}/sweep", json=asked)
    assert r.status_code == 201, r.text
    started = r.json()
    assert [Path(j["output_dir"]).name for j in started[::2]] == [
        f"{Path(run.output_dir).name} · f50",
        f"{Path(run.output_dir).name} · f25",
    ]
    assert started[0]["sweep"]["value"] == str(folders["f50"])
    assert started[0]["label"] == "Nuclei · Folder f50"
    for j in started:
        assert jobs.wait(j["id"], timeout=300).status == "succeeded", jobs.log(j["id"])[0]
    spec = json.loads((jobs.dir(started[1]["id"]) / "spec.json").read_text())
    assert spec["params"]["truth"] == str(folders["f50"])  # each folder's own ground truth
    body = c.post("/api/sweep", json={"path": run.output_dir}).json()
    assert body["kind"] == "folder" and body["names"] == ["f00", "f25", "f50"]
    # each folder is one condition named after itself: one series
    assert body["conditions"] == ["All samples"]
    assert {m["value"] for m in body["means"] if m["condition"] == "All samples"} == {0, 1, 2}
    assert len({s["value"] for s in body["scores"]}) == 3


def test_a_folder_sweep_is_refused_with_the_reason(env, tmp_path):
    c = env["client"]
    jobs = c.app.state.jobs
    folders = bench(env["root"], ("f00", "f25"))
    spec = {"kind": "quant2d", "input_dir": str(folders["f00"]), "params": QUICK}
    run = jobs.wait(c.post("/api/jobs", json=spec).json()["id"], timeout=300)
    sweep = f"/api/jobs/{run.id}/sweep"
    asked = {"setting": "input_dir", "values": [str(folders["f25"])]}
    r = c.post(sweep, json={**asked, "score": True})
    assert r.status_code == 422 and "score this run first" in r.text
    r = c.post(sweep, json={**asked, "values": [str(folders["f25"] / "cell 0 raw.tif")]})
    assert r.status_code == 422 and "is not a folder" in r.text
    assert c.post(sweep, json={**asked, "values": [str(tmp_path)]}).status_code == 403
    r = c.post(sweep, json={"setting": "threshold", "values": ["nope"]})
    assert r.status_code == 422 and "not a choice of" in r.text
    r = c.post(sweep, json={"setting": "threshold_scale", "values": ["x"]})
    assert r.status_code == 422 and "is not a number" in r.text
    # a run on an experiment's chosen stacks reads no folder
    groups = [{"name": "A", "stacks": [{"path": str(folders["f00"] / "cell 0 raw.tif")}]}]
    held = {"input_dir": str(folders["f00"]), "groups": groups, "params": {}}
    grouped = jobs.submit("quant2d", held, None, "g")
    r = c.post(f"/api/jobs/{grouped.id}/sweep", json=asked)
    assert r.status_code == 422 and "cannot be repeated on other folders" in r.text
    jobs.cancel(grouped.id)
    # scored against a truth that says nothing of which goes with another folder
    params = {"truth": str(folders["f25"]), "batch": True, "pair_by": "stem"}
    other = jobs.submit("validate", {"input": run.output_dir, "params": params}, None, "o")
    assert jobs.wait(other.id, timeout=300).status == "succeeded"
    r = c.post(sweep, json={**asked, "score": True})
    assert r.status_code == 422 and "which ground truth goes with f25" in r.text
    # a score whose settings are gone
    params = {"truth": str(folders["f00"]), "batch": True, "pair_by": "stem"}
    score = jobs.submit("validate", {"input": run.output_dir, "params": params}, None, "s")
    jobs.wait(score.id, timeout=300)
    (jobs.dir(score.id) / "spec.json").unlink()
    r = c.post(sweep, json={**asked, "score": True})
    assert r.status_code == 422 and "score settings are gone" in r.text


def test_a_repeats_truth_follows_its_folder(tmp_path):
    held = {"params": {"truth": "/d/truth/c00", "against": "/x", "iou": 0.5}}
    with pytest.raises(ValueError, match="has no ground truth"):
        sweeps.score_spec(held, "/out", "/d/images/c00", "/d/images/c25")
    (tmp_path / "truth" / "c25").mkdir(parents=True)
    moved = {"params": {"truth": str(tmp_path / "truth" / "c00")}}
    got = sweeps.score_spec(moved, "/out", "/d/c00", "/d/c25")
    assert got["params"]["truth"] == str(tmp_path / "truth" / "c25")
    with pytest.raises(ValueError, match="which ground truth goes with c25 is not known"):
        sweeps.score_spec({"params": {"truth": "/t/all"}}, "/out", "/d/c00", "/d/c25")
    same = sweeps.score_spec(held, "/out", None, None)
    assert same == {
        "input": "/out",
        "variant": None,
        "params": {"truth": "/d/truth/c00", "iou": 0.5},
    }


def test_a_sweep_reads_conditions_of_other_names(tmp_path):
    assert sweeps._series("folder", {"a": ["X", "Y"], "b": ["Z"]}, ["X", "Y"], None) == (
        ["X", "Y", "Z"],
        {},
    )
    assert sweeps._series("folder", {"a": ["X"]}, ["X"], ["X"]) == (["X"], {})
    assert sweeps.read_scores(tmp_path, 0.0) == []
    assert sweeps.shown_value(sweeps.FOLDER_PARAM, "/a/b") == "b"
    assert sweeps._places(sweeps.FOLDER_PARAM, ["/d/c10", "/d/c2"])[2] == ["c2", "c10"]
    # folders named by dose in mixed units, by quantity (gen-engine S20)
    doses = ["/d/Control", "/d/1 µM", "/d/10 µM", "/d/100 nM"]
    assert sweeps._places(sweeps.FOLDER_PARAM, doses)[2] == ["Control", "100 nM", "1 µM", "10 µM"]
    # two folders of one name in two places: reading order of their paths
    assert sweeps._places(sweeps.FOLDER_PARAM, ["/e/x", "/d/x"])[1] == ["/d/x", "/e/x"]
    choice = Param(name="m", label="M", help="", kind="choice", choices=["a"])
    assert sweeps._places(choice, ["z", "a"]) == ("choice", ["a", "z"], ["a", "z"])


def test_a_measure_the_board_does_not_test_claims_no_trend(tmp_path, monkeypatch):
    import types

    import pandas as pd

    outputs = {"per_sample": "per_sample.csv", "comparisons": "tests.csv"}
    monkeypatch.setattr(sweep_read, "run_record", lambda folder: {"tool": "quant3d"})
    monkeypatch.setattr(sweep_read, "analysis", lambda tool: types.SimpleNamespace(outputs=outputs))
    # six conditions of one sample each: a perfect order (exact p 2/720), yet no pairwise test
    groups = [f"d{i}" for i in range(6)]
    found = [0, 2, 1, 4, 3, 5]
    table = pd.DataFrame({"condition": groups, "vf": range(6), "n_obj": found})
    table.to_csv(tmp_path / "per_sample.csv", index=False)
    nan = float("nan")
    tests = [
        {"metric": "vf", "group_a": "d0", "group_b": "d1", "cliffs_delta": nan, "p": nan, "q": nan},
        {
            "metric": "n_obj",
            "group_a": "d0",
            "group_b": "d5",
            "cliffs_delta": -1,
            "p": 0.5,
            "q": 0.5,
        },
    ]
    pd.DataFrame(tests).to_csv(tmp_path / "tests.csv", index=False)
    read = sweeps.read_run(tmp_path, 1.0, groups, ["vf", "n_obj"])
    trends = {t.measure: t for t in read["trends"]}
    assert trends["vf"].rho == pytest.approx(1.0)
    assert trends["vf"].p is None and trends["vf"].q is None
    exact = stats_trend.spearman_trend([[v] for v in found])["p"]
    assert trends["n_obj"].p == pytest.approx(exact)


@pytest.mark.parametrize(
    ("depths", "z", "read"),
    [
        ([470.4, 470.4, 475.2, 480.0], [4.8] * 4, False),  # two z-steps apart: refused
        ([475.2, 475.2, 480.0, 480.0], [4.8] * 4, True),  # one z-step: one depth
        ([100.0, 100.0, 120.0, 120.0], None, False),  # no z-step known: beyond 1 %
    ],
)
def test_a_full_depth_trend_follows_the_runs_same_depth_rule(
    tmp_path, monkeypatch, depths, z, read
):
    # Regression (r13 walk-1 M-d): Sweep read a full-depth trend across stacks of
    # different depths, which the run itself refuses to compare ("depths differ")
    import types

    import pandas as pd

    outputs = {"per_sample": "per_sample.csv", "comparisons": "tests.csv"}
    monkeypatch.setattr(sweep_read, "run_record", lambda folder: {"tool": "depth"})
    monkeypatch.setattr(sweep_read, "analysis", lambda tool: types.SimpleNamespace(outputs=outputs))
    groups = ["A", "A", "B", "C"]
    # full depth other than the window: never its twin (r15 correctness N4)
    table = {"group": groups, "role": "primary", "auc_normalized_full": [1.5, 2.5, 3.5, 4.5]}
    table |= {"auc_normalized_0_100um": [1.0, 2.0, 3.0, 4.0], "window_covered_um_full": depths}
    table |= {"voxel_z_um": z} if z else {}
    # an extra field of another depth is not a sample: it never decides the rule
    extra = {
        "group": ["C"],
        "role": "aux",
        "auc_normalized_full": [9.0],
        "window_covered_um_full": [900.0],
    }
    pd.concat([pd.DataFrame(table), pd.DataFrame(extra)]).to_csv(
        tmp_path / "per_sample.csv", index=False
    )
    test = {
        "metric": "auc_normalized",
        "group_a": "A",
        "group_b": "B",
        "cliffs_delta": -1,
        "p": 0.3,
        "q": 0.3,
    }
    pd.DataFrame([{**test, "window": "full"}, {**test, "window": "0_100um"}]).to_csv(
        tmp_path / "tests.csv", index=False
    )
    measures = ["auc_normalized_full", "auc_normalized_0_100um"]
    trends = {
        t.measure: t for t in sweeps.read_run(tmp_path, 1.0, ["A", "B", "C"], measures)["trends"]
    }
    assert (
        trends["auc_normalized_0_100um"].p is not None
        and trends["auc_normalized_0_100um"].reason is None
    )
    full = trends["auc_normalized_full"]
    if read:
        assert full.rho is not None and full.p is not None and full.reason is None
    else:
        assert (full.rho, full.p, full.q, full.reason) == (None, None, None, sweeps.DEPTHS_DIFFER)


def test_a_twins_trend_is_not_read_and_says_which_measure_was_tested(tmp_path, monkeypatch):
    # Regression (r15 correctness N4): a window whose stacks hold the very values of the
    # one before it in the run's columns is tested once by the run; its trend at a sweep
    # value is not read either, and says why, as the run's tests do
    import types

    import pandas as pd

    outputs = {"per_sample": "per_sample.csv", "comparisons": "tests.csv"}
    monkeypatch.setattr(sweep_read, "run_record", lambda folder: {"tool": "depth"})
    monkeypatch.setattr(sweep_read, "analysis", lambda tool: types.SimpleNamespace(outputs=outputs))
    values = [1.0, 2.0, 3.0, 4.0]
    table = {"group": ["A", "A", "B", "C"], "role": "primary"}
    table |= {"auc_normalized_0_100um": values, "auc_normalized_full": values}
    pd.DataFrame(table).to_csv(tmp_path / "per_sample.csv", index=False)
    test = {"metric": "auc_normalized", "group_a": "A", "group_b": "B", "cliffs_delta": -1}
    rows = [{**test, "window": "0_100um", "p": 0.3, "q": 0.3, "reason": ""}]
    rows += [{**test, "window": "full", "p": None, "q": None, "reason": "same values as 0_100um"}]
    pd.DataFrame(rows).to_csv(tmp_path / "tests.csv", index=False)
    # the sweep's own order puts full depth first: the run's columns decide which is the twin
    measures = ["auc_normalized_full", "auc_normalized_0_100um"]
    trends = {
        t.measure: t for t in sweeps.read_run(tmp_path, 1.0, ["A", "B", "C"], measures)["trends"]
    }
    first, twin = trends["auc_normalized_0_100um"], trends["auc_normalized_full"]
    assert first.p is not None and first.q == first.p and first.reason is None
    assert (twin.rho, twin.p, twin.q) == (None, None, None)
    assert twin.reason == "same values as auc_normalized_0_100um"


def write_run(folder: Path, rows: dict, settings: dict, **nested) -> Path:
    """A finished 2D run's folder as the GUI reads it back: its record (``settings`` at
    its top, as a folder analysis records them), per-file table and tests."""
    import pandas as pd

    (folder / "plots").mkdir(parents=True)
    report.write_run_config(folder, settings, nested, tool="quant2d")
    pd.DataFrame(rows).to_csv(folder / "per_file.csv", index=False)
    test = {"metric": "n_components", "condition_a": "A", "condition_b": "B"}
    test.update({"cliffs_delta": 1.0, "p_value": 0.01, "q_value": 0.01})
    pd.DataFrame([test]).to_csv(folder / "plots" / "pvalues.csv", index=False)
    return folder


ROWS = {
    "file": ["a1.tif", "a2.tif", "b1.tif", "b2.tif"],
    "condition": ["A", "A", "B", "B"],
    "n_components": [1, 2, 5, 6],
}
# three conditions: the fewest a trend is tested over (`stats_trend.MIN_GROUPS`)
ROWS3 = {
    "file": [*ROWS["file"], "c1.tif", "c2.tif"],
    "condition": [*ROWS["condition"], "C", "C"],
    "n_components": [*ROWS["n_components"], 8, 9],
}


def repeat_of(parent: Path, folder: Path, setting: str, value, created: float = 1.0) -> Job:
    sweep = {"setting": setting, "value": value, "parent": str(parent)}
    return Job(
        id=folder.name,
        kind="quant2d",
        label="",
        created=created,
        status="succeeded",
        output_dir=str(folder),
        sweep=sweep,
    )


def test_the_original_run_is_read_at_the_value_it_used_not_the_default(tmp_path):
    """An experiment's 2D run records its conditions under ``resolved`` and its settings at
    the top of its record: the original run is the value it used (Otsu), never the default."""
    groups = [{"name": "B", "stacks": []}, {"name": "A", "stacks": []}]
    parent = write_run(tmp_path / "run", ROWS, {"threshold": "otsu"}, resolved={"groups": groups})
    child = write_run(tmp_path / "run li", ROWS, {"threshold": "li"}, resolved={"groups": groups})
    body = sweeps.sweep_summary(parent, [repeat_of(parent, child, "threshold", "li")])
    own = next(r for r in body.runs if r.parent)
    assert body.names[int(own.value)].startswith("Otsu")
    assert [r.setting_value for r in body.runs] == ["otsu", "li"]
    assert body.conditions == ["B", "A"]  # the experiment's own order, from resolved


def test_a_value_repeated_again_is_read_once_from_its_newest_run(tmp_path):
    parent = write_run(tmp_path / "run", ROWS, {"threshold_scale": 1.0})
    gone = repeat_of(parent, tmp_path / "gone", "threshold_scale", 0.8, created=1.0)
    gone = gone.model_copy(update={"status": "cancelled"})
    again = write_run(tmp_path / "again", ROWS, {"threshold_scale": 0.8})
    newest = repeat_of(parent, again, "threshold_scale", 0.8, created=2.0)
    body = sweeps.sweep_summary(parent, [gone, newest])
    assert [(r.value, r.status) for r in body.runs] == [(0.8, "succeeded"), (1.0, "succeeded")]


def test_a_repeat_that_stopped_on_an_error_is_never_read_as_a_result(tmp_path):
    """Regression (r11 R5b): a repeat that crashed after writing its per-sample table
    (its record still the marker of a run under way) was read as a value of the sweep,
    and its missing tests as "no difference". It is failed, with why, and not read; a
    failed run that finished its tables (it left a stack out) is still read."""
    parent = write_run(tmp_path / "run", ROWS, {"threshold_scale": 1.0})
    crashed = write_run(tmp_path / "crashed", ROWS, {"threshold_scale": 0.8})
    report.mark_output_dir(crashed, "quant2d")  # stopped before its record was written
    job = repeat_of(parent, crashed, "threshold_scale", 0.8)
    job = job.model_copy(update={"status": "failed", "error": "TypeError: Invalid value"})
    partial = write_run(tmp_path / "partial", ROWS, {"threshold_scale": 1.2})
    left = repeat_of(parent, partial, "threshold_scale", 1.2).model_copy(
        update={"status": "failed"}
    )
    body = sweeps.sweep_summary(parent, [job, left])
    assert sorted({m.value for m in body.means}) == [1.0, 1.2]
    assert all(c.value != 0.8 for c in body.contrasts)
    failed = {r.value: r for r in body.runs if r.status == "failed"}
    assert failed[0.8].reason == "TypeError: Invalid value"
    assert failed[1.2].reason is None  # read: its tables are whole
    # a failed run that said no error still says why it is not read, one that wrote no record too
    never = repeat_of(parent, tmp_path / "never", "threshold_scale", 0.6)
    quiet = [j.model_copy(update={"status": "failed", "error": None}) for j in (job, never)]
    body = sweeps.sweep_summary(parent, quiet)
    assert [r.reason for r in body.runs if r.status == "failed"] == [sweeps.STOPPED] * 2


def test_a_measure_tested_separately_is_swept_in_its_own_family(tmp_path):
    """Regression (r14 walk-3 R14-1): a sweep showed the main measures only, so a
    secondary measure whose conclusion reverses at another value was never shown. It is
    read too, named apart, its trend's q corrected in its own family as the run's tests."""
    import pandas as pd

    rows3 = {**ROWS3, "dead": [9, 8, 5, 4, 2, 1]}
    parent = write_run(tmp_path / "run", rows3, {"threshold_scale": 1.0})
    child = write_run(tmp_path / "low", rows3, {"threshold_scale": 0.8})
    test = {"condition_a": "A", "condition_b": "B", "cliffs_delta": 1.0}
    tests = [
        {**test, "metric": "n_components", "p_value": 0.01, "q_value": 0.01, "family": "main"},
        {**test, "metric": "dead", "p_value": 0.02, "q_value": 0.02, "family": "secondary"},
        {**test, "metric": "absent", "p_value": 0.5, "q_value": 0.5, "family": "secondary"},
    ]
    for run in (parent, child):
        pd.DataFrame(tests).to_csv(run / "plots" / "pvalues.csv", index=False)
    body = sweeps.sweep_summary(parent, [repeat_of(parent, child, "threshold_scale", 0.8)])
    assert body.measures == ["n_components", "dead"] and body.separate == ["dead"]
    assert {c.measure for c in body.contrasts} == {"n_components", "dead"}
    # each family is corrected on its own: one trend in each, so q equals p in each
    for t in body.trends:
        assert t.p is not None and t.q == pytest.approx(t.p)
    # a run without families (or without a comparisons table) has nothing apart
    assert sweeps.separate_of(tmp_path / "none", "quant2d", ["dead"], []) == []


def test_time_points_counted_as_samples_are_never_tested_in_a_sweep(tmp_path, monkeypatch):
    """A run that counted a time-lapse's time points as samples: its tests and trends are
    pseudo-replicated, so the sweep reads none of them, and says why with the files."""
    import pandas as pd

    rows = {
        "file": ["a.tif [t 1]", "a.tif [t 2]", "b.tif [t 1]", "b.tif [t 2]", "c.tif [t 1]"],
        "condition": ["A", "A", "B", "B", "B"],
        "n_components": [1, 2, 5, 6, 7],
    }
    note = {"code": "time_points_as_samples", "text": "a.tif: its 2 time points are 2 samples"}
    parent = write_run(tmp_path / "run", rows, {"threshold_scale": 1.0}, notes=[note])
    child = write_run(tmp_path / "rep", rows, {"threshold_scale": 0.8}, notes=[note])
    body = sweeps.sweep_summary(parent, [repeat_of(parent, child, "threshold_scale", 0.8)])
    assert body.contrasts and all(c.p is None and c.q is None for c in body.contrasts)
    assert body.trends and all(t.p is None and t.q is None for t in body.trends)
    assert body.files == {"A": 1, "B": 2}
    assert body.untested and "repeated measures of one file" in body.untested
    clean = write_run(tmp_path / "clean", ROWS3, {"threshold_scale": 1.0})
    read = sweeps.read_run(clean, 1.0, ["A", "B", "C"], ["n_components"])
    assert read["contrasts"][0].q == 0.01 and read["trends"][0].method == "exact"
    # two conditions are their comparison, never a trend
    assert sweeps.read_run(clean, 1.0, ["A", "B"], ["n_components"])["trends"][0].p is None
    # a preview's permutation p that no arrangement reached is labelled an upper bound
    bound = {"rho": 1.0, "p": 2e-5, "n": 4, "p_method": "permutation", "p_bound": True}
    work = []
    sweep_read._batch_trend.cache_clear()  # the same samples were counted above
    monkeypatch.setattr(
        sweep_read, "spearman_trend", lambda samples, max_work: work.append(max_work) or bound
    )
    read = sweeps.read_run(clean, 1.0, ["A", "B", "C"], ["n_components"])
    assert read["trends"][0].method == "permutation, upper bound"
    # Regression (corr L2): a finished run counts as a batch run does, not as a preview
    assert work == [stats_trend.SPEARMAN_BATCH_MAX_WORK]
    # a table that names no file (a manifest analysis's) has no files to count
    assert sweeps.files_per_condition(pd.DataFrame({"group": ["A"]}), "group") == {}


def test_a_run_whose_data_folder_moved_asks_where_it_is_and_keeps_what_it_left_out(env, tmp_path):
    # Regression (paper M4, ood M9): a repeat of a manifest run whose stacks moved
    # started anyway and failed with the manifest's raw error; and a repeat lost the stacks
    # the run left out, so its record and Methods said nothing of them
    settings = GuiSettings.create([tmp_path], tmp_path / "work2")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    jobs = c.app.state.jobs
    out = tmp_path / "out" / "gels"
    left = env["paths"]["a2"]
    r = c.post(
        "/api/jobs",
        json={
            "kind": "domains",
            "label": "Gels",
            "manifest": domains_manifest(env["paths"]),
            "output_dir": str(out),
            "confirm_output": str(out),
            "left_out": [left],
            "left_out_why": {left: "left out by you"},
        },
    )
    assert r.status_code == 201, r.text
    parent = finished(jobs, r.json()["id"])
    moved = env["root"].rename(tmp_path / "data moved")
    said = c.get(f"/api/jobs/{parent.id}/sweep/folder").json()
    assert said["missing"] == str(env["root"]) and said["folder"] is None
    assert said["refused"] == (
        f"the 2 stacks and 1 blank this run read in “{env['root'].name}” are no longer there: "
        "choose where that folder is now"
    )
    body = {"setting": "enrich", "values": [2.0]}
    # a folder chosen that does not hold them, or one the app may not read, is said
    elsewhere = {"input": str(tmp_path / "out")}
    said = c.get(f"/api/jobs/{parent.id}/sweep/folder", params=elsewhere).json()
    # Regression (r13 walk-6 M3, M4): a wrong folder was a dead end (no way to choose again),
    # and the blank the conditions share was counted once per condition
    assert said["refused"].endswith(
        "3 files this run read are not in “out” either (first: a1.tif): choose another folder"
    )
    assert said["missing"] == str(env["root"])
    outside = c.get(f"/api/jobs/{parent.id}/sweep/folder", params={"input": "/"}).json()
    assert outside["refused"] and outside["missing"] is None
    refused = c.post(f"/api/jobs/{parent.id}/sweep", json=body)
    assert refused.status_code == 422 and "no longer there" in refused.text
    assert c.get(f"/api/jobs/{parent.id}/sweep/folder", params={"input": str(moved)}).json() == {
        "folder": None,
        "why": None,
        "refused": None,
        "missing": None,
    }
    wrong = c.post(
        f"/api/jobs/{parent.id}/sweep", json={**body, "input_dir": str(tmp_path / "out")}
    )
    assert wrong.status_code == 422 and "not in “out” either (first: a1.tif)" in wrong.text
    r = c.post(f"/api/jobs/{parent.id}/sweep", json={**body, "input_dir": str(moved)})
    assert r.status_code == 201, r.text
    [child] = r.json()
    held = json.loads((jobs.dir(child["id"]) / "manifest.json").read_text())
    assert [st["path"] for g in held["groups"] for st in g["stacks"]] == [
        str(moved / "A" / "a1.tif"),
        str(moved / "B" / "b1.tif"),
    ]
    assert {g["background"] for g in held["groups"]} == {str(moved / "blank.tif")}
    assert child["left_out"] == [left] and child["left_out_why"] == {left: "left out by you"}
    record = json.loads(
        (Path(finished(jobs, child["id"]).output_dir) / "run_config.json").read_text()
    )
    assert record["left_out_why"] == {left: "left out by you"}


def test_running_again_a_run_whose_data_folder_moved_asks_where_it_is_first(env, tmp_path):
    # Regression (r13 walk-2 M1): "Run again" of a run whose input folder had moved
    # started a job that failed on the manifest's raw clauses, each path in full
    settings = GuiSettings.create([tmp_path], tmp_path / "work2")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    jobs = c.app.state.jobs
    manifest_run = jobs.submit("domains", {"manifest": domains_manifest(env["paths"])}, None, "M")
    finished(jobs, manifest_run.id)
    blank = {"leave_out": [env["paths"]["blank"]]}
    folder_run = jobs.submit("quant3d", {"input_dir": str(env["root"]), "params": blank}, None, "F")
    finished(jobs, folder_run.id)
    moved = env["root"].rename(tmp_path / "data moved")
    for run in (manifest_run, folder_run):
        r = c.post(f"/api/jobs/{run.id}/rerun", json={"skip": []})
        assert r.status_code == 409, r.text
        detail = r.json()["detail"]
        assert detail["reason"] == "inputs_moved" and detail["folder"] == str(env["root"])
    # nothing was started on the folder that is gone
    assert len(jobs.list()) == 2
    # the folder chosen that does not hold them is said by its name
    wrong = c.post(
        f"/api/jobs/{manifest_run.id}/rerun",
        json={"skip": [], "input_dir": str(tmp_path / "work2")},
    )
    assert wrong.status_code == 422 and "not in “work2” either" in wrong.text
    r = c.post(f"/api/jobs/{manifest_run.id}/rerun", json={"skip": [], "input_dir": str(moved)})
    assert r.status_code == 201, r.text
    held = json.loads((jobs.dir(r.json()["id"]) / "spec.json").read_text())["manifest"]
    assert {g["background"] for g in held["groups"]} == {str(moved / "blank.tif")}
    r = c.post(f"/api/jobs/{folder_run.id}/rerun", json={"skip": [], "input_dir": str(moved)})
    assert r.status_code == 201, r.text
    spec = json.loads((jobs.dir(r.json()["id"]) / "spec.json").read_text())
    assert spec["input_dir"] == str(moved)
    # the blank it left out is left out where it is now
    assert spec["params"]["leave_out"] == [str(moved / "blank.tif")]
    assert finished(jobs, r.json()["id"]).status == "succeeded"


def test_a_finished_values_trend_is_counted_once_however_often_the_sweep_is_read(
    tmp_path, monkeypatch
):
    # Regression (corr M2): every poll of the Sweep view counted each value's exact trend
    # again (37-54 s for a 7-condition sweep); the same samples are counted once
    import pandas as pd

    calls = []
    real = sweep_read.spearman_trend

    def counted(samples, max_work):
        calls.append(1)
        return real(samples, max_work=max_work)

    monkeypatch.setattr(sweep_read, "spearman_trend", counted)
    sweep_read._batch_trend.cache_clear()
    parent = write_run(tmp_path / "run", ROWS3, {"threshold_scale": 1.0})
    child = write_run(tmp_path / "rep", ROWS3, {"threshold_scale": 0.8})
    jobs = [repeat_of(parent, child, "threshold_scale", 0.8)]
    first = sweeps.sweep_summary(parent, jobs)
    assert len(calls) == 1  # the two values' samples are the same: one count
    assert sweeps.sweep_summary(parent, jobs) == first
    assert len(calls) == 1
    # new values (a repeat run again) are counted
    pd.DataFrame({**ROWS3, "n_components": [9, 7, 2, 1, 1, 0]}).to_csv(
        child / "per_file.csv", index=False
    )
    again = sweeps.sweep_summary(parent, jobs)
    assert len(calls) == 2 and again.trends != first.trends


def test_a_finished_values_trend_is_kept_for_the_next_launch(tmp_path, monkeypatch):
    # Regression (corr M7): the in-memory count was lost at every restart, so a Sweep took ~50 s
    # to open cold; the count is kept in the app's own folder and read back
    calls = []
    real = sweep_read.spearman_trend

    def counted(samples, max_work):
        calls.append(1)
        return real(samples, max_work=max_work)

    monkeypatch.setattr(sweep_read, "spearman_trend", counted)
    sweep_read._batch_trend.cache_clear()
    parent = write_run(tmp_path / "run", ROWS3, {"threshold_scale": 1.0})
    child = write_run(tmp_path / "rep", ROWS3, {"threshold_scale": 0.8})
    jobs = [repeat_of(parent, child, "threshold_scale", 0.8)]
    cache = tmp_path / "work" / sweeps.TREND_CACHE
    first = sweeps.sweep_summary(parent, jobs, cache=cache)
    assert len(calls) == 1 and len(list(cache.glob("*.json"))) == 1
    sweep_read._batch_trend.cache_clear()  # a new launch: nothing in memory
    assert sweeps.sweep_summary(parent, jobs, cache=cache) == first and len(calls) == 1
    # an unreadable entry is counted again; an unwritable cache only costs the count
    for f in cache.glob("*.json"):
        f.write_text("not json")
    sweep_read._batch_trend.cache_clear()
    assert sweeps.sweep_summary(parent, jobs, cache=cache) == first and len(calls) == 2
    blocked = tmp_path / "file"
    blocked.write_text("")
    sweep_read._batch_trend.cache_clear()
    assert sweeps.sweep_summary(parent, jobs, cache=blocked / "sub") == first and len(calls) == 3


def test_a_sweep_opens_at_once_its_exact_trend_counts_made_in_the_background(tmp_path, monkeypatch):
    # Regression (r13 corr M7): the first open of a new sweep waited on every value's exact
    # count (118 s on a loaded machine); it now opens with a preview's p, labelled pending,
    # and reads the exact count once it is made
    import threading

    gate = threading.Event()
    counted = []
    exact = {"rho": 0.9, "p": 0.001, "n": 6, "p_method": "exact", "p_bound": False}
    quick = {"rho": 0.9, "p": 0.002, "n": 6, "p_method": stats_trend.SPEARMAN_PERMUTATION}

    def batch(samples):
        gate.wait(5)
        counted.append(samples)
        return exact

    monkeypatch.setattr(sweep_read, "_batch_trend", batch)
    monkeypatch.setattr(sweep_read, "spearman_trend", lambda samples, max_work: quick)
    parent = write_run(tmp_path / "run", ROWS3, {"threshold_scale": 1.0})
    child = write_run(tmp_path / "rep", ROWS3, {"threshold_scale": 0.8})
    jobs = [repeat_of(parent, child, "threshold_scale", 0.8)]
    cache = tmp_path / "work" / sweeps.TREND_CACHE
    first = sweeps.sweep_summary(parent, jobs, cache=cache, background=True)
    assert first.pending and {t.method for t in first.trends} == {
        "permutation, exact count pending"
    }
    # read again while the count runs: the same count is never started twice
    assert sweeps.sweep_summary(parent, jobs, cache=cache, background=True).pending
    gate.set()
    sweep_read._COUNTER.submit(lambda: None).result()  # the one counter has finished its queue
    assert len(counted) == 1
    done = sweeps.sweep_summary(parent, jobs, cache=cache, background=True)
    assert not done.pending and {(t.p, t.method) for t in done.trends} == {(0.001, "exact")}
    # a preview p that is already the batch count's own (exact, or scipy's t) is kept at once
    monkeypatch.setattr(sweep_read, "spearman_trend", lambda samples, max_work: exact)
    other = tmp_path / "work2"
    assert not sweeps.sweep_summary(parent, jobs, cache=other, background=True).pending
    assert len(list(other.glob("*.json"))) == 1 and len(counted) == 1


def test_a_value_reads_its_runs_kruskal_wallis_tests(tmp_path):
    # Regression (corr M2): a sweep ignored the test across all conditions, so a value
    # whose conditions differ overall with no clear pair read as "no difference"
    import pandas as pd

    rows = {
        "file": [f"{c}{i}.tif" for c in "ABC" for i in range(2)],
        "condition": [c for c in "ABC" for _ in range(2)],
        "n_components": [1, 2, 5, 6, 9, 10],
    }
    run = write_run(tmp_path / "run", rows, {"threshold_scale": 1.0})
    omnibus = [
        {"metric": "n_components", "H": 4.6, "p": 0.004, "q": 0.004, "p_is_upper_bound": False},
        {"metric": "other", "H": 1.0, "p": 0.5, "q": 0.5, "p_is_upper_bound": True},
    ]
    pd.DataFrame(omnibus).to_csv(run / "plots" / "omnibus.csv", index=False)
    read = sweeps.read_run(run, 1.5, ["A", "B", "C"], ["n_components"])
    assert [o.model_dump() for o in read["omnibus"]] == [
        {
            "value": 1.5,
            "measure": "n_components",
            "h": 4.6,
            "p": 0.004,
            "q": 0.004,
            "p_bound": False,
        }
    ]
    # time points counted as samples: no test read, as the pairs
    note = {"code": "time_points_as_samples", "text": "A0.tif: its 2 time points are 2 samples"}
    report.write_run_config(run, {"threshold_scale": 1.0}, {"notes": [note]}, tool="quant2d")
    pseudo = sweeps.read_run(run, 1.5, ["A", "B", "C"], ["n_components"])
    assert pseudo["omnibus"][0].p is None and pseudo["omnibus"][0].q is None
    # a run of two conditions wrote none
    two = write_run(tmp_path / "two", ROWS, {"threshold_scale": 1.0})
    assert sweeps.read_run(two, 1.0, ["A", "B"], ["n_components"])["omnibus"] == []


def test_an_experiment_whose_conditions_are_its_folders_is_a_folder_run(tmp_path):
    """An experiment's conditions that are exactly its folder's own (each subfolder's
    stacks, under its name) are the folder analysis: it can be repeated on the folders
    beside it; conditions chosen or named otherwise cannot."""
    root = tmp_path / "data"
    for sub in ("A", "B"):
        (root / sub).mkdir(parents=True)
    paths = {n: write_stack(root / n[0].upper() / f"{n}.tif", droplets(i)) for i, n in enumerate(["a1", "a2", "b1"])}  # fmt: skip
    blank = write_stack(root / "B" / "blank.tif", droplets(0))
    groups = [
        {"name": "A", "stacks": [{"path": paths["a1"]}, {"path": paths["a2"]}]},
        {"name": "B", "stacks": [{"path": paths["b1"]}]},
    ]
    held = {"input_dir": str(root), "groups": groups, "params": {"leave_out": [blank]}}
    assert sweeps.whole_folder("quant3d", held)
    assert not sweeps.whole_folder("quant3d", {**held, "params": {}})  # the blank not chosen
    assert not sweeps.whole_folder("quant3d", {**held, "groups": groups[:1]})
    renamed = [{**groups[0], "name": "Gel"}, groups[1]]
    assert not sweeps.whole_folder("quant3d", {**held, "groups": renamed})
    assert not sweeps.whole_folder("quant3d", {**held, "input_dir": str(tmp_path / "nope")})
    assert not sweeps.whole_folder("quant3d", {"groups": groups})  # no folder recorded
    assert sweeps.whole_folder("quant3d", {"input_dir": str(root)})
    # by file name, the folder's replicates by the package's rule (gen-engine S17)
    (flat := tmp_path / "flat").mkdir()
    named = {n: write_stack(flat / f"{n}.tif", droplets(i)) for i, n in enumerate(["G_1", "G_2", "H_1", "H_2"])}  # fmt: skip
    by_name = [
        {"name": "G", "stacks": [{"path": named["G_1"]}, {"path": named["G_2"]}]},
        {"name": "H", "stacks": [{"path": named["H_1"]}, {"path": named["H_2"]}]},
    ]
    params = {"condition_from": "filename"}
    assert sweeps.whole_folder("quant3d", {"input_dir": str(flat), "groups": by_name, "params": params})  # fmt: skip


def test_the_folders_a_run_can_be_repeated_on(env):
    c = env["client"]
    jobs = c.app.state.jobs
    root, p = env["root"], env["paths"]
    run = jobs.submit("quant3d", {"input_dir": str(root), "params": {}}, None, "q")
    r = c.get(f"/api/jobs/{run.id}/sweep/folder")
    assert r.status_code == 200 and r.json() == {
        "folder": str(root),
        "why": None,
        "refused": None,
        "missing": None,
    }
    groups = [{"name": "A", "stacks": [{"path": p["a1"]}]}]
    chosen = jobs.submit("quant3d", {"input_dir": str(root), "groups": groups}, None, "g")
    why = c.get(f"/api/jobs/{chosen.id}/sweep/folder").json()
    assert why["folder"] is None and "chosen in the experiment" in why["why"]
    domains = jobs.submit("domains", {"manifest": two_by_two(p), "params": {}}, None, "d")
    assert c.get(f"/api/jobs/{domains.id}/sweep/folder").json()["folder"] is None
    assert c.get("/api/jobs/nope/sweep/folder").status_code == 404
    (jobs.dir(chosen.id) / "spec.json").unlink()  # a run from before its settings were kept
    gone = c.get(f"/api/jobs/{chosen.id}/sweep/folder").json()
    assert gone["why"] == "this run's settings are gone"
    # an experiment of the whole of folder A: repeated on B as the folder analysis
    whole = [{"name": "A", "stacks": [{"path": p["a1"]}, {"path": p["a2"]}]}]
    exp = jobs.submit("quant3d", {"input_dir": str(root / "A"), "groups": whole}, None, "w")
    assert c.get(f"/api/jobs/{exp.id}/sweep/folder").json()["folder"] == str(root / "A")
    asked = {"setting": "input_dir", "values": [str(root / "B")]}
    r = c.post(f"/api/jobs/{exp.id}/sweep", json=asked)
    assert r.status_code == 201, r.text
    child = r.json()[0]
    spec = json.loads((jobs.dir(child["id"]) / "spec.json").read_text())
    assert spec["input_dir"] == str(root / "B") and "groups" not in spec
    for j in (run, chosen, domains, exp, jobs.get(child["id"])):
        jobs.cancel(j.id)

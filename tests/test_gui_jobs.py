"""GUI jobs (real CLI subprocesses), manifests and results API."""

from __future__ import annotations

import io
import json
import os
import stat
import sys
import time
import zipfile
from pathlib import Path

import pandas as pd
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.jobs import Job, JobManager, _measured, count_stacks, option_args  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import domains_manifest, make_tree  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # subprocesses import this checkout
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"root": root, "paths": paths, "client": client, "settings": settings}


def test_domains_job_runs_the_cli_and_streams(env):
    c, p = env["client"], env["paths"]
    out = env["root"] / "results"
    r = c.post(
        "/api/jobs",
        json={
            "kind": "domains",
            "manifest": domains_manifest(p),
            "output_dir": str(out),
            "confirm_output": str(out),  # the user agreed to write beside the stacks
            "label": "Agar",
            "params": {"workers": "1"},  # a job option beside the manifest
        },
    )
    assert r.status_code == 201, r.text
    job = r.json()
    assert job["total"] == 2 and job["label"] == "Agar"
    events = c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1}).text
    assert "event: job" in events and '"succeeded"' in events and "event: log" in events
    final = c.get(f"/api/jobs/{job['id']}").json()
    assert final["status"] == "succeeded" and final["done"] == 2 and final["returncode"] == 0
    per = pd.read_csv(out / "domains_per_stack.csv")
    assert list(per["n_domains"]) == [0, 2]
    log = c.get(f"/api/jobs/{job['id']}/log").json()
    assert "Outputs written to" in log["text"] and log["offset"] > 0
    assert (
        c.get(f"/api/jobs/{job['id']}/log", params={"offset": log["offset"]}).json()["text"] == ""
    )
    assert [j["id"] for j in c.get("/api/jobs").json()] == [job["id"]]
    run = c.get("/api/run", params={"path": str(out)}).json()
    assert run["tool"] == "domains" and any(
        f["name"] == "domains_per_stack.csv" for f in run["files"]
    )
    # a finished job cannot be cancelled again
    assert c.post(f"/api/jobs/{job['id']}/cancel").json()["status"] == "succeeded"


def test_quant3d_job_and_failures(env):
    c, root = env["client"], env["root"]
    params = {
        "threshold": "otsu",
        "no_overlays": True,
        "no_plots": False,
        "no_skeleton": False,
        "prune": False,
        "channel": "",
    }
    r = c.post(
        "/api/jobs", json={"kind": "quant3d", "input_dir": str(root / "B"), "params": params}
    )
    assert r.status_code == 201, r.text
    job = env["client"].app.state.jobs.wait(r.json()["id"], timeout=300)
    assert job.status == "succeeded", c.get(f"/api/jobs/{job.id}/log").json()["text"]
    assert (env["settings"].workdir / "jobs" / job.id / "output" / "per_file.csv").exists()
    (root / "empty").mkdir()
    bad = c.post("/api/jobs", json={"kind": "quant3d", "input_dir": str(root / "empty")}).json()
    failed = env["client"].app.state.jobs.wait(bad["id"], timeout=120)
    assert failed.status == "failed" and "No volume files" in failed.error
    assert job.record and not failed.record  # only a run that recorded itself wrote results
    assert not job.labels  # it saved no label images
    log = c.get(f"/api/jobs/{failed.id}/log").json()["text"]
    assert "-c quant3d" not in log  # the CLI names itself, not the interpreter flag
    assert c.post("/api/jobs", json={"kind": "quant3d"}).status_code == 400
    assert (
        c.post("/api/jobs", json={"kind": "quant3d", "input_dir": env["paths"]["a1"]}).status_code
        == 404
    )
    assert c.post("/api/jobs", json={"kind": "depth"}).status_code == 400
    invalid = c.post(
        "/api/jobs", json={"kind": "domains", "manifest": {"groups": [], "surface": "x"}}
    )
    assert invalid.status_code == 422
    assert c.get("/api/jobs/nope").status_code == 404


def test_a_run_that_saved_its_objects_says_so(env):
    """A finished 2D or 3D run that saved label images can be compared with."""
    c, root = env["client"], env["root"]
    params = {"no_overlays": True, "no_plots": True, "no_skeleton": True, "save_labels": True}
    r = c.post(
        "/api/jobs", json={"kind": "quant3d", "input_dir": str(root / "B"), "params": params}
    )
    job = c.app.state.jobs.wait(r.json()["id"], timeout=300)
    assert job.status == "succeeded" and job.labels
    assert c.get("/api/jobs").json()[0]["labels"] is True


def test_a_run_that_skipped_files_failed_but_kept_its_record(env):
    c, root = env["client"], env["root"]
    (root / "B" / "broken.tif").write_bytes(b"not a TIFF")
    params = {"no_overlays": True, "no_plots": True, "no_skeleton": True}
    r = c.post(
        "/api/jobs", json={"kind": "quant3d", "input_dir": str(root / "B"), "params": params}
    )
    job = c.app.state.jobs.wait(r.json()["id"], timeout=300)
    assert job.status == "failed" and job.record
    assert c.get("/api/run", params={"path": job.output_dir}).json()["tool"] == "quant3d"


def test_option_args_maps_gui_switches_to_cli_flags():
    args = option_args(
        "quant3d",
        {
            "no_overlays": True,
            "no_skeleton": False,
            "prune": True,
            "threshold": "li",
            "channel": None,
            "overwrite": True,
        },
    )
    assert args == [
        "--threshold",
        "li",
        "--no-skeleton",
        "--prune",
    ]  # "Save overlays" on: no --no-overlays
    assert option_args("quant3d", {"prune": False, "no_overlays": False}) == [
        "--no-overlays",
        "--no-prune",
    ]
    assert option_args("quant2d", {"auto_crop": False}) == ["--no-auto-crop"]
    assert count_stacks("stats", {"input": "t.csv"}) is None


def test_scoring_a_folder_counts_its_label_images(tmp_path):
    # a long scoring run shows its progress: each image is a line as it is scored
    for name in ("a.tif", "b.png", "notes.txt"):
        (tmp_path / name).write_bytes(b"")
    spec = {"input": str(tmp_path), "params": {"batch": True}}
    assert count_stacks("validate", spec) == 2
    assert count_stacks("validate", {"input": str(tmp_path / "a.tif"), "params": {}}) is None


def test_a_folder_run_counts_the_files_its_command_reads(tmp_path):
    # Regression (M3): folder runs showed "0 of 0 stacks" for the whole run.
    (tmp_path / "A").mkdir()
    for name in ("s1.tif", "s1.png", "s2.tif"):  # the PNG is a preview of s1.tif
        (tmp_path / "A" / name).write_bytes(b"x")
    assert count_stacks("quant3d", {"input_dir": str(tmp_path)}) == 2
    assert count_stacks("quant2d", {"input_dir": str(tmp_path)}) == 2
    assert count_stacks("quant2d", {"input_dir": str(tmp_path / "gone")}) == 0
    # a file named like a blank counts unless the run leaves it out
    (tmp_path / "A" / "blank.tif").write_bytes(b"x")
    assert count_stacks("quant3d", {"input_dir": str(tmp_path)}) == 3
    blank = str(tmp_path / "A" / "blank.tif")
    assert (
        count_stacks("quant3d", {"input_dir": str(tmp_path), "params": {"leave_out": [blank]}}) == 2
    )


def test_a_folder_that_cannot_be_listed_has_no_count(tmp_path, monkeypatch):
    from fluorostats import cli_paths

    def refuse(*a):
        raise PermissionError("not allowed")

    monkeypatch.setattr(cli_paths, "find_files", refuse)
    assert count_stacks("quant3d", {"input_dir": str(tmp_path)}) is None


def test_count_workers_follows_the_runs_own_choice(tmp_path, monkeypatch):
    from fluorostats import parallel
    from fluorostats.gui.jobs import count_workers

    stacks = []
    for i in range(3):
        (tmp_path / f"s{i}.tif").write_bytes(b"x" * 10)
        stacks.append({"path": str(tmp_path / f"s{i}.tif")})
    spec = {"manifest": {"groups": [{"stacks": stacks}, {"stacks": [{"label": "no path"}]}]}}
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: 10**12)
    monkeypatch.setattr(parallel.os, "cpu_count", lambda: 8)
    assert count_workers("domains", spec) == 3  # auto: never more than the stacks
    assert count_workers("domains", {**spec, "params": {"workers": "2"}}) == 2
    assert count_workers("domains", {**spec, "params": {"workers": "two"}}) is None
    assert count_workers("quant3d", {"input_dir": str(tmp_path)}) is None


def test_option_args_refuse_free_text_the_command_would_refuse():
    assert option_args("quant3d", {"workers": "2", "tile_grid": "4, 6"}) == [
        "--tile-grid",
        "4, 6",
        "--workers",
        "2",
    ]
    assert option_args("depth", {"workers": "auto"}) == ["--workers", "auto"]
    for workers in ("0", "two", "-1", "2.5"):
        with pytest.raises(ValueError, match="setting workers: must be a positive integer"):
            option_args("quant3d", {"workers": workers})
    for grid in ("5", "5,0", "a,b", "5,5,5"):
        with pytest.raises(ValueError, match="setting tile_grid: must be ROWS,COLUMNS"):
            option_args("quant2d", {"tile_grid": grid})


@pytest.fixture
def sleeper(tmp_path):
    """A stand-in "python" that ignores its arguments and runs for a long time."""
    exe = tmp_path / "slow"
    exe.write_text("#!/bin/sh\necho started\nexec sleep 30\n")
    exe.chmod(exe.stat().st_mode | stat.S_IEXEC)
    return str(exe)


def test_queue_cancel_and_restart_recovery(tmp_path, sleeper):
    jm = JobManager(tmp_path / "w", max_jobs=1, python=sleeper)
    spec = {"input_dir": str(tmp_path)}
    a = jm.submit("quant3d", spec, None, "a")
    b = jm.submit("quant3d", spec, None, "b")
    assert jm.get(a.id).status == "running" and jm.get(b.id).status == "queued"
    assert jm.cancel(b.id).status == "cancelled"  # queued: never started
    assert jm.cancel(a.id).status == "cancelled"
    done = jm.wait(a.id, timeout=20)
    assert done.status == "cancelled" and done.returncode != 0
    assert jm.cancel("nope") is None and jm.log("nope") == ("", 0)
    with pytest.raises(TimeoutError):
        c = jm.submit("quant3d", spec, None, "c")
        jm.wait(c.id, timeout=0.2)
    jm.cancel(c.id)
    jm.wait(c.id, timeout=20)
    # a server restart finds a job still marked running: it is reported interrupted
    stale = jm.dir(a.id) / "job.json"
    stale.write_text(jm.get(a.id).model_copy(update={"status": "running"}).model_dump_json())
    (jm.root / "junk").mkdir()
    (jm.root / "junk" / "job.json").write_text("{not json")
    again = JobManager(tmp_path / "w", python=sys.executable)
    assert again.get(a.id).status == "interrupted" and again.get("junk") is None


def test_manifest_validate_save_load(env):
    c, p, root = env["client"], env["paths"], env["root"]
    ok = c.post(
        "/api/manifests/validate", json={"kind": "domains", "manifest": domains_manifest(p)}
    ).json()
    assert ok == {"ok": True, "problems": []}
    groups = [{"name": "B", "stacks": [{"label": "b1", "path": p["b1"]}]}]
    bad = c.post(
        "/api/manifests/validate",
        json={"kind": "depth", "manifest": {"groups": groups, "reducer": "max"}},
    ).json()
    assert not bad["ok"] and any("reducer" in q for q in bad["problems"])
    single = c.post(
        "/api/manifests/validate", json={"kind": "viability", "manifest": {"groups": "x"}}
    ).json()
    assert not single["ok"] and single["problems"]
    assert (
        c.post("/api/manifests/validate", json={"kind": "quant3d", "manifest": {}}).status_code
        == 400
    )
    saved = c.post(
        "/api/manifests/save",
        json={
            "kind": "domains",
            "manifest": {"groups": []},
            "path": str(root / "m" / "new.json"),
            "confirm_output": str(root / "m"),  # beside the stacks: asked, and agreed
        },
    )
    assert saved.status_code == 200 and json.loads((root / "m" / "new.json").read_text()) == {
        "groups": []
    }
    assert (
        c.post(
            "/api/manifests/save",
            json={"kind": "domains", "manifest": {}, "path": str(root / "x.txt")},
        ).status_code
        == 400
    )
    loaded = c.get("/api/manifests/load", params={"path": p["manifest"]}).json()
    assert (
        loaded["manifest"]["groups"][0]["stacks"][0]["path"] == p["b1"]
    )  # resolved beside the manifest
    (root / "bad.json").write_text("{")
    assert c.get("/api/manifests/load", params={"path": str(root / "bad.json")}).status_code == 422


@pytest.mark.parametrize(
    ("files", "tool"),
    [
        ({"per_file.csv": "file,condition,volume_fraction\n"}, "quant3d"),
        ({"per_file.csv": "file,condition,area_fraction\n"}, "quant2d"),
        ({"auc_per_stack.csv": "stack\n"}, "depth"),
        ({"per_file.csv": "file,condition\n"}, None),
        ({}, None),
    ],
)
def test_an_older_record_without_its_analysis_is_read_from_its_tables(env, files, tool):
    """A v0.9.1 run_config.json names no tool: the analysis is read from the tables in
    its folder, and said to be inferred; the record on disk is untouched."""
    c, root = env["client"], env["root"]
    run = root / "older"
    run.mkdir()
    (run / "run_config.json").write_text(json.dumps({"input_dir": "/d", "no_skeleton": True}))
    for name, text in files.items():
        (run / name).write_text(text)
    info = c.get("/api/run", params={"path": str(run)}).json()
    assert info["tool"] == tool and info["tool_inferred"] is (tool is not None)
    assert info["config"].get("tool") == tool and info["config"]["no_skeleton"] is True
    assert "tool" not in json.loads((run / "run_config.json").read_text())
    (run / "per_file.csv").write_bytes(b"\xff\xfe")  # unreadable as text: nothing inferred
    if "per_file.csv" in files:
        assert c.get("/api/run", params={"path": str(run)}).json()["tool"] is None


def test_a_results_folder_without_its_record_opens_from_its_tables(env):
    """A results folder from before runs kept a record (or whose record was lost) still
    opens when its tables say which analysis wrote them; a folder whose tables say
    nothing stays no run."""
    c, root = env["client"], env["root"]
    run = root / "unrecorded"
    run.mkdir()
    (run / "auc_per_stack.csv").write_text("stack,condition\na,A\n")
    info = c.get("/api/run", params={"path": str(run)}).json()
    assert info["tool"] == "depth" and info["tool_inferred"] is True
    assert info["config"] == {"tool": "depth"} and "run_config.json" in info["warning"]
    assert [f["name"] for f in info["files"]] == ["auc_per_stack.csv"]
    assert c.get("/api/run/zip", params={"path": str(run)}).status_code == 200
    assert not (run / "run_config.json").exists()  # the folder is only read
    (run / "auc_per_stack.csv").unlink()
    assert c.get("/api/run", params={"path": str(run)}).status_code == 404
    assert c.get("/api/run/zip", params={"path": str(run)}).status_code == 404


def test_results_tables_and_raw_files(env):
    c, run = env["client"], env["paths"]["run"]
    info = c.get("/api/run", params={"path": run}).json()
    kinds = {f["name"]: f["kind"] for f in info["files"]}
    assert info["config"]["x"] == 1 and kinds == {
        "fig.png": "image",
        "run_config.json": "record",
        "table.csv": "table",
    }
    table = c.get("/api/run/table", params={"path": f"{run}/table.csv"}).json()
    assert table == {
        "columns": ["a", "b", "c"],
        "rows": [[1.0, None, "x"], [2.0, 3.5, "y"]],
        "truncated": False,
        "total": 2,
    }
    capped = c.get("/api/run/table", params={"path": f"{run}/table.csv", "max_rows": 1}).json()
    # a capped table says how many rows the file holds, so a view can say what it leaves out
    assert capped["truncated"] and capped["rows"] == [[1.0, None, "x"]] and capped["total"] == 2
    # 0: every row (charts draw every object, never the first few thousand)
    every = c.get("/api/run/table", params={"path": f"{run}/table.csv", "max_rows": 0}).json()
    assert every == table
    assert (
        c.get("/api/run/table", params={"path": f"{run}/table.csv", "max_rows": -1}).status_code
        == 422
    )
    assert c.get("/api/run/table", params={"path": f"{run}/fig.png"}).status_code == 400
    assert c.get("/api/run", params={"path": f"{run}/fig.png"}).status_code == 404
    # a folder without run_config.json is not a run: never walked
    assert c.get("/api/run", params={"path": str(env["root"])}).status_code == 404
    raw = c.get("/api/raw", params={"path": f"{run}/table.csv", "download": True})
    assert raw.status_code == 200 and "attachment" in raw.headers["content-disposition"]
    # saved under the interface's name for it, never the file's own (r15 quant walk N-L1)
    named = {"path": f"{run}/table.csv", "download": True, "name": "../Gels — Per stack.csv"}
    disposition = c.get("/api/raw", params=named).headers["content-disposition"]
    assert "Gels%20%E2%80%94%20Per%20stack.csv" in disposition and ".." not in disposition
    assert c.get("/api/raw", params={"path": run}).status_code == 404
    assert len(c.get("/api/analyses").json()) == 5


def test_a_figure_is_listed_by_a_small_print_of_it(env):
    """/raw with ``max_dim`` is the image shrunk to fit, in colour, so a list of
    forty figures never loads forty whole files; a file that is no image has none (204)."""
    from PIL import Image

    c, run = env["client"], env["paths"]["run"]
    Image.new("RGB", (900, 450), (200, 40, 40)).save(os.path.join(run, "wide.png"))
    small = c.get("/api/raw", params={"path": f"{run}/wide.png", "max_dim": 64})
    assert small.status_code == 200 and small.headers["content-type"] == "image/png"
    with Image.open(io.BytesIO(small.content)) as im:
        # its shape kept, its colour kept
        assert im.size == (64, 32) and im.convert("RGB").getpixel((5, 5)) == (200, 40, 40)
    # without it, the file as it is
    whole = c.get("/api/raw", params={"path": f"{run}/wide.png"})
    assert whole.content == (Path(run) / "wide.png").read_bytes()
    # a table has no picture; a size outside 8..1024 is refused
    assert c.get("/api/raw", params={"path": f"{run}/table.csv", "max_dim": 64}).status_code == 204
    assert c.get("/api/raw", params={"path": f"{run}/wide.png", "max_dim": 4}).status_code == 422
    assert (
        c.get("/api/raw", params={"path": f"{run}/nowhere.png", "max_dim": 64}).status_code == 404
    )


def test_a_small_print_of_a_broken_or_huge_image_is_refused_not_a_server_error(env, monkeypatch):
    from PIL import Image

    from fluorostats.gui import results

    c, run = env["client"], env["paths"]["run"]
    Image.new("RGB", (300, 200), (1, 2, 3)).save(os.path.join(run, "big.png"))
    ask = {"path": f"{run}/big.png", "max_dim": 64}
    # an image larger than the small print decodes is refused before it is decoded
    monkeypatch.setattr(results, "SMALL_PRINT_MAX_PIXELS", 300 * 200 - 1)
    assert c.get("/api/raw", params=ask).status_code == 413
    monkeypatch.undo()
    # a decoder that fails on a corrupt file in a way of its own (a ValueError, not OSError)

    def broken(self, *a, **k):
        raise ValueError("tile cannot extend outside image")

    monkeypatch.setattr(Image.Image, "thumbnail", broken)
    assert c.get("/api/raw", params=ask).status_code == 422


def test_a_run_downloads_whole_as_one_zip(env):
    c, run = env["client"], env["paths"]["run"]
    r = c.get("/api/run/zip", params={"path": run})
    name = os.path.basename(run)
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    assert r.headers["content-disposition"] == f'attachment; filename="{name}.zip"'
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert sorted(z.namelist()) == [
            f"{name}/fig.png",
            f"{name}/run_config.json",
            f"{name}/table.csv",
        ]
        with open(os.path.join(run, "table.csv"), "rb") as f:
            assert z.read(f"{name}/table.csv") == f.read()
    # only run folders, and only inside the roots
    assert c.get("/api/run/zip", params={"path": str(env["root"])}).status_code == 404
    assert c.get("/api/run/zip", params={"path": "/"}).status_code in (400, 403)


def test_a_run_zip_never_follows_a_link_out_of_the_readable_folders(env, tmp_path):
    """(cycle server #2) A link inside a run folder to a file outside every readable folder
    is refused by /raw, so the .zip leaves it out too."""
    c, run = env["client"], env["paths"]["run"]
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "s.txt").write_text("secret\n")
    os.symlink(outside / "s.txt", os.path.join(run, "link.txt"))
    os.symlink(os.path.join(run, "table.csv"), os.path.join(run, "inside.csv"))
    assert c.get("/api/raw", params={"path": os.path.join(run, "link.txt")}).status_code == 403
    with zipfile.ZipFile(io.BytesIO(c.get("/api/run/zip", params={"path": run}).content)) as z:
        names = {n.split("/", 1)[1] for n in z.namelist()}
    # a link within the readable folders is kept
    assert "link.txt" not in names and "inside.csv" in names and "table.csv" in names


def test_a_run_records_its_flagged_and_left_out_stacks(env):
    """Possible extra fields counted as samples, and stacks left out, are part of the run's record."""
    c, p = env["client"], env["paths"]
    gone = p["b1"] + ".gone"
    notes = {
        "flagged": ["B b1"],
        "left_out": [gone],
        "left_out_why": {gone: "no live or dead dye"},
        "windows_fitted_um": 150.0,
    }
    r = c.post("/api/jobs", json={"kind": "domains", "manifest": domains_manifest(p), **notes})
    assert r.status_code == 201, r.text
    assert {k: r.json()[k] for k in notes} == notes
    c.app.state.jobs.wait(r.json()["id"], timeout=300)
    again = JobManager(env["settings"].workdir).get(r.json()["id"])  # read back from job.json
    assert again is not None and (again.flagged, again.left_out) == (
        notes["flagged"],
        notes["left_out"],
    )
    # the depth Experiment fitted the windows to is in the record, for its Methods
    with open(os.path.join(again.output_dir, "run_config.json"), encoding="utf-8") as fh:
        record = json.load(fh)
    assert again.status == "succeeded" and record["auc_windows_fitted_to_um"] == 150.0
    # why each stack was left out, as the job and as the record say it
    assert again.left_out_why == notes["left_out_why"]
    assert record["left_out_why"] == notes["left_out_why"]
    plain = c.post("/api/jobs", json={"kind": "quant3d", "input_dir": str(env["root"])}).json()
    assert plain["flagged"] == [] and plain["left_out"] == [] and plain["left_out_why"] == {}


def test_a_folder_run_counts_the_images_its_record_lists_not_the_files(env):
    # r23 N16: the Runs list said "4 stacks" for a run of 4 containers that measured 12
    c = env["client"]
    job = c.post("/api/jobs", json={"kind": "quant3d", "input_dir": str(env["root"] / "B")}).json()
    c.app.state.jobs.wait(job["id"], timeout=300)
    done = c.app.state.jobs.get(job["id"])
    record = json.loads((Path(done.output_dir) / "run_config.json").read_text(encoding="utf-8"))
    files = record["files_read"]["files"]
    assert done.status == "succeeded" and done.measured == len(files) == done.total
    # a container is listed once per image it holds
    record["files_read"]["files"] = [*files, files[0], files[0]]
    (Path(done.output_dir) / "run_config.json").write_text(json.dumps(record), encoding="utf-8")
    assert _measured(Path(done.output_dir)) == len(files) + 2
    # files left out before the run were never read: they are not taken from those that were (r29 real-data R1)
    gone = [str(env["root"] / "B" / "left-out.tif"), str(env["root"] / "B" / "empty.tif")]
    left = c.post(
        "/api/jobs", json={"kind": "quant3d", "input_dir": str(env["root"] / "B"), "skipped": gone}
    ).json()
    c.app.state.jobs.wait(left["id"], timeout=300)
    after = c.app.state.jobs.get(left["id"])
    assert after.status == "succeeded" and after.skipped == gone
    assert after.measured == len(files)
    # a manifest run lists stacks, not files: its total stands
    manifest = c.post(
        "/api/jobs", json={"kind": "domains", "manifest": domains_manifest(env["paths"])}
    ).json()
    c.app.state.jobs.wait(manifest["id"], timeout=300)
    assert c.app.state.jobs.get(manifest["id"]).measured is None


def test_a_side_run_inside_a_run_folder_is_not_one_of_its_files(env):
    """A side run written inside a run (an older Compare groups) never changes its listing or .zip."""
    c, run = env["client"], env["paths"]["run"]
    side = os.path.join(run, "table statistics")
    os.makedirs(side)
    for name, text in (("run_config.json", "{}"), ("contrasts.csv", "a\n1\n")):
        with open(os.path.join(side, name), "w") as f:
            f.write(text)
    names = sorted(f["name"] for f in c.get("/api/run", params={"path": run}).json()["files"])
    assert names == ["fig.png", "run_config.json", "table.csv"]
    with zipfile.ZipFile(io.BytesIO(c.get("/api/run/zip", params={"path": run}).content)) as z:
        assert not any("statistics" in n for n in z.namelist())
    side_files = c.get("/api/run", params={"path": side}).json()["files"]
    assert [f["name"] for f in side_files] == ["contrasts.csv", "run_config.json"]


def _record_job(c, output_dir: str, label: str, created: float) -> None:
    """A finished job that wrote ``output_dir``, as the job list keeps it."""
    jobs = c.app.state.jobs
    jobs.dir("j1").mkdir(parents=True)
    jobs._save(Job(id="j1", kind="stats", label=label, created=created, output_dir=output_dir))


def test_a_jobs_zip_is_named_after_the_run_and_its_day(env):
    c, run = env["client"], env["paths"]["run"]
    created = time.mktime((2026, 12, 9, 11, 29, 0, 0, 0, -1))
    _record_job(c, run, "Compare groups: Per stack / Agar", created)
    r = c.get("/api/run/zip", params={"path": run})
    assert r.headers["content-disposition"] == (
        'attachment; filename="Compare groups - Per stack - Agar 2026-12-09.zip"'
    )
    # its files sit in a folder of the same name, never the run folder's own (r14 desktop X18)
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert {n.split("/")[0] for n in z.namelist()} == {
            "Compare groups - Per stack - Agar 2026-12-09"
        }


def test_a_zip_saved_under_the_interfaces_name_holds_one_folder_of_that_name(env):
    # the save sheet proposes the run's title; the folder inside is that name, not "… <day>"
    # (r15 desktop X18)
    c, run = env["client"], env["paths"]["run"]
    _record_job(c, run, "Gel run", time.mktime((2026, 12, 9, 11, 29, 0, 0, 0, -1)))
    r = c.get("/api/run/zip", params={"path": run, "name": "Gel run — Live-Dead viability.zip"})
    header = r.headers["content-disposition"]
    assert header.endswith("filename*=UTF-8''Gel%20run%20%E2%80%94%20Live-Dead%20viability.zip")
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert {n.split("/")[0] for n in z.namelist()} == {"Gel run — Live-Dead viability"}
    # a name that would start a folder or leave the archive is one plain name
    r = c.get("/api/run/zip", params={"path": run, "name": "../A/B: c.zip"})
    assert r.headers["content-disposition"] == 'attachment; filename="..-A-B- c.zip"'
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert {n.split("/")[0] for n in z.namelist()} == {"..-A-B- c"}
    # no name of a folder's own (".", ".."): the run's name, as without one
    r = c.get("/api/run/zip", params={"path": run, "name": "...zip"})
    assert r.headers["content-disposition"] == 'attachment; filename="Gel run 2026-12-09.zip"'


def test_a_zip_name_outside_ascii_is_sent_both_ways(env):
    c, run = env["client"], env["paths"]["run"]
    _record_job(c, run, "Structures per mm³ – trend", time.time())
    header = c.get("/api/run/zip", params={"path": run}).headers["content-disposition"]
    day = time.strftime("%Y-%m-%d")
    assert header == (
        f'attachment; filename="Structures per mm3 - trend {day}.zip"; '
        f"filename*=UTF-8''Structures%20per%20mm%C2%B3%20%E2%80%93%20trend%20{day}.zip"
    )


def test_progress_never_counts_past_the_total(env):
    """depth prints per-stack λ summaries in the per-stack line's shape after the run."""
    c, p = env["client"], env["paths"]
    groups = [{"name": "B", "background": p["blank"], "stacks": [{"label": "b1", "path": p["b1"]}]}]
    r = c.post("/api/jobs", json={"kind": "depth", "manifest": {"groups": groups}})
    job = env["client"].app.state.jobs.wait(r.json()["id"], timeout=300)
    assert job.status == "succeeded" and job.total == 1 and job.done == 1


def test_run_listing_is_bounded_and_survives_a_bad_record(env, monkeypatch):
    from fluorostats.gui import results

    c, run = env["client"], env["paths"]["run"]
    deep = os.path.join(run, "a", "b", "c", "d")
    os.makedirs(deep)
    for sub in ("a", "a/b", "a/b/c", "a/b/c/d"):
        with open(os.path.join(run, sub, "f.txt"), "w") as fh:
            fh.write("x")
    os.makedirs(os.path.join(run, ".hidden"))
    os.symlink(os.path.join(run, "missing"), os.path.join(run, "dangling.txt"))
    info = c.get("/api/run", params={"path": run}).json()
    names = {f["name"] for f in info["files"]}
    assert "a/b/c/f.txt" in names and "a/b/c/d/f.txt" not in names and info["truncated"]
    assert "dangling.txt" not in names and info["warning"] is None
    monkeypatch.setattr(results, "RUN_MAX_FILES", 2)
    capped = c.get("/api/run", params={"path": run}).json()
    assert len(capped["files"]) == 2 and capped["truncated"]
    record = os.path.join(run, "run_config.json")
    with open(record, "w") as fh:
        fh.write("{broken")
    bad = c.get("/api/run", params={"path": run})
    assert bad.status_code == 200 and bad.json()["config"] is None
    assert "cannot be read" in bad.json()["warning"] and bad.json()["tool"] is None
    with open(record, "w") as fh:
        fh.write("[1, 2]")
    assert "not hold a run record" in c.get("/api/run", params={"path": run}).json()["warning"]


def test_label_columns_stay_text_as_written(env):
    """A condition named "1e-3" or a stack "007" is a name: never rewritten as 0.001 or 7."""
    c, root = env["client"], env["root"]
    (root / "named.csv").write_text(
        "condition,stack,live_channel_name,area,stack_depth_um\n1e-3,007,488,1.50,2\n"
    )
    table = c.get("/api/run/table", params={"path": str(root / "named.csv")}).json()
    assert table["rows"] == [["1e-3", "007", "488", 1.5, 2.0]]
    # a column of names under any heading stays text, its numeric-looking ones too;
    # a measure column is read as numbers, as the table commands read it
    (root / "sheet.csv").write_text("Mouse,Weight\n007,1.5\nA12,2\n1e-3,\n")
    sheet = c.get("/api/run/table", params={"path": str(root / "sheet.csv")}).json()
    assert sheet["rows"] == [["007", 1.5], ["A12", 2.0], ["1e-3", ""]]


def test_bad_input_is_a_client_error_not_a_crash(env):
    c, run, root = env["client"], env["paths"]["run"], env["root"]
    assert c.get("/api/run/table", params={"path": f"{run}/missing.csv"}).status_code == 404
    # a spreadsheet's Windows encoding is read, not refused (`table_io`)
    (root / "latin1.csv").write_bytes("name\ncaf\xe9\n".encode("latin-1"))
    r = c.get("/api/run/table", params={"path": str(root / "latin1.csv")})
    assert r.status_code == 200 and r.json()["rows"] == [["café"]]
    locked = root / "locked.csv"
    locked.write_text("a\n1\n")
    locked.chmod(0)
    r = c.get("/api/run/table", params={"path": str(locked)})
    locked.chmod(0o644)
    assert r.status_code == 422 and "locked.csv" in r.json()["detail"]
    job = c.app.state.jobs
    j = job.submit("quant3d", {"input_dir": str(root)}, None, "x")
    job.wait(j.id, timeout=120)
    whole = c.get(f"/api/jobs/{j.id}/log").json()
    assert c.get(f"/api/jobs/{j.id}/log", params={"offset": -50}).json() == whole
    assert c.get(f"/api/jobs/{j.id}/events", params={"interval": 0}).status_code == 422
    assert c.get(f"/api/jobs/{j.id}/events", params={"interval": 60}).status_code == 422


def test_quant_settings_unknown_or_nested_are_refused(env):
    c, root = env["client"], env["root"]
    r = c.post(
        "/api/jobs",
        json={"kind": "quant3d", "input_dir": str(root / "B"), "params": {"thresh": "li", "x": 1}},
    )
    assert r.status_code == 422 and "thresh, x" in r.json()["detail"]
    r = c.post(
        "/api/jobs",
        json={"kind": "quant3d", "input_dir": str(root / "B"), "params": {"sigma": [1, 2]}},
    )
    assert r.status_code == 422 and "sigma" in r.json()["detail"]
    # catalog names and CLI-only names are both accepted (the folders the GUI sets are ignored)
    assert option_args("quant3d", {"sigma": 2.0, "output_dir": "/x", "overwrite": True}) == [
        "--sigma",
        "2.0",
    ]


def test_manifest_stacks_and_blanks_must_lie_in_the_roots(env, tmp_path):
    from gui_data import SHAPE, write_stack

    import numpy as np

    c, p = env["client"], env["paths"]
    outside = write_stack(tmp_path / "outside.tif", np.full(SHAPE, 100.0))
    m = domains_manifest(p)
    m["groups"][1]["stacks"].append({"label": "x", "path": outside})
    r = c.post("/api/jobs", json={"kind": "domains", "manifest": m})
    assert r.status_code == 403 and "outside.tif" in r.json()["detail"]
    m = domains_manifest(p)
    m["groups"][0]["background"] = [p["blank"], outside]
    r = c.post("/api/jobs", json={"kind": "domains", "manifest": m})
    assert r.status_code == 403 and "'A'" in r.json()["detail"] and "outside.tif" in r.text
    assert c.get("/api/jobs").json() == []  # nothing was queued


def test_a_slow_submit_never_holds_up_the_other_requests(tmp_path, sleeper, monkeypatch):
    """(cycle server #4) Counting a job's stacks and workers reads every stack's header, for
    seconds on a network share: done while the jobs' lock was held, it stalled every
    request that asks for a job (the progress streams, the jobs list)."""
    import threading

    from fluorostats.gui import jobs as gui_jobs

    jm = JobManager(tmp_path / "w", max_jobs=0, python=sleeper)  # nothing starts
    counting, done = threading.Event(), threading.Event()

    def slow(kind, spec):
        counting.set()
        done.wait(10)
        return 1

    monkeypatch.setattr(gui_jobs, "count_workers", slow)
    submit = threading.Thread(target=jm.submit, args=("quant3d", {"input_dir": "x"}, None, "a"))
    submit.start()
    assert counting.wait(10)
    listing = threading.Thread(target=jm.list)
    listing.start()
    listing.join(2)
    stalled = listing.is_alive()
    done.set()
    submit.join(10)
    assert not stalled and [j.label for j in jm.list()] == ["a"]


def test_jobs_to_one_output_folder_get_distinct_folders(tmp_path, sleeper):
    jm = JobManager(tmp_path / "w", max_jobs=0, python=sleeper)  # nothing starts
    spec = {"input_dir": str(tmp_path)}
    out = tmp_path / "results"
    a = jm.submit("quant3d", spec, out, "a")
    b = jm.submit("quant3d", spec, out, "b")
    assert a.output_dir == str(out) and b.output_dir == str(tmp_path / "results 2")
    assert "--overwrite" not in jm._args[a.id] and str(out) in jm._args[a.id]
    (tmp_path / "used").mkdir()
    (tmp_path / "used" / "per_file.csv").write_text("x")
    (tmp_path / "empty").mkdir()
    (tmp_path / "afile").write_text("x")
    assert jm.submit("quant3d", spec, tmp_path / "used", "c").output_dir.endswith("used 2")
    assert jm.submit("quant3d", spec, tmp_path / "empty", "d").output_dir.endswith("empty")
    assert jm.submit("quant3d", spec, tmp_path / "afile", "e").output_dir.endswith("afile 2")
    default = jm.submit("quant3d", spec, None, "f")
    assert default.output_dir == str(jm.dir(default.id) / "output")
    jm.cancel(a.id)  # a finished job's (empty) folder is free again
    assert jm.submit("quant3d", spec, out, "g").output_dir == str(out)


def test_jobs_name_their_source_and_side_runs_their_parent(tmp_path, sleeper):
    jm = JobManager(tmp_path / "w", max_jobs=0, python=sleeper)  # nothing starts
    data = tmp_path / "Lab Dextran 2026"
    manifest = {
        "groups": [
            {"name": "A", "background": str(data / "A" / "blank.tif"), "stacks": [{"path": str(data / "A" / "a1.tif")}]},
            {"name": "B", "background": [str(data / "B" / "blank.tif")], "stacks": [{"path": str(data / "B" / "b1.tif")}]},
        ]
    }  # fmt: skip
    run = jm.submit("domains", {"manifest": manifest, "params": {}}, tmp_path / "out", "r")
    assert run.source == str(data) and run.parent is None
    folder = jm.submit("quant3d", {"input_dir": str(data)}, None, "q")
    assert folder.source == str(data) and folder.parent is None
    table = str(tmp_path / "out" / "domains_per_stack.csv")
    side = jm.submit("power", {"input": table, "params": {}}, None, "p")
    assert side.source == table and side.parent == run.id
    lone = jm.submit("power", {"input": str(tmp_path / "x.csv"), "params": {}}, None, "p")
    assert lone.parent is None
    empty = jm.submit("domains", {"manifest": {"groups": []}, "params": {}}, None, "e")
    assert empty.source is None
    (jm.dir(empty.id) / "manifest.json").unlink()  # a manifest run that kept no manifest
    # a run saved before jobs named their source gets it from the manifest it kept
    saved = jm.dir(run.id) / "job.json"
    saved.write_text(run.model_copy(update={"source": None}).model_dump_json())
    (jm.dir(folder.id) / "manifest.json").write_text("{}")  # not a manifest run: ignored
    broken = jm.submit("domains", {"manifest": manifest, "params": {}}, None, "b")
    (jm.dir(broken.id) / "manifest.json").write_text("[not a manifest")
    jm.dir(broken.id).joinpath("job.json").write_text(
        broken.model_copy(update={"source": None}).model_dump_json()
    )
    again = JobManager(tmp_path / "w", max_jobs=0, python=sleeper)
    assert again.get(run.id).source == str(data)
    assert again.get(broken.id).source is None and again.get(folder.id).source == str(data)
    assert again.get(empty.id).source is None


def test_two_gui_runs_to_one_folder_keep_both_results(env):
    c, p = env["client"], env["paths"]
    out = env["root"] / "results"
    ids = [
        c.post(
            "/api/jobs",
            json={
                "kind": "domains",
                "manifest": domains_manifest(p),
                "output_dir": str(out),
                "confirm_output": str(out),
            },
        ).json()["id"]
        for _ in range(2)
    ]
    jobs = [c.app.state.jobs.wait(i, timeout=300) for i in ids]
    assert [j.status for j in jobs] == ["succeeded", "succeeded"]
    assert jobs[0].output_dir == str(out) and jobs[1].output_dir == str(out) + " 2"
    for j in jobs:
        assert os.path.exists(os.path.join(j.output_dir, "domains_per_stack.csv"))


def test_a_cli_refusal_is_the_jobs_error(env):
    c, root = env["client"], env["root"]
    jobs = c.app.state.jobs
    jobs.max_jobs = 0  # hold it queued while someone else's file lands in the folder
    out = root / "late"
    job = c.post(
        "/api/jobs",
        json={
            "kind": "quant3d",
            "input_dir": str(root / "B"),
            "output_dir": str(out),
            "confirm_output": str(out),  # inside the dataset: asked, and agreed
        },
    ).json()
    assert job["output_dir"] == str(out)
    out.mkdir()
    (out / "per_file.csv").write_text("not a fluorostats run")
    jobs.max_jobs = 1
    jobs._schedule()
    failed = jobs.wait(job["id"], timeout=120)
    assert failed.status == "failed" and "run_config.json" in failed.error
    assert (out / "per_file.csv").read_text() == "not a fluorostats run"


@pytest.fixture
def stubborn(tmp_path):
    """A stand-in "python" that ignores SIGTERM (as a job stuck in native code)."""
    exe = tmp_path / "stubborn"
    exe.write_text("#!/bin/sh\ntrap '' TERM\necho started\nexec sleep 30\n")
    exe.chmod(exe.stat().st_mode | stat.S_IEXEC)
    return str(exe)


def _started(jm, job_id, timeout=10.0):
    import time

    end = time.time() + timeout
    while "started" not in jm.log(job_id)[0]:
        assert time.time() < end, "the job never started"
        time.sleep(0.02)


def test_a_cancelled_job_holds_its_slot_until_killed(tmp_path, stubborn, monkeypatch):
    from fluorostats.gui import jobs as jobs_mod

    monkeypatch.setattr(jobs_mod, "KILL_AFTER", 0.3)
    jm = JobManager(tmp_path / "w", max_jobs=1, python=stubborn)
    spec = {"input_dir": str(tmp_path)}
    a = jm.submit("quant3d", spec, None, "a")
    b = jm.submit("quant3d", spec, None, "b")
    _started(jm, a.id)
    assert jm.cancel(a.id).status == "cancelled"
    assert jm.get(b.id).status == "queued"  # a has not exited yet: no overlap
    done = jm.wait(a.id, timeout=20)
    assert done.status == "cancelled" and done.returncode == -9  # SIGTERM ignored, killed
    _started(jm, b.id)  # b starts once a's slot is free, a moment after a is reaped
    assert jm.get(b.id).status == "running"
    jm.cancel(b.id)
    assert jm.wait(b.id, timeout=20).status == "cancelled"


def test_a_run_that_exited_cleanly_as_it_was_cancelled_succeeded(tmp_path, monkeypatch):
    import subprocess

    from fluorostats.gui import jobs as jobs_mod

    monkeypatch.setattr(jobs_mod, "KILL_AFTER", 0.05)
    jm = JobManager(tmp_path / "w", max_jobs=0)
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "x")
    proc = subprocess.Popen(
        [sys.executable, "-c", "print('done')"], stdout=subprocess.PIPE, start_new_session=True
    )
    proc.wait()  # it has exited; its pump has not recorded that yet
    jm._procs[job.id] = proc
    jm._save(job.model_copy(update={"status": "running"}))
    assert jm.cancel(job.id).status == "cancelled"
    jm._pump(job.id, proc, open(jm.dir(job.id) / "log.txt", "wb"))
    final = jm.get(job.id)
    assert final.status == "succeeded" and final.returncode == 0 and final.error is None


@pytest.mark.skipif(os.name == "nt", reason="process groups are POSIX")
def test_a_cancel_after_the_job_was_reaped_signals_no_process_group(tmp_path, monkeypatch):
    """Once its pump has reaped the job, its pid (and group id) may be reused by an
    unrelated process: a cancel arriving then, before the exit is recorded, signals
    nothing; a job still running is signalled."""
    import subprocess

    from fluorostats.gui import jobs as jobs_mod

    sent = []
    monkeypatch.setattr(jobs_mod.os, "killpg", lambda pgid, sig: sent.append((pgid, sig)))
    jm = JobManager(tmp_path / "w", max_jobs=0)
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "x")
    proc = subprocess.Popen([sys.executable, "-c", "pass"], start_new_session=True)
    proc.wait()  # reaped by its pump, whose _finish has not run yet
    jm._procs[job.id] = proc
    jm._save(job.model_copy(update={"status": "running"}))
    jm.cancel(job.id)
    jobs_mod._kill(proc)
    assert sent == []
    alive = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        jobs_mod._terminate(alive)
        assert sent == [(alive.pid, jobs_mod.signal.SIGTERM)]
    finally:
        alive.kill()
        alive.wait()


def test_a_failed_run_keeps_every_file_its_error_names(tmp_path):
    # Regression (M2): the reason was cut at "(failures.csv):", so no file was named.
    import subprocess

    jm = JobManager(tmp_path / "w", max_jobs=0)
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "x")
    script = (
        "print('Error: 1 of 17 file(s) could not be measured (failures.csv):');"
        "print('  A/b.oib: ValueError: bad planes'); print(''); raise SystemExit(1)"
    )
    proc = subprocess.Popen(
        [sys.executable, "-c", script], stdout=subprocess.PIPE, start_new_session=True
    )
    jm._procs[job.id] = proc
    jm._save(job.model_copy(update={"status": "running"}))
    jm._pump(job.id, proc, open(jm.dir(job.id) / "log.txt", "wb"))
    assert jm.get(job.id).error == (
        "1 of 17 file(s) could not be measured (failures.csv):\nA/b.oib: ValueError: bad planes"
    )


def test_a_run_ending_on_a_traceback_fails_in_words(tmp_path):
    # Regression (H4): a module missing from the app's engine failed every figure with a
    # Python traceback as the reason; it is FluoroStats' own error, said so, log kept
    import subprocess

    from fluorostats.gui.jobs import INTERNAL_ERROR

    jm = JobManager(tmp_path / "w", max_jobs=0)
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "x")
    proc = subprocess.Popen(
        [sys.executable, "-c", "import no_such_module_anywhere"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    jm._procs[job.id] = proc
    jm._save(job.model_copy(update={"status": "running"}))
    jm._pump(job.id, proc, open(jm.dir(job.id) / "log.txt", "wb"))
    assert jm.get(job.id).error == INTERNAL_ERROR
    assert "ModuleNotFoundError" in (jm.dir(job.id) / "log.txt").read_text()


def test_a_process_that_cannot_start_fails_the_job(tmp_path):
    jm = JobManager(tmp_path / "w", max_jobs=1, python=str(tmp_path / "no-python"))
    a = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "a")
    b = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "b")
    for j in (a, b):  # the next queued job is still tried
        got = jm.wait(j.id, timeout=5)
        assert got.status == "failed" and "could not start" in got.error
    assert jm._procs == {}


def test_a_start_that_breaks_after_launch_fails_that_job_and_the_queue_runs_on(
    tmp_path, monkeypatch
):
    """A job whose start raises past the launch (its log cannot be opened) ends failed with
    the reason, its process stopped, and the scheduler keeps starting the next jobs."""
    import fluorostats.gui.jobs as jobs

    jm = JobManager(tmp_path / "w", max_jobs=0)
    a = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "a")
    b = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "b")
    c = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "c")
    del jm._args[c.id]  # a queued job whose command is gone fails, never a KeyError
    (jm.dir(a.id) / "log.txt").mkdir()  # opening a's log fails after its process started
    started = []
    real = jobs.subprocess.Popen

    def popen(cmd, **kw):
        proc = real([sys.executable, "-c", "import time; time.sleep(30)"], **kw)
        started.append(proc)
        return proc

    monkeypatch.setattr(jobs.subprocess, "Popen", popen)
    jm.max_jobs = 1
    jm._schedule()
    got = jm.get(a.id)
    assert got.status == "failed" and "could not start the analysis" in got.error
    assert started[0].wait(timeout=10) is not None  # its process was stopped
    assert jm.get(b.id).status == "running"  # the next job started; no KeyError from a
    jm._schedule()  # scheduling again stays healthy
    jm.cancel(b.id)
    assert jm.wait(b.id, timeout=20).status == "cancelled"
    got = jm.wait(c.id, timeout=20)
    assert got.status == "failed" and "its command was lost" in got.error


def test_a_broken_log_still_ends_the_job(tmp_path):
    import subprocess

    class BrokenLog:
        closed = False

        def write(self, data):
            raise OSError("disk full")

        def close(self):
            self.closed = True

    jm = JobManager(tmp_path / "w", max_jobs=0)
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "x")
    proc = subprocess.Popen(
        [sys.executable, "-c", "print('x', flush=True); import time; time.sleep(30)"],
        stdout=subprocess.PIPE,
        start_new_session=True,
    )
    jm._procs[job.id] = proc
    jm._save(job.model_copy(update={"status": "running"}))
    log = BrokenLog()
    jm._pump(job.id, proc, log)
    final = jm.get(job.id)
    assert final.status == "failed" and "disk full" in final.error and log.closed
    assert job.id not in jm._procs


def test_event_stream_waits_between_polls_until_the_job_ends(tmp_path, sleeper):
    """The stream polls a running job (sleeping between polls) and ends when it
    ends: a slow job is cancelled from another thread while the stream is open."""
    import threading

    root = tmp_path / "data"
    root.mkdir()
    settings = GuiSettings.create([root], tmp_path / "work")
    app = create_app(settings)
    app.state.jobs = JobManager(settings.workdir, python=sleeper)
    client = TestClient(app, base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    job = app.state.jobs.submit("quant3d", {"input_dir": str(root)}, None, "slow")
    assert app.state.jobs.get(job.id).status == "running"
    threading.Timer(0.6, app.state.jobs.cancel, args=(job.id,)).start()
    text = client.get(f"/api/jobs/{job.id}/events", params={"interval": 0.1}).text
    assert text.count("event: job") >= 2  # running, then cancelled
    assert '"running"' in text and '"cancelled"' in text


def test_job_events_say_they_are_alive_while_a_job_is_silent(tmp_path, sleeper, monkeypatch):
    """A job that writes nothing for a while (queued, or a long step) still sends a comment
    line now and then, so a browser never drops the stream as timed out."""
    import threading

    from fluorostats.gui import routes

    monkeypatch.setattr(routes, "EVENTS_HEARTBEAT_S", 0.15)
    root = tmp_path / "data"
    root.mkdir()
    settings = GuiSettings.create([root], tmp_path / "work")
    app = create_app(settings)
    app.state.jobs = JobManager(settings.workdir, python=sleeper)
    client = TestClient(app, base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    job = app.state.jobs.submit("quant3d", {"input_dir": str(root)}, None, "slow")
    threading.Timer(0.8, app.state.jobs.cancel, args=(job.id,)).start()
    text = client.get(f"/api/jobs/{job.id}/events", params={"interval": 0.1}).text
    assert ": still here\n\n" in text and '"cancelled"' in text


def test_a_run_runs_again_without_the_stacks_it_could_not_measure(tmp_path, sleeper):
    """Leave out and run again: the same analysis and settings without the skipped
    stacks (by condition and file, as failures.csv names them), beside the first run,
    the stacks left out recorded as such; a manifest's, an experiment's grouped folder
    run's and a plain folder run's alike."""
    from pathlib import Path

    root = tmp_path / "data"
    root.mkdir()
    p = make_tree(root)
    settings = GuiSettings.create([root], tmp_path / "work")
    app = create_app(settings)
    jobs = app.state.jobs = JobManager(settings.workdir, max_jobs=1, python=sleeper)
    c = TestClient(app, base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    manifest = {"manifest": domains_manifest(p), "params": {}}
    first = jobs.submit("domains", manifest, root / "results", "Exp")
    skip_b1 = {"skip": [{"condition": "B", "file": "b1.tif"}]}
    # (r13 ood M1) the first run's folder was agreed to; its new neighbour in the data is asked
    # about, by name, and agreeing to the first run's folder never covers it
    for agreed in ([], [str(root / "results")]):
        r = c.post(f"/api/jobs/{first.id}/rerun", json={**skip_b1, "confirm_output": agreed})
        assert r.status_code == 409 and r.json()["detail"]["reason"] == "data_folder", r.text
        assert r.json()["detail"]["outputs"] == [str((root / "results 2").resolve())]
    assert not (root / "results 2").exists() and len(jobs.list()) == 1
    kept = c.post(f"/api/jobs/{first.id}/rerun", json={**skip_b1, "in_runs": True}).json()
    assert Path(kept["output_dir"]).is_relative_to(settings.workdir)
    jobs.cancel(kept["id"])
    agreed = [r.json()["detail"]["outputs"][0]]
    r = c.post(f"/api/jobs/{first.id}/rerun", json={**skip_b1, "confirm_output": agreed})
    assert r.status_code == 201, r.text
    again = r.json()
    spec = json.loads((jobs.dir(again["id"]) / "spec.json").read_text())
    assert [g["name"] for g in spec["manifest"]["groups"]] == ["A"]
    assert again["left_out"] == [p["b1"]] and again["label"] == "Exp"
    assert again["skipped"] == [p["b1"]]  # its record will say it is incomplete
    assert again["left_out_why"] == {p["b1"]: "could not be measured in the run it repeats"}
    assert again["output_dir"] == str(root / "results 2")  # beside the first run
    # once it has run, its record says what it left out and that it is incomplete
    out = Path(again["output_dir"])
    out.mkdir(exist_ok=True)
    (out / "run_config.json").write_text(json.dumps({"tool": "domains", "status": "complete"}))
    jobs._finish(again["id"], 0, None)
    record = json.loads((out / "run_config.json").read_text())
    assert record["status"] == "incomplete" and record["skipped"] == [p["b1"]]

    grouped = {"input_dir": str(root), "params": {}, "groups": [
        {"name": "A", "stacks": [{"path": p["a1"]}]},
        {"name": "B", "stacks": [{"path": p["b1"]}, {"path": p["b2"]}]},
    ]}  # fmt: skip
    g = jobs.submit("quant3d", grouped, None, "Grouped")
    skip = {"skip": [{"condition": "B", "file": "b2.tif"}]}
    again = c.post(f"/api/jobs/{g.id}/rerun", json=skip).json()
    spec = json.loads((jobs.dir(again["id"]) / "spec.json").read_text())
    assert [len(x["stacks"]) for x in spec["groups"]] == [1, 1]
    assert Path(again["output_dir"]).parent == jobs.dir(again["id"])  # its own new folder

    plain = {"input_dir": str(root), "params": {"leave_out": [p["blank"]]}}
    folder = jobs.submit("quant3d", plain, None, "Folder")
    skip = {"skip": [{"condition": "B", "file": "b1.tif"}]}
    again = c.post(f"/api/jobs/{folder.id}/rerun", json=skip).json()
    spec = json.loads((jobs.dir(again["id"]) / "spec.json").read_text())
    assert spec["params"]["leave_out"] == [p["blank"], str(Path(p["b1"]).resolve())]
    # the kept spec says its settings as the command took them, as run_config.json does
    shown = {"input_dir": str(root), "params": {"no_skeleton": False}}  # "Measure branches" off
    kept = json.loads(
        (jobs.dir(jobs.submit("quant3d", shown, None, "S").id) / "spec.json").read_text()
    )
    assert kept["args"] == ["--no-skeleton"] and kept["params"] == {"no_skeleton": False}

    # run again saving its objects: the same stacks and settings, the one setting changed
    saving = {"skip": [], "settings": {"save_labels": True}}
    again = c.post(f"/api/jobs/{folder.id}/rerun", json=saving).json()
    spec = json.loads((jobs.dir(again["id"]) / "spec.json").read_text())
    assert spec["params"] == {"leave_out": [p["blank"]], "save_labels": True}
    again = c.post(f"/api/jobs/{g.id}/rerun", json=saving).json()
    spec = json.loads((jobs.dir(again["id"]) / "spec.json").read_text())
    assert spec["params"]["save_labels"] is True and len(spec["groups"]) == 2
    # a manifest run's settings live in its manifest: none is changed this way
    r = c.post(f"/api/jobs/{first.id}/rerun", json=saving)
    assert r.status_code == 422 and "cannot be changed" in r.json()["detail"]

    def refused(job_id, skip):
        r = c.post(f"/api/jobs/{job_id}/rerun", json={"skip": skip})
        assert r.status_code == 422
        return r.json()["detail"]

    assert "not one of the run's stacks" in refused(first.id, [{"condition": "A", "file": "x.tif"}])
    both = [{"condition": "A", "file": "a1.tif"}, {"condition": "B", "file": "b1.tif"}]
    assert "no stack to run" in refused(first.id, both)
    every = [
        {"condition": n, "file": f} for n, f in (("A", "a1.tif"), ("B", "b1.tif"), ("B", "b2.tif"))
    ]
    assert "no stack to run" in refused(folder.id, every)
    (jobs.dir(first.id) / "spec.json").unlink()
    assert "settings were not kept" in refused(first.id, [{"condition": "B", "file": "b1.tif"}])
    assert c.post("/api/jobs/nope/rerun", json={"skip": []}).status_code == 404
    for j in jobs.list():
        jobs.cancel(j.id)


def test_a_job_waits_for_the_one_it_follows(env):
    """A job sent ``after`` another starts once that one has ended, and is cancelled when
    that one was cancelled (or is gone)."""
    jobs = env["client"].app.state.jobs
    table = env["root"] / "t.csv"
    table.write_text("group,v\nA,1\nA,2\nB,3\nB,4\n")
    spec = {"input": str(table), "params": {}}
    first = jobs.submit("stats", spec, None, "first")
    then = jobs.submit("stats", spec, None, "then", after=first.id)
    assert jobs.wait(then.id, timeout=120).status == "succeeded"
    assert jobs.get(then.id).started >= jobs.get(first.id).finished
    held = jobs.submit("stats", spec, None, "held", after="20990101-000000-gone00")
    assert jobs.get(held.id).status == "cancelled"
    assert jobs.get(held.id).error == "the run it waited for did not finish"
    slow = jobs.submit("stats", spec, None, "slow")
    behind = jobs.submit("stats", spec, None, "behind", after=slow.id)
    jobs.cancel(slow.id)
    assert jobs.wait(behind.id, timeout=60).status == "cancelled"
    (jobs.dir(behind.id) / "spec.json").unlink()
    assert jobs._count(jobs.get(behind.id)) is None


def test_the_font_cache_notice_stays_out_of_the_run_log(tmp_path):
    # matplotlib's first-start notice is about the app, not the run: the log a user
    # reads keeps only what the analysis printed
    import subprocess

    from fluorostats.gui.jobs import FONT_CACHE_NOTICE

    jm = JobManager(tmp_path / "w", max_jobs=0)
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "x")
    script = f"print({FONT_CACHE_NOTICE!r} + '; this may take a moment.'); print('measured')"
    proc = subprocess.Popen(
        [sys.executable, "-c", script], stdout=subprocess.PIPE, start_new_session=True
    )
    jm._procs[job.id] = proc
    jm._save(job.model_copy(update={"status": "running"}))
    jm._pump(job.id, proc, open(jm.dir(job.id) / "log.txt", "wb"))
    assert (jm.dir(job.id) / "log.txt").read_text() == "measured\n"


def test_jobs_import_the_servers_own_fluorostats(monkeypatch):
    # an analysis runs the checkout the server runs, never another installed copy
    import os

    import fluorostats
    from fluorostats.gui.jobs import job_env
    from pathlib import Path

    own = str(Path(fluorostats.__file__).resolve().parents[1])
    env = job_env({"PYTHONPATH": "/elsewhere", "HOME": "/h"})
    assert env["PYTHONPATH"].split(os.pathsep) == [own, "/elsewhere"]
    assert env["HOME"] == "/h" and env["MPLBACKEND"] == "Agg"
    assert job_env({})["PYTHONPATH"] == own
    # the desktop app's frozen engine carries its own package: nothing to point at
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert "PYTHONPATH" not in job_env({})


def test_the_job_kinds_are_the_catalogs_analyses_and_the_commands():
    """(cycle server #16) `Kind` is typed out for pydantic and mypy: a new analysis in the
    catalog or a new command must be added to it, or its jobs are refused with no reason."""
    from typing import get_args

    from fluorostats.gui.catalog import catalog
    from fluorostats.gui.commands import COMMAND_KINDS
    from fluorostats.gui.jobs import Kind

    assert set(get_args(Kind)) == {a.id for a in catalog()} | set(COMMAND_KINDS)


def test_the_label_image_switch_reaches_the_run_and_its_record(env):
    # Owner decision 2026-12-15: a class image is measured as labels only when the setting says so
    import numpy as np
    import tifffile

    c, root = env["client"], env["root"]
    classes = np.zeros((96, 96), np.uint8)
    yy, xx = np.mgrid[:96, :96]
    for i, (cy, cx) in enumerate(((20, 20), (20, 70), (70, 30), (70, 75))):
        classes[(yy - cy) ** 2 + (xx - cx) ** 2 < 10**2] = 1 + i % 2
    folder = root / "classes" / "Ctrl"
    folder.mkdir(parents=True)
    for i in range(2):
        tifffile.imwrite(folder / f"img{i}.tif", classes)
    areas = {}
    for on in (False, True):
        body = {"kind": "quant2d", "input_dir": str(root / "classes")}
        r = c.post("/api/jobs", json={**body, "params": {"channel_is_labels": on}})
        assert r.status_code == 201, r.text
        job = c.app.state.jobs.wait(r.json()["id"], timeout=300)
        assert job.status == "succeeded", c.get(f"/api/jobs/{job.id}/log").json()["text"]
        out = Path(job.output_dir)
        record = json.loads((out / "run_config.json").read_text(encoding="utf-8"))
        assert record["channel_is_labels"] is on
        areas[on] = pd.read_csv(out / "per_file.csv")["area_fraction"].iloc[0]
        codes = {n["code"] for n in record["notes"]}
        assert ("read_as_mask" in codes) is on and ("looks_like_labels" in codes) is not on
    assert areas[True] == pytest.approx((classes > 0).mean(), abs=1e-12)
    assert areas[False] != pytest.approx(areas[True], abs=1e-3)
    preview = c.post(
        "/api/preview/quant2d",
        json={"path": str(folder / "img0.tif"), "channel_is_labels": True},
    ).json()
    assert preview["summary"]["area_fraction"] == pytest.approx(areas[True], abs=1e-12)

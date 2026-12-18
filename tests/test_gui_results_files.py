"""A run's files as the interface serves them: its tables, raw files and small prints of its
figures, whole-run zips, the run listing and older or partial run folders."""

from __future__ import annotations

import io
import json
import os
import time
import zipfile
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

from fluorostats.gui.jobs import Job, JobManager, _measured  # noqa: E402
from gui_data import domains_manifest, jobs_env  # noqa: E402


@pytest.fixture
def env(tmp_path, monkeypatch):
    return jobs_env(tmp_path, monkeypatch)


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

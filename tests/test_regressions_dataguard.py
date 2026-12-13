"""Release regressions of the data guard: every HIGH finding of review rounds 9-11 that let a run
or a side run write into a folder the user keeps data in, without asking.

Each test sends the request the interface sends and expects the server's question (HTTP 409,
reason ``data_folder``), naming the folder that is data. They stand beside tests/test_gui_dataguard.py,
which tests the guard's parts; these test the routes a regression would reopen.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pandas as pd
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.dataguard import DATA_FOLDER  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import domains_manifest, make_tree  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), os.pardir, "src")

TABLE = pd.DataFrame(
    {
        "group": ["A"] * 4 + ["B"] * 4,
        "day": [1, 1, 2, 2] * 2,
        "area": [1.0, 1.2, 1.1, 1.3, 2.0, 2.2, 2.1, 2.4],
        "count": [3, 4, 3, 5, 6, 7, 8, 6],
    }
)
# one request of each table command the interface offers on a table (Compare, Trend, Plan, a
# figure, Agree): its kind, variant and the settings it needs to be accepted at all
TABLE_COMMANDS = {
    "compare": ("stats", None, {"metrics": ["area"]}),
    "trend": ("stats", None, {"analyses": ["trend"], "order": "B, A", "metrics": ["area"]}),
    "plan": ("power", None, {"ns": "4,6", "n_boot": 20, "metrics": ["area"]}),
    "figure": ("figure", "box", {"group": "group", "metric": ["area"]}),
    "agree": ("agreement", None, {"method_a": "area", "method_b": "count", "by": "group"}),
}


@pytest.fixture
def lab(tmp_path, monkeypatch):
    """A client whose one root is ``library``, and the folder the app's own runs go in."""
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(SRC))  # subprocesses import this checkout
    library = tmp_path / "library"
    library.mkdir()
    settings = GuiSettings.create([library], tmp_path / "work")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    return c, library


def _stacks(folder: Path, *names: str) -> list[Path]:
    folder.mkdir(parents=True, exist_ok=True)
    for name in names:
        (folder / name).write_bytes(b"\0")
    return [folder / name for name in names]


def _asked(r, folder: Path) -> str:
    """The question the server asks instead of writing: it names ``folder`` as the data."""
    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    assert detail["reason"] == DATA_FOLDER
    assert detail["folder"] == str(folder.resolve())
    assert "never writes into your data without asking" in detail["message"]
    return detail["message"]


def _finished(c, r) -> dict:
    assert r.status_code == 201, r.text
    job = r.json()
    c.get(f"/api/jobs/{job['id']}/events", params={"interval": 0.1})
    return c.get(f"/api/jobs/{job['id']}").json()


def _command(name: str, table: Path, out: Path | None = None) -> dict:
    """The request of table command ``name`` on ``table`` (written into ``out``, else with the app's runs)."""
    kind, variant, params = TABLE_COMMANDS[name]
    body = {"kind": kind, "variant": variant, "input_file": str(table), "params": params}
    return {**body, "output_dir": str(out)} if out else body


def _run_of(c, name: str, record: dict) -> Path:
    """The table of a finished run among the app's own runs, and the record of what that run read."""
    run = c.app.state.settings.workdir / name
    run.mkdir()
    TABLE.to_csv(run / "per_stack.csv", index=False)
    (run / "run_config.json").write_text(json.dumps(record))
    return run / "per_stack.csv"


def test_a_one_condition_grouped_run_never_writes_into_the_folder_it_was_filled_from(lab):
    """a11y-r11 R0: the analysed folder of a one-condition experiment is the condition's own,
    so the dataset above it, the folder the user filled from, was never guarded."""
    c, library = lab
    dataset = library / "Lab Gel One"
    stacks = _stacks(dataset / "Only condition", "s1.tif", "s2.tif")
    groups = [{"name": "Only condition", "stacks": [{"path": str(p)} for p in stacks]}]
    folder_job = {"kind": "quant3d", "input_dir": str(stacks[0].parent), "groups": groups}
    # the dataset itself is not empty: what is written is "Lab Gel One 2", in the library
    inner = dataset / "FluoroStats quant3d 2026-12-11 085349 i2iz"
    for out, data in ((dataset, library), (inner, dataset)):
        said = _asked(c.post("/api/jobs", json={**folder_job, "output_dir": str(out)}), data)
        assert "“Lab Gel One" in said
    assert [p.name for p in dataset.iterdir()] == ["Only condition"]  # nothing written there


def test_a_table_command_on_a_runs_table_never_writes_into_the_data_that_run_read(lab):
    """round-11 table-command walk H1: the stacks a run read are guarded for every table command made on its
    table, not only the table's own folder and the one above it. Each condition is a folder of
    its own, so no folder holds the stacks for the guard to find by what it holds."""
    c, library = lab
    dataset = library / "Lab Gel Two"
    a = _stacks(dataset / "Cond A", "a1.tif", "a2.tif")
    b = _stacks(dataset / "Cond B", "b1.tif", "b2.tif")
    groups = [{"stacks": [{"path": str(p)} for p in a]}, {"stacks": [{"path": str(b[0])}]}]
    records = {
        "resolved": {"tool": "viability", "resolved": {"groups": groups}},
        "files_read": {"tool": "quant3d", "files_read": {"stacks": [str(p) for p in a + b]}},
    }
    for how, record in records.items():
        table = _run_of(c, f"run by {how}", record)
        for name in TABLE_COMMANDS:
            r = c.post("/api/jobs", json=_command(name, table, dataset / f"{name} by {how}"))
            assert "a folder this run reads its data from" in _asked(r, dataset), (name, how)
        # left to the app, the same command is kept with its own runs
        job = _finished(c, c.post("/api/jobs", json=_command("compare", table)))
        assert job["status"] == "succeeded"
        assert Path(job["output_dir"]).is_relative_to(c.app.state.settings.workdir)
    assert sorted(p.name for p in dataset.iterdir()) == ["Cond A", "Cond B"]


def test_a_run_asks_before_writing_into_a_dataset_it_does_not_read(lab):
    """round-11 other-dataset walk H1: the guard also protects every other folder that holds stacks or tables,
    and every folder inside one, not only the folders this request reads."""
    c, library = lab
    mine = library / "probe" / "Lab Gel Mine"
    mine.mkdir(parents=True)
    paths = make_tree(mine)
    other = library / "probe" / "layouts" / "Lab Gel Other"
    held = [p.name for p in _stacks(other, "img001.tif", "img002.tif", "img003.tif")]
    (other / "samples.csv").write_text("x\n")
    manifest = domains_manifest(paths)
    runs = (
        {"kind": "domains", "manifest": manifest},
        {"kind": "quant3d", "input_dir": str(mine / "A")},
        _command("compare", _run_of(c, "run of mine", {"tool": "viability", "resolved": manifest})),
    )
    for body in runs:
        for out in (other / "FluoroStats run 2026-12-11 081503 x9zz", other / "deeper" / "run"):
            said = _asked(c.post("/api/jobs", json={**body, "output_dir": str(out)}), other)
            assert "holds 3 image stacks and 1 table" in said and "reads its data from" not in said
            assert str(library) not in said  # names, never whole paths
    assert sorted(p.name for p in other.iterdir()) == [*held, "samples.csv"]
    # a folder that holds no data asks nothing: the run writes there
    free = library / "probe" / "results" / "cmp"
    job = _finished(c, c.post("/api/jobs", json={**runs[2], "output_dir": str(free)}))
    assert job["status"] == "succeeded" and job["output_dir"] == str(free.resolve())

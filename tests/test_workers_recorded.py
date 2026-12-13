"""A run whose stacks-at-once was left to the run (``--workers auto``) says so in its
record beside the count it chose, so the record reads "Automatic (8)", never a bare 8
the user did not set (r15 timecourse L20)."""

from __future__ import annotations

import json

import numpy as np
import tifffile
from click.testing import CliRunner
from cli_data import blob_2d, make_dataset

from fluorostats import depth_batch
from fluorostats.cli import cli


def _decay(path, lam: float) -> None:
    z = np.arange(12)[:, None, None]
    vol = np.broadcast_to((200 * np.exp(-z / lam) + 10).astype(np.float32), (12, 8, 8))
    tifffile.imwrite(path, np.ascontiguousarray(vol))


def test_a_depth_run_records_that_it_chose_its_stacks_at_once(tmp_path):
    groups = []
    for g, lam in (("A", 4.0), ("B", 8.0)):
        (tmp_path / g).mkdir()
        for i in range(2):
            _decay(tmp_path / g / f"s{i}.tif", lam + i)
        stacks = [{"label": f"{g}{i}", "path": str(tmp_path / g / f"s{i}.tif")} for i in range(2)]
        groups.append({"name": g, "stacks": stacks})
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps({"n_surface": 2, "groups": groups}))
    for workers, out in (("auto", "chosen"), (1, "given")):
        depth_batch.run(mpath, output_override=str(tmp_path / out), workers=workers)
    chosen = json.loads((tmp_path / "chosen" / "run_config.json").read_text())
    given = json.loads((tmp_path / "given" / "run_config.json").read_text())
    assert chosen["workers_auto"] is True and chosen["workers"] >= 1
    assert given["workers_auto"] is False and given["workers"] == 1


def test_a_folder_run_records_that_it_chose_its_images_at_once(tmp_path):
    make_dataset(tmp_path / "in", blob_2d)
    records = {}
    for name, extra in (("auto", []), ("one", ["--workers", "1"])):
        out = tmp_path / name
        args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out), *extra]
        ran = CliRunner().invoke(cli, args)
        assert ran.exit_code == 0, ran.output
        records[name] = json.loads((out / "run_config.json").read_text())
    assert records["auto"]["workers_auto"] is True
    assert records["one"]["workers_auto"] is False and records["one"]["workers"] == 1

"""A TIFF of a few planes that does not say whether they are z-slices or channels: read
as z until someone says otherwise, asked about in the GUI, said with --planes on the
command line and kept in the run's record (r14 ood M5)."""

from __future__ import annotations

import json
import warnings
from urllib.parse import unquote

import numpy as np
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import io
from fluorostats.cli import cli
from fluorostats.io_canonical import planes


def _planes_file(path, n: int = 4) -> None:
    # one blob per plane, each in its own place: as channels, a picture of 4 signals
    arr = np.zeros((n, 32, 32), np.uint16)
    for i in range(n):
        arr[i, 4 + 6 * i : 9 + 6 * i, 4:28] = 1000 + 100 * i
    tifffile.imwrite(path, arr, metadata=None, photometric="minisblack")  # read as IYX


def _said(caught) -> list[str]:
    return [str(w.message) for w in caught if "planes are z-slices or channels" in str(w.message)]


def test_unlabelled_planes_are_z_until_said_and_marked_for_asking(tmp_path):
    f = tmp_path / "q.tif"
    _planes_file(f)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        arr, meta = io.load_volume(f)
    assert arr.shape == (1, 4, 32, 32) and meta["unlabelled_planes"] == 4
    # named for its file and recorded, as every note on the data is (r15 correctness N2, walk N18)
    [said] = _said(caught)
    assert said.endswith(
        "/q.tif: the file does not say whether its 4 planes are z-slices or channels; they are "
        "read as z-slices of one stack (nothing said otherwise)."
    )
    with warnings.catch_warnings(record=True) as caught, planes("channels"):
        warnings.simplefilter("always")
        arr, meta = io.load_volume(f)
    assert arr.shape == (4, 1, 32, 32) and meta["unlabelled_planes"] == 4
    # an answer given is no note the run records, yet the console still names the file (r15 walk N18)
    assert _said(caught)[0].endswith(
        "/q.tif: the file does not say whether its 4 planes are z-slices or channels; they are read as channels, as asked."
    )
    with warnings.catch_warnings(record=True) as caught, planes("z"):
        warnings.simplefilter("always")
        assert io.load_volume(f)[0].shape == (1, 4, 32, 32)
    assert _said(caught)[0].endswith("read as z-slices of one stack.")
    # many planes are a z-stack: read as z, never asked about
    many = tmp_path / "many.tif"
    _planes_file(many, 12)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        assert "unlabelled_planes" not in io.load_volume(many)[1]


def test_the_command_line_reads_planes_as_said_and_records_it(tmp_path):
    root = tmp_path / "in"
    for cond in ("Plain", "Treated"):
        (root / cond).mkdir(parents=True)
        for i in range(2):
            _planes_file(root / cond / f"s{i}.tif")
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(root), "--output", str(out), "--no-plots", "--workers", "1"]
    ran = CliRunner().invoke(
        cli, [*args, "--no-overlays", "--planes", "channels", "--channel", "2"]
    )
    assert ran.exit_code == 0, ran.output
    record = json.loads((out / "run_config.json").read_text())
    assert record["planes"] == "channels"
    refused = CliRunner().invoke(cli, ["quant2d", "--planes", "rows"])
    assert refused.exit_code == 2 and "'rows' is not one of 'z', 'channels'" in refused.output


def test_the_gui_asks_and_reads_every_view_of_the_file_as_answered(tmp_path):
    pytest.importorskip("fastapi")
    from gui_data import served

    env = served(tmp_path)
    c, root = env["client"], env["root"]
    f = root / "q.tif"
    _planes_file(f, 7)
    meta = c.get("/api/stack/meta", params={"path": str(f)}).json()
    assert (meta["shape"][:2], meta["unlabelled_planes"], meta["planes"]) == ([1, 7], 7, None)
    head = c.post("/api/stack/headers", json={"paths": [str(f)]}).json()[0]
    assert head["imaging"]["unlabelled_planes"] == 7 and head["imaging"]["planes"] is None
    said = c.post("/api/stack/planes", json={"paths": [str(f)], "planes": "channels"})
    assert said.status_code == 200 and said.json()["planes"] == "channels"
    meta = c.get("/api/stack/meta", params={"path": str(f)}).json()
    assert (meta["shape"][:2], meta["planes"]) == ([7, 1], "channels")
    assert any("read as channels, as asked" in w for w in meta["warnings"])
    head = c.post("/api/stack/headers", json={"paths": [str(f)]}).json()[0]
    assert head["imaging"]["shape"][:2] == [7, 1]
    # the answer rides with how the file was imaged, header and picture alike, so Run never
    # asks again about a file answered in Explore (r15 walk N15)
    assert head["imaging"]["planes"] == "channels"
    thumb = c.get("/api/stack/thumb", params={"path": str(f)})
    assert json.loads(unquote(thumb.headers["X-Imaging"]))["planes"] == "channels"
    refused = c.post("/api/stack/planes", json={"paths": [str(f)], "planes": "rows"})
    assert refused.status_code == 422
    outside = c.post("/api/stack/planes", json={"paths": [str(tmp_path)], "planes": "z"})
    assert outside.status_code in (403, 404)

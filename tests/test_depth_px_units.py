"""The depth driver's console text in the run's depth unit: slices when no stack gave a z-step."""

import json
import re

import numpy as np
import pytest
import tifffile

from fluorostats import depth_batch, io


def _stack(path, lam, n_z=20, yx=8):
    z = np.arange(n_z)[:, None, None]
    vol = np.broadcast_to((200 * np.exp(-z / lam) + 10).astype(np.float32), (n_z, yx, yx))
    tifffile.imwrite(path, np.ascontiguousarray(vol))


@pytest.mark.parametrize(("pixel_size", "unit"), [(None, "slices"), ("0.5", "slices")])
def test_a_run_of_uncalibrated_stacks_says_its_depths_in_slices(
    tmp_path, capsys, monkeypatch, pixel_size, unit
):
    # r15 depth walk N3: the figures said "Depth (px)" but the summary "λ = 3.85 µm",
    # "=== AUC 0–20 µm ===" and "reaches past the stack's 19 µm". r35 real-data N6: with the
    # pixel size given and no z-step the notes say slices, and the console said px. r37 walk F-3:
    # a fully uncalibrated stack's depth is slices too, never px
    if pixel_size:
        monkeypatch.setenv(io.PIXEL_SIZE_ENV, pixel_size)
    groups = []
    for name, lam in [("fast", 4.0), ("slow", 9.0)]:
        stacks = []
        for i in range(3):
            p = tmp_path / f"{name}_{i}.tif"
            _stack(p, lam + i)
            stacks.append({"label": f"{name} {i}", "path": str(p)})
        groups.append({"name": name, "stacks": stacks})
    m = {"auc_windows_um": [[0, 30], "full"], "output_dir": str(tmp_path / "out"), "groups": groups}
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    with pytest.warns(RuntimeWarning) as rec:
        depth_batch.run(mpath)
    reaches = [str(w.message) for w in rec if "reaches past" in str(w.message)]
    assert reaches and all(f"0–30 {unit} reaches past the stack's 19 {unit}" in s for s in reaches)
    assert all("µm" not in s for s in reaches)
    out = capsys.readouterr().out
    summary = out[out.index("=== AUC") :]
    assert f"=== AUC 0–30 {unit} (normalised) ===" in summary
    assert re.search(rf"λ=\s*[\d.]+ {unit}", summary)
    assert re.search(rf"λ mean=\s*[\d.]+ {unit}", summary)
    assert "µm" not in summary


def test_a_run_of_calibrated_stacks_still_says_um(tmp_path, capsys):
    z = np.arange(10)[:, None, None]
    vol = (100 * np.exp(-z / 3.0) + 10)[:, None].repeat(6, 2).repeat(6, 3).astype(np.uint16)
    groups = []
    for name in ("A", "B"):
        p = tmp_path / f"{name}.tif"
        tifffile.imwrite(
            p, vol, imagej=True, metadata={"spacing": 2.0, "unit": "micron", "axes": "ZCYX"}
        )
        groups.append({"name": name, "stacks": [{"label": name, "path": str(p)}]})
    m = {"auc_windows_um": [[0, 10]], "output_dir": str(tmp_path / "out"), "groups": groups}
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    depth_batch.run(mpath)
    out = capsys.readouterr().out
    assert "=== AUC 0–10 µm (normalised) ===" in out and re.search(r"λ mean=\s*[\d.]+ µm", out)

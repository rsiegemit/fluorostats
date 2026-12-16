"""Each time point of a time-lapse as a sample of its own (`io.Frame`): read by the loaders,
named in a manifest's stacks, and expanded by the folder analyses (--time-points each)."""

from __future__ import annotations

import json
import pickle

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import io
from fluorostats.cli import cli


def _timelapse(path):
    """An ImageJ TZYX time-lapse of 3 time points, time point t holding t + 1."""
    data = np.stack([np.full((4, 8, 8), t + 1, np.uint16) for t in range(3)])
    data[:, :, 0, 0] = 0  # some contrast
    tifffile.imwrite(path, data, imagej=True, metadata={"axes": "TZYX"})


def _blobs(shape, seed):
    rng = np.random.default_rng(seed)
    arr = rng.integers(10, 40, shape).astype(np.uint16)
    arr[:, 4:10, 4:10] = 900
    arr[:, 14:18, 12 + seed % 4 : 18 + seed % 4] = 900
    return arr


def test_a_frame_reads_one_time_point_and_survives_a_worker(tmp_path):
    _timelapse(tmp_path / "t.tif")
    frame = io.Frame(tmp_path / "t.tif", frame=2)
    back = pickle.loads(pickle.dumps(frame))
    assert back.frame == 2 and back.label == "t.tif [t 3]" and type(back.parent) is not io.Frame
    assert repr(back).startswith("Frame(") and back == tmp_path / "t.tif"
    with pytest.warns(io.notes.DataNote, match=r"t.tif \[t 3\]: no z/y/x calibration"):
        arr, _ = io.load_volume(back)
    assert arr[0, 0, 1, 1] == 3
    assert io.frame_of(tmp_path / "t.tif", None) == tmp_path / "t.tif"
    assert io.frame_of(str(tmp_path / "t.tif"), 1).frame == 1
    assert io.time_point_count(tmp_path / "t.tif") == 3
    with pytest.raises(ValueError, match="time point 5 was asked for; the file has 3"):
        io.load_volume(io.Frame(tmp_path / "t.tif", frame=4))
    bad = {"label": "a", "path": str(tmp_path / "t.tif"), "time_point": -1}
    (tmp_path / "bad.json").write_text(json.dumps({"groups": [{"name": "A", "stacks": [bad]}]}))
    r = CliRunner().invoke(
        cli, ["depth", str(tmp_path / "bad.json"), "--output", str(tmp_path / "o")]
    )
    assert r.exit_code != 0 and "time_point must be a whole number from 0" in r.output


def test_quant3d_measures_each_time_point_as_a_sample(tmp_path):
    root = tmp_path / "in"
    (root / "A").mkdir(parents=True)
    data = np.stack([_blobs((4, 24, 24), seed=t) for t in range(3)])
    tifffile.imwrite(root / "A" / "s0.tif", data, imagej=True, metadata={"axes": "TZYX"})
    one = _blobs((4, 24, 24), seed=7)
    tifffile.imwrite(root / "A" / "s1.tif", one, imagej=True, metadata={"axes": "ZYX"})
    out = tmp_path / "out"
    args = ["quant3d", "--input", str(root), "--output", str(out), "--no-plots", "--workers", "1"]
    r = CliRunner().invoke(cli, [*args, "--time-points", "each", "--save-labels"])
    assert r.exit_code == 0, r.output
    assert list(pd.read_csv(out / "per_file.csv")["file"]) == [
        "s0.tif [t 1]",
        "s0.tif [t 2]",
        "s0.tif [t 3]",
        "s1.tif",
    ]
    assert (out / "overlays" / "A" / "s0_t2_overlay.png").is_file()
    assert (out / "labels" / "A" / "s0_t3.tif").is_file()
    # honest: the time points of one file are repeated measures, not independent samples
    noted = json.loads((out / "run_config.json").read_text())["notes"]
    assert any(
        n["code"] == "time_points_as_samples" and "pseudo-replication" in n["text"] for n in noted
    )


def test_time_points_counted_as_samples_draw_no_stars_and_flag_every_test(tmp_path, monkeypatch):
    from fluorostats import plots, stats

    root = tmp_path / "in"
    for i, cond in enumerate(("A", "B", "C")):
        (root / cond).mkdir(parents=True)
        data = np.stack([_blobs((4, 24, 24), seed=t + 3 * i) for t in range(3)])
        tifffile.imwrite(root / cond / "s0.tif", data, imagej=True, metadata={"axes": "TZYX"})
    drawn = []
    real = plots.summary_panel
    monkeypatch.setattr(plots, "summary_panel", lambda *a, **k: drawn.append(k) or real(*a, **k))
    out = tmp_path / "out"
    args = ["quant3d", "--input", str(root), "--output", str(out), "--no-overlays"]
    r = CliRunner().invoke(cli, [*args, "--workers", "1", "--time-points", "each"])
    assert r.exit_code == 0, r.output
    assert drawn and drawn[0]["show_pvalues"] is False
    for name in ("pvalues.csv", "omnibus.csv"):
        table = pd.read_csv(out / "plots" / name)
        assert table["pseudo_replicated"].all(), name
        assert table["reason"].str.contains(stats.PSEUDO_REPLICATION_REASON, regex=False).all()
    assert pd.read_csv(out / "plots" / "pvalues.csv")["significance"].isna().all()


def test_a_manifest_names_its_time_point_and_each_is_for_folders(tmp_path):
    _timelapse(tmp_path / "t.tif")
    stacks = [
        {"label": f"t{t}", "path": str(tmp_path / "t.tif"), "time_point": t} for t in range(3)
    ]
    manifest = tmp_path / "m.json"
    body = {"auc_windows_um": ["full"], "groups": [{"name": "A", "stacks": stacks}]}
    manifest.write_text(json.dumps(body))
    out = tmp_path / "out"
    r = CliRunner().invoke(cli, ["depth", str(manifest), "--output", str(out), "--workers", "1"])
    assert r.exit_code == 0, r.output
    table = pd.read_csv(out / "auc_per_stack.csv")
    assert list(table["stack"]) == ["t0", "t1", "t2"]
    assert table["surface_intensity_subtracted"].is_monotonic_increasing  # t + 1 in each
    codes = {n["code"] for n in json.loads((out / "run_config.json").read_text())["notes"]}
    assert "time_points_as_samples" in codes
    # time as the condition: the same file in each condition, said too
    by_time = {
        "auc_windows_um": ["full"],
        "groups": [{"name": f"t{t + 1}", "stacks": [stacks[t]]} for t in range(3)],
    }
    manifest.write_text(json.dumps(by_time))
    r = CliRunner().invoke(cli, ["depth", str(manifest), "--output", str(out), "--overwrite"])
    assert r.exit_code == 0, r.output
    noted = json.loads((out / "run_config.json").read_text())["notes"]
    assert any(n["code"] == "time_points_as_conditions" for n in noted)
    each = ["depth", str(manifest), "--output", str(out), "--time-points", "each"]
    r = CliRunner().invoke(cli, each)
    assert r.exit_code != 0 and "--time-points each is for the folder analyses" in r.output

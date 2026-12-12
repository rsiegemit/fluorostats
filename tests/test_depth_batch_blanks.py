"""Tests for fluorostats.depth_batch's blanks: a blank that cannot be used refuses the
run up front, naming its condition; one shorter than its stacks is held at its last
level past its end, and says so (one of another size: test_depth_blank_size)."""

import json
import warnings

import numpy as np
import pandas as pd
import pytest

from depth_data import decay_stack, flat_stack
from fluorostats import depth_batch


def _manifest(tmp_path, groups):
    m = {"n_surface": 2, "auc_windows_um": ["full"], "output_dir": str(tmp_path / "out")}
    m["groups"] = [
        {"name": name, "background": str(blank), "stacks": [{"label": s.stem, "path": str(s)}]}
        for name, blank, s in groups
    ]
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(m))
    return path


def _run(path):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # uncalibrated test stacks
        return depth_batch.run(path)


def test_an_all_zero_blank_refuses_the_run_up_front_naming_each_condition(tmp_path):
    for name in ("zero", "also zero"):
        flat_stack(tmp_path / f"{name}.tif", value=0.0)
    flat_stack(tmp_path / "ok.tif", value=5.0)
    for i in range(3):
        decay_stack(tmp_path / f"s{i}.tif")
    path = _manifest(
        tmp_path,
        [
            ("Normal", tmp_path / "ok.tif", tmp_path / "s0.tif"),
            ("All zero", tmp_path / "zero.tif", tmp_path / "s1.tif"),
            ("Zero 2", tmp_path / "also zero.tif", tmp_path / "s2.tif"),
        ],
    )
    with pytest.raises(ValueError) as e:
        _run(path)
    msg = str(e.value)
    assert msg.startswith("a blank cannot be used:\n  - ")
    assert "group 'All zero': blank zero.tif: no slice has a mean > 0" in msg
    assert "group 'Zero 2': blank also zero.tif" in msg
    assert "remove it to analyse the condition without a blank, or choose another" in msg
    assert "Normal" not in msg
    assert not (tmp_path / "out").exists()  # refused before any stack is analysed


def test_an_unreadable_blank_is_named_as_the_conditions_blank(tmp_path):
    (tmp_path / "b.tif").write_text("not an image")
    decay_stack(tmp_path / "s0.tif")
    groups = [{"name": "A", "background": str(tmp_path / "b.tif"), "stacks": []}]
    with pytest.raises(ValueError, match=r"group 'A': blank b.tif: not a TIFF file"):
        depth_batch.load_blanks(groups, {"channel": 0, "reducer": "mean"})


def test_a_short_blank_is_held_past_its_end_and_disclosed(tmp_path):
    flat_stack(tmp_path / "short.tif", value=5.0, n_z=6)
    flat_stack(tmp_path / "full.tif", value=5.0, n_z=16)
    decay_stack(tmp_path / "s0.tif", n_z=16)
    decay_stack(tmp_path / "s1.tif", n_z=16)
    short = _manifest(tmp_path, [("A", tmp_path / "short.tif", tmp_path / "s0.tif")])
    with pytest.warns(RuntimeWarning, match=r"s0.tif: its blank covers 0–5 µm of its 15 µm"):
        out = depth_batch.run(short, output_override=str(tmp_path / "short_out"))
    record = json.loads((out / "run_config.json").read_text())
    assert record["blank_shorter_than_stacks"] == [
        {"group": "A", "stack": "s0", "blank_depth_um": 5.0, "stack_depth_um": 15.0}
    ]
    # a flat blank held at its last level subtracts what the full blank does
    full = _manifest(tmp_path, [("A", tmp_path / "full.tif", tmp_path / "s1.tif")])
    ref = _run(full)
    a, b = (pd.read_csv(d / "auc_per_stack.csv") for d in (out, ref))
    assert np.allclose(a["auc_normalized_full"], b["auc_normalized_full"])
    assert json.loads((ref / "run_config.json").read_text())["blank_shorter_than_stacks"] == []


def test_a_blank_one_z_step_short_of_its_stack_is_the_same_depth_and_never_listed():
    """The same-depth rule of the comparisons (one z-step or 1 %): 475.2 against 480 µm at 4.8 µm
    steps is one depth; two steps short is a short blank."""
    from fluorostats import depth_blanks

    def row(blank, stack):
        result = {"blank_depth_um": blank, "max_depth_um": stack, "voxel_z_um": 4.8}
        return {"group": "A", "stack": "s", "result": result}

    assert depth_blanks.short_blanks([row(475.2, 480.0), row(None, 480.0)]) == []
    assert [r["blank_depth_um"] for r in depth_blanks.short_blanks([row(470.4, 480.0)])] == [470.4]
    assert depth_blanks.shorter(10.0, 20.0, float("nan"))

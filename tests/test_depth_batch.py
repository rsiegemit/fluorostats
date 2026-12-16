"""Smoke test for the depth-penetration batch driver (fluorostats.depth_batch)."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile

from depth_data import decay_stack, flat_stack
from fluorostats import depth, depth_batch, depth_run_figures
from fluorostats.depth_batch import load_blank


def _smoke_decay_stack(path, lam, n_z=20, yx=8, bg=10.0, i0=200.0):
    """Write a synthetic z-stack whose per-slice mean is i0*exp(-z/lam)+bg."""
    z = np.arange(n_z)[:, None, None]
    vol = np.broadcast_to((i0 * np.exp(-z / lam) + bg).astype(np.float32), (n_z, yx, yx))
    tifffile.imwrite(path, np.ascontiguousarray(vol))


def test_depth_batch_run(tmp_path):
    blank = tmp_path / "blank.tif"
    _smoke_decay_stack(blank, lam=1e9, i0=0.0)  # flat background
    manifest = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 2,
        "auc_windows_um": [[0, 10], "full"],
        "output_dir": str(tmp_path / "out"),
        "groups": [],
    }
    for gname, lam in [("fast", 8.0), ("slow", 40.0)]:
        stacks = []
        for i in range(2):
            p = tmp_path / f"{gname}_{i}.tif"
            _smoke_decay_stack(p, lam=lam)
            stacks.append({"label": f"{gname} {i}", "path": str(p)})
        manifest["groups"].append({"name": gname, "background": str(blank), "stacks": stacks})
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps(manifest))

    with pytest.warns(RuntimeWarning, match="no z/y/x calibration"):
        depth_batch.run(mpath)

    out = tmp_path / "out"
    assert (out / "auc_per_stack.csv").exists()
    assert (out / "group_depth_summary.csv").exists()

    ps = pd.read_csv(out / "auc_per_stack.csv")
    assert len(ps) == 4  # 2 groups x 2 stacks
    # plain TIFFs carry no calibration: the table records that the 1 µm z-step is a default
    assert list(ps.columns[-10:]) == [
        "voxel_size_source",
        "window_complete_0_10um",
        "window_complete_full",
        "surface_mode",
        "surface_offset_um",
        "surface_censored_fraction",
        "lambda_censored",
        "lambda_bound_um",
        "channel_used",
        "starts_above_surface",
    ]
    assert (ps["channel_used"] == "0 (Ch1)").all()  # the manifest's channel, recorded
    assert (ps["surface_mode"] == "first_slice").all()
    # each decays from its first slice: none seems to start above the sample
    assert (ps["starts_above_surface"] == 0).all()
    assert ps["surface_offset_um"].isna().all()
    assert (ps[["window_complete_0_10um", "window_complete_full"]] == 1).all().all()
    assert (ps["voxel_size_source"] == "z:default,y:default,x:default").all()
    assert set(ps["group"]) == {"fast", "slow"}
    # slower decay retains signal deeper -> larger surface-normalised full-depth AUC
    assert (
        ps[ps.group == "slow"].auc_normalized_full.mean()
        > ps[ps.group == "fast"].auc_normalized_full.mean()
    )


# ---------------------------------------------------------------------------
# Helper: a blank whose last slices are zero
# ---------------------------------------------------------------------------


def _zero_tail_blank(path, n_z=16, yx=8, good_slices=8):
    """Blank with last slices == 0 to exercise the trim-trailing-zeros branch."""
    vol = np.zeros((n_z, yx, yx), dtype=np.float32)
    vol[:good_slices] = 5.0  # only first half has signal
    tifffile.imwrite(path, vol)


# ---------------------------------------------------------------------------
# Full run with multiple replicate blanks  (lines 458-461)
# ---------------------------------------------------------------------------


def test_run_with_replicate_blanks(tmp_path):
    """background as a list of paths triggers the replicate-averaging branch."""
    blank1 = tmp_path / "blank1.tif"
    blank2 = tmp_path / "blank2.tif"
    flat_stack(blank1, value=5.0)
    flat_stack(blank2, value=6.0)

    s0 = tmp_path / "s0.tif"
    decay_stack(s0)

    manifest = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 2,
        "auc_windows_um": [[0, 8]],
        "output_dir": str(tmp_path / "out"),
        "groups": [
            {
                "name": "A",
                "background": [str(blank1), str(blank2)],  # list of blanks
                "stacks": [{"label": "s0", "path": str(s0)}],
            }
        ],
    }
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps(manifest))

    out = depth_batch.run(mpath)
    # the decay stack minus the averaged 5.5 blank, normalised to the first 2 slices
    s0_curve = 150 * np.exp(-np.arange(16) / 20.0) + 5.0 - 5.5
    expected = depth.auc_depth(np.arange(16.0), s0_curve / s0_curve[:2].mean(), z_max=8.0)
    ps = pd.read_csv(out / "auc_per_stack.csv")
    assert ps["auc_normalized_0_8um"].iloc[0] == pytest.approx(expected, rel=1e-5)


# ---------------------------------------------------------------------------
# load_blank — replicate lengths and dropped non-positive slices are announced
# ---------------------------------------------------------------------------

_CFG = {"channel": 0, "reducer": "mean"}


def test_load_blank_announces_replicates_cut_to_the_shortest(tmp_path):
    flat_stack(tmp_path / "b1.tif", value=5.0, n_z=16)
    flat_stack(tmp_path / "b2.tif", value=7.0, n_z=10)
    with pytest.warns(
        RuntimeWarning,
        match=r"blanks b1.tif \(0–15 µm\) and b2.tif \(0–9 µm\) are averaged over their "
        r"common depth, 0–9 µm; to cover 0–15 µm, use b1.tif alone\.",
    ) as caught:
        blank = load_blank([str(tmp_path / "b1.tif"), str(tmp_path / "b2.tif")], _CFG)
    np.testing.assert_allclose(blank.mean, np.full(10, 6.0))
    # a note the run records, so its Methods says it
    common = [
        w.message for w in caught if getattr(w.message, "code", None) == "blanks_common_depth"
    ]
    assert [n.fields for n in common] == [{"common_depth_um": 9.0}]


def test_load_blank_announces_dropped_mid_stack_slices(tmp_path):
    vol = np.full((12, 8, 8), 5.0, dtype=np.float32)
    vol[4] = 0.0  # one empty slice mid-stack
    vol[9:] = 0.0  # three trailing
    tifffile.imwrite(tmp_path / "b.tif", vol)
    with pytest.warns(
        RuntimeWarning,
        match="left out 4 of its 12 slices whose mean is zero or below "
        r"\(1 mid-stack, 3 at the end\)",
    ):
        blank = load_blank(str(tmp_path / "b.tif"), _CFG)
    np.testing.assert_array_equal(blank.depth_um, [0, 1, 2, 3, 5, 6, 7, 8])


# ---------------------------------------------------------------------------
# Full run — blank with trailing zero slices (trim branch)
# ---------------------------------------------------------------------------


def test_run_blank_trailing_zeros_trimmed(tmp_path):
    """Blank with trailing zero slices triggers the valid.all() False branch."""
    blank = tmp_path / "blank_zeros.tif"
    _zero_tail_blank(blank, n_z=16, good_slices=8)

    s0 = tmp_path / "s0.tif"
    decay_stack(s0)

    manifest = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 2,
        "auc_windows_um": [[0, 8]],
        "output_dir": str(tmp_path / "out"),
        "groups": [
            {
                "name": "A",
                "background": str(blank),
                "stacks": [{"label": "s0", "path": str(s0)}],
            }
        ],
    }
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps(manifest))

    with pytest.warns(
        RuntimeWarning, match=r"left out 8 of its 16 slices.*\(0 mid-stack, 8 at the end\)"
    ):
        out = depth_batch.run(mpath)
    # The blank is 5 over 0-7 µm and held at 5 beyond, so the stack is exactly its decay.
    s0_curve = 150 * np.exp(-np.arange(16) / 20.0)
    expected = depth.auc_depth(np.arange(16.0), s0_curve / s0_curve[:2].mean(), z_max=8.0)
    ps = pd.read_csv(out / "auc_per_stack.csv")
    assert ps["auc_normalized_0_8um"].iloc[0] == pytest.approx(expected, rel=1e-5)


def test_run_announces_partial_window_and_mismatched_blanks(tmp_path):
    def ij(path, value, spacing, n_z=6):
        tifffile.imwrite(
            path,
            np.full((n_z, 1, 6, 6), value, np.uint16),
            imagej=True,
            metadata={"spacing": spacing, "axes": "ZCYX"},
        )

    ij(tmp_path / "b1.tif", 5, 2.0)
    ij(tmp_path / "b2.tif", 6, 4.0)  # different z-step
    z = np.arange(6)[:, None, None]
    tifffile.imwrite(
        tmp_path / "s.tif",
        (100 * np.exp(-z / 3.0) + 10)[:, None].repeat(6, 2).repeat(6, 3).astype(np.uint16),
        imagej=True,
        metadata={"spacing": 2.0, "axes": "ZCYX"},
    )
    m = {
        "auc_windows_um": [[0, 50]],
        "output_dir": str(tmp_path / "out"),  # stack is 10 µm deep
        "groups": [
            {
                "name": "A",
                "background": [str(tmp_path / "b1.tif"), str(tmp_path / "b2.tif")],
                "stacks": [{"label": "s", "path": str(tmp_path / "s.tif")}],
            }
        ],
    }
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    with pytest.warns(RuntimeWarning) as rec:
        depth_batch.run(mpath)
    msgs = " | ".join(str(w.message) for w in rec)
    assert "different z-steps" in msgs
    assert "reaches past the stack" in msgs
    ps = pd.read_csv(tmp_path / "out" / "auc_per_stack.csv")
    assert ps["voxel_size_source"].tolist() == ["z:file-unit-unknown,y:default,x:default"]


def test_window_covered_um_is_clamped_at_zero(tmp_path):
    """A window starting past the stack end covers 0 µm, not a negative depth."""
    s0 = tmp_path / "s0.tif"
    decay_stack(s0, n_z=11)  # 0-10 µm at the 1 µm default
    cfg = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 2,
        "fit_offset": False,
        "fit_r2_threshold": 0.85,
        "windows": [(5.0, 20.0), (50.0, 60.0)],
    }
    with pytest.warns(RuntimeWarning, match="only 0 slices of it"):
        res = depth_batch.analyse_stack(s0, None, cfg)
    assert res["auc"]["5_20um"]["covered_um"] == 5.0
    assert res["auc"]["50_60um"]["covered_um"] == 0.0
    assert np.isnan(res["auc"]["50_60um"]["normalized"])


def test_a_window_inside_the_normalisation_slices_has_no_normalised_auc(tmp_path):
    """A window ending within the slices each profile is normalised to measures the
    reference itself (its normalised AUC is its width for every stack): NaN, said why."""
    s0 = tmp_path / "s0.tif"
    decay_stack(s0, n_z=11)  # 0-10 µm at the 1 µm default; slices 0-2 µm are the reference
    cfg = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 3,
        "fit_offset": False,
        "fit_r2_threshold": 0.85,
        "windows": [(0.0, 2.0), (0.0, 5.0)],
    }
    with pytest.warns(RuntimeWarning, match=r"0–2 µm ends within the first 3 slices"):
        res = depth_batch.analyse_stack(s0, None, cfg)
    assert np.isnan(res["auc"]["0_2um"]["normalized"])
    assert res["auc"]["0_2um"]["absolute"] > 0  # the signal there is still measured
    assert np.isfinite(res["auc"]["0_5um"]["normalized"])
    # the slices that emptied it are kept, for the contrasts' reason (r37 synthetic F2)
    assert [res["auc"][w]["inside_reference_slices"] for w in ("0_2um", "0_5um")] == [3, 0]


def test_the_record_says_how_deep_the_primary_stacks_reach(tmp_path):
    # FC4: Methods says how the AUC windows met the stacks, from the depths recorded here
    for name, n_z in (("a", 16), ("b", 8), ("c", 30)):
        decay_stack(tmp_path / f"{name}.tif", n_z=n_z)
    out = tmp_path / "out"
    stacks = [{"label": n, "path": str(tmp_path / f"{n}.tif")} for n in ("a", "b")]
    aux = {"label": "c", "path": str(tmp_path / "c.tif"), "role": "aux"}
    m = {"auc_windows_um": [[0, 4]], "output_dir": str(out)}
    m["groups"] = [{"name": "A", "stacks": [*stacks, aux]}]
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    depth_batch.run(mpath)
    cfg = json.loads((out / "run_config.json").read_text())
    assert cfg["stack_depth_um"] == {"shallowest": 7.0, "deepest": 15.0}  # aux c aside
    assert cfg["contrast_rows"] == {
        "table": "auc_per_stack.csv",
        "where": ["role=primary"],
        "measure_where": ["lambda_um:lambda_fit_ok=1"],
    }
    assert depth_batch.stack_depths([]) == {}


def test_rerun_removes_stale_figures_and_writes_run_config_last(tmp_path, capsys, monkeypatch):
    # Regression: figures of windows dropped from the manifest survived a rerun, and
    # run_config.json was written before analysis, so a failed run left the new
    # configuration next to the old run's tables.
    s0 = tmp_path / "s0.tif"
    decay_stack(s0)
    out = tmp_path / "out"
    m = {
        "auc_windows_um": [[0, 4], [0, 8]],
        "output_dir": str(out),
        "groups": [{"name": "A", "stacks": [{"label": "s0", "path": str(s0)}]}],
    }
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    depth_batch.run(mpath)
    assert (out / "fig_auc_normalized_0_4um.png").exists()
    assert (out / "fig_auc_retention_multiwindow.pdf").exists()
    (out / "notes.png").write_bytes(b"x")  # not the tool's
    capsys.readouterr()

    mpath.write_text(json.dumps({**m, "auc_windows_um": [[0, 8]]}))
    depth_batch.run(mpath)
    text = capsys.readouterr().out
    gone = ["fig_auc_absolute_0_4um", "fig_auc_normalized_0_4um", "fig_auc_retention_multiwindow"]
    for stem in gone:
        for ext in ("png", "pdf"):
            assert not (out / f"{stem}.{ext}").exists()
            assert f"{stem}.{ext} (not produced by this run)" in text
    assert "fig_auc_normalized_0_8um.png (not" not in text  # rewritten, not removed
    assert (out / "fig_auc_normalized_0_8um.png").exists() and (out / "notes.png").exists()
    assert json.loads((out / "run_config.json").read_text())["channel_names"] == ["Ch1"]
    assert json.loads((out / "run_config.json").read_text())["resolved"]["auc_windows_um"] == [
        [0, 8]
    ]

    def fail(*a, **k):
        raise RuntimeError("analysis failed")

    monkeypatch.setattr(depth_batch, "analyse_stack", fail)
    with pytest.raises(RuntimeError, match="analysis failed"):
        depth_batch.run(mpath)
    marker = {"tool": "depth", "status": "incomplete"}  # M3: still this tool's folder
    assert json.loads((out / "run_config.json").read_text()) == marker


def test_an_interrupted_run_leaves_a_marker_and_the_rerun_is_accepted(tmp_path, monkeypatch):
    # Regression (M3): a run killed after writing outputs left no run_config.json, so
    # the next run of the same tool refused the folder.
    decay_stack(tmp_path / "s0.tif")
    m = {
        "output_dir": str(tmp_path / "out"),
        "groups": [{"name": "A", "stacks": [{"label": "s0", "path": str(tmp_path / "s0.tif")}]}],
    }
    (tmp_path / "m.json").write_text(json.dumps(m))

    def interrupted(*a, **k):
        raise KeyboardInterrupt

    with monkeypatch.context() as mp:
        mp.setattr(depth_batch, "write_contrasts_csv", interrupted)
        with pytest.raises(KeyboardInterrupt):
            depth_batch.run(tmp_path / "m.json")
    out = tmp_path / "out"
    assert (out / "auc_per_stack.csv").exists()
    marker = {"tool": "depth", "status": "incomplete"}
    assert json.loads((out / "run_config.json").read_text()) == marker
    depth_batch.run(tmp_path / "m.json")
    assert json.loads((out / "run_config.json").read_text())["status"] == "complete"


def test_r2_threshold_decides_fit_ok(tmp_path):
    # The acceptance threshold was hard-wired at 0.85; it is now a manifest field.
    s0 = tmp_path / "s0.tif"
    z = np.arange(30)[:, None, None]
    noise = np.random.default_rng(0).normal(0, 12, (30, 1, 1))
    tifffile.imwrite(
        s0, np.broadcast_to(150 * np.exp(-z / 6.0) + noise + 20, (30, 8, 8)).astype(np.float32)
    )
    cfg = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 2,
        "fit_offset": False,
        "windows": [(0.0, 10.0)],
    }
    r2 = depth_batch.analyse_stack(s0, None, {**cfg, "fit_r2_threshold": 0.0})["fit"].r_squared
    assert 0.5 < r2 < 0.99
    for thr, ok in ((r2 - 0.01, True), (r2 + 0.01, False)):
        fit = depth_batch.analyse_stack(s0, None, {**cfg, "fit_r2_threshold": thr})["fit"]
        assert fit.fit_ok is ok


# ---------------------------------------------------------------------------
# Problems found only once a stack is read name the file (ERR-1)
# ---------------------------------------------------------------------------


def _cfg(**kw):
    return {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 2,
        "fit_offset": False,
        "fit_r2_threshold": 0.85,
        "windows": [(0.0, 10.0)],
        **kw,
    }


def test_out_of_range_channel_names_the_file(tmp_path):
    # Regression: a bare IndexError ("index 3 is out of bounds for axis 0 with size 1").
    s0 = tmp_path / "s0.tif"
    decay_stack(s0)
    with pytest.raises(
        ValueError, match="s0.tif: channel 3 is out of range; the stack has 1 channel"
    ):
        depth_batch.analyse_stack(s0, None, _cfg(channel=3))


@pytest.mark.parametrize("mode", ["first_slice", "detect"])
def test_analyse_volume_matches_analyse_stack_and_leaves_the_volume(tmp_path, mode):
    from fluorostats.io import load_volume

    s = tmp_path / "s.tif"
    z = np.arange(40, dtype=np.float32)[:, None, None]
    sig = 500.0 * np.exp(-z / 10.0) + 20.0
    tifffile.imwrite(s, np.ascontiguousarray(np.broadcast_to(sig, (40, 64, 64)), np.float32))
    blank = depth.intensity_depth_profile(np.full((40, 64, 64), 20.0, np.float32), 1.0)
    cfg = {**_cfg(surface=mode), "windows": [(0.0, 20.0), depth.parse_window("full")]}
    with pytest.warns(RuntimeWarning):
        vol, meta = load_volume(s)
    before = vol.copy()
    with pytest.warns(RuntimeWarning):
        a = depth_batch.analyse_stack(s, blank, cfg)
    b = depth_batch.analyse_volume(vol, meta, blank, cfg, "s.tif")
    np.testing.assert_array_equal(vol, before)
    for k in ("depth_um", "raw_mean", "bg_subtracted", "normalized"):
        np.testing.assert_array_equal(a[k], b[k])
    assert a["auc"] == b["auc"] and a["fit"] == b["fit"]
    assert a["surface_offset_um"] == b["surface_offset_um"]
    with pytest.raises(ValueError, match="named.tif: channel 2"):
        depth_batch.analyse_volume(vol, meta, None, _cfg(channel=2), "named.tif")


@pytest.mark.parametrize(
    "n_z,fit_offset,said",
    [
        # one plane is no z-stack, said as quant3d says it (r15 walk-ood N21)
        (1, False, "a single 2D plane, not a z-stack"),
        (2, True, "has 2 z-slice.*needs at least 3"),
    ],
)
def test_too_few_slices_names_the_file(tmp_path, n_z, fit_offset, said):
    s0 = tmp_path / "s0.tif"
    tifffile.imwrite(
        s0, np.full((n_z, 1, 8, 8), 50.0, np.float32), imagej=True, metadata={"axes": "ZCYX"}
    )
    with pytest.raises(ValueError, match=f"s0.tif: {said}"):
        depth_batch.analyse_stack(s0, None, _cfg(fit_offset=fit_offset))


def test_non_positive_surface_reference_names_the_file(tmp_path):
    s0 = tmp_path / "s0.tif"
    flat_stack(s0, value=5.0)
    blank = depth.intensity_depth_profile(np.full((16, 8, 8), 9.0), 1.0)  # brighter than the stack
    with pytest.raises(
        ValueError, match=r"s0.tif: near-surface reference is 0 \(non-positive or NaN\)"
    ):
        depth_batch.analyse_stack(s0, blank, _cfg())


def test_load_blank_with_no_positive_slice_names_the_blank(tmp_path):
    # Regression (D3): every slice <= 0 left an empty profile and numpy's bare
    # "array of sample points is empty" later, naming no file.
    flat_stack(tmp_path / "b.tif", value=-5.0)
    with pytest.raises(ValueError, match="blank b.tif: no slice has a mean > 0"):
        load_blank(str(tmp_path / "b.tif"), _CFG)


def test_auc_csv_flags_a_window_the_stack_covers_only_partly(tmp_path):
    # Regression (M2): a clamped AUC sat in auc_per_stack.csv like a complete one.
    s0 = tmp_path / "s0.tif"
    decay_stack(s0, n_z=11)  # 0-10 µm
    cfg = {**_cfg(), "windows": [(0.0, 5.0), (5.0, 20.0)]}
    with pytest.warns(RuntimeWarning, match="only 5 slices of it"):
        res = depth_batch.analyse_stack(s0, None, cfg)
    depth_batch.write_auc_csv(
        tmp_path / "auc.csv",
        [{"group": "A", "stack": "s0", "role": "primary", "result": res}],
        cfg["windows"],
    )
    ps = pd.read_csv(tmp_path / "auc.csv")
    assert list(ps.columns[-9:-7]) == ["window_complete_0_5um", "window_complete_5_20um"]
    assert ps.iloc[0, -9:-7].tolist() == [1, 0]


def test_run_refuses_a_folder_holding_files_it_did_not_write(tmp_path):
    # Regression (M1): a depth run replaced the user's contrasts.csv without notice;
    # its own earlier tables were not removed before a rerun.
    s0 = tmp_path / "s0.tif"
    decay_stack(s0)
    out = tmp_path / "out"
    out.mkdir()
    (out / "contrasts.csv").write_text("mine")
    m = {
        "output_dir": str(out),
        "groups": [{"name": "A", "stacks": [{"label": "s0", "path": str(s0)}]}],
    }
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    with pytest.raises(ValueError, match="holds contrasts.csv but no run_config.json"):
        depth_batch.run(mpath)
    assert (out / "contrasts.csv").read_text() == "mine"
    with pytest.warns(RuntimeWarning, match="replacing contrasts.csv"):
        depth_batch.run(mpath, overwrite=True)
    assert json.loads((out / "run_config.json").read_text())["tool"] == "depth"
    (out / "depth_profiles_long.csv").write_text("stale")
    depth_batch.run(mpath)  # a rerun of its own folder rewrites its tables
    assert (out / "depth_profiles_long.csv").read_text().startswith("group,stack")


# A subprocess preamble: any open() in fluorostats without an encoding is an error.
_UTF8_ONLY = (
    "import warnings\n"
    "warnings.filterwarnings('error', category=EncodingWarning, module='fluorostats')\n"
)


def test_run_names_utf8_for_every_text_file_it_reads_and_writes(tmp_path):
    # Regression (W1): files were opened in the locale encoding, so a manifest or
    # labels with "µ" broke on Windows (cp1252). Run twice (the rerun reads its own
    # run_config.json) with every default-encoding open turned into an error.
    import os
    import subprocess
    import sys

    s0, s1 = tmp_path / "s0.tif", tmp_path / "s1.tif"
    decay_stack(s0)
    decay_stack(s1)
    stacks = [{"label": "µ-gel 0", "path": str(s0)}, {"label": "µ-gel 1", "path": str(s1)}]
    m = {"output_dir": str(tmp_path / "out"), "groups": [{"name": "Gel µ", "stacks": stacks}]}
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m, ensure_ascii=False), encoding="utf-8")
    code = f"{_UTF8_ONLY}from fluorostats import depth_batch\nfor _ in range(2): depth_batch.run({str(mpath)!r})"
    env = {**os.environ, "PYTHONPATH": str(Path(depth.__file__).parents[1]), "MPLBACKEND": "Agg"}
    flags = ["-X", "warn_default_encoding"]
    res = subprocess.run(
        [sys.executable, *flags, "-c", code], env=env, capture_output=True, text=True
    )
    assert res.returncode == 0, res.stderr[-2000:]
    assert "µ-gel 0" in (tmp_path / "out" / "auc_per_stack.csv").read_text(encoding="utf-8")


def test_run_config_records_the_absolute_paths_it_read(tmp_path, monkeypatch):
    # Regression (C2): run_config.json kept only the manifest's text, so the folder did
    # not say which files were read. Relative paths resolve against the manifest's
    # folder, here the working directory (tests/test_manifest_paths.py for others).
    monkeypatch.chdir(tmp_path)
    decay_stack(tmp_path / "s0.tif")
    flat_stack(tmp_path / "blank.tif")
    stack = {"label": "s0", "path": "s0.tif"}
    m = {
        "output_dir": "out",
        "groups": [{"name": "A", "background": "blank.tif", "stacks": [stack]}],
    }
    (tmp_path / "m.json").write_text(json.dumps(m))
    depth_batch.run("m.json")
    cfg = json.loads((tmp_path / "out" / "run_config.json").read_text())
    assert cfg["resolved"]["groups"][0]["stacks"][0]["path"] == "s0.tif"  # m.json's folder
    assert cfg["files_read"] == {
        "stacks": [str((tmp_path / "s0.tif").resolve())],
        "backgrounds": [str((tmp_path / "blank.tif").resolve())],
        "output_dir": str((tmp_path / "out").resolve()),
    }


def _stack_below_surface(path, top, n_z=40, yx=64, lam=10.0, i0=500.0, bg=20.0):
    """Exponential decay starting at slice ``top`` (dark above it) plus a flat offset."""
    z = np.arange(n_z, dtype=np.float32)[:, None, None]
    sig = np.where(z >= top, i0 * np.exp(-(z - top) / lam), 0.0)
    vol = np.broadcast_to((sig + bg).astype(np.float32), (n_z, yx, yx))
    tifffile.imwrite(path, np.ascontiguousarray(vol))


def test_surface_detect_registers_a_stack_starting_above_the_sample(tmp_path):
    s_top, s_deep = tmp_path / "top.tif", tmp_path / "deep.tif"
    _stack_below_surface(s_top, top=0)
    _stack_below_surface(s_deep, top=12)
    blank = depth.intensity_depth_profile(np.full((40, 64, 64), 20.0, np.float32), 1.0)
    cfg = {**_cfg(surface="detect"), "windows": [(0.0, 20.0)]}
    a = depth_batch.analyse_stack(s_top, blank, cfg)
    b = depth_batch.analyse_stack(s_deep, blank, cfg)
    assert b["surface_offset_um"] == pytest.approx(12.0, abs=1.0)  # surface slice 12
    assert a["surface_offset_um"] == 0 and a["surface_censored_fraction"] == 1.0
    lab = "0_20um"
    assert b["auc"][lab]["normalized"] == pytest.approx(a["auc"][lab]["normalized"], rel=0.05)
    assert b["fit"].lambda_um == pytest.approx(10.0, rel=0.1)
    # first_slice mode on the deep stack normalises to the dark slices above the gel
    with pytest.raises(ValueError, match="near-surface reference is 0"):
        depth_batch.analyse_stack(s_deep, blank, _cfg())


def test_surface_mode_is_validated(tmp_path):
    decay_stack(tmp_path / "s.tif")
    base = {"groups": [{"name": "A", "stacks": [{"label": "a", "path": str(tmp_path / "s.tif")}]}]}
    for extra, msg in [
        ({"surface": "auto"}, "surface must be one of"),
        ({"surface": "detect", "reducer": "median"}, "supports only reducer 'mean'"),
    ]:
        p = tmp_path / "m.json"
        p.write_text(json.dumps({**base, **extra}))
        with pytest.raises(ValueError, match=msg):
            depth_batch.load_manifest(p)


def test_surface_detect_matches_first_slice_under_axial_blur(tmp_path):
    """A blurred onset: detect mode on a stack starting above the gel gives the
    same normalised AUC and λ as first_slice mode on a stack starting inside it."""
    from scipy.ndimage import gaussian_filter1d

    n_z, top = 60, 15
    z = np.arange(n_z, dtype=np.float64)
    sharp = np.where(z >= top, 800.0 * np.exp(-(z - top) / 12.0), 0.0)
    blurred = gaussian_filter1d(sharp, 1.0) + 20.0
    above, inside = tmp_path / "above.tif", tmp_path / "inside.tif"
    tifffile.imwrite(
        above, np.broadcast_to(blurred[:, None, None], (n_z, 64, 64)).astype(np.float32)
    )
    inner = np.r_[sharp[top + 1 :], np.zeros(top + 1)] + 20.0
    tifffile.imwrite(
        inside, np.broadcast_to(inner[:, None, None], (n_z, 64, 64)).astype(np.float32)
    )
    blank = depth.intensity_depth_profile(np.full((n_z, 64, 64), 20.0, np.float32), 1.0)
    cfg = {**_cfg(), "windows": [(0.0, 30.0)]}
    a = depth_batch.analyse_stack(above, blank, {**cfg, "surface": "detect"})
    b = depth_batch.analyse_stack(inside, blank, cfg)
    lab = "0_30um"
    assert a["auc"][lab]["normalized"] == pytest.approx(b["auc"][lab]["normalized"], rel=0.05)
    assert a["fit"].lambda_um == pytest.approx(b["fit"].lambda_um, rel=0.05)


def test_surface_detect_names_the_file_on_error(tmp_path):
    s0 = tmp_path / "tiny.tif"
    decay_stack(s0, yx=8)  # smaller than the 32 px surface block
    with pytest.raises(ValueError, match="tiny.tif: the surface is found in squares of 32 pixels"):
        depth_batch.analyse_stack(s0, None, _cfg(surface="detect"))


def _retention_manifest(tmp_path, depths):
    blank = tmp_path / "blank.tif"
    _smoke_decay_stack(blank, lam=1e9, i0=0.0)
    stacks = []
    for i in range(2):
        p = tmp_path / f"s{i}.tif"
        _smoke_decay_stack(p, lam=8.0 + 4 * i)
        stacks.append({"label": f"s {i}", "path": str(p)})
    m = {
        "n_surface": 1,
        "output_dir": str(tmp_path / "out"),
        "groups": [{"name": "A", "background": str(blank), "stacks": stacks}],
    }
    if depths is not None:
        m["retention_depths_um"] = depths
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps(m))
    return mpath


@pytest.mark.parametrize("depths", [[5, 12.5, 40], "5, 12.5, 40"])
def test_retention_at_chosen_depths_is_the_normalised_profile_there(tmp_path, depths):
    with pytest.warns(RuntimeWarning):
        out = depth_batch.run(_retention_manifest(tmp_path, depths))
    ps = pd.read_csv(out / "auc_per_stack.csv")
    assert list(ps.columns[-3:]) == ["retention_5um", "retention_12p5um", "retention_40um"]
    prof = pd.read_csv(out / "depth_profiles_long.csv")
    for stack, row in ps.set_index("stack").iterrows():
        mine = prof[prof["stack"] == stack]
        want = np.interp([5, 12.5], mine["depth_um"], mine["normalized"])
        assert [row["retention_5um"], row["retention_12p5um"]] == pytest.approx(want, rel=1e-4)
        assert np.isnan(row["retention_40um"])  # past the 19 µm stack: not measured
    config = json.loads((out / "run_config.json").read_text())
    assert config["resolved"]["retention_depths_um"] == [5, 12.5, 40]


def test_retention_is_off_by_default_and_checked(tmp_path):
    with pytest.warns(RuntimeWarning):
        out = depth_batch.run(_retention_manifest(tmp_path, None))
    assert not any(c.startswith("retention_") for c in pd.read_csv(out / "auc_per_stack.csv"))
    for bad in ("a, 2", [5, 5], [True], [-1], 3):
        with pytest.raises(ValueError, match="retention_depths_um"):
            depth_batch.load_manifest(_retention_manifest(tmp_path, bad))
    assert depth_batch.load_manifest(_retention_manifest(tmp_path, ""))["retention_depths_um"] == []


@pytest.mark.parametrize(
    "sig, mean, normalised",
    [
        ("Signal", "Mean signal intensity", "Normalised signal intensity"),
        ("FITC-dextran", "Mean FITC-dextran intensity", "Normalised FITC-dextran intensity"),
    ],
)
def test_figure_labels_say_the_default_signal_in_lower_case(
    monkeypatch, tmp_path, sig, mean, normalised
):
    """The default name "Signal" mid-phrase is a common noun; a dye keeps its own case."""
    seen = []
    monkeypatch.setattr(
        depth_batch.depth_figures, "plot_depth_curves", lambda *a, **k: seen.append(a[4:6])
    )
    monkeypatch.setattr(depth_batch.depth_figures, "plot_auc", lambda *a, **k: None)
    cfg = {"windows": [(0.0, 10.0)], "n_surface": 3, "fit_offset": False}
    depth_run_figures.write_figures([], {}, {}, cfg, sig, tmp_path, [{"name": "A"}])
    # the axis says the signal; no title over a saved figure (r14 paper L9)
    assert seen[0][0].startswith(mean) and seen[0][1] is None
    assert seen[1][0].startswith("Normalised intensity") and seen[1][1] is None


@pytest.mark.parametrize(
    "groups, words",
    [
        ([{"name": "A"}, {"name": "B"}], "(a.u.)"),  # P2: no blank, nothing subtracted
        ([{"name": "A", "background": "b.tif"}], "(a.u., blank-subtracted)"),
        (
            [{"name": "A", "background": ["b.tif"]}, {"name": "B"}],
            "(a.u., blank-subtracted where a blank was given)",
        ),
    ],
)
def test_the_intensity_axis_says_blank_subtracted_only_where_a_blank_was_given(
    monkeypatch, tmp_path, groups, words
):
    seen = []
    monkeypatch.setattr(
        depth_batch.depth_figures, "plot_depth_curves", lambda *a, **k: seen.append((a[4], k))
    )
    monkeypatch.setattr(depth_batch.depth_figures, "plot_auc", lambda *a, **k: None)
    cfg = {"windows": [(0.0, 10.0)], "n_surface": 1, "fit_offset": False}
    depth_run_figures.write_figures([], {}, {}, cfg, "Signal", tmp_path, groups)
    assert seen[0][0] == f"Mean signal intensity {words}"
    assert seen[1][0] == "Normalised intensity (first slice = 1)"  # P13
    assert seen[0][1]["unit"] == "µm"


def test_figures_of_stacks_without_a_z_step_measure_depth_in_pixels(monkeypatch, tmp_path):
    seen = []
    for name in ("plot_depth_curves", "plot_auc", "plot_retention_multiwindow"):
        monkeypatch.setattr(
            depth_batch.depth_figures, name, lambda *a, name=name, **k: seen.append((name, a, k))
        )
    rows = [{"result": {"voxel_size_source": "z:default,y:default,x:default"}}]
    cfg = {"windows": [(0.0, 10.0), ("full",)], "n_surface": 3, "fit_offset": False}
    depth_run_figures.write_figures(rows, {}, {}, cfg, "Signal", tmp_path, [{"name": "A"}])
    assert {k["unit"] for _, _, k in seen} == {"slices"}
    retention = next(k for name, _, k in seen if name == "plot_retention_multiwindow")
    assert retention["ylabel"] == "Fraction retained (mean of the first 3 slices = 1)"


def test_a_run_saves_a_figure_of_the_signal_left_at_each_depth_asked_for(monkeypatch, tmp_path):
    # r14 paper L9
    seen = []
    for name in ("plot_depth_curves", "plot_auc", "plot_retention_multiwindow"):
        monkeypatch.setattr(depth_batch.depth_figures, name, lambda *a, **k: None)
    monkeypatch.setattr(
        depth_batch.depth_figures, "plot_retention", lambda *a, **k: seen.append((a[2], a[3]))
    )
    cfg = {"windows": [(0.0, 10.0)], "n_surface": 3, "retention_depths_um": [240.0, 12.5]}
    depth_run_figures.write_figures([], {}, {}, cfg, "Signal", tmp_path, [{"name": "A"}])
    assert seen == [
        (240.0, tmp_path / "fig_retention_240um"),
        (12.5, tmp_path / "fig_retention_12p5um"),
    ]
    (tmp_path / "fig_retention_240um.png").write_bytes(b"x")
    assert tmp_path / "fig_retention_240um.png" in depth_batch._owned_outputs(tmp_path)


@pytest.mark.parametrize("workers", [1, 2])
def test_a_stack_that_fails_is_skipped_named_and_the_rest_written(tmp_path, workers):
    """One degenerate stack (all zero: no signal at the surface) and one damaged file
    never stop the run: the others are written as usual, failures.csv names each by its
    condition and file, and the run ends with an error naming them; with every stack
    failing it fails as before, on the first stack's own error."""
    stacks = {}
    for g in ("A", "B"):
        for i in range(2):
            p = tmp_path / g / f"sample {i}.tif"
            p.parent.mkdir(exist_ok=True)
            _smoke_decay_stack(p, lam=8.0 if g == "A" else 30.0)
            stacks[(g, i)] = p
    tifffile.imwrite(tmp_path / "B" / "sample 2.tif", np.zeros((20, 8, 8), np.float32))
    (tmp_path / "A" / "sample 2.tif").write_bytes(b"not a tiff")
    groups = [
        {"name": g, "stacks": [{"label": f"{g}{i}", "path": str(tmp_path / g / f"sample {i}.tif")} for i in range(3)]}
        for g in ("A", "B")
    ]  # fmt: skip
    m = {"n_surface": 2, "output_dir": str(tmp_path / "out"), "groups": groups}
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps(m))
    with pytest.warns(RuntimeWarning), pytest.raises(ValueError) as e:
        depth_batch.run(mpath, workers=workers)
    assert str(e.value).startswith("2 of 6 file(s) could not be measured (failures.csv):")
    assert "\n  A/sample 2.tif: " in str(
        e.value
    ) and "\n  B/sample 2.tif: near-surface reference is 0" in str(e.value)
    out = tmp_path / "out"
    failed = pd.read_csv(out / "failures.csv")
    assert list(failed.columns) == ["file", "condition", "stack", "error"]
    assert list(failed["condition"]) == ["A", "B"] and set(failed["file"]) == {"sample 2.tif"}
    assert len(pd.read_csv(out / "auc_per_stack.csv")) == 4  # the other four, written as usual
    record = json.loads((out / "run_config.json").read_text())
    assert record["tool"] == "depth" and record["status"] == "incomplete"
    # the record names the stacks it could not measure, as failures.csv does
    assert [(f["condition"], f["file"]) for f in record["failures"]] == [
        ("A", "sample 2.tif"),
        ("B", "sample 2.tif"),
    ]

    # every stack failing: no tables, the first stack's own error, as before
    bad = {
        **m,
        "output_dir": str(tmp_path / "bad"),
        "groups": [{"name": "B", "stacks": [groups[1]["stacks"][2]]}],
    }
    mpath.write_text(json.dumps(bad))
    with (
        pytest.warns(RuntimeWarning),
        pytest.raises(
            ValueError,
            match="sample 2.tif: near-surface reference is 0.*No stack could be measured: fix the "
            "files that fail .re-export a damaged one., or remove them from the manifest",
        ),
    ):
        depth_batch.run(mpath, workers=workers)
    assert not (tmp_path / "bad" / "failures.csv").exists()


def _two_channel(names):
    """A (C, Z, Y, X) stack: a flat nuclear-like channel 0 beside a decaying dye in 1."""
    z = np.arange(20, dtype=np.float32)[:, None, None]
    dye = np.broadcast_to(200.0 * np.exp(-z / 8.0) + 10.0, (20, 8, 8))
    vol = np.stack([np.full((20, 8, 8), 50.0, np.float32), dye.astype(np.float32)])
    meta = {
        "voxel_size_um": (1.0, 1.0, 1.0),
        "voxel_size_source": "z:file,y:file,x:file",
        "channel_names": names,
    }
    return vol, meta


@pytest.mark.parametrize(
    ("names", "by_elimination"),
    [(["DAPI", "FITC-dextran"], False), (["Hoechst", "Texas Red dextran"], True)],
)
def test_the_dye_channel_is_found_by_name_never_channel_0_silently(names, by_elimination):
    # gen-engine M1: a DAPI + dextran stack measured DAPI's profile, with no note; r16 N7: a
    # channel left over once the nuclear stain is set aside is said too
    import warnings

    vol, meta = _two_channel(names)
    with warnings.catch_warnings(record=True) as got:
        warnings.simplefilter("always")
        r = depth_batch.analyse_volume(vol, meta, None, _cfg(channel=None), "s.oib")
    assert [w.message.code for w in got if hasattr(w.message, "code")] == (
        ["channel_by_elimination"] if by_elimination else []
    )
    assert r["channel_used"] == f"1 ({names[1]})"
    assert r["raw_mean"][0] > r["raw_mean"][-1]  # the dye's decay, not the flat channel


def test_a_dye_channel_no_name_shows_is_taken_by_position_and_said():
    vol, meta = _two_channel(["Ch1", "Ch2"])
    with pytest.warns(RuntimeWarning, match="taken by position"):
        r = depth_batch.analyse_volume(vol, meta, None, _cfg(channel=None), "s.oib")
    assert r["channel_used"] == "1 (Ch2)"


def test_the_manifest_leaves_the_dye_channel_to_the_names():
    assert depth_batch.DEFAULTS["channel"] is None


@pytest.mark.filterwarnings("ignore::RuntimeWarning")
def test_stacks_that_mix_units_are_refused_naming_the_fix(tmp_path):
    groups = []
    for gname, lam in [("fast", 8.0), ("slow", 40.0)]:
        stacks = []
        for i in range(2):
            p = tmp_path / f"{gname}_{i}.tif"
            if i:  # a z-step of 1 µm in the file; the other has none
                z = np.arange(20)[:, None, None]
                vol = np.broadcast_to(
                    (200.0 * np.exp(-z / lam) + 10).astype(np.float32), (20, 8, 8)
                )
                tifffile.imwrite(
                    p, np.ascontiguousarray(vol), imagej=True, resolution=(1.0, 1.0),
                    metadata={"unit": "um", "spacing": 1.0, "axes": "ZYX"},
                )  # fmt: skip
            else:
                _smoke_decay_stack(p, lam=lam)
            stacks.append({"label": f"{gname} {i}", "path": str(p)})
        groups.append({"name": gname, "stacks": stacks})
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps({"output_dir": str(tmp_path / "out"), "groups": groups}))
    with pytest.raises(ValueError, match="have a z-step.*cannot be compared.*--z-step-um"):
        depth_batch.run(mpath)
    assert not (tmp_path / "out").exists()


def test_a_single_plane_names_the_fix_as_domains_does(tmp_path):
    s0 = tmp_path / "Stack_Z001.tif"
    tifffile.imwrite(
        s0, np.full((1, 1, 8, 8), 50.0, np.float32), imagej=True, metadata={"axes": "ZCYX"}
    )
    with pytest.raises(
        ValueError, match=r"dye penetration is measured over z-slices.*one plane of a stack.*folder"
    ):
        depth_batch.analyse_stack(s0, None, _cfg())

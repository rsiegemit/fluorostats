"""The viability driver's depth options: per-depth viability tables (``depth_profile``)
and attenuation correction before measuring (``attenuation_correction``)."""

import json
import warnings

import numpy as np
import pandas as pd
import pytest

from fluorostats import stats, viability_batch
from fluorostats import viability as viab
from fluorostats.depth_tables import common_grid
from fluorostats.io import load_volume

SEG = {"method": "otsu", "min_size": 5}


def _stack(seed, z):
    """Two-channel (C, Z, Y, X) stack whose blobs dim with depth (attenuation)."""
    rng = np.random.default_rng(seed)
    vol = rng.normal(30, 5, (2, z, 48, 48)).astype(np.float32)
    for ch, n in ((0, 6 + seed), (1, 3)):
        for _ in range(n):
            cy, cx = rng.integers(6, 42, 2)
            vol[ch, :, cy - 3 : cy + 3, cx - 3 : cx + 3] += (
                3000.0 * np.exp(-np.arange(z) / 3)[:, None, None]
            )
    return np.clip(vol, 0, None)


def _manifest(tmp_path, **extra):
    groups = []
    for g, zs in (("a", (4, 6)), ("b", (5, 5))):
        stacks = []
        for i, z in enumerate(zs):
            p = tmp_path / f"{g}{i}.npy"
            np.save(p, _stack(10 * (g == "b") + i, z))
            stacks.append({"label": f"{g}{i}", "path": str(p)})
        groups.append({"name": g, "stacks": stacks})
    m = {"live_channel": 0, "dead_channel": 1, "seg": SEG, "groups": groups, **extra}
    mp = tmp_path / f"m{len(extra)}.json"
    mp.write_text(json.dumps(m))
    return mp


@pytest.fixture(autouse=True)
def _quiet():
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # uncalibrated .npy stacks
        yield


def _cfg(**kw):
    return {"live_channel": 0, "dead_channel": 1, "seg": SEG, "count_method": "cc", **kw}


def test_depth_tables_are_the_library_profiles(tmp_path):
    plain = viability_batch.run(_manifest(tmp_path), str(tmp_path / "plain"))
    out = viability_batch.run(_manifest(tmp_path, depth_profile=True), str(tmp_path / "depth"))
    for name in ("viability_per_stack.csv", "viability_group_summary.csv", "contrasts.csv"):
        assert (out / name).read_bytes() == (plain / name).read_bytes(), name
    assert not (plain / "viability_depth_per_stack.csv").exists()
    per = pd.read_csv(out / "viability_depth_per_stack.csv")
    assert list(per.columns) == [
        "group",
        "stack",
        "z_index",
        "depth_um",
        *viability_batch.DEPTH_COLUMNS,
    ]
    profiles = {}
    for g, label in (("a", "a0"), ("a", "a1"), ("b", "b0"), ("b", "b1")):
        vol, _ = load_volume(tmp_path / f"{label}.npy")
        live, dead = vol[0].astype(np.float32), vol[1].astype(np.float32)
        ref = viab.viability_depth_profile(live, dead, **SEG)
        mine = per[per["stack"] == label]
        assert list(mine["z_index"]) == list(range(live.shape[0]))
        for c in viability_batch.DEPTH_COLUMNS:
            np.testing.assert_allclose(mine[c], ref[c], rtol=1e-5)
        profiles.setdefault(g, []).append({"depth_um": np.arange(live.shape[0]) * 1.0, **ref})
    grp = pd.read_csv(out / "viability_depth_group.csv")
    a = grp[grp["group"] == "a"]
    grid = common_grid([{**p, "max_depth_um": p["depth_um"][-1]} for p in profiles["a"]])
    assert list(a["depth_um"]) == list(grid) == [0.0, 1.0, 2.0, 3.0]  # the shallower stack
    assert set(a["n_stacks"]) == {2}
    d = stats.describe(
        [np.interp(grid, p["depth_um"], p["live_by_z"]) for p in profiles["a"]], axis=0
    )
    np.testing.assert_allclose(a["live_by_z_mean"], d["mean"], rtol=1e-5)
    np.testing.assert_allclose(a["live_by_z_sem"], d["sem"], rtol=1e-5)
    resolved = json.loads((out / "run_config.json").read_text())["resolved"]
    assert resolved["depth_profile"] is True


def test_attenuation_correction_measures_the_corrected_channels(tmp_path, monkeypatch):
    vol = _stack(0, 6)
    meta = {"voxel_size_um": (2.0, 1.0, 1.0), "channel_names": ["Ch1", "Ch2"]}
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    row = viability_batch.analyse_stack(
        tmp_path / "x.npy", _cfg(attenuation_correction="first", depth_profile=True)
    )
    live = viab.attenuation_correct(vol[0].astype(np.float32), reference="first")
    dead = viab.attenuation_correct(vol[1].astype(np.float32), reference="first")
    area = viab.live_dead_fractions(live.max(0), dead.max(0), **SEG)
    assert row["live_cov_frac"] == area["live_fraction"]
    assert row["viability_area"] == area["viability"]
    ref = viab.viability_depth_profile(live, dead, **SEG)
    prof = row[viability_batch.DEPTH_PROFILE]
    np.testing.assert_array_equal(prof["depth_um"], [0.0, 2.0, 4.0, 6.0, 8.0, 10.0])
    for c in viability_batch.DEPTH_COLUMNS:
        np.testing.assert_array_equal(prof[c], ref[c])
    plain = viability_batch.analyse_stack(tmp_path / "x.npy", _cfg())
    assert viability_batch.DEPTH_PROFILE not in plain
    assert plain["live_cov_frac"] != row["live_cov_frac"]  # the correction changed it


@pytest.mark.parametrize(
    "extra, msg",
    [
        ({"depth_profile": "yes"}, "depth_profile must be true or false, got 'yes'"),
        ({"attenuation_correction": "last"}, "attenuation_correction must be null or one of"),
    ],
)
def test_bad_options_are_refused_before_any_image_loads(tmp_path, monkeypatch, extra, msg):
    mp = _manifest(tmp_path, **extra)
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: pytest.fail("loaded"))
    with pytest.raises(ValueError, match=msg):
        viability_batch.run(mp)


def test_depth_tables_do_not_depend_on_workers(tmp_path):
    mp = _manifest(tmp_path, depth_profile=True, attenuation_correction="max")
    one = viability_batch.run(mp, str(tmp_path / "one"))
    two = viability_batch.run(mp, str(tmp_path / "two"), workers=2)
    for name in (
        "viability_depth_per_stack.csv",
        "viability_depth_group.csv",
        "viability_per_stack.csv",
    ):
        assert (one / name).read_bytes() == (two / name).read_bytes(), name

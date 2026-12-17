"""Smoke + behaviour tests for the manifest-driven Live/Dead viability driver."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import tifffile
import pytest

from fluorostats import viability_batch


def _blob_stack(n_live, n_dead, z=4, size=96, seed=0):
    """Synthetic 2-channel (C,Z,Y,X) stack with n_live green + n_dead red blobs."""
    rng = np.random.default_rng(seed)
    vol = np.zeros((2, z, size, size), np.float32)
    yy, xx = np.mgrid[0:size, 0:size]

    def stamp(ch, n):
        for _ in range(n):
            cy, cx = rng.integers(8, size - 8, 2)
            blob = np.exp(-((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * 3.0**2))
            vol[ch, z // 2] += 4000 * blob

    stamp(0, n_live)  # live channel
    stamp(1, n_dead)  # dead channel
    vol += rng.normal(30, 5, vol.shape)  # mild background
    return np.clip(vol, 0, None)


def _manifest(tmp: Path) -> Path:
    groups = []
    specs = {
        "sparse": [(5, 5, 1), (6, 4, 2), (4, 6, 3)],
        "dense": [(40, 5, 4), (44, 6, 5), (38, 4, 6)],
    }
    for gname, stacks in specs.items():
        entries = []
        for nl, nd, seed in stacks:
            p = tmp / f"{gname}_{seed}.npy"
            np.save(p, _blob_stack(nl, nd, seed=seed))
            entries.append({"label": f"{gname} #{seed}", "path": str(p)})
        groups.append({"name": gname, "stacks": entries})
    man = {
        "title": "synthetic",
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 5},
        "count_method": "all",
        "output_dir": str(tmp / "out"),
        "groups": groups,
    }
    mp = tmp / "manifest.json"
    mp.write_text(json.dumps(man))
    return mp


def test_viability_batch_runs_and_recovers_coverage_gradient(tmp_path):
    out = viability_batch.run(_manifest(tmp_path))
    per = out / "viability_per_stack.csv"
    summ = out / "viability_group_summary.csv"
    assert per.exists() and summ.exists()

    import csv

    rows = list(csv.DictReader(open(per)))
    assert len(rows) == 6
    sparse = np.mean([float(r["live_cov_frac"]) for r in rows if r["group"] == "sparse"])
    dense = np.mean([float(r["live_cov_frac"]) for r in rows if r["group"] == "dense"])
    # more blobs -> higher live coverage (monotone direction recovered)
    assert dense > sparse

    # count-based viability present and finite for every stack
    for r in rows:
        assert r["viability_count_consensus"] not in ("", "nan")
        assert float(r["viability_area"]) == float(r["viability_area"])  # not NaN
    # each stack's own reason for the method its images call for, beside that method
    # (the mode's reason, "every counting method run", is count_reason_*)
    for r in rows:
        assert r["regime_reason"] and "every counting method" not in r["regime_reason"]
        assert f"SNR {float(r['regime_snr']):.1f}" in r["regime_reason"] or (
            r["regime_reason"] == "no cells detected"
        )


def test_single_count_method_path(tmp_path):
    mp = _manifest(tmp_path)
    man = json.loads(mp.read_text())
    man["count_method"] = "cc"
    man["output_dir"] = str(tmp_path / "out_cc")
    mp.write_text(json.dumps(man))
    out = viability_batch.run(mp)
    import csv

    rows = list(csv.DictReader(open(out / "viability_per_stack.csv")))
    assert all("n_live" in r for r in rows)  # single-method path emits n_live
    # the same columns as count_method="all"; what cc did not compute is NaN
    (tmp_path / "a").mkdir()
    all_rows = list(
        csv.DictReader(
            open(viability_batch.run(_manifest(tmp_path / "a")) / "viability_per_stack.csv")
        )
    )
    assert list(rows[0]) == list(all_rows[0])
    assert all(r["viability_count_spread"] == "nan" for r in rows)  # one method ran
    assert all(r["n_live_watershed"] == "nan" and r["n_live_cc"] == r["n_live"] for r in rows)
    assert all(r["count_method_live"] == "cc" for r in rows)


def test_viability_batch_manifest_errors(tmp_path):
    def run_man(man, name):
        mp = tmp_path / f"{name}.json"
        mp.write_text(json.dumps(man))
        return viability_batch.run(mp)

    base = {
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 3},
        "count_method": "cc",
    }
    with pytest.raises(ValueError):  # empty groups (guard)
        run_man({**base, "groups": []}, "empty")

    with pytest.raises(ValueError, match="has no stacks"):  # rejected by load_manifest
        run_man(
            {**base, "output_dir": str(tmp_path / "o2"), "groups": [{"name": "g", "stacks": []}]},
            "nostacks",
        )


def _cfg(**kw):
    return {
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 5},
        "count_method": "cc",
        **kw,
    }


@pytest.mark.parametrize("suffix", [".png", ".bmp"])
def test_a_picture_is_a_single_plane_live_dead_image(tmp_path, suffix):
    """r15-4: a PNG, JPEG or BMP failed with the reader's "Unsupported volume format"; it
    is one plane, its red, green and blue channels named by their colour."""
    import imageio.v3 as iio

    from fluorostats import notes

    img = np.zeros((64, 64, 3), np.uint8)
    img[8:20, 8:20, 1] = 220  # live: green
    img[40:52, 40:52, 0] = 220  # dead: red
    path = tmp_path / f"live{suffix}"
    iio.imwrite(path, img)
    with notes.quiet():
        row = viability_batch.analyse_stack(path, _cfg(live_channel=None, dead_channel=None))
    assert (row["live_channel_name"], row["dead_channel_name"], row["n_z"]) == ("Green", "Red", 1)
    assert row["live_cov_frac"] > 0 and row["dead_cov_frac"] > 0
    assert np.isnan(row["overestimate_mip"])  # one plane: no 3D reading


def test_fov_area_uses_y_and_x_pixel_sizes(monkeypatch):
    """Non-square pixels: the field of view is (dx * nx) * (dy * ny)."""
    vol = _blob_stack(5, 5)[:, :, :, :80]  # ny = 96, nx = 80
    meta = {
        "voxel_size_um": (2.0, 0.5, 1.0),
        "voxel_size_source": "file",
        "channel_names": ["Ch1", "Ch2"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    row = viability_batch.analyse_stack(Path("x.npy"), _cfg())
    assert row["fov_mm2"] == pytest.approx((1.0 * 80) * (0.5 * 96) / 1e6)


def _cells_at(px_um, monkeypatch, cell_um=10.0, size=128):
    """A two-plane Live/Dead stack of 10 µm live and dead cells imaged at ``px_um``."""
    r = cell_um / 2 / px_um
    yy, xx = np.mgrid[:size, :size]
    vol = np.full((2, 2, size, size), 50.0, np.float32)
    for ch, centres in enumerate(([(30, 30), (30, 90), (90, 30)], [(90, 90)])):
        for cy, cx in centres:
            vol[ch, :, (yy - cy) ** 2 + (xx - cx) ** 2 <= r**2] = 2000.0
    # noise: two clean values would be a mask, read as given (`qc.read_as_mask`), not segmented
    vol += np.random.default_rng(0).normal(0, 5, vol.shape).astype(np.float32)
    meta = {
        "voxel_size_um": (5.0, px_um, px_um),
        "voxel_size_source": "z:file,y:file,x:file",
        "channel_names": ["Calcein", "PI"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))


def test_live_dead_coverage_keeps_cells_at_low_magnification(monkeypatch):
    """gen-engine M5: at 4x (2.6 µm/px) a 10 µm cell is ~12 px, under the old 32 px default,
    so every cell left the area masks and nothing said why. The default is now a size in
    µm, converted per stack and recorded; a size in pixels that drops the cells is said."""
    from fluorostats import notes

    _cells_at(2.6, monkeypatch)
    with notes.collecting() as got:
        row = viability_batch.analyse_stack(Path("x.npy"), _cfg(seg=viability_batch.DEFAULT_SEG))
    assert row["min_size_px"] == 5 and row["viability_area"] == pytest.approx(0.75, abs=0.05)
    assert not [w for w in got if getattr(w.message, "code", "") == "size_limit"]
    with notes.collecting() as got:
        row = viability_batch.analyse_stack(Path("x.npy"), _cfg(seg={"min_size": 32}))
    said = [w.message for w in got if getattr(w.message, "code", "") == "size_limit"]
    assert row["min_size_px"] == 32 and row["live_cov_frac"] == 0
    assert said and "removed most of the live and dead signal" in str(said[0])
    # r40 HV-B: its size in the sample, for the run's words, on a calibrated stack
    assert said[0].fields["across_um"] == pytest.approx(16.6, abs=0.1)


def test_the_um_default_is_the_old_pixel_default_at_the_pixel_size_it_was_set_on(monkeypatch):
    _cells_at(1.06, monkeypatch)
    row = viability_batch.analyse_stack(Path("x.npy"), _cfg(seg=viability_batch.DEFAULT_SEG))
    assert row["min_size_px"] == viability_batch.viab.AREA_MIN_SIZE


def test_a_size_in_um_is_the_same_cells_at_every_pixel_size(monkeypatch):
    for px_um in (0.5, 2.6):
        _cells_at(px_um, monkeypatch)
        row = viability_batch.analyse_stack(Path("x.npy"), _cfg(seg={"min_diameter_um": 5.0}))
        assert row["viability_area"] == pytest.approx(0.75, abs=0.05)


def test_a_pixel_min_size_still_counts_pixels_and_an_uncalibrated_stack_keeps_the_px_default(
    monkeypatch,
):
    _cells_at(2.6, monkeypatch)
    row = viability_batch.analyse_stack(Path("x.npy"), _cfg(seg={"min_size": 7}))
    assert row["min_size_px"] == 7
    seg = {"min_diameter_um": 6.8}
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "z:default,y:default,x:default"}
    assert viability_batch.resolved_seg(seg, meta) == {
        "min_size": viability_batch.viab.AREA_MIN_SIZE
    }


def test_a_local_block_in_um_on_an_uncalibrated_stack_is_noted_by_its_manifest_key(monkeypatch):
    """r40 HV case 2: Live/Dead's settings in µm on a stack with no calibration are noted."""
    from fluorostats import notes

    vol = _blob_stack(5, 5)
    meta = {
        "voxel_size_um": (1.0, 1.0, 1.0),
        "voxel_size_source": "z:default,y:default,x:default",
        "channel_names": ["Ch1", "Ch2"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    with notes.collecting() as got:
        viability_batch.analyse_stack(Path("x.npy"), _cfg(seg={"local_block_um": 10.0}))
    (said,) = [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]
    assert said.fields == {"settings": ["local_block_um"], "axes": ["z", "y", "x"]}
    assert "seg.local_block_um was measured with 1 µm per pixel and per slice" in str(said)


def test_the_size_limit_in_um_on_an_uncalibrated_stack_is_noted_as_replaced(monkeypatch):
    """r41 HV-C: the note named the radius and block but not the 6.8 µm limit, which an
    uncalibrated stack replaces by the default pixels."""
    from fluorostats import notes

    meta = {
        "voxel_size_um": (1.0, 1.0, 1.0),
        "voxel_size_source": "z:default,y:default,x:default",
        "channel_names": ["Ch1", "Ch2"],
    }
    monkeypatch.setattr(
        viability_batch, "load_volume_or_image", lambda p: (_blob_stack(5, 5), meta)
    )
    with notes.collecting() as got:
        viability_batch.analyse_stack(Path("x.npy"), _cfg(seg=viability_batch.DEFAULT_SEG))
    (said,) = [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]
    size = viability_batch.viab.AREA_MIN_SIZE
    assert said.fields == {
        "settings": ["min_diameter_um"],
        "axes": ["y", "x"],
        "diameter_um": viability_batch.viab.AREA_MIN_DIAMETER_UM,
        "size_px": size,
    }
    assert str(said).endswith(
        f"no pixel size, so the 6.8 µm size limit (seg.min_diameter_um) was replaced by the "
        f"default of {size} px; give the pixel size to measure it in the sample."
    )
    # r42 HV-E: beside a setting measured at 1 µm per pixel, the replaced limit is said apart
    with notes.collecting() as got:
        viability_batch.analyse_stack(
            Path("x.npy"), _cfg(seg={**viability_batch.DEFAULT_SEG, "local_block_um": 10.0})
        )
    (both,) = [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]
    assert (
        "so seg.local_block_um was measured with 1 µm per pixel and per slice assumed, not in the "
        f"sample, and the 6.8 µm size limit (seg.min_diameter_um) was replaced by the default of "
        f"{size} px;" in str(both)
    )


def test_a_local_block_in_um_becomes_voxels_of_the_stack_and_0_is_off():
    meta = {"voxel_size_um": (2.0, 0.5, 0.5), "voxel_size_source": ""}
    seg = {"method": "otsu", "local_block_um": 10.0}
    assert viability_batch.resolved_seg(seg, meta) == {"method": "otsu", "local_block": (5, 21, 21)}
    assert viability_batch.resolved_seg({**seg, "local_block_um": 0}, meta) == {"method": "otsu"}


def test_a_local_threshold_changes_the_live_dead_readouts(tmp_path):
    plain = viability_batch.run(_one_stack_manifest(tmp_path))
    plain_row = pd.read_csv(plain / "viability_per_stack.csv").iloc[0]
    local = _one_stack_manifest(
        tmp_path, seg={"local_block_um": 3.0}, output_dir=str(tmp_path / "l")
    )
    row = pd.read_csv(viability_batch.run(local) / "viability_per_stack.csv").iloc[0]
    assert row["live_cov_frac"] < plain_row["live_cov_frac"]


def test_a_background_radius_in_um_becomes_pixels_of_the_stack_and_changes_the_readouts(tmp_path):
    meta = {"voxel_size_um": (2.0, 0.5, 0.25), "voxel_size_source": ""}
    assert viability_batch.resolved_seg({"bg_radius_um": 2.0}, meta) == {"bg_radius": (4, 8)}
    assert viability_batch.resolved_seg({"bg_radius_um": 0}, meta) == {}
    plain = viability_batch.run(_one_stack_manifest(tmp_path))
    plain_row = pd.read_csv(plain / "viability_per_stack.csv").iloc[0]
    hat = _one_stack_manifest(tmp_path, seg={"bg_radius_um": 1.0}, output_dir=str(tmp_path / "b"))
    row = pd.read_csv(viability_batch.run(hat) / "viability_per_stack.csv").iloc[0]
    assert row["live_cov_frac"] != plain_row["live_cov_frac"]


def test_manifest_refuses_a_size_in_both_pixels_and_um(tmp_path):
    seg = {"min_size": 5, "min_diameter_um": 4.0}
    with pytest.raises(ValueError, match="seg.min_size or seg.min_diameter_um, not both"):
        viability_batch.load_manifest(_one_stack_manifest(tmp_path, seg=seg))
    with pytest.raises(ValueError, match="seg.min_diameter_um must be a non-negative number"):
        viability_batch.load_manifest(_one_stack_manifest(tmp_path, seg={"min_diameter_um": -1}))


def _one_stack_manifest(tmp_path, **over):
    p = tmp_path / "s.npy"
    np.save(p, _blob_stack(3, 3))
    man = {
        "live_channel": 0,
        "dead_channel": 1,
        "count_method": "cc",
        "output_dir": str(tmp_path / "o"),
        "groups": [{"name": "g", "stacks": [{"label": "s", "path": str(p)}]}],
        **over,
    }
    mp = tmp_path / "m.json"
    mp.write_text(json.dumps(man))
    return mp


def test_manifest_rejects_an_unknown_role(tmp_path):
    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text())
    man["groups"][0]["stacks"][0]["role"] = "extra"
    mp.write_text(json.dumps(man))
    with pytest.raises(ValueError, match="role must be one of"):
        viability_batch.load_manifest(mp)


def test_an_aux_stack_is_measured_but_kept_out_of_the_statistics(tmp_path):
    # H2: a stack the run should not count (e.g. the wrong stains) is written, as aux,
    # and left out of the group summary and the contrasts.
    mp = _manifest(tmp_path)
    man = json.loads(mp.read_text())
    man["groups"][1]["stacks"][2]["role"] = "aux"
    man["depth_profile"] = True
    mp.write_text(json.dumps(man))
    out = viability_batch.run(mp)
    per = pd.read_csv(out / "viability_per_stack.csv")
    assert list(per.columns[:3]) == ["group", "stack", "role"]
    assert per["role"].tolist() == ["primary"] * 5 + ["aux"]
    summary = pd.read_csv(out / "viability_group_summary.csv")
    assert summary.loc[summary.group == "dense", "n"].max() == 2
    contrasts = pd.read_csv(out / "contrasts.csv")
    assert set(contrasts["n_b"]) == {2} and set(contrasts["n_a"]) == {3}
    depth = pd.read_csv(out / "viability_depth_group.csv")
    assert set(depth.loc[depth.group == "dense", "n_stacks"]) == {2}


def test_every_stack_of_a_group_aux_leaves_the_group_out(tmp_path):
    mp = _manifest(tmp_path)
    man = json.loads(mp.read_text())
    for st in man["groups"][1]["stacks"]:
        st["role"] = "aux"
    man["depth_profile"] = True
    mp.write_text(json.dumps(man))
    out = viability_batch.run(mp)
    assert set(pd.read_csv(out / "viability_group_summary.csv")["group"]) == {"sparse"}
    assert set(pd.read_csv(out / "viability_depth_group.csv")["group"]) == {"sparse"}


@pytest.mark.parametrize(
    "seg, msg",
    [
        ({"method": "bogus"}, "seg.method must be one of"),
        ({"min_size": -1}, "seg.min_size must be a non-negative integer"),
        ({"min_size": 2.5}, "seg.min_size must be a non-negative integer"),
        ({"threshold_scale": 0}, "seg.threshold_scale must be a positive number"),
        ({"local_block_um": -1}, "seg.local_block_um must be a non-negative number"),
        ({"bg_radius_um": -1}, "seg.bg_radius_um must be a non-negative number"),
        ({"sigma": 1.0}, "seg: unknown field 'sigma'"),
        ("otsu", "seg must be an object"),
    ],
)
def test_manifest_rejects_bad_seg_block(tmp_path, seg, msg):
    with pytest.raises(ValueError, match=msg):
        viability_batch.load_manifest(_one_stack_manifest(tmp_path, seg=seg))


def test_manifest_accepts_full_seg_block(tmp_path):
    seg = {"method": "li", "min_size": 0, "threshold_scale": 0.8}
    assert viability_batch.load_manifest(_one_stack_manifest(tmp_path, seg=seg))["seg"] == seg


def test_per_stack_csv_records_voxel_size_source(tmp_path):
    import csv

    out = viability_batch.run(_one_stack_manifest(tmp_path))
    rows = list(csv.DictReader(open(out / "viability_per_stack.csv")))
    assert rows[0]["voxel_size_source"] == "z:default,y:default,x:default"
    summary = (out / "viability_group_summary.csv").read_text()
    assert "voxel_size_source" not in summary


def test_count_segmentation_follows_seg_method(tmp_path, monkeypatch):
    """seg.method thresholds the cell counts too (it used to be dropped for counts)."""
    seen = []
    real = viability_batch.viab.live_dead_by_count
    monkeypatch.setattr(
        viability_batch.viab,
        "live_dead_by_count",
        lambda *a, **k: seen.append(k.get("threshold")) or real(*a, **k),
    )
    out = viability_batch.run(_one_stack_manifest(tmp_path, seg={"method": "li", "min_size": 5}))
    cfg = json.loads((out / "run_config.json").read_text())
    assert seen == ["li"] and cfg["count_seg_method"] == "li"
    # stacks at once given, never chosen by the run: the record says so (r15 walk-6 L20)
    assert cfg["workers"] == 1 and cfg["workers_auto"] is False


def test_two_group_contrast_reports_effect_size_and_bh(tmp_path, capsys):
    viability_batch.run(_manifest(tmp_path))
    text = capsys.readouterr().out
    assert "Cliff's delta" in text and "BH-FDR" in text
    lines = [ln for ln in text.splitlines() if "sparse vs dense" in ln]
    # the three tested measures, then the dead coverage in its own family
    assert len(lines) == 4 and "dead_cov_frac" in lines[-1]
    assert all("delta=" in ln and "q=" in ln for ln in lines)


def test_three_groups_contrast_every_pair(tmp_path, capsys):
    from fluorostats import depth_contrasts, stats

    mp = _manifest(tmp_path)
    man = json.loads(mp.read_text())
    mid = []
    for nl, nd, seed in ((20, 5, 7), (22, 6, 8), (18, 4, 9)):
        p = tmp_path / f"mid_{seed}.npy"
        np.save(p, _blob_stack(nl, nd, seed=seed))
        mid.append({"label": f"mid #{seed}", "path": str(p)})
    man["groups"].append({"name": "mid", "stacks": mid})
    mp.write_text(json.dumps(man))
    out = viability_batch.run(mp)
    every = pd.read_csv(out / "contrasts.csv")
    per = pd.read_csv(out / "viability_per_stack.csv").to_dict("records")
    pairs = [("sparse", "dense"), ("sparse", "mid"), ("dense", "mid")]
    metrics = viability_batch.CONTRAST_METRICS
    side = every[every["family"] == "secondary"]
    assert list(zip(side["metric"], side["group_a"], side["group_b"])) == [
        (mk, a, b) for mk in viability_batch.SECONDARY_METRICS for a, b in pairs
    ]
    assert side["q"].tolist() == pytest.approx(list(stats.bh_fdr(side["p"].tolist())), rel=1e-5)
    con = every[every["family"] == "main"]
    assert list(zip(con["metric"], con["group_a"], con["group_b"])) == [
        (mk, a, b) for mk in metrics for a, b in pairs
    ]
    for c in con.to_dict("records"):
        bg = depth_contrasts.by_group(per, [c["group_a"], c["group_b"]], c["metric"])
        ref = stats.mann_whitney(*bg.values())
        assert c["U"] == pytest.approx(ref["u"]) and c["p"] == pytest.approx(ref["p"], rel=1e-5)
    assert con["q"].tolist() == pytest.approx(list(stats.bh_fdr(con["p"].tolist())), rel=1e-5)
    assert set(con["correction"]) == {"Benjamini-Hochberg FDR across 9 metric x group-pair tests"}
    text = capsys.readouterr().out
    assert "Contrasts of every pair of groups" in text and text.count("dense vs mid:") == 4
    # and whether any group differs at all, as the board shows it
    from fluorostats import stats_omnibus

    omni = pd.read_csv(out / viability_batch.OUTPUT_FILES["omnibus"])
    primary = [r for r in per if r["role"] == "primary"]
    ref = stats_omnibus.omnibus_table(pd.DataFrame(primary), list(metrics), "group")
    assert list(omni["metric"]) == [*metrics, *viability_batch.SECONDARY_METRICS]
    main = omni[omni["family"] == "main"]
    assert main["p"].tolist() == pytest.approx(ref["p"].tolist(), nan_ok=True)
    assert main["q"].tolist() == pytest.approx(ref["q"].tolist(), nan_ok=True)


def test_contrast_skipped_notice_for_one_group(tmp_path, capsys):
    viability_batch.run(_one_stack_manifest(tmp_path))
    assert "group contrast skipped: 1 group(s); it needs at least two" in capsys.readouterr().out


def test_manifest_rejects_bool_channel(tmp_path):
    mp = _one_stack_manifest(tmp_path, live_channel=False, dead_channel=True)
    with pytest.raises(ValueError, match="live_channel must be a non-negative integer"):
        viability_batch.load_manifest(mp)


def test_single_stack_group_has_no_sem(tmp_path, capsys):
    """One stack has no measured spread: the group SEM is NaN, not 0."""
    import csv

    out = viability_batch.run(_one_stack_manifest(tmp_path))
    rows = list(csv.DictReader(open(out / "viability_group_summary.csv")))
    assert rows and all(r["sem"] == "nan" for r in rows)
    assert {r["n"] for r in rows} <= {"0", "1"} and any(r["n"] == "1" for r in rows)
    assert "±nan (n=1)" in capsys.readouterr().out


def test_the_two_mip_columns_are_the_documented_definitions(tmp_path):
    # live_cov_frac segments the intensity MIP; live_frac_mip projects the 3D mask.
    import csv
    from fluorostats import viability
    from fluorostats.segment import binarize

    out = viability_batch.run(_one_stack_manifest(tmp_path))
    row = next(csv.DictReader(open(out / "viability_per_stack.csv")))
    vol = _blob_stack(3, 3)
    seg = {"method": "otsu", "min_size": viability.AREA_MIN_SIZE}  # the default, uncalibrated
    live = vol[0].astype(np.float32)
    intensity_mip = viability.live_dead_fractions(live.max(0), **seg)["live_fraction"]
    mask_mip = binarize(live, **seg).max(0).mean()
    assert float(row["live_cov_frac"]) == pytest.approx(intensity_mip)
    assert float(row["live_frac_mip"]) == pytest.approx(mask_mip)
    cfg = json.loads((out / "run_config.json").read_text())
    assert cfg["mip_columns"] == viability_batch.MIP_COLUMNS


def test_channels_resolved_from_names_and_recorded(tmp_path, monkeypatch):
    # No channels in the manifest: the live/dead dyes are found by name (here in
    # reverse order) and both names are written to the table.
    import csv

    real = viability_batch.load_volume_or_image

    def swapped(path):
        vol, meta = real(path)
        return vol[::-1], {**meta, "channel_names": ["PI", "Calcein-AM"]}

    monkeypatch.setattr(viability_batch, "load_volume_or_image", swapped)
    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text())
    del man["live_channel"], man["dead_channel"]
    mp.write_text(json.dumps(man))
    out = viability_batch.run(mp)
    row = next(csv.DictReader(open(out / "viability_per_stack.csv")))
    assert (row["live_channel_name"], row["dead_channel_name"]) == ("Calcein-AM", "PI")
    monkeypatch.setattr(viability_batch, "load_volume_or_image", real)
    (tmp_path / "r").mkdir()
    ref_out = viability_batch.run(_one_stack_manifest(tmp_path / "r"))
    ref = next(csv.DictReader(open(ref_out / "viability_per_stack.csv")))
    assert row["live_cov_frac"] == ref["live_cov_frac"]  # the same live signal measured


def test_unnamed_channels_fall_back_to_0_1_with_a_warning(tmp_path, capsys):
    import csv

    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text())
    del man["live_channel"], man["dead_channel"]
    mp.write_text(json.dumps(man))
    with pytest.warns(RuntimeWarning, match="no channel name identifies the live"):
        out = viability_batch.run(mp)
    row = next(csv.DictReader(open(out / "viability_per_stack.csv")))
    assert (row["live_channel_name"], row["dead_channel_name"]) == ("Ch1", "Ch2")
    # H2: never silent: the table, the log and the record each say so
    assert row["channel_note"].startswith("no channel name shows a live or dead dye")
    assert "=== Channels to check ===" in capsys.readouterr().out
    flags = json.loads((out / "run_config.json").read_text())["channel_flags"]
    assert flags == [{"group": "g", "stack": "s", "role": "primary", "note": row["channel_note"]}]


def test_named_or_given_channels_raise_no_flag(tmp_path):
    out = viability_batch.run(_one_stack_manifest(tmp_path))  # indices given
    assert pd.read_csv(out / "viability_per_stack.csv")["channel_note"].isna().all()
    assert "channel_flags" not in json.loads((out / "run_config.json").read_text())


def test_manifest_rejects_duplicate_labels_and_unknown_fields(tmp_path):
    # Strict like depth: a misspelt or unused field (e.g. a group "background",
    # which viability never subtracts) is refused instead of silently ignored.
    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text())
    st = man["groups"][0]["stacks"][0]
    man["groups"][0]["stacks"].append({**st, "colour": "red"})
    man["groups"][0]["background"] = st["path"]
    man["live_chanel"] = 0
    mp.write_text(json.dumps(man))
    with pytest.raises(ValueError) as err:
        viability_batch.load_manifest(mp)
    msg = str(err.value)
    assert msg.count("stack label 's' is used by more than one stack") == 1
    assert "group 'g': unknown field 'background'" in msg
    assert "manifest: unknown field 'live_chanel'" in msg
    assert "stack 's': unknown field 'colour'" in msg


def test_contrasts_csv_has_the_depth_columns(tmp_path):
    from fluorostats import stats
    from fluorostats.depth_batch import write_contrasts_csv
    import csv

    out = viability_batch.run(_manifest(tmp_path))
    every = list(csv.DictReader(open(out / "contrasts.csv")))
    per = list(csv.DictReader(open(out / "viability_per_stack.csv")))
    hdr = tmp_path / "hdr.csv"
    write_contrasts_csv(hdr, [])
    # the depth run's columns, then each row's family (the dead coverage tested apart)
    assert list(every[0]) == [*hdr.read_text().strip().split(","), "family"]
    assert [(r["metric"], r["family"]) for r in every][-1] == ("dead_cov_frac", "secondary")
    rows = [r for r in every if r["family"] == "main"]
    assert [r["metric"] for r in rows] == ["live_cov_frac", "live_density_permm2", "viability_area"]
    ps = []
    for r in rows:
        a = [float(p[r["metric"]]) for p in per if p["group"] == "sparse"]
        b = [float(p[r["metric"]]) for p in per if p["group"] == "dense"]
        mw = stats.mann_whitney(a, b)
        assert (r["group_a"], r["group_b"], r["n_a"], r["n_b"]) == ("sparse", "dense", "3", "3")
        assert float(r["p"]) == pytest.approx(mw["p"], rel=1e-5)
        assert float(r["cliffs_delta"]) == pytest.approx(mw["cliffs_delta"], rel=1e-5)
        ps.append(mw["p"])
    q = stats.bh_fdr(ps)
    assert [float(r["q"]) for r in rows] == pytest.approx(list(q), rel=1e-5)
    assert rows[0]["correction"] == "Benjamini-Hochberg FDR across 3 metrics"


def test_one_group_writes_a_header_only_contrasts_csv(tmp_path):
    out = viability_batch.run(_one_stack_manifest(tmp_path))
    assert len((out / "contrasts.csv").read_text().strip().splitlines()) == 1


def test_a_failed_rerun_leaves_no_earlier_outputs_or_run_config(tmp_path, monkeypatch):
    # Earlier outputs are removed at the start and the full run_config.json is written
    # last, so a run that fails part-way leaves only the "incomplete" marker.
    mp = _one_stack_manifest(tmp_path)
    out = viability_batch.run(mp)
    names = (
        "viability_per_stack.csv",
        "viability_group_summary.csv",
        "contrasts.csv",
        "run_config.json",
    )
    assert all((out / n).exists() for n in names)

    def boom(path, cfg):
        raise RuntimeError("unreadable stack")

    monkeypatch.setattr(viability_batch, "analyse_stack", boom)
    with pytest.raises(RuntimeError, match="unreadable stack"):
        viability_batch.run(mp)
    assert not any((out / n).exists() for n in names[:-1])
    marker = {"tool": "viability", "status": "incomplete"}  # M3: still this tool's folder
    assert json.loads((out / "run_config.json").read_text()) == marker
    monkeypatch.undo()
    assert json.loads((viability_batch.run(mp) / "run_config.json").read_text())["status"] == (
        "complete"
    )


def test_manifest_seg_opening_is_validated(tmp_path):
    seg = {"method": "otsu", "opening": "disk"}
    assert viability_batch.load_manifest(_one_stack_manifest(tmp_path, seg=seg))["seg"] == seg
    with pytest.raises(ValueError, match="seg.opening must be one of"):
        viability_batch.load_manifest(_one_stack_manifest(tmp_path, seg={"opening": "cube"}))


def test_seg_opening_disk_measures_single_slice_cells_in_3d(tmp_path):
    """The synthetic cells lie in one z-slice: the default "ball" opening erases them
    from the 3D mask; "disk" keeps them."""
    m = json.loads(_manifest(tmp_path).read_text())
    m["seg"]["opening"] = "disk"
    stack = m["groups"][1]["stacks"][0]["path"]
    row = viability_batch.analyse_stack(Path(stack), {**m, "seg": m["seg"]})
    assert row["live_frac_3d"] > 0


def test_coverage_is_reported_as_a_fraction_only(tmp_path):
    """EXP-1: coverage columns are fractions; the removed _pct duplicates are gone."""
    import csv

    out = viability_batch.run(_one_stack_manifest(tmp_path))
    row = next(csv.DictReader(open(out / "viability_per_stack.csv")))
    for ch in ("live", "dead"):
        frac = float(row[f"{ch}_cov_frac"])
        assert 0 < frac < 1
        assert f"{ch}_cov_pct" not in row


def test_run_reads_and_writes_text_as_utf8(tmp_path):
    """A non-ASCII group / label (e.g. "µ") must not depend on the platform's default
    encoding: every text open names UTF-8 (no EncodingWarning under -X
    warn_default_encoding)."""
    import subprocess
    import sys

    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text(encoding="utf-8"))
    man["groups"][0]["name"] = "Gel 5 µm"
    man["groups"][0]["stacks"][0]["label"] = "Zelle é"
    mp.write_text(json.dumps(man, ensure_ascii=False), encoding="utf-8")
    code = (
        "import warnings, sys; from pathlib import Path; "
        "from fluorostats import viability_batch; "
        "warnings.filterwarnings('error', category=EncodingWarning, module='fluorostats.viability_batch'); "
        "viability_batch.run(Path(sys.argv[1]))"
    )
    res = subprocess.run(
        [sys.executable, "-X", "warn_default_encoding", "-c", code, str(mp)],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    assert res.returncode == 0, res.stderr[-800:]
    rows = (tmp_path / "o" / "viability_per_stack.csv").read_text(encoding="utf-8")
    assert "Gel 5 µm" in rows and "Zelle é" in rows


def test_run_config_records_the_absolute_stack_paths_read(tmp_path, monkeypatch):
    """A relative stack path resolves against the manifest's folder; the record
    names the absolute files that were read."""
    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text(encoding="utf-8"))
    man["groups"][0]["stacks"][0]["path"] = "s.npy"
    mp.write_text(json.dumps(man), encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    out = viability_batch.run(mp)
    cfg = json.loads((out / "run_config.json").read_text(encoding="utf-8"))
    assert cfg["files_read"] == {  # the same record as depth's
        "stacks": [str((tmp_path / "s.npy").resolve())],
        "output_dir": str((tmp_path / "o").resolve()),
    }
    assert cfg["resolved"]["groups"][0]["stacks"][0]["path"] == str(tmp_path / "s.npy")


def test_run_refuses_a_folder_another_tool_or_the_user_wrote(tmp_path, capsys):
    """M1: a viability run must not silently replace files it did not write."""
    mp = _one_stack_manifest(tmp_path)
    out = tmp_path / "o"
    out.mkdir()
    (out / "contrasts.csv").write_text("mine", encoding="utf-8")
    with pytest.raises(ValueError, match="holds contrasts.csv but no run_config.json"):
        viability_batch.run(mp)
    assert (out / "contrasts.csv").read_text(encoding="utf-8") == "mine"
    with pytest.warns(RuntimeWarning, match="replacing contrasts.csv"):
        viability_batch.run(mp, overwrite=True)
    cfg = json.loads((out / "run_config.json").read_text(encoding="utf-8"))
    assert cfg["tool"] == "viability"
    viability_batch.run(mp)  # a rerun of its own folder rewrites its tables
    (out / "run_config.json").write_text(json.dumps({"tool": "depth"}), encoding="utf-8")
    with pytest.raises(ValueError, match="depth"):
        viability_batch.run(mp)


@pytest.mark.parametrize("key", ["title", "output_dir"])
def test_manifest_rejects_non_string_text_fields(tmp_path, key):
    with pytest.raises(ValueError, match=f"{key} must be a string"):
        viability_batch.load_manifest(_one_stack_manifest(tmp_path, **{key: 5}))


def test_a_failed_run_leaves_no_new_output_folder(tmp_path, monkeypatch):
    """C3: the output folder is created only once every stack has been analysed."""

    def boom(path, cfg):
        raise RuntimeError("unreadable stack")

    monkeypatch.setattr(viability_batch, "analyse_stack", boom)
    with pytest.raises(RuntimeError, match="unreadable stack"):
        viability_batch.run(_one_stack_manifest(tmp_path))
    assert not (tmp_path / "o").exists()


def test_a_channel_named_only_by_its_laser_line_is_recorded_as_a_guess(tmp_path, monkeypatch):
    # P9: "488 nm" is how the microscope names the channel, not a live dye: the record says
    # the live channel was a guess by that line, and nothing else is flagged
    vol = _blob_stack(3, 3)
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "z:file,y:file,x:file"}
    names = {"a": ["488 nm", "PI"], "b": ["Calcein", "PI"]}
    monkeypatch.setattr(
        viability_batch,
        "load_volume_or_image",
        lambda p: (vol, {**meta, "channel_names": names[Path(str(p)).stem]}),
    )
    for stem in names:
        np.save(tmp_path / f"{stem}.npy", vol)
    man = {
        "count_method": "cc",
        "output_dir": str(tmp_path / "o"),
        "groups": [
            {
                "name": "g",
                "stacks": [{"label": s, "path": str(tmp_path / f"{s}.npy")} for s in names],
            }
        ],
    }
    mp = tmp_path / "m.json"
    mp.write_text(json.dumps(man))
    cfg = json.loads((viability_batch.run(mp) / "run_config.json").read_text())
    assert cfg["channel_guesses"] == [
        {"group": "g", "stack": "a", "role": "primary", "guessed": {"live": "488 nm"}}
    ]
    assert "channel_flags" not in cfg
    assert cfg["n_slices"] == {"min": 4, "max": 4}
    assert cfg["contrast_rows"] == {
        "table": "viability_per_stack.csv",
        "where": ["role=primary"],
        "measure_where": [],
    }
    per = pd.read_csv(tmp_path / "o" / "viability_per_stack.csv")
    assert "imaged_as_only" not in per.columns


def test_counting_every_way_writes_no_empty_single_count_rows(tmp_path):
    # carry-over: count_method "all" has no single count, so the group summary has no
    # n_live / n_dead rows of n = 0 and NaN means; each method's counts are summarised
    out = viability_batch.run(_one_stack_manifest(tmp_path, count_method="all"))
    summary = pd.read_csv(out / "viability_group_summary.csv")
    assert not {"n_live", "n_dead"} & set(summary["metric"])
    assert {"n_live_cc", "n_dead_watershed"} <= set(summary["metric"])
    assert (summary["n"] > 0).all()


def test_the_record_names_the_folder_the_run_wrote(tmp_path):
    # carry-over: an output folder given at the command line is the one recorded
    out = viability_batch.run(_one_stack_manifest(tmp_path), str(tmp_path / "elsewhere"))
    cfg = json.loads((out / "run_config.json").read_text())
    assert cfg["resolved"]["output_dir"] == str((tmp_path / "elsewhere").resolve())


def _named_by_path(monkeypatch, odd: str):
    """Stacks read with Live/Dead dye names, but ``odd`` (a path's stem) with a nuclear
    stain and a far-red one: no live or dead dye, the nuclear stain left for dead."""
    real = viability_batch.load_volume_or_image

    def named(path):
        vol, meta = real(path)
        names = ["DAPI", "Alexa Fluor 647"] if Path(path).stem == odd else ["Calcein AM", "PI"]
        return vol, {**meta, "channel_names": names}

    monkeypatch.setattr(viability_batch, "load_volume_or_image", named)


def _thirteen_and_one(tmp: Path, with_odd: bool) -> Path:
    """Two days of 7 and 6 good stacks (+ one DAPI / far-red stack on day 5), no channels set."""
    groups = []
    for g, (n, base) in {"Day 1": (7, 5), "Day 5": (6, 40)}.items():
        stacks = []
        for i in range(n):
            p = tmp / f"{g[-1]}_{i}.npy"
            np.save(p, _blob_stack(base + i, 4, seed=10 * len(groups) + i))
            stacks.append({"label": f"{g} ({i + 1})", "path": str(p)})
        groups.append({"name": g, "stacks": stacks})
    if with_odd:
        p = tmp / "odd.npy"
        np.save(p, _blob_stack(30, 30, seed=99))
        groups[1]["stacks"].insert(0, {"label": "Day 5 (odd)", "path": str(p)})
    man = {
        "seg": {"method": "otsu", "min_size": 5},
        "output_dir": str(tmp / "out"),
        "groups": groups,
    }
    mp = tmp / "manifest.json"
    mp.write_text(json.dumps(man))
    return mp


def test_a_stack_with_no_live_or_dead_dye_is_skipped_not_the_run(tmp_path, monkeypatch):
    # a DAPI / far-red stack among Live/Dead stacks has no dead channel to measure (the
    # nuclear stain is refused): it is skipped and named, the other 13 are measured
    _named_by_path(monkeypatch, "odd")
    (tmp_path / "a").mkdir()
    with pytest.raises(ValueError, match=r"^1 of 14 file\(s\) could not be measured") as e:
        viability_batch.run(_thirteen_and_one(tmp_path / "a", with_odd=True))
    assert "Day 5/odd.npy: no channel name identifies the dead channel" in str(e.value)
    out = tmp_path / "a" / "out"
    rows = pd.read_csv(out / "viability_per_stack.csv")
    assert len(rows) == 13 and "Day 5 (odd)" not in set(rows["stack"])
    failed = pd.read_csv(out / "failures.csv")
    assert failed[["file", "condition", "stack"]].values.tolist() == [
        ["odd.npy", "Day 5", "Day 5 (odd)"]
    ]
    assert "nuclear stain" in failed["error"][0]
    record = json.loads((out / "run_config.json").read_text())
    assert record["status"] == "incomplete"
    assert [f["stack"] for f in record["failures"]] == ["Day 5 (odd)"]
    # every table holds the numbers of the same run without that stack
    (tmp_path / "b").mkdir()
    ref = viability_batch.run(_thirteen_and_one(tmp_path / "b", with_odd=False))
    for name in ("viability_per_stack.csv", "viability_group_summary.csv", "contrasts.csv"):
        pd.testing.assert_frame_equal(pd.read_csv(out / name), pd.read_csv(ref / name))
    assert not (ref / "failures.csv").exists()
    assert json.loads((ref / "run_config.json").read_text())["status"] == "complete"


def test_every_stack_refused_fails_on_the_first_stacks_own_error(tmp_path, monkeypatch):
    _named_by_path(monkeypatch, "s")  # the one stack is DAPI / far-red
    mp = _one_stack_manifest(tmp_path)
    man = json.loads(mp.read_text())
    del man["live_channel"], man["dead_channel"]
    mp.write_text(json.dumps(man))
    with pytest.raises(ValueError, match="no channel name identifies the dead channel"):
        viability_batch.run(mp)


def test_an_extra_field_it_cannot_measure_is_noted_and_the_run_completes(tmp_path, monkeypatch):
    # the DAPI / far-red stack as an extra field (aux): never in the statistics, so not
    # measuring it leaves the run complete, its numbers those of the 13, and says why
    _named_by_path(monkeypatch, "odd")
    (tmp_path / "a").mkdir()
    mp = _thirteen_and_one(tmp_path / "a", with_odd=True)
    man = json.loads(mp.read_text())
    man["groups"][1]["stacks"][0]["role"] = "aux"
    mp.write_text(json.dumps(man))
    out = viability_batch.run(mp)
    record = json.loads((out / "run_config.json").read_text())
    assert record["status"] == "complete" and "failures" not in record
    [noted] = record[viability_batch.AUX_NOT_MEASURED]
    assert (noted["stack"], noted["file"]) == ("Day 5 (odd)", "odd.npy")
    assert "nuclear stain" in noted["error"]
    assert not (out / "failures.csv").exists()
    (tmp_path / "b").mkdir()
    ref = viability_batch.run(_thirteen_and_one(tmp_path / "b", with_odd=False))
    for name in ("viability_per_stack.csv", "viability_group_summary.csv", "contrasts.csv"):
        pd.testing.assert_frame_equal(pd.read_csv(out / name), pd.read_csv(ref / name))


def test_single_planes_write_no_3d_readouts(tmp_path, capsys):
    """Regression (r14 walk-3 R14-4): a single-plane image has no 3D reading to flatten,
    yet its "3D" columns repeated its one plane (a projection "overstating" by 1.00x).
    They are NaN (not applicable), and the console lists none; stacks keep theirs."""
    groups = []
    for name, z in (("flat", 1), ("deep", 4)):
        entries = []
        for seed in (1, 2):
            p = tmp_path / f"{name}_{seed}.npy"
            np.save(p, _blob_stack(6, 3, z=z, seed=seed))
            entries.append({"label": f"{name} {seed}", "path": str(p)})
        groups.append({"name": name, "stacks": entries})
    man = {"count_method": "cc", "shortcuts_2d": True, "output_dir": str(tmp_path / "o")}
    mp = tmp_path / "m.json"
    mp.write_text(json.dumps({**man, "groups": groups}))
    per = pd.read_csv(viability_batch.run(mp) / "viability_per_stack.csv")
    three_d = sorted(viability_batch.THREE_D_COLUMNS)
    assert set(three_d) <= set(per.columns)
    flat, deep = per[per["n_z"] == 1], per[per["n_z"] == 4]
    assert flat[three_d].isna().all().all()
    assert deep[["live_frac_3d", "live_frac_mip", "live_frac_midplane"]].notna().all().all()
    assert flat["live_cov_frac"].notna().all()
    # one-plane images only: the console's 3D line is left out, the 2D ones kept
    capsys.readouterr()
    mp.write_text(json.dumps({**man, "groups": groups[:1], "output_dir": str(tmp_path / "f")}))
    viability_batch.run(mp)
    printed = capsys.readouterr().out
    assert "overestimate_mip" not in printed and "live_cov_frac" in printed


@pytest.mark.filterwarnings("ignore::RuntimeWarning")
def test_stacks_that_mix_units_are_not_compared_in_um(tmp_path):
    mp = _manifest(tmp_path)
    m = json.loads(mp.read_text())
    m["figures"] = True
    for g in m["groups"]:
        for i, st in enumerate(g["stacks"]):  # the first of each group has no pixel size
            vol = np.swapaxes(np.load(st["path"]), 0, 1)
            cal = {"unit": "um", "spacing": 2.0} if i else {}
            st["path"] = str(tmp_path / f"{g['name']}{i}.tif")
            tifffile.imwrite(
                st["path"], vol, imagej=True, metadata={"axes": "ZCYX", **cal},
                **({"resolution": (2.0, 2.0)} if i else {}),
            )  # fmt: skip
    mp.write_text(json.dumps(m))
    with pytest.warns(RuntimeWarning) as seen:
        out = viability_batch.run(mp)
    assert "live_density_permm2" in pd.read_csv(out / "viability_per_stack.csv").columns
    tested = set(pd.read_csv(out / "contrasts.csv")["metric"])
    assert tested >= {"live_cov_frac", "viability_area"} and "live_density_permm2" not in tested
    summ = pd.read_csv(out / "viability_group_summary.csv")
    assert "live_density_permm2" not in set(summ["metric"])
    assert [w for w in seen if getattr(w.message, "code", "") == "mixed_units"]


def test_manifest_seg_label_switches_must_be_true_or_false():
    from fluorostats import viability_manifest

    assert viability_manifest._check_seg({"live_is_labels": True, "dead_is_labels": False}) == []
    problems = viability_manifest._check_seg({"live_is_labels": "yes", "dead_is_labels": 1})
    assert "seg.live_is_labels must be true or false" in problems[0]
    assert "seg.dead_is_labels must be true or false" in problems[1]


def test_a_manifest_with_the_old_single_label_switch_reads_it_for_both_channels(tmp_path):
    # Regression (r31 synthetic N38): the one switch is now one per channel; an old manifest keeps its meaning
    import json

    from fluorostats import notes, viability_manifest

    (tmp_path / "a.tif").write_bytes(b"")
    path = tmp_path / "m.json"
    stack = {"label": "a", "path": "a.tif"}
    seg = {"method": "otsu", "channel_is_labels": True}
    path.write_text(json.dumps({"seg": seg, "groups": [{"name": "A", "stacks": [stack]}]}))
    with notes.collecting() as said:
        m = viability_manifest.load_manifest(path)
    assert m["seg"] == {"live_is_labels": True, "dead_is_labels": True, "method": "otsu"}
    assert any("both live_is_labels and dead_is_labels" in str(w.message) for w in said)

"""The GUI's live previews (fluorostats.gui.preview)."""

from __future__ import annotations

import re
import struct
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("fastapi")


from fluorostats import domains_batch  # noqa: E402
from fluorostats.depth import FIT_R2_THRESHOLD, window_title  # noqa: E402
from fluorostats.gui.refusals import REFUSAL_HEADER  # noqa: E402
from fluorostats.gui.preview import (  # noqa: E402
    DomainsIn,
    Quant2DIn,
    Quant3DIn,
    VIABILITY_3D,
    ViabilityIn,
    clean,
    found_per_slice,
)
from gui_data import SHAPE, png_array, served  # noqa: E402


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    return served(tmp_path_factory.mktemp("gui"))


def test_depth_preview_says_a_stack_of_one_value_has_no_signal(env):
    """A stack whose every voxel holds one value has no signal to measure: the preview
    says the value, so the readout says so instead of an AUC of a flat line."""
    c, p = env["client"], env["paths"]
    flat = c.post("/api/preview/depth", json={"path": p["blank"]})
    assert flat.status_code == 200, flat.text
    assert flat.json()["constant"] == 100.0
    b1 = c.post("/api/preview/depth", json={"path": p["b1"]}).json()
    assert b1["constant"] is None
    assert b1["channel_used"] == "0 (Ch1)"  # the channel it resolved, as a run records it


def test_quant3d_preview_matches_overlay_and_mesh(env):
    c, b1 = env["client"], env["paths"]["b1"]
    r = c.post("/api/preview/quant3d", json={"path": b1, "channel": 0, "measure_skeleton": True})
    assert r.status_code == 200, r.text
    out = r.json()
    assert 0 < out["summary"]["volume_fraction"] < 1 and out["scale"] == 1
    assert len(out["per_slice"]) == SHAPE[0] and max(out["per_slice"]) > 0
    assert out["shape"] == [SHAPE[0], *SHAPE[1:]]  # the overlay's planes along z, y and x
    over = png_array(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 10}))
    assert over.shape == (*SHAPE[1:], 4) and (over[..., 3] == 255).any()
    mesh = c.get(f"/api/preview/{out['id']}/mesh").content
    nv, nf = struct.unpack("<II", mesh[:8])
    assert nv > 0 and len(mesh) == 8 + nv * 12 + nf * 12
    small = c.get(f"/api/preview/{out['id']}/mesh", params={"max_vertices": 10}).content
    assert struct.unpack("<II", small[:8])[0] < nv  # coarser surface under a vertex budget


def test_domains_preview_runs_the_batch_function(env):
    c, p = env["client"], env["paths"]
    body = {"path": p["b1"], "blank": p["blank"], "params": {"background_sigma_um": 100.0}}
    r = c.post("/api/preview/domains", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    cfg = {
        "channel": 0,
        "surface": "detect",
        "downsample_xy": 2,
        "params": body["params"],
        "large_diameter_um": 50.0,
    }
    direct = domains_batch.analyse_stack(p["b1"], 100.0, cfg)["row"]
    assert out["summary"]["n_domains"] == direct["n_domains"] == 2
    assert out["summary"]["channel_used"] == direct["channel_used"]
    assert out["summary"]["volume_fraction"] == pytest.approx(direct["volume_fraction"])
    assert len(out["table"]) == 2 and out["summary"]["blank_level"] == pytest.approx(100.0)
    assert len(out["per_slice"]) == SHAPE[0] and max(out["per_slice"]) == 2
    assert out["summary"]["large_diameter_um"] == domains_batch.DEFAULTS["large_diameter_um"]
    over = png_array(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 10}))
    assert over.shape[:2] == (SHAPE[1] // 2, SHAPE[2] // 2)
    none = c.post(
        "/api/preview/domains", json={"path": p["a1"], "params": {"background_sigma_um": 100.0}}
    ).json()
    assert struct.unpack("<II", c.get(f"/api/preview/{none['id']}/mesh").content) == (0, 0)
    bad = c.post("/api/preview/domains", json={"path": p["b1"], "params": {"enrich": -1}})
    assert bad.status_code == 422 and "enrich" in bad.text
    oob = c.post("/api/preview/domains", json={"path": p["b1"], "channel": 4})
    assert oob.status_code == 422 and "channel 4" in oob.text
    assert c.get("/api/preview/nope/overlay").status_code == 404
    assert (
        c.post("/api/preview/domains", json={"path": str(env["root"] / "x.tif")}).status_code == 404
    )


def test_depth_preview(env):
    c, p = env["client"], env["paths"]
    r = c.post(
        "/api/preview/depth", json={"path": p["b1"], "blank": p["blank"], "surface": "detect"}
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert len(out["profile"]["depth_um"]) > 5 and "0_100um" in out["auc"]
    assert out["surface"]["surface_mode"] == "detect" and "lambda_um" in out["fit"]
    # judged only of a stack measured from its first slice (`depth.starts_above_surface`)
    assert out["surface"]["starts_above_surface"] is None
    assert {"censored", "bound_um"} <= set(out["fit"])  # why λ is missing, as the run says
    # U2: the reason in words, empty exactly when a λ is accepted
    assert isinstance(out["fit"]["reason"], str)
    assert (out["fit"]["reason"] == "") == out["fit"]["fit_ok"]
    assert any("reaches past" in w for w in out["warnings"])  # the 0-200 µm window
    plain = c.post("/api/preview/depth", json={"path": p["b1"]}).json()
    assert plain["surface"]["surface_offset_um"] is None
    assert plain["surface"]["starts_above_surface"] is False
    assert plain["r2_threshold"] == FIT_R2_THRESHOLD
    assert (
        [w["label"] for w in plain["windows"]]
        == list(plain["auc"])
        == [
            "0_100um",
            "0_200um",
            "full",
        ]
    )
    assert plain["windows"][0]["title"] == window_title((0.0, 100.0))
    bad = c.post(
        "/api/preview/depth", json={"path": p["b1"], "surface": "detect", "reducer": "median"}
    )
    assert bad.status_code == 422


def test_previews_use_the_cached_stack_and_remember_blanks(env, monkeypatch):
    from fluorostats import depth_batch

    from fluorostats.gui.preview import Memo

    c, p = env["client"], env["paths"]
    c.app.state.blanks = Memo()  # earlier tests' blanks are remembered too
    calls = {"domains": 0, "depth": 0}
    real_level, real_profile = domains_batch.blank_level, depth_batch.load_blank

    def level(*a, **kw):
        calls["domains"] += 1
        return real_level(*a, **kw)

    def profile(*a, **kw):
        calls["depth"] += 1
        return real_profile(*a, **kw)

    monkeypatch.setattr(domains_batch, "blank_level", level)
    monkeypatch.setattr(depth_batch, "load_blank", profile)
    dom = {"path": p["b2"], "blank": p["blank"], "params": {"background_sigma_um": 100.0}}
    dep = {"path": p["b2"], "blank": p["blank"]}
    assert c.post("/api/preview/domains", json=dom).status_code == 200
    assert c.post("/api/preview/depth", json=dep).status_code == 200

    def no_reads(*a, **kw):
        raise AssertionError("a preview read a file again")

    monkeypatch.setattr(domains_batch, "load_volume", no_reads)
    monkeypatch.setattr(depth_batch, "load_volume", no_reads)
    tuned = c.post("/api/preview/domains", json={**dom, "params": {"enrich": 1.3}})
    assert tuned.status_code == 200, tuned.text
    assert tuned.json()["summary"]["blank_level"] == pytest.approx(100.0)
    again = c.post("/api/preview/depth", json={**dep, "n_surface": 2})
    assert again.status_code == 200, again.text
    assert calls == {"domains": 1, "depth": 1}
    # another channel is another blank level: computed (and read) again; the blank
    # has one channel, so that fails, and a failure is not remembered
    monkeypatch.setattr(domains_batch, "load_volume", __import__("fluorostats").io.load_volume)
    for _ in range(2):
        r = c.post("/api/preview/domains", json={**dom, "channel": 1})
        assert r.status_code == 422 and "blank.tif" in r.json()["detail"]
    assert calls["domains"] == 3


def test_preview_bad_stack_or_windows_are_422(env):
    c, root = env["client"], env["root"]
    (root / "garbage.tif").write_bytes(b"not a tiff")
    garbage = str(root / "garbage.tif")
    for kind in ("quant3d", "domains", "depth"):
        r = c.post(f"/api/preview/{kind}", json={"path": garbage})
        assert r.status_code == 422 and "garbage.tif" in r.json()["detail"], kind
    b1 = env["paths"]["b1"]
    missing = {"path": b1, "blank": str(root / "no-blank.tif")}
    assert c.post("/api/preview/depth", json=missing).status_code == 404
    for windows in ([[100, 0]], [["a", 1]], [], [[0, 100], [0, 100.0]], ["half"]):
        r = c.post("/api/preview/depth", json={"path": b1, "windows": windows})
        assert r.status_code == 422, windows


def test_found_per_slice_counts_labels_or_regions_on_each_plane():
    labels = np.zeros((3, 6, 6), np.int32)
    labels[0, :2, :2] = 4
    labels[0, 4:, 4:] = 9
    labels[1, :2, :2] = 4
    assert found_per_slice(labels) == [2, 1, 0]
    mask = labels > 0
    mask[2, 0, 0] = mask[2, 0, 5] = True  # two separate pixels
    assert found_per_slice(mask) == [2, 1, 2]


def test_memo_keeps_the_newest():
    from fluorostats.gui.preview import Memo

    memo = Memo(size=1)
    assert memo.get(("a",), lambda notes: notes.append("w") or 1) == (1, ["w"])
    assert memo.get(("a",), lambda notes: 2) == (1, ["w"])
    memo.get(("b",), lambda notes: 3)
    assert memo.get(("a",), lambda notes: 4) == (4, [])


def test_preview_store_keeps_the_newest():
    from fluorostats.gui.preview import PreviewStore, Result

    store = PreviewStore(size=1)
    first = store.put(Result(np.zeros((1, 1, 1), bool), (1.0, 1.0, 1.0), 1))
    second = store.put(Result(np.zeros((1, 1, 1), bool), (1.0, 1.0, 1.0), 1))
    assert store.get(second) is not None
    with pytest.raises(Exception, match="expired"):
        store.get(first)


def test_preview_store_is_bounded_by_bytes_too():
    """Full-resolution masks are hundreds of MB each: the store holds as many previews as
    fit in its byte budget, and always the newest."""
    from fluorostats.gui.preview import PreviewStore, Result

    def result(n):
        return Result(np.zeros((1, 1, n), bool), (1.0, 1.0, 1.0), 1)

    store = PreviewStore(size=8, max_bytes=100)
    a, b = store.put(result(60)), store.put(result(30))
    assert store.get(a) and store.get(b)
    c = store.put(result(50))  # 140 bytes: the oldest goes
    with pytest.raises(Exception, match="expired"):
        store.get(a)
    assert store.get(b) and store.get(c)
    big = store.put(result(500))  # larger than the budget alone: kept, the rest go
    assert store.get(big) is not None and len(store._items) == 1


def test_clean_makes_json_safe():
    data = {
        "a": np.float32("nan"),
        "b": [np.int64(3), np.bool_(True)],
        "c": np.array([1.5, np.inf]),
        4: "x",
    }
    assert clean(data) == {"a": None, "b": [3, True], "c": [1.5, None], "4": "x"}


def test_preview_defaults_are_the_batch_defaults():
    q = Quant3DIn(path="x")
    assert (q.threshold, q.threshold_scale, q.min_size, q.opening) == ("otsu", 0.9, 64, "ball")
    d = DomainsIn(path="x")
    assert (d.surface, d.downsample_xy, d.large_diameter_um) == ("detect", 2, 50.0)
    q2 = Quant2DIn(path="x")
    assert (q2.threshold, q2.bg_radius, q2.auto_crop) == ("li", 0, True)


def test_quant2d_preview_runs_measure_image_and_outlines_the_mask(env):
    from fluorostats import cli_measure

    c, image = env["client"], env["paths"]["image"]
    r = c.post("/api/preview/quant2d", json={"path": image})
    assert r.status_code == 200, r.text
    out = r.json()
    q = Quant2DIn(path=image)
    seg = q.model_dump(include={"threshold", "threshold_scale", "min_size", "sigma", "bg_radius"})
    direct = cli_measure.measure_image(
        image, ch_override=None, auto_crop=q.auto_crop, overlay_dir=None, input_root=None, **seg
    )
    assert out["summary"]["area_fraction"] == pytest.approx(direct["area_fraction"])
    over = png_array(c.get(f"/api/preview/{out['id']}/overlay"))
    assert over.shape == (64, 64, 4) and (over[..., 3] > 0).any()
    # the overlay's own planes, for a viewer whose stack was read another way meanwhile (one z here, never plane 1)
    assert out["shape"] == [1, 64, 64]
    assert c.get(f"/api/preview/{out['id']}/overlay", params={"index": 1}).status_code == 400
    counted = c.post("/api/preview/quant2d", json={"path": image, "split_min_distance_um": 2.0})
    assert "n_objects" in counted.json()["summary"]  # a split distance counts objects, as the CLI
    stack = c.post("/api/preview/quant2d", json={"path": env["paths"]["b1"]})
    assert stack.status_code == 422 and "2D images" in stack.json()["detail"]


def test_a_preview_says_when_the_size_limit_removed_what_the_threshold_found(env):
    # review r1b M1: Explore read 0 % and 0 pieces with no word of the size limit that removed them
    c, p = env["client"], env["paths"]
    for kind, path, size in (("quant2d", p["image"], 4000), ("quant3d", p["b1"], 50000)):
        big = c.post(f"/api/preview/{kind}", json={"path": path, "min_size": size}).json()
        assert big["size_limit"]["min_size_px"] == size
        assert big["size_limit"]["removed"] > 0.5
        none = c.post(f"/api/preview/{kind}", json={"path": path, "min_size": 0}).json()
        assert none["size_limit"] is None


def test_a_depth_check_says_before_the_run_why_a_stack_would_be_skipped(env):
    """With its blank, a stack whose surface holds no signal cannot be normalised: said
    as a problem (HTTP 200), never as a refused request; a measurable stack has none."""
    from gui_data import write_stack

    c, p, root = env["client"], env["paths"], env["root"]
    good = c.post("/api/preview/depth/check", json={"path": p["b1"], "blank": p["blank"]})
    assert good.status_code == 200 and good.json() == {"problem": None}
    zeros = write_stack(root / "zeros deep.tif", np.zeros((8, 16, 16)))
    flat = c.post("/api/preview/depth/check", json={"path": zeros, "blanks": [p["blank"]]})
    assert flat.status_code == 200
    assert flat.json()["problem"].startswith("near-surface reference is")
    assert (
        c.post("/api/preview/depth/check", json={"path": str(root / "gone.tif")}).status_code == 404
    )


@pytest.mark.parametrize("kind", ["domains", "depth", "quant3d"])
def test_an_analysis_of_depth_refuses_a_single_2d_image(env, kind):
    """The reverse of 2D coverage refusing a z-stack: one slice has no depth, so no
    share of gel volume or penetration is reported for it."""
    c, image = env["client"], env["paths"]["image"]
    r = c.post(f"/api/preview/{kind}", json={"path": image})
    assert r.status_code == 422 and ("z-stack" in r.json()["detail"])


def test_the_viability_preview_reads_a_channel_that_is_a_mask_as_the_run_does(env):
    """Live and dead channels saved as masks (two values) are read as given, not thresholded
    again, in the preview as in the run (qc.read_as_mask)."""
    import tifffile

    from fluorostats import viability_batch

    vol = np.zeros((4, 2, 64, 64), np.uint8)
    vol[:, 0, 8:40, 8:56] = 255  # live: 32 x 48 of 64 x 64
    vol[:, 0, 58, 2:62:3] = 255  # and 20 one-pixel specks a threshold's size limit would drop
    vol[:, 1, 44:52, 10:20] = 255  # dead: 8 x 10
    path = env["root"] / "masks.tif"
    tifffile.imwrite(path, vol, imagej=True, metadata={"axes": "ZCYX"})
    r = env["client"].post(
        "/api/preview/viability", json={"path": str(path), "live_channel": 0, "dead_channel": 1}
    )
    assert r.status_code == 200, r.text
    v = ViabilityIn(path=str(path))
    seg = v.model_dump(include={"method", "min_size", "threshold_scale", "opening"})
    cfg = {"live_channel": 0, "dead_channel": 1, "count_method": v.count_method, "seg": seg}
    direct = viability_batch.analyse_stack(str(path), cfg)
    assert r.json()["summary"]["live_cov_frac"] == pytest.approx(direct["live_cov_frac"])
    assert direct["live_cov_frac"] == pytest.approx((32 * 48 + 20) / 64**2)
    # the overlay shows the same pixels the numbers count, specks included
    from fluorostats.gui.preview import _viability_found

    labels, _, _ = _viability_found(
        vol.transpose(1, 0, 2, 3),
        {"channel_names": [None, None]},
        {"live_channel": 0, "dead_channel": 1, "attenuation_correction": None, "seg": seg},
    )
    assert int((labels & 1).sum()) == 32 * 48 + 20
    # a mask has no noise to divide by: no signal-to-noise in the run or the preview, and its
    # cells are counted as connected pieces (a huge ratio once chose peak counting on a mask)
    assert r.json()["summary"].get("regime_snr") is None
    assert np.isnan(direct["regime_snr"])


def test_a_live_dead_preview_with_a_background_radius_is_the_runs(env, tmp_path):
    # a radius above 0 reached segment.binarize, which takes none: the preview failed with a 500
    import json

    import pandas as pd
    from click.testing import CliRunner

    from fluorostats.cli import cli

    c, b2 = env["client"], env["paths"]["b2"]
    body = {"path": b2, "live_channel": 0, "dead_channel": 1, "bg_radius_um": 8.0}
    r = c.post("/api/preview/viability", json=body)
    assert r.status_code == 200, r.text
    summary = r.json()["summary"]
    # the overlay's masks are the run's coverage masks
    over = png_array(c.get(f"/api/preview/{r.json()['id']}/overlay", params={"index": 0}))
    assert over.shape[:2] == SHAPE[1:]
    # the command line, from a manifest of the same stack and settings, measures the same
    seg = ViabilityIn(path=b2, bg_radius_um=8.0).model_dump(
        include={"method", "threshold_scale", "opening", "min_diameter_um", "bg_radius_um"}
    )
    man = {
        "live_channel": 0,
        "dead_channel": 1,
        "count_method": ViabilityIn(path=b2).count_method,
        "seg": seg,
        "output_dir": str(tmp_path / "o"),
        "groups": [{"name": "g", "stacks": [{"label": "s", "path": b2}]}],
    }
    (tmp_path / "m.json").write_text(json.dumps(man))
    res = CliRunner().invoke(cli, ["viability", str(tmp_path / "m.json")])
    assert res.exit_code == 0, res.output
    row = pd.read_csv(tmp_path / "o" / "viability_per_stack.csv").iloc[0]
    for col in ("live_cov_frac", "dead_cov_frac"):
        assert summary[col] == pytest.approx(row[col]), col
    plain = c.post("/api/preview/viability", json={**body, "bg_radius_um": 0.0}).json()
    assert plain["summary"]["live_cov_frac"] != pytest.approx(summary["live_cov_frac"])


def test_viability_preview_runs_the_driver_per_stack_function(env):
    from fluorostats import viability_batch

    c, b2 = env["client"], env["paths"]["b2"]
    r = c.post("/api/preview/viability", json={"path": b2, "live_channel": 0, "dead_channel": 1})
    assert r.status_code == 200, r.text
    out = r.json()
    v = ViabilityIn(path=b2)
    seg = v.model_dump(include={"method", "min_size", "threshold_scale", "opening"})
    cfg = {"live_channel": 0, "dead_channel": 1, "count_method": v.count_method, "seg": seg}
    direct = viability_batch.analyse_stack(b2, cfg)
    assert out["summary"]["live_cov_frac"] == pytest.approx(direct["live_cov_frac"])
    over = png_array(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 3}))
    assert over.shape == (*SHAPE[1:], 4)
    bad = c.post("/api/preview/viability", json={"path": b2, "count_method": "x", "method": "y"})
    assert bad.status_code == 422 and "count_method" in bad.json()["detail"]
    one = c.post("/api/preview/viability", json={"path": b2, "live_channel": 0, "dead_channel": 0})
    assert one.status_code == 422
    # attenuation correction, as the run applies it, before every readout and the overlay
    body = {"path": b2, "live_channel": 0, "dead_channel": 1, "attenuation_correction": "first"}
    corrected = c.post("/api/preview/viability", json=body)
    assert corrected.status_code == 200, corrected.text
    direct = viability_batch.analyse_stack(b2, {**cfg, "attenuation_correction": "first"})
    assert corrected.json()["summary"]["live_cov_frac"] == pytest.approx(direct["live_cov_frac"])
    assert c.get(f"/api/preview/{corrected.json()['id']}/overlay").status_code == 200
    odd = c.post("/api/preview/viability", json={**body, "attenuation_correction": "x"})
    assert odd.status_code == 422 and "attenuation_correction" in odd.json()["detail"]
    # the app asks for a refusal as an answer: no failed request for what is no fault (r14 walk-3 L-q)
    asked = {REFUSAL_HEADER: "1"}
    said = c.post(
        "/api/preview/viability", json={**body, "attenuation_correction": "x"}, headers=asked
    )
    assert said.status_code == 200 and said.headers[REFUSAL_HEADER] == "422"
    assert said.json()["detail"] == odd.json()["detail"]
    # a folder since moved is listed as gone the same way; without the header, a 404 as ever
    gone = {"path": str(env["root"] / "moved away")}
    listed = c.get("/api/files", params=gone, headers=asked)
    assert listed.status_code == 200 and listed.headers[REFUSAL_HEADER] == "404"
    assert "does not exist" in listed.json()["detail"]
    assert c.get("/api/files", params=gone).status_code == 404
    # anything but a refusal is answered as ever, header or not
    assert c.post("/api/preview/viability", json=body, headers=asked).status_code == 200
    assert REFUSAL_HEADER not in c.post("/api/preview/viability", json=body, headers=asked).headers
    assert "live_frac_3d" in out["summary"] and "overestimate_mip" in out["summary"]


def test_the_board_hides_the_same_3d_readouts_on_single_planes_as_the_preview():
    import re
    from pathlib import Path

    ts = (Path(__file__).parents[1] / "gui" / "src" / "lib" / "metrics.ts").read_text()
    block = re.search(r"DEPTH_ONLY: ReadonlySet<string> = new Set\(\[(.*?)\]\)", ts, re.S)
    assert block is not None
    assert set(re.findall(r'"(\w+)"', block.group(1))) == VIABILITY_3D


def test_a_single_plane_previews_live_dead_without_3d_readouts_or_noise_counts(env, tmp_path):
    import tifffile

    # live cells on one plane, a dead channel of noise only
    rng = np.random.default_rng(0)
    plane = np.zeros((2, 96, 96), np.uint16)
    plane[1] = rng.integers(0, 6, (96, 96))
    for y, x in ((20, 20), (20, 70), (70, 40)):
        plane[0, y - 5 : y + 5, x - 5 : x + 5] = 3000
    path = env["root"] / "flat.tif"
    tifffile.imwrite(path, plane[None], imagej=True, metadata={"axes": "ZCYX"})
    body = {"path": str(path), "live_channel": 0, "dead_channel": 1, "count_method": "all"}
    r = env["client"].post("/api/preview/viability", json=body)
    assert r.status_code == 200, r.text
    summary = r.json()["summary"]
    assert not set(summary) & VIABILITY_3D
    assert summary["dead_cov_frac"] == 0
    assert summary["n_dead_maxima"] == 0 and summary["n_live_maxima"] > 0
    assert summary["viability_count_spread"] == 0


def test_depth_preview_subtracts_the_mean_of_a_runs_blanks(env):
    """A stack opened from a run whose condition had several blanks previews with their
    slice-by-slice mean, as the run subtracted it, not with the first blank alone."""
    c, p = env["client"], env["paths"]

    def sub(**blank):
        r = c.post("/api/preview/depth", json={"path": p["b1"], "surface": "first_slice", **blank})
        assert r.status_code == 200, r.text
        return np.array(r.json()["profile"]["bg_subtracted"], dtype=float)

    one = sub(blank=p["blank"])
    np.testing.assert_allclose(sub(blanks=[p["blank"], p["blank"]]), one)
    # the list wins over ``blank``, and its mean is not its first blank's level
    assert not np.allclose(sub(blanks=[p["blank"], p["a1"]], blank=p["blank"]), one)


def test_depth_preview_takes_the_fit_settings(env):
    c, p = env["client"], env["paths"]
    body = {"path": p["b1"], "blank": p["blank"], "fit_r2_threshold": 0.0, "fit_offset": True}
    out = c.post("/api/preview/depth", json=body).json()
    assert out["r2_threshold"] == 0.0
    assert c.post("/api/preview/depth", json={**body, "fit_r2_threshold": 2}).status_code == 422


def test_quant3d_preview_pools_pixels_and_places_its_overlay_on_the_stack(env):
    c, b1 = env["client"], env["paths"]["b1"]
    out = c.post("/api/preview/quant3d", json={"path": b1, "channel": 0, "downsample_xy": 2}).json()
    assert out["scale"] == 2 and out["region"] is None
    assert out["summary"]["shape"] == f"(1, {SHAPE[0]}, {SHAPE[1] // 2}, {SHAPE[2] // 2})"
    over = png_array(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 10}))
    assert over.shape == (SHAPE[1] // 2, SHAPE[2] // 2, 4)


@pytest.mark.parametrize("kind", ["quant3d", "domains"])
def test_a_central_region_preview_is_that_region_placed_in_the_whole_stack(env, kind):
    c, p = env["client"], env["paths"]
    body = {"path": p["b1"], "channel": 0}
    region = [25, 75, 21, 71]  # domains pools 2 x 2 by default: y0, x0 move back to 24, 20
    out = c.post(f"/api/preview/{kind}", json={**body, "region": region}).json()
    f = out["scale"]
    y0, y1, x0, x1 = out["region"]
    assert (y0, y1, x0, x1) == ((24, 75, 20, 71) if f == 2 else tuple(region))
    over = png_array(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 10}))
    assert over.shape == (SHAPE[1] // f, SHAPE[2] // f, 4)  # the whole stack's plane
    outside = np.ones(over.shape[:2], bool)
    outside[y0 // f : y0 // f + (y1 - y0) // f, x0 // f : x0 // f + (x1 - x0) // f] = False
    assert not over[outside, 3].any() and over[~outside, 3].any()
    across = (("y", (y0 + y1) // 2 // f, SHAPE[2]), ("x", (x0 + x1) // 2 // f, SHAPE[1]))
    for axis, index, size in across:
        side = c.get(f"/api/preview/{out['id']}/overlay", params={"axis": axis, "index": index})
        assert png_array(side).shape == (SHAPE[0], size // f, 4)
    above = c.get(f"/api/preview/{out['id']}/overlay", params={"axis": "y", "index": 1})
    assert not png_array(above)[..., 3].any()  # a plane that misses the region is empty
    bad = c.get(f"/api/preview/{out['id']}/overlay", params={"index": SHAPE[0]})
    assert bad.status_code == 400


def test_a_region_result_places_its_planes_and_mesh_on_the_whole_grid():
    from fluorostats.gui.preview import Result

    found = np.zeros((4, 6, 6), bool)
    found[1:3, 2:4, 2:4] = True
    res = Result(found, (2.0, 0.5, 0.5), 1, origin=(10, 20), grid=(4, 40, 40))
    assert res.plane("z", 1)[12:14, 22:24].all() and res.plane("z", 1).sum() == 4
    assert res.plane("x", 22).shape == (4, 40) and res.plane("x", 22)[1:3, 12:14].all()
    assert res.plane("x", 0).sum() == 0


def test_live_and_dead_overlays_and_surfaces_take_two_colours(env):
    """Live (label 1) and dead (label 2) are told apart by colour, not by one ink for both:
    live in the pale green ink and dead in the magenta (as calcein and EthD/PI, and as the
    saved projections draw them); a pixel in both masks (label 3), which the analysis counts
    in both coverages, alternates the two inks; each class's surface encloses its pixels."""
    from fluorostats.colors import DEAD_RGB, FOUND_2_COLOR, FOUND_2_RGB, FOUND_RGB, LIVE_RGB
    from fluorostats.gui.preview import Result

    assert LIVE_RGB == FOUND_2_RGB and DEAD_RGB == FOUND_RGB
    c = env["client"]
    found = np.zeros((4, 12, 12), np.uint8)
    found[1:3, 2:5, 2:5] = 1
    found[1:3, 7:10, 7:10] = 2
    found[1:3, 0:2, 9:12] = 3
    key = c.app.state.previews.put(Result(found, (2.0, 0.5, 0.5), 1, live_dead=True))
    over = png_array(c.get(f"/api/preview/{key}/overlay", params={"index": 1}))
    assert tuple(over[3, 3, :3]) == LIVE_RGB and tuple(over[8, 8, :3]) == DEAD_RGB
    both = {tuple(over[y, x, :3]) for y in (0, 1) for x in (9, 10, 11)}
    assert both == {LIVE_RGB, DEAD_RGB}
    assert FOUND_RGB != FOUND_2_RGB
    tokens = (Path(__file__).parents[1] / "gui" / "src" / "styles" / "tokens.css").read_text(
        "utf-8"
    )
    second = re.search(r"--found-2:\s*(#[0-9a-fA-F]{6})", tokens)
    assert second is not None and second[1].lower() == FOUND_2_COLOR  # the screen's second ink

    def verts(label):
        mesh = c.get(f"/api/preview/{key}/mesh", params={"label": label}).content
        nv = struct.unpack("<II", mesh[:8])[0]
        return np.frombuffer(mesh[8 : 8 + nv * 12], "<f4").reshape(-1, 3)

    live, dead = verts(1), verts(2)
    assert len(live) and len(dead)
    # each its own surface, and both enclose the pixels in both masks (x 4.5-6 µm, y 0-1 µm)
    for v in (live, dead):
        assert ((v[:, 1] < 0.5) & (v[:, 0] > 4.5)).any()
    assert live[live[:, 1] > 1.5, 0].max() < 6 * 0.5 < dead[:, 0].min()
    # a domains result's labels are structures, not classes: one ink however many there are
    many = c.app.state.previews.put(Result(found, (2.0, 0.5, 0.5), 1))
    plain = png_array(c.get(f"/api/preview/{many}/overlay", params={"index": 1}))
    assert tuple(plain[8, 8, :3]) == FOUND_RGB


def test_viability_surface_sits_where_the_projected_signal_came_from():
    """The 2D overlay is the projection the counts are made on, but its 3D surface keeps
    only the depths each pixel's projected brightness came from: a cell, not a column
    through the whole stack (a column claims signal at every depth)."""
    from fluorostats.gui.preview import _viability_depths

    data = np.zeros((2, 20, 8, 8), np.float32)
    data[0, 4:7, 1:3, 1:3] = 100.0  # a live cell 3 slices deep
    data[1, 12:14, 5:7, 5:7] = 80.0  # a dead cell further down
    projected = np.zeros((8, 8), np.uint8)
    projected[1:3, 1:3], projected[5:7, 5:7] = 1, 2
    vol = _viability_depths(data, projected, live=0, dead=1)
    assert vol.shape == (20, 8, 8)
    assert set(np.flatnonzero((vol == 1).any(axis=(1, 2)))) == {4, 5, 6}
    assert set(np.flatnonzero((vol == 2).any(axis=(1, 2)))) == {12, 13}
    # a flat pixel (one value down the stack) keeps the whole column: nothing says where
    flat = np.ones((2, 5, 2, 2), np.float32)
    assert (_viability_depths(flat, np.ones((2, 2), np.uint8), live=0, dead=1) == 1).all()
    # a pixel in both masks keeps each channel's own depths, both where they meet
    data[1, 5:7, 1:3, 1:3] = 90.0
    projected[1:3, 1:3] = 3
    vol = _viability_depths(data, projected, live=0, dead=1)
    assert vol[4, 1, 1] == 1 and vol[5, 1, 1] == 3 and vol[6, 1, 1] == 3


def test_viability_preview_surface_is_not_a_column(env):
    c, b2 = env["client"], env["paths"]["b2"]
    out = c.post("/api/preview/viability", json={"path": b2, "live_channel": 0, "dead_channel": 1})
    res = c.app.state.previews.get(out.json()["id"])
    assert res.live_dead and res.volume is not None
    assert res.volume.shape == res.found.shape
    assert ((res.volume > 0) <= (res.found > 0)).all()  # never outside the projection
    mesh = c.get(f"/api/preview/{out.json()['id']}/mesh", params={"label": 1}).content
    assert len(mesh) >= 8


def test_a_thin_stacks_surface_is_rounded_not_an_extruded_column(env):
    """A stack of few slices draws each slice as a thick step: its surface is smoothed, so
    a structure through every slice is no flat-topped prism; a deep stack's is not."""
    from fluorostats.gui.preview import THIN_SLICES, Result

    c = env["client"]

    def zs(n_slices):
        found = np.zeros((n_slices, 16, 16), bool)
        found[:, 4:12, 4:12] = True  # through every slice, as a projection broadcast down a stack
        key = c.app.state.previews.put(Result(found, (4.0, 0.5, 0.5), 1))
        mesh = c.get(f"/api/preview/{key}/mesh").content
        nv = struct.unpack("<II", mesh[:8])[0]
        return np.frombuffer(mesh[8 : 8 + nv * 12], "<f4").reshape(-1, 3)[:, 2]

    thin, deep = zs(THIN_SLICES - 8), zs(THIN_SLICES)
    on_grid = lambda z: np.isclose(np.mod(z + 2.0, 2.0), 0, atol=1e-3)  # noqa: E731  (half-voxel steps)
    assert not on_grid(thin).all()  # smoothed off the slice staircase
    assert on_grid(deep).all()  # a deep stack's surface is as found


def test_a_region_preview_mesh_is_shifted_to_the_region(env):
    c, b1 = env["client"], env["paths"]["b1"]
    whole = c.post("/api/preview/quant3d", json={"path": b1, "channel": 0}).json()
    part = c.post(
        "/api/preview/quant3d", json={"path": b1, "channel": 0, "region": [40, 96, 40, 96]}
    )

    def low_corner(key):
        mesh = c.get(f"/api/preview/{key}/mesh").content
        nv = struct.unpack("<II", mesh[:8])[0]
        return np.frombuffer(mesh[8 : 8 + nv * 12], "<f4").reshape(-1, 3).min(axis=0)

    # x and y start at the region's corner (40 px of 2.5 µm), never before it
    assert (low_corner(part.json()["id"])[:2] >= 40 * 2.5 - 1e-3).all()
    assert (low_corner(whole["id"])[:2] < 40 * 2.5).any()


def test_a_region_outside_the_stack_is_refused(env):
    c, b1 = env["client"], env["paths"]["b1"]
    r = c.post("/api/preview/quant3d", json={"path": b1, "region": [0, SHAPE[1] + 1, 0, 10]})
    assert r.status_code == 422 and "not inside" in r.text


def test_the_estimate_says_whether_a_preview_fits_and_how_to_make_it_fit(env, monkeypatch):
    from fluorostats import parallel

    c, b1 = env["client"], env["paths"]["b1"]
    ok = c.post("/api/preview/estimate", json={"kind": "quant3d", "path": b1}).json()
    assert ok["fits"] and ok["peak_bytes"] > 0 and ok["region"] is None
    assert ok["downsample_xy"] == 1 and ok["seconds"] > 0
    assert c.post("/api/preview/estimate", json={"kind": "depth", "path": b1}).json() is None
    # a computer whose share for previews barely holds more than the loaded stack
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: 2 * (300 * 2**20 + 600_000))
    body = {"kind": "domains", "path": b1, "downsample_xy": 2}
    tight = c.post("/api/preview/estimate", json=body).json()
    assert not tight["fits"] and tight["limit_bytes"] < tight["peak_bytes"]
    y0, y1, x0, x1 = tight["region"]
    assert 0 < y0 < y1 < SHAPE[1] and 0 < x0 < x1 < SHAPE[2] and y0 % 2 == 0
    assert 0 < tight["region_seconds"] < tight["seconds"]
    # without a pooling, the analysis's own default: domains pools 2 x 2
    default = c.post("/api/preview/estimate", json={"kind": "domains", "path": b1}).json()
    assert default == tight
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: None)
    unknown = c.post("/api/preview/estimate", json=body).json()
    assert unknown["fits"] and unknown["limit_bytes"] is None and unknown["region"] is None


def test_quant3d_preview_counts_objects_as_the_run_does(env):
    """Count objects (and its split and border options, tiling and densities) change the
    preview: its object count is the run's (`cli_measure.measure_volume`)."""
    from fluorostats import cli_measure

    c, b1 = env["client"], env["paths"]["b1"]
    plain = c.post("/api/preview/quant3d", json={"path": b1, "channel": 0}).json()["summary"]
    assert "n_objects" not in plain
    body = {"path": b1, "channel": 0, "count_objects": True, "tile_grid": "3,3"}
    out = c.post("/api/preview/quant3d", json=body).json()["summary"]
    seg = ("threshold", "threshold_scale", "min_size", "sigma", "bg_radius", "opening")
    run = cli_measure.measure_volume(
        b1, ch_override=0, no_skeleton=True, prune=True, min_branch_length=0.0,
        overlay_dir=None, input_root=None, count_objects=True, tile_grid=(3, 3),
        **{k: getattr(Quant3DIn(path=b1), k) for k in seg},
    )  # fmt: skip
    assert out["n_objects"] == run["n_objects"] > 0
    assert out["object_density_per_mm3"] == pytest.approx(run["object_density_per_mm3"])
    assert out["coverage_tile_cv"] == pytest.approx(run["coverage_tile_cv"])
    assert "eq_diameters_um" not in out  # the per-object list is the run's alone
    border = {**body, "count_objects": False, "exclude_border_objects": True}
    bordered = c.post("/api/preview/quant3d", json=border).json()["summary"]
    assert bordered["n_objects"] <= out["n_objects"]
    assert c.post("/api/preview/quant3d", json={**body, "tile_grid": "0,3"}).status_code == 422

"""GUI stack viewer data and live previews."""

from __future__ import annotations

import io
import struct
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

from fluorostats import domains_batch  # noqa: E402
from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.preview import clean  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from fluorostats.gui.stacks import StackCache  # noqa: E402
from gui_data import SHAPE, make_tree  # noqa: E402


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("gui")
    root = tmp / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"paths": paths, "client": client, "root": root}


def _png(resp) -> np.ndarray:
    assert resp.status_code == 200 and resp.headers["content-type"] == "image/png"
    return np.asarray(Image.open(io.BytesIO(resp.content)))


def test_meta_planes_projections_volume_histogram_profile(env):
    c, b2 = env["client"], env["paths"]["b2"]
    meta = c.get("/api/stack/meta", params={"path": b2}).json()
    assert meta["shape"] == [2, *SHAPE] and meta["voxel_size_um"] == pytest.approx([4.8, 2.5, 2.5])
    assert [ch["name"] for ch in meta["channels"]][0] and meta["channels"][1]["index"] == 1
    assert _png(c.get("/api/stack/plane", params={"path": b2, "index": 5})).shape == SHAPE[1:]
    assert _png(c.get("/api/stack/plane", params={"path": b2, "axis": "y", "index": 3})).shape == (
        SHAPE[0],
        SHAPE[2],
    )
    assert (
        _png(c.get("/api/stack/mip", params={"path": b2, "axis": "x", "channel": 1})).shape
        == SHAPE[:2]
    )
    vol = c.get("/api/stack/volume", params={"path": b2, "max_dim": 48})
    shape = tuple(int(v) for v in vol.headers["x-shape"].split(","))
    assert shape == (24, 48, 48) and len(vol.content) == np.prod(shape)
    assert [float(v) for v in vol.headers["x-spacing-um"].split(",")] == pytest.approx(
        [4.8, 5.0, 5.0]
    )
    hist = c.get("/api/stack/histogram", params={"path": b2}).json()
    assert len(hist["counts"]) == 256 and sum(hist["counts"]) == np.prod(SHAPE)
    prof = c.get("/api/stack/profile", params={"path": b2}).json()
    assert len(prof["mean"]) == SHAPE[0] and prof["depth_um"][1] == pytest.approx(4.8)


def test_two_d_image_is_one_slice_and_errors_are_clear(env):
    c, root = env["client"], env["root"]
    meta = c.get("/api/stack/meta", params={"path": env["paths"]["image"]}).json()
    assert meta["shape"][1] == 1 and meta["voxel_size_um"][0] == 1.0
    assert any("calibration" in w for w in meta["warnings"])  # shown to the user, not just logged
    a1 = env["paths"]["a1"]
    assert c.get("/api/stack/plane", params={"path": a1, "index": 999}).status_code == 400
    assert c.get("/api/stack/plane", params={"path": a1, "channel": 5}).status_code == 400
    assert c.get("/api/stack/meta", params={"path": str(root / "nope.tif")}).status_code == 404
    (root / "garbage.tif").write_bytes(b"not a tiff")
    r = c.get("/api/stack/meta", params={"path": str(root / "garbage.tif")})
    assert r.status_code == 422 and "garbage.tif" in r.json()["detail"]


def test_stack_cache_is_lru_and_flat_channels_get_a_range(env, tmp_path):
    from gui_data import write_stack

    flat = write_stack(tmp_path / "flat.tif", np.full(SHAPE, 7.0))
    cache = StackCache(max_bytes=1)  # room for the newest stack only
    a = cache.get(Path(flat))
    assert cache.get(a.path) is a  # hit
    lo, hi = a.display[0]
    assert hi > lo and (a.channel8(0) == 0).all()
    cache.get(Path(env["paths"]["a1"]))
    assert len(cache._items) == 1 and cache.get(a.path) is not a  # evicted, reloaded


def test_stack_cache_is_bounded_by_bytes_with_the_8_bit_copies(env, tmp_path):
    from gui_data import write_stack

    flat, a1 = (
        Path(write_stack(tmp_path / "flat.tif", np.full(SHAPE, 7.0))),
        Path(env["paths"]["a1"]),
    )
    n = int(np.prod(SHAPE)) * 4  # one float32 channel
    cache = StackCache(max_bytes=2 * n + n // 8)
    first = cache.get(flat)
    second = cache.get(a1)
    assert len(cache._items) == 2 and first.nbytes == n
    second.channel8(0)  # + n / 4 bytes: over the budget, counted at the next request
    assert second.nbytes == n + n // 4
    assert cache.get(a1) is second and len(cache._items) == 1  # the older stack went
    assert cache.get(flat) is not first


def test_default_budget_is_a_quarter_of_memory_at_most_4_gb(monkeypatch):
    from fluorostats.gui import stacks

    assert 0 < stacks.default_budget() <= stacks.MAX_BUDGET
    assert StackCache().max_bytes == stacks.default_budget()
    pages = {"SC_PAGE_SIZE": 4096, "SC_PHYS_PAGES": 1_000_000}
    monkeypatch.setattr(stacks.os, "sysconf", lambda name: pages[name])
    assert stacks.default_budget() == 4096 * 1_000_000 // 4
    pages["SC_PHYS_PAGES"] = -1  # unknown
    assert stacks.default_budget() == stacks.FALLBACK_BUDGET

    def missing(name):
        raise ValueError(name)

    monkeypatch.setattr(stacks.os, "sysconf", missing)
    assert stacks.default_budget() == stacks.FALLBACK_BUDGET


def test_concurrent_requests_load_a_stack_once(env, monkeypatch):
    from fluorostats.gui import stacks

    real, calls = stacks.load_stack, []

    def slow(path):
        calls.append(path)
        time.sleep(0.3)
        if path.name == "garbage.tif":
            raise ValueError("unreadable")
        return real(path)

    monkeypatch.setattr(stacks, "load_stack", slow)
    cache = StackCache()
    with ThreadPoolExecutor(6) as pool:
        got = list(pool.map(cache.get, [Path(env["paths"]["b1"])] * 6))
    assert len(calls) == 1 and all(g is got[0] for g in got)
    with ThreadPoolExecutor(4) as pool:
        planes = list(pool.map(got[0].channel8, [0] * 4))
    assert all(p is planes[0] for p in planes)  # one 8-bit copy, not four racing
    bad = Path(env["root"] / "garbage.tif")
    bad.write_bytes(b"not a tiff")
    with ThreadPoolExecutor(3) as pool:
        futures = [pool.submit(cache.get, bad) for _ in range(3)]
    for f in futures:  # every waiter sees the failure, and a retry loads again
        with pytest.raises(ValueError, match="unreadable"):
            f.result()
    assert calls.count(bad) == 1 and cache._loading == {}
    with pytest.raises(ValueError):
        cache.get(bad)
    assert calls.count(bad) == 2


def test_quant3d_preview_matches_overlay_and_mesh(env):
    c, b1 = env["client"], env["paths"]["b1"]
    r = c.post("/api/preview/quant3d", json={"path": b1, "channel": 0, "measure_skeleton": True})
    assert r.status_code == 200, r.text
    out = r.json()
    assert 0 < out["summary"]["volume_fraction"] < 1 and out["scale"] == 1
    over = _png(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 10}))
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
    assert out["summary"]["volume_fraction"] == pytest.approx(direct["volume_fraction"])
    assert len(out["table"]) == 2 and out["summary"]["blank_level"] == pytest.approx(100.0)
    over = _png(c.get(f"/api/preview/{out['id']}/overlay", params={"index": 10}))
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
    assert any("reaches past" in w for w in out["warnings"])  # the 0-200 µm window
    plain = c.post("/api/preview/depth", json={"path": p["b1"]}).json()
    assert plain["surface"]["surface_offset_um"] is None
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


def test_clean_makes_json_safe():
    data = {
        "a": np.float32("nan"),
        "b": [np.int64(3), np.bool_(True)],
        "c": np.array([1.5, np.inf]),
        4: "x",
    }
    assert clean(data) == {"a": None, "b": [3, True], "c": [1.5, None], "4": "x"}

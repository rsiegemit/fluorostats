"""The GUI's stack data for the viewer (fluorostats.gui.stacks)."""

from __future__ import annotations

import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("fastapi")


from fluorostats import viability  # noqa: E402
from fluorostats.gui.stacks import StackCache  # noqa: E402
from gui_data import SHAPE, png_array, served  # noqa: E402


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    return served(tmp_path_factory.mktemp("gui"))


def test_meta_planes_projections_volume_histogram(env):
    c, b2 = env["client"], env["paths"]["b2"]
    meta = c.get("/api/stack/meta", params={"path": b2}).json()
    assert meta["shape"] == [2, *SHAPE] and meta["voxel_size_um"] == pytest.approx([4.8, 2.5, 2.5])
    assert [ch["name"] for ch in meta["channels"]][0] and meta["channels"][1]["index"] == 1
    names = [ch["name"] for ch in meta["channels"]]
    assert meta["live_dead_note"] == viability.channel_note(names)  # H2: the GUI's flag
    one = c.get("/api/stack/meta", params={"path": env["paths"]["b1"]}).json()
    assert len(one["channels"]) == 1 and one["live_dead_note"] == ""  # nothing to take by position
    assert png_array(c.get("/api/stack/plane", params={"path": b2, "index": 5})).shape == SHAPE[1:]
    assert png_array(
        c.get("/api/stack/plane", params={"path": b2, "axis": "y", "index": 3})
    ).shape == (
        SHAPE[0],
        SHAPE[2],
    )
    assert (
        png_array(c.get("/api/stack/mip", params={"path": b2, "axis": "x", "channel": 1})).shape
        == SHAPE[:2]
    )
    # a thumbnail: strided so its longer side is at most max_dim
    thumb = png_array(c.get("/api/stack/mip", params={"path": b2, "max_dim": 48}))
    assert max(thumb.shape) <= 48 and max(thumb.shape) > 24
    vol = c.get("/api/stack/volume", params={"path": b2, "max_dim": 48})
    shape = tuple(int(v) for v in vol.headers["x-shape"].split(","))
    assert shape == (24, 48, 48) and len(vol.content) == np.prod(shape)
    assert [float(v) for v in vol.headers["x-spacing-um"].split(",")] == pytest.approx(
        [4.8, 5.0, 5.0]
    )
    hist = c.get("/api/stack/histogram", params={"path": b2}).json()
    assert len(hist["counts"]) == 256 and sum(hist["counts"]) == np.prod(SHAPE)
    # counted slice by slice, the same counts as the whole channel at once
    whole = np.bincount(c.app.state.stacks.get(Path(b2)).channel8(0).ravel(), minlength=256)
    assert hist["counts"] == whole.tolist()


def test_a_thumbnail_is_the_slice_with_most_contrast_as_explore_shows_it(env):
    """A deep stack's maximum projection is near white wherever any slice is bright,
    so a stack's picture is its plane with the most contrast, at the display range
    Explore draws planes with: dark background, bright structures."""
    c, root = env["client"], env["root"]
    from gui_data import write_stack

    rng = np.random.default_rng(3)
    vol = 100.0 + 5.0 * rng.standard_normal((6, 40, 40))
    for z in range(6):  # a bright speck somewhere in every slice: the projection saturates
        vol[z, rng.integers(0, 40, 300), rng.integers(0, 40, 300)] = 1000.0
    vol[4, 10:30, 10:30] = 900.0  # one slice holds a structure
    vol[4, :, :20] = np.where(vol[4, :, :20] == 1000.0, 100.0, vol[4, :, :20])
    path = write_stack(root / "specks.tif", vol)
    thumb = png_array(c.get("/api/stack/thumb", params={"path": path, "max_dim": 20}))
    plane = png_array(c.get("/api/stack/plane", params={"path": path, "index": 4}))
    assert thumb.shape == (20, 20)
    np.testing.assert_array_equal(thumb, plane[::2, ::2])  # that slice, as Explore shows it
    mip = png_array(c.get("/api/stack/mip", params={"path": path, "max_dim": 20}))
    assert np.median(thumb) < np.median(mip) / 2  # darker than the projection
    full = png_array(c.get("/api/stack/thumb", params={"path": path}))
    assert full.shape == (40, 40)  # no larger than the stack itself
    assert c.get("/api/stack/thumb", params={"path": path, "max_dim": 2}).status_code == 422


def test_an_all_channel_thumbnail_puts_every_channel_side_by_side_and_names_them(env):
    """The picture Explore's rail, Home and Experiment paint in the channels' colours: each
    channel at the one z with the most contrast, block-averaged (not strided, which turns
    sparse cells to speckle), left to right, its channels named as the GUI names them."""
    import json
    from urllib.parse import unquote

    import tifffile

    c, root = env["client"], env["root"]
    vol = np.zeros((4, 3, 40, 60), np.float32)  # Z, C, Y, X
    vol[2, 0, 10:30, 10:30] = 1000.0  # channel 1: a structure on slice 2
    vol[2, 1, 21:23, 41:43] = 1000.0  # channel 2: a speck there too, across four blocks
    vol[0, 2] = 50.0  # channel 3: flat but for one slice
    vol[:, :, 0, 0] = 1.0  # every channel has a range to draw over
    path = str(root / "three.tif")
    tifffile.imwrite(path, vol, imagej=True, metadata={"axes": "ZCYX"})
    r = c.get("/api/stack/thumb", params={"path": path, "max_dim": 30, "all_channels": True})
    assert json.loads(unquote(r.headers["X-Channels"])) == ["Channel 1", "Channel 2", "Channel 3"]
    picture = png_array(r)
    assert picture.shape == (20, 90)  # three 20 x 30 tiles, side by side
    first, second = picture[:, :30], picture[:, 30:60]
    assert first[5:15, 5:15].min() > 200  # the structure, at full brightness
    assert 0 < second[10, 20] < 255  # a 2 x 2 speck averaged into its block, not dropped
    one = png_array(
        c.get("/api/stack/thumb", params={"path": env["paths"]["b1"], "all_channels": True})
    )
    assert one.ndim == 2
    # a strip thinner than one block: strided, never stretched or empty
    thin = np.zeros((2, 1, 2, 64), np.float32)
    thin[:, :, :, ::2] = 100.0
    tifffile.imwrite(str(root / "thin.tif"), thin, imagej=True, metadata={"axes": "ZCYX"})
    strip = c.get(
        "/api/stack/thumb",
        params={"path": str(root / "thin.tif"), "max_dim": 8, "all_channels": True},
    )
    assert png_array(strip).shape == (1, 8)
    # and it says how the stack was imaged, as the one-channel picture does
    assert json.loads(unquote(r.headers["X-Imaging"]))["shape"] == [3, 4, 40, 60]


def test_a_thumbnail_says_how_its_stack_was_imaged(env):
    """The picture's X-Imaging header: shape, voxel size, channels, and the one value of an
    all-zero or flat channel, so Experiment checks its stacks without reading them again."""
    import json
    from urllib.parse import unquote

    from gui_data import write_stack

    c, root, b2 = env["client"], env["root"], env["paths"]["b2"]
    said = json.loads(unquote(c.get("/api/stack/thumb", params={"path": b2}).headers["X-Imaging"]))
    assert said["shape"] == [2, *SHAPE] and said["voxel_um"] == pytest.approx([4.8, 2.5, 2.5])
    assert said["calibrated"] is True and len(said["channels"]) == 2 and said["constant"] is None
    flat = write_stack(root / "zeros.tif", np.zeros((4, 16, 16)))
    zero = c.get("/api/stack/thumb", params={"path": flat})
    assert json.loads(unquote(zero.headers["X-Imaging"]))["constant"] == 0.0
    assert json.loads(unquote(zero.headers["X-Imaging"]))["snr"] == [None]  # no noise: unknown


def test_a_thumbnail_says_each_channels_signal_to_noise(env):
    """X-Imaging's ``snr``, per channel: a channel with structure stands far above its
    noise; one of noise alone does not (Experiment flags a channel that holds nothing)."""
    import json
    from urllib.parse import unquote

    from gui_data import write_stack

    rng = np.random.default_rng(7)
    noise = rng.normal(100, 10, (6, 40, 40))
    blobs = noise.copy()
    blobs[:, 10:20, 10:20] += 500
    blobs[:, 25:35, 5:15] += 500
    said = {}
    for name, vol in (("blobs", blobs), ("noise", noise)):
        path = write_stack(env["root"] / f"snr_{name}.tif", vol)
        r = env["client"].get("/api/stack/thumb", params={"path": path})
        said[name] = json.loads(unquote(r.headers["X-Imaging"]))["snr"]
    assert len(said["blobs"]) == 1 and said["blobs"][0] > 20
    assert said["noise"][0] < 4
    from fluorostats.gui.stacks import snr

    dark = (rng.random((6, 40, 40)) < 0.2).astype(float)  # quantised: most steps are 0
    dark[:, 10:20, 10:20] = 300
    assert snr(dark) > 20


def test_two_d_image_is_one_slice_and_errors_are_clear(env):
    c, root = env["client"], env["root"]
    meta = c.get("/api/stack/meta", params={"path": env["paths"]["image"]}).json()
    assert meta["shape"][1] == 1 and meta["voxel_size_um"][0] == 1.0
    assert any("calibration" in w for w in meta["warnings"])  # shown to the user, not just logged
    # a picture only a 2D analysis reads: Live/Dead is greyed for it (r15 Live/Dead R15-4)
    assert meta["picture"] is True
    assert c.get("/api/stack/meta", params={"path": env["paths"]["a1"]}).json()["picture"] is False
    a1 = env["paths"]["a1"]
    assert c.get("/api/stack/plane", params={"path": a1, "index": 999}).status_code == 400
    no_channel = c.get("/api/stack/plane", params={"path": a1, "channel": 5})
    assert no_channel.status_code == 400
    # counted from 1, as the interface counts channels
    assert no_channel.json()["detail"].startswith("there is no channel 6: this stack has ")
    assert c.get("/api/stack/meta", params={"path": str(root / "nope.tif")}).status_code == 404
    (root / "garbage.tif").write_bytes(b"not a tiff")
    r = c.get("/api/stack/meta", params={"path": str(root / "garbage.tif")})
    assert r.status_code == 422 and "garbage.tif" in r.json()["detail"]
    # a list's picture of it is quietly absent: no error in the browser's console (M7)
    thumb = c.get("/api/stack/thumb", params={"path": str(root / "garbage.tif")})
    assert thumb.status_code == 204 and not thumb.content
    # its reason rides along, so Experiment can name it before a run would die on it
    from urllib.parse import unquote

    assert unquote(thumb.headers["X-Unreadable"]) == "not a TIFF file (it has no TIFF header)"
    (root / "empty µ.tif").write_bytes(b"")
    empty = c.get("/api/stack/thumb", params={"path": str(root / "empty µ.tif")})
    assert unquote(empty.headers["X-Unreadable"]) == "the file is empty (0 bytes)"
    # a 0-byte picture too, never a reader's error with the file's path (r15 paper RG1)
    for name in ("empty.png", "empty.jpg"):
        (root / name).write_bytes(b"")
        picture = c.get("/api/stack/thumb", params={"path": str(root / name)})
        assert unquote(picture.headers["X-Unreadable"]) == "the file is empty (0 bytes)"
    # a file gone has no picture either, said without a 404 in the console (r15 Live/Dead L-q)
    gone = c.get("/api/stack/thumb", params={"path": str(root / "nope.tif")})
    assert (
        gone.status_code == 204 and unquote(gone.headers["X-Unreadable"]) == "it is no longer there"
    )
    # a path outside the folders it may read is still refused outright
    assert c.get("/api/stack/thumb", params={"path": "/etc/hosts"}).status_code == 403
    # a damaged PNG (Pillow raises SyntaxError) is refused in words, never a 500 (r14 walk-4 G3)
    (root / "damaged.png").write_bytes(b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 4)
    broken = c.get("/api/stack/thumb", params={"path": str(root / "damaged.png")})
    assert broken.status_code == 204
    reason = unquote(broken.headers["X-Unreadable"])
    assert reason == "the file is damaged; its picture cannot be decoded"


def test_a_refused_or_undecodable_stack_is_said_in_words(env, monkeypatch):
    # Regression (H2, H3): a file macOS refused showed "[Errno 1] Operation not permitted"
    # and blamed its format; a decoder missing from the app showed the ImportError
    from urllib.parse import unquote

    from fluorostats.gui.stacks import MISSING_PART
    from fluorostats.io_vendors import MissingReader

    c, a1 = env["client"], env["paths"]["a1"]
    stacks = c.app.state.stacks

    def raising(error):
        def get(*_a, **_k):
            raise error

        return get

    monkeypatch.setattr(stacks, "get", raising(PermissionError(1, "Operation not permitted")))
    r = c.get("/api/stack/meta", params={"path": a1})
    assert r.status_code == 403 and r.json()["detail"]["reason"] == "permission"
    assert "Errno" not in r.text
    thumb = c.get("/api/stack/thumb", params={"path": a1})
    assert thumb.status_code == 204
    assert "did not let FluoroStats read it" in unquote(thumb.headers["X-Unreadable"])

    monkeypatch.setattr(stacks, "get", raising(ImportError("could not import name 'lzw_decode'")))
    r = c.get("/api/stack/meta", params={"path": a1})
    assert r.status_code == 422 and r.json()["detail"]["reason"] == "missing-part"
    assert MISSING_PART in r.json()["detail"]["message"] and "lzw" not in r.text
    thumb = c.get("/api/stack/thumb", params={"path": a1})
    assert unquote(thumb.headers["X-Unreadable"]) == MISSING_PART

    # a reader package the user can install keeps its own words (how to install it)
    monkeypatch.setattr(stacks, "get", raising(MissingReader("needs the 'oiffile' package")))
    r = c.get("/api/stack/meta", params={"path": a1})
    assert r.status_code == 422 and "oiffile" in r.json()["detail"]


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


@pytest.mark.parametrize("dtype", [np.uint16, np.float32, np.float64])
def test_the_8_bit_copy_is_made_slice_by_slice_with_the_whole_stack_formula(dtype):
    from fluorostats.gui.stacks import Stack

    rng = np.random.default_rng(3)
    data = (rng.random((2, 5, 9, 11)) * 4000).astype(dtype)
    st = Stack(Path("x"), data, {}, [(100.0, 3500.0), (0.0, 1.0)])
    lo, hi = st.display[0]
    whole = np.clip((data[0].astype(np.float32) - lo) * (255.0 / (hi - lo)), 0, 255).astype(
        np.uint8
    )
    # a slice asked for before the channel is mapped is the same slice, and maps nothing else
    np.testing.assert_array_equal(st.slice8(0, 2), whole[2])
    assert not st._bytes
    np.testing.assert_array_equal(st.channel8(0), whole)
    assert st.slice8(0, 2) is not None and np.shares_memory(st.slice8(0, 2), st.channel8(0))
    assert st.channel8(1).max() == 255 and st.channel8(0) is st.channel8(0)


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

    def slow(path, time_points="first", planes=None):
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
    for f in futures:  # every waiter sees the failure
        with pytest.raises(ValueError, match="unreadable"):
            f.result()
    assert calls.count(bad) == 1 and cache._loading == {}
    # a file that cannot be read is refused again without reading it again, until it changes
    with pytest.raises(ValueError, match="unreadable"):
        cache.get(bad)
    assert calls.count(bad) == 1
    later = bad.stat().st_mtime_ns + 1_000_000_000
    os.utime(bad, ns=(later, later))
    with pytest.raises(ValueError):
        cache.get(bad)
    assert calls.count(bad) == 2


def test_a_stack_that_failed_for_a_passing_reason_is_read_again(env, monkeypatch):
    """A failure of the system, not the file (a drive gone, a reader missing), is not kept."""
    from fluorostats.gui import stacks

    calls = []

    def offline(path, time_points="first", planes=None):
        calls.append(path)
        raise OSError("the drive is not mounted")

    monkeypatch.setattr(stacks, "load_stack", offline)
    cache = StackCache()
    for _ in range(2):
        with pytest.raises(OSError):
            cache.get(Path(env["paths"]["b1"]))
    assert len(calls) == 2


def test_only_warnings_for_the_user_are_shown_and_a_library_deprecation_is_logged(caplog):
    import logging
    import warnings

    from fluorostats.gui.stacks import user_notes

    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        warnings.warn("no voxel size: 1 um assumed", UserWarning)
        warnings.warn("Setting the shape on a NumPy array has been deprecated", DeprecationWarning)
        warnings.warn("a later default", FutureWarning)
        warnings.warn("soon gone", PendingDeprecationWarning)
        warnings.warn("no voxel size: 1 um assumed", UserWarning)
        warnings.warn("skeleton_metrics failed", RuntimeWarning)
    with caplog.at_level(logging.WARNING, logger="fluorostats.gui.stacks"):
        assert user_notes(caught) == ["no voxel size: 1 um assumed", "skeleton_metrics failed"]
    logged = caplog.text
    assert "Setting the shape" in logged and "a later default" in logged and "soon gone" in logged


def test_stacks_read_at_once_in_threads_each_keep_only_their_own_notes(tmp_path):
    import warnings

    import tifffile

    from fluorostats.gui.stacks import load_stack

    # two uncalibrated files, each with notes of its own (no pixel size, one value only)
    first, second = tmp_path / "Lab A" / "first.tif", tmp_path / "Lab B" / "second.tif"
    for path, value in ((first, 7), (second, 9)):
        path.parent.mkdir()
        tifffile.imwrite(path, np.full((3, 16, 16), value, np.uint16), photometric="minisblack")
    alone = {p: load_stack(p).warnings for p in (first, second)}
    assert alone[first] and alone[second] and alone[first] != alone[second]

    def noisy():
        # another thread warning through the process-wide machinery meanwhile
        with warnings.catch_warnings(record=True):
            warnings.simplefilter("always")
            warnings.warn("someone else's warning", RuntimeWarning)

    paths = [first, second] * 40
    with ThreadPoolExecutor(8) as pool:
        noise = [pool.submit(noisy) for _ in range(40)]
        got = list(pool.map(load_stack, paths))
        for f in noise:
            f.result()
    for path, st in zip(paths, got):
        assert st.warnings == alone[path], path
        assert all(path.name in w for w in st.warnings if "no z/y/x" in w or "holds" in w)


@pytest.mark.parametrize(
    ("names", "c", "label"),
    [
        (["Ch1", "Ch2"], 1, "Channel 2"),
        (["CH0"], 0, "Channel 1"),
        (["C 3"], 0, "Channel 1"),
        (["", "FITC"], 0, "Channel 1"),
        (["", "FITC"], 1, "FITC"),
        (["DAPI"], 2, "Channel 3"),
        (["Chromeo 488"], 0, "Chromeo 488"),
    ],
)
def test_a_channel_is_named_by_its_dye_else_by_its_number_from_one(names, c, label):
    from fluorostats.gui.stacks import channel_label

    assert channel_label(names, c) == label


def test_a_channel_named_only_by_a_number_is_named_as_the_interface_names_it():
    # cycle lib #6 (SIN-2): one placeholder rule (dyes.json), held to the cases the
    # interface's lib/dyes.test.ts reads too
    import json

    from fluorostats.gui.stacks import channel_label

    cases = json.loads((Path(__file__).parent / "dyes_cases.json").read_text(encoding="utf-8"))
    assert len(cases["placeholders"]) > 10
    for case in cases["placeholders"]:
        expected = "Channel 2" if case["placeholder"] else case["name"]
        assert channel_label(["DAPI", case["name"]], 1) == expected, case["name"]


def test_headers_say_which_stacks_can_be_read_and_how_without_reading_them(env, monkeypatch):
    """Experiment's Run waits for every stack's header (`POST /api/stack/headers`), not its
    picture: the same imaging the picture says, the all-zero value left unknown."""
    import json
    from urllib.parse import unquote

    import tifffile

    c, root, b2 = env["client"], env["root"], env["paths"]["b2"]
    pictured = json.loads(
        unquote(c.get("/api/stack/thumb", params={"path": b2}).headers["X-Imaging"])
    )
    (root / "junk.tif").write_bytes(b"not a tiff")
    np.save(root / "array.npy", np.zeros((2, 4, 4)))
    asked = [
        b2,
        str(root / "junk.tif"),
        str(root / "gone.tif"),
        str(root / "array.npy"),
        "/elsewhere/x.tif",
    ]

    def no_pixels(*_a, **_k):
        raise AssertionError("a pixel was read")

    monkeypatch.setattr(tifffile.TiffPageSeries, "asarray", no_pixels)
    said = c.post("/api/stack/headers", json={"paths": asked}).json()
    assert [h["state"] for h in said] == ["read", "unreadable", "unreadable", "unknown", "unknown"]
    assert said[0]["imaging"] == {**pictured, "constant": None, "snr": None}  # no pixel read
    # the channel check Run waits for, from the header: as the stack's metadata says it
    meta = c.get("/api/stack/meta", params={"path": b2}).json()
    assert said[0]["channel_labels"] == [ch["name"] for ch in meta["channels"]]
    assert said[0]["live_dead_note"] == meta["live_dead_note"] != ""
    one = c.post("/api/stack/headers", json={"paths": [env["paths"]["b1"]]}).json()[0]
    assert len(one["channel_labels"]) == 1 and one["live_dead_note"] == ""
    assert said[1]["reason"] == "not a TIFF file (it has no TIFF header)"
    assert said[2]["reason"] == "it is no longer there"

    from fluorostats.gui import stacks

    def refused(_path):
        raise PermissionError(1, "Operation not permitted")

    monkeypatch.setattr(stacks.fio, "read_volume_layout", refused)
    denied = c.post("/api/stack/headers", json={"paths": [b2]}).json()[0]
    assert denied["state"] == "unreadable" and "did not let FluoroStats read it" in denied["reason"]


def test_a_stack_in_an_unread_length_unit_says_which_in_its_header_and_its_picture(env):
    """Experiment's question about files without a pixel size names the unit those files carry
    that no table reads: from the uncalibrated note's `unit` field, never from its text."""
    import json
    from urllib.parse import unquote

    import tifffile

    c, root = env["client"], env["root"]
    odd = root / "furlong.ome.tif"
    tifffile.imwrite(
        odd,
        np.arange(3 * 8 * 8, dtype=np.uint16).reshape(3, 8, 8),
        ome=True,
        metadata={"axes": "ZYX", "PhysicalSizeX": 0.5, "PhysicalSizeY": 0.5, "PhysicalSizeZ": 3.0}
        | {"PhysicalSizeXUnit": "furlong", "PhysicalSizeYUnit": "furlong"},
    )
    header = c.post("/api/stack/headers", json={"paths": [str(odd), env["paths"]["b2"]]}).json()
    assert [h["imaging"]["unit"] for h in header] == ["furlong", None]
    assert header[0]["imaging"]["calibrated"] is False
    picture = c.get("/api/stack/thumb", params={"path": str(odd)})
    assert json.loads(unquote(picture.headers["X-Imaging"]))["unit"] == "furlong"


def test_a_header_counts_the_images_a_container_file_holds(env):
    """A container of several images (an OME-TIFF's series) is measured as one sample per image
    by a folder analysis, so Experiment counts them before the run (r16 app F3)."""
    import tifffile

    c, root = env["client"], env["root"]
    many = root / "three.ome.tif"
    with tifffile.TiffWriter(many, ome=True) as tif:
        for value in (1, 2, 3):
            tif.write(np.full((3, 8, 8), value, np.uint16), metadata={"axes": "ZYX"})
    said = c.post("/api/stack/headers", json={"paths": [str(many), env["paths"]["b2"]]}).json()
    assert [h["series"] for h in said] == [3, 1]


def test_a_header_counts_the_stacks_of_a_folder_of_planes(env):
    """A folder holding the planes of several stacks is read as one input whose images are its
    stacks (its header is not read: `unknown`), counted all the same."""
    import tifffile

    root = env["root"]
    folder = root / "planes"
    folder.mkdir()
    for stack in ("Series001", "Series002"):
        for z in range(2):
            tifffile.imwrite(folder / f"{stack}_z{z:02d}_ch00.tif", np.zeros((8, 8), np.uint16))
    said = env["client"].post("/api/stack/headers", json={"paths": [str(folder)]}).json()
    assert [(h["state"], h["series"]) for h in said] == [("unknown", 2)]


def test_headers_of_an_experiment_of_160_stacks_take_seconds(tmp_path):
    """The check Run waits for reads no pixel: 160 stacks of 40 slices in a few seconds."""
    from gui_data import served

    import tifffile

    env = served(tmp_path)
    paths = []
    for i in range(160):
        p = env["root"] / f"cond{i % 4}" / f"s{i}.tif"
        p.parent.mkdir(exist_ok=True)
        tifffile.imwrite(
            p, np.zeros((40, 2, 64, 64), np.uint16), imagej=True, metadata={"axes": "ZCYX"}
        )
        paths.append(str(p))
    start = time.perf_counter()
    said = env["client"].post("/api/stack/headers", json={"paths": paths}).json()
    assert time.perf_counter() - start < 5.0
    assert {h["state"] for h in said} == {"read"} and said[0]["imaging"]["shape"] == [2, 40, 64, 64]

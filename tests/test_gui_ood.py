"""The GUI on data unlike the usual: NaN voxels shown, time-lapses and pixel sizes read
as the run reads them, lossy copies of a picture left out."""

from __future__ import annotations

import json
from urllib.parse import unquote

import numpy as np
import pytest
import tifffile
from PIL import Image

pytest.importorskip("fastapi")

from gui_data import served  # noqa: E402


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    env = served(tmp_path_factory.mktemp("ood"))
    root = env["root"]
    f = np.indices((6, 24, 24)).sum(0).astype(np.float32)
    f[:, :4] = np.nan
    tifffile.imwrite(root / "nan.tif", f, imagej=True, metadata={"axes": "ZYX"})
    tifffile.imwrite(root / "allnan.tif", np.full((3, 8, 8), np.nan))
    lapse = np.stack([np.indices((4, 24, 24)).sum(0).astype(np.uint16) * (t + 1) for t in range(3)])
    tifffile.imwrite(root / "lapse.tif", lapse, imagej=True, metadata={"axes": "TZYX"})
    bare = (np.indices((6, 24, 24)).sum(0) % 9 * 200).astype(np.uint16)
    tifffile.imwrite(root / "bare.tif", bare, imagej=True, metadata={"axes": "ZYX"})
    (root / "pics").mkdir()
    img = Image.fromarray((np.indices((16, 16)).sum(0) * 8).astype(np.uint8))
    img.save(root / "pics" / "p.png")
    img.save(root / "pics" / "p.jpg")
    img.save(root / "pics" / "q.jpg")
    return env


def _imaging(resp) -> dict:
    return json.loads(unquote(resp.headers["X-Imaging"]))


def test_nan_voxels_are_drawn_dark_and_the_range_leaves_them_out(env):
    c, root = env["client"], env["root"]
    meta = c.get("/api/stack/meta", params={"path": str(root / "nan.tif")}).json()
    lo, hi = meta["channels"][0]["display_min"], meta["channels"][0]["display_max"]
    assert np.isfinite(lo) and np.isfinite(hi) and hi > lo
    assert any("not a number" in w for w in meta["warnings"])
    thumb = c.get("/api/stack/thumb", params={"path": str(root / "nan.tif")})
    assert thumb.status_code == 200 and _imaging(thumb)["constant"] is None
    plane = c.get("/api/stack/plane", params={"path": str(root / "nan.tif"), "index": 2})
    assert plane.status_code == 200
    empty = c.get("/api/stack/meta", params={"path": str(root / "allnan.tif")}).json()
    assert (empty["channels"][0]["display_min"], empty["channels"][0]["display_max"]) == (0, 1)


def test_a_time_lapse_says_its_time_points_and_previews_as_asked(env):
    c, root = env["client"], env["root"]
    path = str(root / "lapse.tif")
    assert c.get("/api/stack/meta", params={"path": path}).json()["time_points"] == 3
    assert _imaging(c.get("/api/stack/thumb", params={"path": path}))["time_points"] == 3
    first = c.post("/api/preview/quant3d", json={"path": path, "channel": 0}).json()
    most = c.post("/api/preview/quant3d", json={"path": path, "channel": 0, "time_points": "max"})
    assert most.status_code == 200, most.text
    assert any("maximum over time" in w for w in most.json()["warnings"])
    assert any("only the first" in w for w in first["warnings"])


def test_a_pixel_size_given_in_explore_is_the_runs(env):
    c, root = env["client"], env["root"]
    path = str(root / "bare.tif")
    body = {"path": path, "channel": 0, "count_objects": True}
    plain = c.post("/api/preview/quant3d", json={**body, "pixel_size_um": ""}).json()
    given = c.post("/api/preview/quant3d", json={**body, "pixel_size_um": "0.5", "z_step_um": 2})
    assert given.status_code == 200, given.text
    out = given.json()
    assert any("using the size given (z 2 µm, y 0.5 µm, x 0.5 µm)" in w for w in out["warnings"])
    # voxels of 2 x 0.5 x 0.5 µm³ are half the 1 µm³ default: twice the objects per mm³
    assert out["summary"]["object_density_per_mm3"] == pytest.approx(
        plain["summary"]["object_density_per_mm3"] * 2
    )
    assert c.post("/api/preview/quant3d", json={**body, "pixel_size_um": -1}).status_code == 422


def test_a_picture_in_a_lossier_format_is_left_out_and_jpegs_flagged(env):
    c, root = env["client"], env["root"]
    entries = c.get("/api/files", params={"path": str(root / "pics")}).json()["entries"]
    by = {e["name"]: e for e in entries}
    assert by["p.jpg"]["derived"] and not by["p.png"]["derived"] and not by["q.jpg"]["derived"]
    assert by["q.jpg"]["lossy"] and not by["p.png"]["lossy"]


def test_a_calibrated_picture_needs_no_z_step_to_count_as_calibrated(env):
    c, root = env["client"], env["root"]
    plane = (np.indices((24, 24)).sum(0) * 9).astype(np.uint16)
    tifffile.imwrite(
        root / "flat_um.tif",
        plane,
        imagej=True,
        resolution=(2.0, 2.0),
        metadata={"unit": "um", "axes": "YX"},
    )
    calibrated = _imaging(c.get("/api/stack/thumb", params={"path": str(root / "flat_um.tif")}))
    assert calibrated["voxel_um"][1:] == [0.5, 0.5] and calibrated["calibrated"] is True
    # a z-stack without sizes, and a picture without any, still are not
    assert (
        _imaging(c.get("/api/stack/thumb", params={"path": str(root / "bare.tif")}))["calibrated"]
        is False
    )
    assert (
        _imaging(c.get("/api/stack/thumb", params={"path": str(root / "pics" / "p.png")}))[
            "calibrated"
        ]
        is False
    )
    # which axes lack a size is said per axis: the picture's y and x, the stack's z too
    assert calibrated["missing_axes"] == []
    assert _imaging(c.get("/api/stack/thumb", params={"path": str(root / "bare.tif")}))[
        "missing_axes"
    ] == ["z", "y", "x"]
    assert _imaging(c.get("/api/stack/thumb", params={"path": str(root / "pics" / "p.png")}))[
        "missing_axes"
    ] == ["y", "x"]


def test_a_green_only_colour_picture_has_a_thumbnail_of_its_green(env):
    import io

    import imageio.v3 as iio

    c, root = env["client"], env["root"]
    rgb = np.full((32, 32, 3), 10, np.uint8)  # near-empty red and blue
    rgb[..., 1] = np.indices((32, 32)).sum(0) * 4  # the signal
    iio.imwrite(root / "green_only.png", rgb)

    def shown(**query):
        r = c.get("/api/stack/thumb", params={"path": str(root / "green_only.png"), **query})
        return iio.imread(io.BytesIO(r.content))

    assert shown(brightest=True).std() > 0
    assert (shown(brightest=True) == shown(channel=1)).all()


def test_a_stack_meta_says_which_axes_lack_a_size(env):
    """The interface reads its depth units (slices when only the z-step is missing) from the meta's `missing_axes`."""
    c, root = env["client"], env["root"]
    tifffile.imwrite(
        root / "inplane_only.tif",
        np.zeros((4, 24, 24), np.uint16),
        imagej=True,
        resolution=(2.0, 2.0),
        metadata={"unit": "um", "axes": "ZYX"},
    )
    meta = c.get("/api/stack/meta", params={"path": str(root / "inplane_only.tif")}).json()
    assert meta["missing_axes"] == ["z"]
    assert c.get("/api/stack/meta", params={"path": str(root / "bare.tif")}).json()[
        "missing_axes"
    ] == ["z", "y", "x"]

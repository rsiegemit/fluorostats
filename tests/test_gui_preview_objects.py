"""The objects a preview counted, as the viewer shows them (fluorostats.gui.preview_objects)
and the inks they take (fluorostats.label_colours)."""

from __future__ import annotations

import io
import re
import struct
from pathlib import Path

import numpy as np
import pytest
import tifffile

pytest.importorskip("fastapi")

from fluorostats import cli_labels
from fluorostats.colors import OBJECT_COLORS, OBJECT_RGB  # noqa: E402
from fluorostats.gui.preview import Result  # noqa: E402
from fluorostats.label_colours import distinct_colours, touching_pairs  # noqa: E402
from gui_data import SHAPE, png_array, served  # noqa: E402


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    return served(tmp_path_factory.mktemp("gui"))


def _two_touching() -> np.ndarray:
    """Three objects on a (4, 12, 12) grid: 1 and 2 share a face, 3 stands apart."""
    labels = np.zeros((4, 12, 12), np.int32)
    labels[1:3, 2:5, 2:5] = 1
    labels[1:3, 2:5, 5:8] = 2
    labels[1:3, 8:11, 8:11] = 3
    return labels


def test_touching_objects_never_share_an_ink():
    labels = _two_touching()
    assert touching_pairs(labels).tolist() == [[1, 2]]
    ink = distinct_colours(labels, 5)
    assert ink[0] == 0 and ink[1] != ink[2] and all(1 <= ink[k] <= 5 for k in (1, 2, 3))
    # a face across slices touches too; a 2D image is one plane
    stacked = np.zeros((2, 3, 3), np.int32)
    stacked[0, 1, 1], stacked[1, 1, 1] = 4, 6
    assert touching_pairs(stacked).tolist() == [[4, 6]]
    assert touching_pairs(labels[1]).tolist() == [[1, 2]]
    assert touching_pairs(np.zeros((3, 3), int)).shape == (0, 2)
    # gaps in the numbering take no ink
    assert distinct_colours(stacked, 5)[5] == 0


def test_more_neighbours_than_inks_take_the_least_held_ink():
    """A centre touching more objects than there are inks takes the one fewest of them hold."""
    labels = np.zeros((1, 5, 5), np.int32)
    labels[0, 2, 2] = 1
    for k, (y, x) in enumerate([(1, 2), (3, 2), (2, 1)], start=2):
        labels[0, y, x] = k
    ink = distinct_colours(labels, 2)
    assert set(ink[1:]) <= {1, 2}
    assert np.count_nonzero(ink[2:] == ink[1]) <= 1


def test_the_object_inks_are_the_screens():
    tokens = (Path(__file__).parents[1] / "gui" / "src" / "styles" / "tokens.css").read_text(
        "utf-8"
    )
    screen = [m.lower() for m in re.findall(r"--object-\d+:\s*(#[0-9a-fA-F]{6})", tokens)]
    assert tuple(screen) == OBJECT_COLORS
    assert OBJECT_RGB[0] == (0x77, 0xAA, 0xDD)


def test_objects_overlay_object_and_mesh(env):
    c = env["client"]
    labels = _two_touching()
    res = Result(labels > 0, (2.0, 0.5, 0.5), 1, objects=labels)
    key = c.app.state.previews.put(res)
    over = png_array(c.get(f"/api/preview/{key}/objects-overlay", params={"index": 1}))
    inks = distinct_colours(labels, len(OBJECT_RGB))
    assert tuple(over[3, 3, :3]) == OBJECT_RGB[inks[1] - 1]
    assert tuple(over[3, 6, :3]) == OBJECT_RGB[inks[2] - 1]
    # each side of where 1 meets 2 is outlined; insides are tinted; the background is clear
    assert over[3, 4, 3] == 255 and over[3, 5, 3] == 255 and 0 < over[3, 3, 3] < 255
    assert over[0, 0, 3] == 0
    side = png_array(c.get(f"/api/preview/{key}/objects-overlay", params={"axis": "x", "index": 3}))
    assert side.shape[:2] == (4, 12)

    one = c.get(f"/api/preview/{key}/object", params={"z": 1, "y": 3, "x": 3}).json()
    assert one["id"] == 1 and one["volume_um3"] == pytest.approx(18 * 2.0 * 0.25)
    assert one["centroid_um"] == pytest.approx([1.5 * 2.0, 3 * 0.5, 3 * 0.5])
    assert one["eq_diameter_um"] == pytest.approx(2 * np.cbrt(3 * 9.0 / (4 * np.pi)))
    assert c.get(f"/api/preview/{key}/object", params={"z": 0, "y": 0, "x": 0}).json() is None
    assert c.get(f"/api/preview/{key}/object", params={"z": 9, "y": 0, "x": 0}).json() is None

    mesh = c.get(f"/api/preview/{key}/mesh", params={"objects": True}).content
    nv, nf = struct.unpack("<II", mesh[:8])
    assert nv > 0 and len(mesh) == 8 + nv * 12 + nf * 12 + nv
    vertex_inks = np.frombuffer(mesh[8 + nv * 12 + nf * 12 :], np.uint8)
    assert set(vertex_inks) == set(inks[1:].tolist())

    tif = c.get(f"/api/preview/{key}/labels.tif")
    assert tif.status_code == 200 and tif.headers["content-type"] == "image/tiff"
    assert np.array_equal(tifffile.imread(io.BytesIO(tif.content)), labels)


def test_a_preview_that_counted_nothing_has_no_objects_to_show(env):
    c = env["client"]
    key = c.app.state.previews.put(Result(np.zeros((2, 4, 4), bool), (1.0, 1.0, 1.0), 1))
    for route in ("objects-overlay", "labels.tif"):
        r = c.get(f"/api/preview/{key}/{route}")
        assert r.status_code == 409 and "Count objects" in r.text
    assert c.get(f"/api/preview/{key}/mesh", params={"objects": True}).status_code == 409


def test_a_region_preview_places_objects_on_the_stack_and_saves_none(env):
    c = env["client"]
    labels = np.zeros((2, 4, 4), np.int32)
    labels[0, 1, 1] = 1
    key = c.app.state.previews.put(
        Result(labels > 0, (1.0, 1.0, 1.0), 2, (3, 5), (2, 20, 20), objects=labels)
    )
    hit = c.get(f"/api/preview/{key}/object", params={"z": 0, "y": 8, "x": 12}).json()
    assert hit["id"] == 1 and hit["centroid_um"] == pytest.approx([0.0, 4.0, 6.0])
    assert c.get(f"/api/preview/{key}/labels.tif").status_code == 409


def test_quant3d_preview_keeps_the_objects_it_counted(env):
    """The viewer's objects are the preview's own, cut as the run cuts them."""
    c, b1 = env["client"], env["paths"]["b1"]
    plain = c.post("/api/preview/quant3d", json={"path": b1, "channel": 0}).json()
    assert plain["objects"] is None
    out = c.post(
        "/api/preview/quant3d", json={"path": b1, "channel": 0, "count_objects": True}
    ).json()
    assert out["objects"] == out["summary"]["n_objects"] > 0
    res = c.app.state.previews.get(out["id"])
    assert res.objects is not None and res.objects.shape == tuple(SHAPE)
    assert int(res.objects.max()) == out["objects"]


def test_quant2d_preview_keeps_the_objects_it_counted(env, tmp_path):
    c = env["client"]
    img = np.zeros((40, 40), np.uint16)
    img[5:12, 5:12] = 4000
    img[20:30, 20:30] = 4000
    path = env["root"] / "two_spots.tif"
    tifffile.imwrite(path, img)
    body = {"path": str(path), "count_objects": True, "threshold": "otsu", "auto_crop": True}
    out = c.post("/api/preview/quant2d", json=body)
    assert out.status_code == 200, out.text
    assert out.json()["objects"] == 2
    tif = c.get(f"/api/preview/{out.json()['id']}/labels.tif").content
    saved = tifffile.imread(io.BytesIO(tif))
    assert saved.shape == (40, 40) and len(np.unique(saved)) == 3
    # a split counts on the image plane, at its (y, x) pixel size, as the run does
    split = c.post("/api/preview/quant2d", json={**body, "split_min_distance_um": 2.0})
    assert split.status_code == 200, split.text
    assert split.json()["objects"] == split.json()["summary"]["n_objects"]
    plain = c.post("/api/preview/quant2d", json={**body, "count_objects": False}).json()
    assert plain["objects"] is None


def test_a_previews_object_caches_are_filled_once_and_counted_in_the_budget(monkeypatch):
    # filled without the store's lock, two requests worked them out twice; and their bytes
    # sat outside the preview budget
    import threading
    import time

    from fluorostats.gui import preview_objects, preview_store

    labels = _two_touching()
    res = Result(labels > 0, (1.0, 1.0, 1.0), 1, objects=labels)
    assert res.nbytes > (labels > 0).nbytes + labels.nbytes  # the caches' room is counted
    calls = []
    real = preview_store.distinct_colours

    def slow(*a):
        calls.append(1)
        time.sleep(0.05)
        return real(*a)

    monkeypatch.setattr(preview_store, "distinct_colours", slow)
    threads = [threading.Thread(target=preview_store.object_inks, args=(res,)) for _ in range(4)]
    threads += [threading.Thread(target=preview_objects.object_sizes, args=(res,)) for _ in range(4)]  # fmt: skip
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(calls) == 1 and res.inks is not None and res.sizes is not None


def test_a_calibrated_images_labels_keep_its_pixel_size(env):
    # a one-plane image has no z-step to give: the app saved its labels without the 0.5 µm
    # pixel size the command line writes
    c = env["client"]
    img = np.zeros((40, 40), np.uint16)
    img[5:12, 5:12] = 4000
    img[20:30, 20:30] = 4000
    path = env["root"] / "calibrated_spots.tif"
    tifffile.imwrite(path, img, imagej=True, resolution=(2.0, 2.0), metadata={"unit": "um"})
    body = {"path": str(path), "count_objects": True, "threshold": "otsu", "auto_crop": True}
    out = c.post("/api/preview/quant2d", json=body)
    assert out.status_code == 200, out.text
    tif = c.get(f"/api/preview/{out.json()['id']}/labels.tif").content
    with tifffile.TiffFile(io.BytesIO(tif)) as saved:
        x = saved.pages[0].tags["XResolution"].value
    assert x[0] / x[1] == pytest.approx(2.0)  # 2 pixels per µm: 0.5 µm pixels


def test_the_object_under_the_pointer_is_measured_as_the_run_measures_it(env):
    """The viewer's size, diameter and centre of an object are the library's (`objects`), which
    objects.csv takes too: of a stack in µm³ and as a sphere, of a 2D image in µm² and as a
    circle, numbers no object holds left out."""
    from fluorostats import objects

    c = env["client"]
    rng = np.random.default_rng(0)
    labels = np.zeros((5, 20, 20), np.int32)
    for k in (1, 2, 4, 7):  # gaps in the numbering
        z, y, x = rng.integers(0, 3), rng.integers(0, 14), rng.integers(0, 14)
        labels[z : z + 2 + k % 2, y : y + 3 + k % 3, x : x + 4] = k
    vs = (2.0, 0.5, 0.25)
    key = c.app.state.previews.put(Result(labels > 0, vs, 1, objects=labels))
    ids = np.unique(labels[labels > 0])
    sizes = objects.object_volumes_voxels(labels) * np.prod(vs)
    diameters = objects.equivalent_diameters_um(labels, vs)
    centres = objects.object_centroids(labels) * vs
    for k, size, diameter, centre in zip(ids, sizes, diameters, centres):
        z, y, x = (int(v) for v in np.argwhere(labels == k)[0])
        got = c.get(f"/api/preview/{key}/object", params={"z": z, "y": y, "x": x}).json()
        assert got["id"] == k and got["area_um2"] is None
        assert got["volume_um3"] == pytest.approx(size)
        assert got["eq_diameter_um"] == pytest.approx(diameter)
        assert got["centroid_um"] == pytest.approx(list(centre))

    flat = labels[2:3]
    key2 = c.app.state.previews.put(Result(flat > 0, vs, 1, objects=flat))
    k = int(flat.max())
    y, x = (int(v) for v in np.argwhere(flat[0] == k)[0])
    got = c.get(f"/api/preview/{key2}/object", params={"z": 0, "y": y, "x": x}).json()
    assert got["volume_um3"] is None
    assert got["area_um2"] == pytest.approx(np.count_nonzero(flat == k) * 0.5 * 0.25)
    circles = objects.equivalent_diameters_um(flat[0], vs[1:])
    assert got["eq_diameter_um"] == pytest.approx(circles[list(np.unique(flat[flat > 0])).index(k)])
    assert got["centroid_um"][0] == 0.0


def test_the_viewers_objects_are_the_dense_nuclei_runs_label_image(env, tmp_path):
    """With the dense_nuclei preset (its split, its intensity flood from each core, its
    opening and z-trim), the objects the preview keeps are the label image the run saves,
    voxel for voxel."""
    from click.testing import CliRunner

    from fluorostats.cli import cli
    from fluorostats.presets import PRESETS
    from scipy import ndimage as ndi

    rng = np.random.default_rng(1)
    vol = np.zeros((16, 48, 48), np.float32)
    for z, y, x in [(8, 14, 14), (8, 14, 22), (8, 30, 30), (7, 33, 24), (9, 20, 36)]:
        vol[z, y, x] = 1
    vol = ndi.gaussian_filter(vol, (1.2, 2.5, 2.5))
    vol = (vol / vol.max() * 3000 + rng.normal(100, 10, vol.shape)).clip(0).astype(np.uint16)
    folder = env["root"] / "dense_v2" / "A"
    folder.mkdir(parents=True)
    path = folder / "s1.tif"
    meta = {"spacing": 1.0, "unit": "um", "axes": "ZYX"}
    tifffile.imwrite(path, vol, imagej=True, resolution=(2.0, 2.0), metadata=meta)

    out = tmp_path / "run"
    args = ["quant3d", "--input", str(folder.parent), "--output", str(out)]
    args += ["--preset", "dense_nuclei", "--save-labels", "--no-skeleton", "--workers", "1"]
    result = CliRunner().invoke(cli, args)
    assert result.exit_code == 0, result.output
    saved = tifffile.imread(out / "labels" / "A" / "s1.tif")

    settings = PRESETS["dense_nuclei"].settings["quant3d"]
    c = env["client"]
    preview = c.post("/api/preview/quant3d", json={"path": str(path), **settings})
    assert preview.status_code == 200, preview.text
    kept = c.app.state.previews.get(preview.json()["id"]).objects
    assert kept is not None and int(saved.max()) > 1
    assert np.array_equal(kept, saved)


def test_label_tiff_writer_is_save_labels(tmp_path):
    labels = _two_touching()
    path = tmp_path / "x.tif"
    cli_labels.write_label_tiff(path, labels, (2.0, 0.5, 0.5))
    assert np.array_equal(tifffile.imread(path), labels)

"""A dye front at different depths across the field (a tilted sample, or dye that came
in from a side) is said beside the depth preview, never averaged in silence (r15
timecourse L3)."""

from __future__ import annotations

import numpy as np
import pytest
import tifffile

from fluorostats import surface


def _front(tilt_slices: float, n_z: int = 40, yx: int = 32) -> np.ndarray:
    """A falling front (a sigmoid in z) whose depth runs across x by ``tilt_slices``."""
    z = np.arange(n_z)[:, None, None]
    x = np.arange(yx)[None, None, :]
    front = 12 + tilt_slices * x / (yx - 1)
    vol = 1000 / (1 + np.exp((z - front) / 1.5)) + 50
    return np.broadcast_to(vol, (n_z, yx, yx)).astype(np.float32)


def test_a_front_that_runs_across_the_field_is_found_and_a_level_one_is_not():
    assert surface.front_spread(_front(0), 5.0) is None
    shallow, deep = surface.front_spread(_front(24), 5.0)
    assert shallow < deep and deep - shallow > 0.2 * 40 * 5.0
    # a stack whose signal does not fall (a blank) has no front, however its noise lies
    rng = np.random.default_rng(0)
    assert surface.front_spread(rng.normal(100, 5, (40, 32, 32)), 5.0) is None
    # too few slices or pixels to split in quarters
    assert surface.front_spread(np.ones((2, 32, 32)), 5.0) is None
    assert surface.front_spread(np.ones((40, 1, 32)), 5.0) is None


pytest.importorskip("fastapi")


def test_the_depth_preview_says_a_tilted_front(tmp_path):
    from gui_data import served

    env = served(tmp_path)
    c, root = env["client"], env["root"]
    tifffile.imwrite(
        root / "tilted.tif", _front(24), imagej=True, metadata={"axes": "ZYX", "spacing": 5.0}
    )
    tifffile.imwrite(
        root / "level.tif", _front(0), imagej=True, metadata={"axes": "ZYX", "spacing": 5.0}
    )
    said = {}
    for name in ("tilted", "level"):
        r = c.post("/api/preview/depth", json={"path": str(root / f"{name}.tif")})
        assert r.status_code == 200, r.text
        said[name] = [w for w in r.json()["warnings"] if "dye front" in w]
    assert said["level"] == []
    assert len(said["tilted"]) == 1 and "tilted" in said["tilted"][0]


def test_a_tilted_front_in_a_stack_with_no_z_step_is_said_in_px():
    meta = {"voxel_size_source": "z:default,y:file,x:file", "voxel_size_um": (1.0, 0.5, 0.5)}
    assert "px deep across the field" in surface.tilt_note(_front(24), meta)
    assert surface.tilt_note(_front(0), meta) is None

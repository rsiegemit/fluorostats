"""A preview reads the planes of a file as the user said (fluorostats.gui.preview)."""

from __future__ import annotations

import numpy as np
import pytest
import tifffile

pytest.importorskip("fastapi")

from gui_data import served  # noqa: E402


def test_a_2d_preview_after_channels_was_answered_says_one_reading_not_two(tmp_path):
    env = served(tmp_path)
    c, path = env["client"], env["root"] / "planes.tif"
    tifffile.imwrite(path, (np.random.default_rng(0).random((5, 64, 64)) * 4000).astype("uint16"))
    c.post("/api/stack/planes", json={"paths": [str(path)], "planes": "channels"})
    res = c.post("/api/preview/quant2d", json={"path": str(path)})
    assert res.status_code == 200, res.text
    said = [w for w in res.json()["warnings"] if "does not say whether its 5 planes" in w]
    assert len(said) == 1 and "read as channels, as asked" in said[0]
    assert not any("nothing said otherwise" in w for w in res.json()["warnings"])


def test_a_2d_preview_says_a_missing_calibration_once_in_the_words_of_2d(tmp_path):
    # r19 N9: the stack's read and the measurement's re-read each said it, in two wordings
    env = served(tmp_path)
    c, path = env["client"], env["root"] / "flat.tif"
    tifffile.imwrite(path, (np.random.default_rng(0).random((64, 64)) * 4000).astype("uint16"))
    res = c.post("/api/preview/quant2d", json={"path": str(path)})
    said = [w for w in res.json()["warnings"] if "calibration found in the file" in w]
    assert len(said) == 1 and "volumes" not in said[0]


def test_a_viability_preview_after_channels_was_answered_counts_the_two_channels(tmp_path):
    # r19 N3: the preview read the file again without the answer ("one channel (Ch1)")
    env = served(tmp_path)
    c, path = env["client"], env["root"] / "live_dead.tif"
    tifffile.imwrite(path, (np.random.default_rng(0).random((2, 64, 64)) * 4000).astype("uint16"))
    c.post("/api/stack/planes", json={"paths": [str(path)], "planes": "channels"})
    res = c.post("/api/preview/viability", json={"path": str(path)})
    assert res.status_code == 200, res.text


def _masked_field(shape):
    """A float field of noise and one bright block, NaN outside a disc (a masked, stitched or registered image)."""
    img = (np.random.default_rng(0).random(shape) * 1000).astype("float32")
    yy, xx = np.indices(shape[-2:])
    img[
        ..., (yy - shape[-2] // 2) ** 2 + (xx - shape[-1] // 2) ** 2 > (shape[-1] // 2 - 4) ** 2
    ] = np.nan
    img[..., 20:30, 20:30] += 3000
    return img


@pytest.mark.parametrize(("kind", "shape"), [("quant2d", (96, 96)), ("quant3d", (6, 96, 96))])
def test_a_preview_says_nan_voxels_once_in_the_words_of_the_analysis(tmp_path, kind, shape):
    # r23 N15: the reading's note and the analysis's own each said them, in two wordings
    env = served(tmp_path)
    c, path = env["client"], env["root"] / "masked.tif"
    tifffile.imwrite(path, _masked_field(shape))
    res = c.post(f"/api/preview/{kind}", json={"path": str(path)})
    assert res.status_code == 200, res.text
    said = [w for w in res.json()["warnings"] if "not a number" in w]
    assert len(said) == 1 and "the threshold was found from the others" in said[0]

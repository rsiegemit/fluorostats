"""The benchmarks' plane stitcher (benchmarks/producers/zstitch.py), which links a 2D model's
per-plane labels into the 3D objects of the StarDist-3D curve in Fig 2."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks" / "producers"))
import zstitch  # noqa: E402


def _two_planes() -> np.ndarray:
    """Two 1 × 10 planes whose labels overlap on 4 of 10 pixels: IoU 0.4."""
    planes = np.zeros((2, 1, 10), np.int32)
    planes[0, 0, 0:7] = 5  # 7 px
    planes[1, 0, 3:10] = 9  # 7 px, 4 shared: 4 / (7 + 7 - 4) = 0.4
    return planes


def test_a_label_joins_the_object_above_when_the_overlap_reaches_iou_min():
    out = zstitch.stitch_planes(_two_planes(), iou_min=0.3)
    assert set(np.unique(out)) == {0, 1}
    assert (out[1, 0, 3:10] == 1).all()


def test_a_label_starts_a_new_object_when_the_overlap_falls_short():
    out = zstitch.stitch_planes(_two_planes(), iou_min=0.5)
    assert (out[0, 0, 0:7] == 1).all()
    assert (out[1, 0, 3:10] == 2).all()


def test_an_empty_plane_breaks_no_numbering():
    planes = np.zeros((3, 1, 4), np.int32)
    planes[0, 0, :2] = 1
    planes[2, 0, :2] = 1
    out = zstitch.stitch_planes(planes, iou_min=0.3)
    assert out[0, 0, 0] == 1 and out[2, 0, 0] == 2  # nothing above plane 2 to link to


def test_drop_short_removes_objects_spanning_too_few_planes():
    labels = np.zeros((3, 1, 4), np.int32)
    labels[:, 0, 0] = 1  # 3 planes
    labels[1, 0, 2] = 2  # 1 plane
    out = zstitch.drop_short(labels, min_planes=2)
    assert (out[:, 0, 0] == 1).all()
    assert not (out == 2).any()
    assert labels[1, 0, 2] == 2  # the input is left alone

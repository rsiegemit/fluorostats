"""The dense-nuclei benchmark's scoring rules (benchmarks/producers/b_dense_nuclei.py): the centroid rule is
one-to-one and its hull variant counts only unmatched objects inside the truth's hull; a z-third keeps
whole objects by centroid; NIS3D's undefined regions remove truth and drop predictions mostly inside."""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

import numpy as np
import tifffile

sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks" / "producers"))
import b_dense_nuclei as dn  # noqa: E402

VOX = (1.0, 1.0, 1.0)


def test_centroid_rule_is_one_to_one():
    lab = np.pad(np.ones((3, 3, 3), np.int32), 2)
    c = dn.centroid_match(lab, np.array([[3.0, 3, 3], [3, 3, 4], [0, 0, 0]]), VOX, hull=False)
    assert (c["tp"], c["n_gt"], c["n_pred_scored"]) == (1, 3, 1)


def test_hull_counts_only_unmatched_objects_inside_the_truth():
    lab = np.zeros((10, 20, 20), np.int32)
    lab[4:6, 4:6, 4:6] = 1  # matched
    lab[4:6, 8:10, 8:10] = 2  # unmatched, inside the hull
    lab[4:6, 17:19, 17:19] = 3  # unmatched, outside
    pts = np.array([[5.0, 5, 5], [0, 0, 0], [9, 0, 12], [0, 12, 0], [9, 12, 12], [0, 0, 12]])
    c = dn.centroid_match(lab, pts, VOX, hull=True)
    assert (c["tp"], c["n_pred"], c["n_pred_scored"]) == (1, 3, 2)


def test_a_third_keeps_whole_objects_by_centroid():
    lab = np.zeros((9, 4, 4), np.int32)
    lab[2:5, :2, :2] = 1  # centroid z 3: middle third, though it reaches into the first
    lab[7:9, 2:, 2:] = 2
    assert set(np.unique(dn.in_third(lab, 1))) == {0, 1}
    assert (dn.in_third(lab, 1) == 1).sum() == (lab == 1).sum()


def test_nis_rule():
    gt = np.zeros((1, 4, 4), np.int32)
    gt[0, :2, :2], gt[0, 2:, 2:] = 1, 2
    pred = gt.copy()
    conf = np.zeros_like(gt)
    conf[0, 0, 0] = 1  # truth 1 touches an undefined voxel; prediction 1 is mostly outside
    with tempfile.TemporaryDirectory() as d:
        tifffile.imwrite(f"{d}/c.tif", conf, photometric="minisblack")
        p, g = dn.nis_rule(pred, gt, f"{d}/c.tif")
    assert set(np.unique(g)) == {0, 2} and set(np.unique(p)) == {0, 1, 2}


def test_strict_is_the_mean_f1_over_the_grid():
    c = {"tp": 2, "n_pred_scored": 2, "n_gt": 2, "ious": np.array([0.6, 0.95])}
    assert dn.f1(c) == 1.0
    assert np.isclose(dn.strict(c), np.mean([1.0 if t <= 0.6 else 0.5 for t in dn.IOU_GRID]))

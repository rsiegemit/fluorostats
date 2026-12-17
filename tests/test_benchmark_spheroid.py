"""The spheroid check's shared segmentation and its z-third scoring (benchmarks/producers/spheroid.py,
b_spheroid_validation.py): the tuned pipeline reduces to connected components without a split, and a third
without annotated nuclei has no F1 instead of instance_f1's empty-vs-empty 1.0."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

producers = str(Path(__file__).parents[1] / "benchmarks" / "producers")
sys.path.insert(0, producers)
import b_spheroid_validation as val  # noqa: E402
import spheroid  # noqa: E402

SPACING = (1.0, 1.0, 1.0)


def _two_balls() -> np.ndarray:
    """Two touching balls of radius 5 (centres 8 apart along x) in a 20 x 30 x 30 stack, as a mask."""
    z, y, x = np.ogrid[:20, :30, :30]
    return ((z - 10) ** 2 + (y - 15) ** 2 + (x - 11) ** 2 <= 25) | (
        (z - 10) ** 2 + (y - 15) ** 2 + (x - 19) ** 2 <= 25
    )


def test_without_a_split_touching_balls_are_one_object():
    mask = _two_balls()
    assert spheroid.instances(mask, mask.astype(np.float32), SPACING, 10.0, None).max() == 1


def test_the_distance_split_separates_touching_balls():
    mask = _two_balls()
    assert spheroid.instances(mask, mask.astype(np.float32), SPACING, 10.0, 1.0).max() == 2


def test_a_third_without_annotated_nuclei_has_no_f1():
    gt = np.zeros((9, 6, 6), np.int32)
    gt[4:6, 1:5, 1:5] = 1  # centred in the middle third
    row = val.score(gt.copy(), gt)
    assert row["f1"] == 1.0 and row["f1_z2"] == 1.0
    assert np.isnan(row["f1_z1"]) and np.isnan(row["f1_z3"]) and row["n_gt_z1"] == 0

"""Tests for fluorostats.validate."""

from __future__ import annotations

import numpy as np
import pytest

from fluorostats import validate
from fluorostats.validate import instance_f1, average_precision


def _two_labeled_blobs():
    lab = np.zeros((40, 40), int)
    lab[5:15, 5:15] = 1
    lab[25:35, 25:35] = 2
    return lab


def test_instance_f1_perfect_match():
    gt = _two_labeled_blobs()
    r = instance_f1(gt, gt)
    assert r["f1"] == pytest.approx(1.0)
    assert r["precision"] == 1.0 and r["recall"] == 1.0
    assert r["tp"] == 2 and r["fp"] == 0 and r["fn"] == 0


def test_instance_f1_missing_one_object():
    gt = _two_labeled_blobs()
    pred = gt.copy()
    pred[pred == 2] = 0  # miss object 2
    r = instance_f1(pred, gt)
    assert r["tp"] == 1 and r["fn"] == 1
    assert r["recall"] == pytest.approx(0.5)


def test_instance_f1_false_positive():
    gt = _two_labeled_blobs()
    pred = gt.copy()
    pred[0:3, 0:3] = 3  # spurious extra object
    r = instance_f1(pred, gt)
    assert r["fp"] >= 1
    assert r["precision"] < 1.0


def test_average_precision_perfect():
    gt = _two_labeled_blobs()
    ap = average_precision(gt, gt)
    assert ap["mAP"] == pytest.approx(1.0)


def test_validate_empty_gt_and_double_claim():
    pred = np.zeros((10, 10), int)
    pred[1:4, 1:4] = 1
    assert validate.match_instances(pred, np.zeros((10, 10), int))["fp"] == 1  # no GT -> all FP
    # two predictions overlapping ONE gt -> the 2nd hits an already-matched gt (continue branch)
    gt = np.zeros((10, 10), int)
    gt[2:8, 2:8] = 1
    pred2 = np.zeros((10, 10), int)
    pred2[2:5, 2:8] = 1
    pred2[5:8, 2:8] = 2
    r = validate.match_instances(pred2, gt)
    assert r["tp"] <= 1


@pytest.mark.parametrize(
    "pred,gt,expected",
    [
        ([[1, 1, 0, 0]], [[1, 0, 0, 0]], 2 / 3),
        ([[3, 0, 0, 0]], [[0, 0, 7, 0]], 0.0),
        ([[0, 0]], [[0, 0]], 1.0),
        ([[2, 5]], [[1, 1]], 1.0),
    ],
)
def test_dice_scores_foreground_overlap(pred, gt, expected):
    assert validate.dice(np.array(pred), np.array(gt)) == pytest.approx(expected)
    assert isinstance(validate.dice(np.array(pred), np.array(gt)), float)


def test_an_intensity_image_is_told_apart_from_labels_and_masks():
    labels = np.zeros((20, 20), np.uint16)
    labels[2:8, 2:8], labels[2:8, 8:14] = 1, 2  # two touching objects: one changing pair per row
    assert validate.changing_neighbours(labels) == pytest.approx(6 / (6 * 11))
    assert not validate.looks_like_intensity(labels)
    assert not validate.looks_like_intensity(labels > 0)
    assert validate.changing_neighbours(np.zeros((4, 4))) == 0.0
    noisy = np.random.default_rng(0).integers(1, 4000, (20, 20))
    assert validate.looks_like_intensity(noisy)

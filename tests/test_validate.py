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


def _match_by_masks(pred, gt, iou_threshold):
    """The matcher before cycle engine #2: one full mask per label (the reference)."""
    pids = sorted((p for p in np.unique(pred) if p != 0), key=lambda p: -int((pred == p).sum()))
    matched, ious = set(), []
    for p in pids:
        pm = pred == p
        best, bg = 0.0, None
        for g in np.unique(gt[pm]):
            if g == 0 or g in matched:
                continue
            iou = np.logical_and(pm, gt == g).sum() / np.logical_or(pm, gt == g).sum()
            if iou > best:
                best, bg = iou, g
        if best >= iou_threshold and bg is not None:
            matched.add(bg)
            ious.append(float(best))
    return len(ious), ious


@pytest.mark.parametrize("seed", range(6))
@pytest.mark.parametrize("threshold", [0.0, 0.3, 0.5])
def test_match_instances_equals_the_mask_by_mask_matcher(seed, threshold):
    # Regression (cycle engine #2): the overlap-count matcher gives the same greedy
    # matches as one mask per label, on crowded random labels with gaps in the ids.
    rng = np.random.default_rng(seed)
    shape = (3, 12, 12) if seed % 2 else (16, 16)
    pred = rng.choice([0, 2, 3, 7, 40], size=shape)
    gt = rng.choice([0, 1, 5, 6, 9, 11], size=shape)
    r = validate.match_instances(pred, gt, threshold)
    tp, ious = _match_by_masks(pred, gt, threshold)
    assert (r["tp"], r["matched_ious"]) == (tp, ious)
    assert (r["fp"], r["fn"]) == (r["n_pred"] - tp, r["n_gt"] - tp)

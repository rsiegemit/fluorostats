"""Instance-segmentation validation metrics.

For scoring a labeled prediction against a labeled ground truth by matching
objects at an IoU threshold: precision, recall, F1 (the DSB2018 / Cell Tracking
Challenge convention), plus mean matched IoU. Complements
:mod:`fluorostats.agreement` (which compares scalar measurements) by operating
on instance label images.
"""

from __future__ import annotations

import numpy as np


def match_instances(pred: np.ndarray, gt: np.ndarray, iou_threshold: float = 0.5) -> dict:
    """Greedy one-to-one match of predicted to GT instances at an IoU threshold.

    Predictions are taken largest first (ties by label); each takes the unmatched GT
    label it overlaps with the highest IoU (ties: the lowest label), if that IoU is at
    least ``iou_threshold``. Label sizes and pairwise overlaps are counted in one pass,
    so memory grows with the volume, not with the number of labels.

    Returns dict: tp, fp, fn, n_pred, n_gt, matched_ious (list).
    """
    pids, psize = np.unique(pred, return_counts=True)
    gids, gsize = np.unique(gt, return_counts=True)
    pids, psize = pids[pids != 0], psize[pids != 0]
    gids, gsize = gids[gids != 0], gsize[gids != 0]
    both = (pred != 0) & (gt != 0)
    pi, gi = np.searchsorted(pids, pred[both]), np.searchsorted(gids, gt[both])
    pair, inter = np.unique(pi * gids.size + gi, return_counts=True)  # sorted by (p, g)
    pair_p, pair_g = np.divmod(pair, max(gids.size, 1))
    starts = np.searchsorted(pair_p, np.arange(pids.size + 1))
    matched = np.zeros(gids.size, bool)
    ious = []
    for p in np.argsort(-psize, kind="stable"):
        g, i = pair_g[starts[p] : starts[p + 1]], inter[starts[p] : starts[p + 1]]
        iou = np.where(matched[g], 0.0, i / (psize[p] + gsize[g] - i))
        if iou.size and (best := iou.max()) > 0 and best >= iou_threshold:
            matched[g[np.argmax(iou)]] = True
            ious.append(float(best))
    tp = len(ious)
    return {
        "tp": tp,
        "fp": int(pids.size) - tp,
        "fn": int(gids.size) - tp,
        "n_pred": int(pids.size),
        "n_gt": int(gids.size),
        "matched_ious": ious,
    }


def instance_f1(pred: np.ndarray, gt: np.ndarray, iou_threshold: float = 0.5) -> dict:
    """Precision, recall, F1, and mean matched IoU at a single IoU threshold."""
    m = match_instances(pred, gt, iou_threshold)
    tp, fp, fn = m["tp"], m["fp"], m["fn"]
    precision = tp / (tp + fp) if (tp + fp) else (1.0 if fn == 0 else 0.0)
    recall = tp / (tp + fn) if (tp + fn) else 1.0
    denom = 2 * tp + fp + fn
    f1 = 2 * tp / denom if denom else 1.0
    return {
        "f1": float(f1),
        "precision": float(precision),
        "recall": float(recall),
        "mean_iou": float(np.mean(m["matched_ious"])) if m["matched_ious"] else 0.0,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "n_pred": m["n_pred"],
        "n_gt": m["n_gt"],
    }


IOU_GRID = (0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9)


def mean_f1_over_iou(pred: np.ndarray, gt: np.ndarray, thresholds=IOU_GRID) -> float:
    """The strict mean F1: the F1 at each IoU threshold (all at least 0.5), 2 TP /
    (n_pred + n_gt), averaged. Objects are matched once, at the lowest threshold: above
    IoU 0.5 a match is unique, so a stricter threshold only drops matches. 1.0 when both
    images are empty."""
    m = match_instances(pred, gt, min(thresholds))
    ious = np.asarray(m["matched_ious"])
    n = m["n_pred"] + m["n_gt"]
    return float(np.mean([2 * (ious >= t).sum() / n for t in thresholds])) if n else 1.0


def average_precision(
    pred: np.ndarray,
    gt: np.ndarray,
    thresholds: tuple[float, ...] = IOU_GRID,
) -> dict:
    """Mean AP over IoU thresholds (Kaggle DSB2018 AP = TP / (TP+FP+FN)).

    Returns dict: mAP, per_threshold (IoU → AP).
    """
    aps = []
    per = {}
    for t in thresholds:
        m = match_instances(pred, gt, t)
        tp, fp, fn = m["tp"], m["fp"], m["fn"]
        ap = tp / (tp + fp + fn) if (tp + fp + fn) else 1.0
        aps.append(ap)
        per[round(t, 2)] = float(ap)
    return {"mAP": float(np.mean(aps)), "per_threshold": per}


def dice(pred: np.ndarray, gt: np.ndarray) -> float:
    """Foreground (semantic) Dice of two masks or label images.

    Anything > 0 is foreground. 1.0 when both are empty.
    """
    p = np.asarray(pred) > 0
    g = np.asarray(gt) > 0
    s = p.sum() + g.sum()
    return float(2 * (p & g).sum() / s) if s else 1.0


# In a label image neighbouring object pixels nearly always share their value (they
# differ only where two objects touch); in an intensity image most differ.
INTENSITY_EDGE_SHARE = 0.25


def changing_neighbours(labels: np.ndarray) -> float:
    """The share of neighbouring pixel pairs along the last axis, both above 0, whose
    values differ: near 0 for a label image or mask, high for an intensity image."""
    a, b = labels[..., :-1], labels[..., 1:]
    both = (a > 0) & (b > 0)
    n = int(both.sum())
    return float(((a != b) & both).sum() / n) if n else 0.0


def looks_like_intensity(labels: np.ndarray) -> bool:
    """Whether ``labels`` is more likely an intensity image than labels
    (`changing_neighbours` above `INTENSITY_EDGE_SHARE`)."""
    return changing_neighbours(labels) > INTENSITY_EDGE_SHARE


__all__ = [
    "match_instances",
    "instance_f1",
    "average_precision",
    "dice",
    "changing_neighbours",
    "looks_like_intensity",
]

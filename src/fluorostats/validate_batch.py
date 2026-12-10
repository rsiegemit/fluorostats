"""Scoring a whole set of segmentations against their ground truths
(``fluorostats validate --batch``): pairing prediction and truth label images by
name, and summarising the per-image scores per condition.

A prediction folder is any folder of label images, or a quant run saved with
``--save-labels`` (its ``labels/`` folder is read). Each prediction's condition is
the sub-folder it sits in (a run's condition folders), or the folder's own name
for images directly inside it. Images are matched on their names without the
extension and without a trailing tag such as ``_labels`` or ``_mask``, so
``img_01.tif`` matches ``img_01_mask.png``.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import wilcoxon

from . import report, stats, table_stats, validate

LABEL_SUFFIXES = (".tif", ".tiff", ".png")
# Trailing tags a label image's name may carry beside its image's name.
NAME_TAGS = ("_labels", "_label", "_masks", "_mask", "_gt", "_truth")
# The per-image scores summarised, in reading order.
MEASURES = ("dice", "f1", "precision", "recall", "mAP")
# The condition of the summary rows over every image.
ALL_IMAGES = "all"
N_BOOT = 5000
SEED = 0
# The folder of a quant run that holds its label images (`cli_measure.LABELS_DIR`).
RUN_LABELS = "labels"


def prediction_root(path: Path) -> Path:
    """The folder whose label images are the predictions: a run's ``labels/`` when
    ``path`` is a quant run's folder (it has a run record and that folder), else
    ``path``."""
    labels = path / RUN_LABELS
    if (path / report.RUN_RECORD).is_file() and labels.is_dir():
        return labels
    return path


def name_key(path: Path) -> str:
    """``path``'s name for matching: without its extension and a trailing tag."""
    stem = path.stem
    for tag in NAME_TAGS:
        if stem.lower().endswith(tag) and len(stem) > len(tag):
            return stem[: -len(tag)]
    return stem


def label_files(root: Path) -> list[Path]:
    """Every label image under ``root``, sorted."""
    return sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in LABEL_SUFFIXES)


def _index(files: list[Path], root: Path) -> dict[str, Path]:
    by_key: dict[str, Path] = {}
    for f in files:
        key = name_key(f)
        if key in by_key:
            raise ValueError(
                f"{by_key[key].relative_to(root)} and {f.relative_to(root)} in {root} have "
                "the same name; images are matched by name, so each must be unique"
            )
        by_key[key] = f
    return by_key


def match_pairs(
    pred_root: Path, truth_root: Path
) -> tuple[list[tuple[str, Path, Path]], list[Path], list[Path]]:
    """``(pairs, predictions without a truth, truths without a prediction)``; each
    pair is ``(condition, prediction, truth)``. ValueError when two predictions or
    two truths share a name, or no pair matches."""
    preds = _index(label_files(pred_root), pred_root)
    truths = _index(label_files(truth_root), truth_root)
    pairs = []
    for key, p in preds.items():
        if key in truths:
            sub = p.parent.relative_to(pred_root).as_posix()
            pairs.append((pred_root.name if sub == "." else sub, p, truths[key]))
    if not pairs:
        raise ValueError(
            f"no label image in {pred_root} has a ground truth of the same name in {truth_root}"
        )
    unmatched_p = [p for k, p in preds.items() if k not in truths]
    unmatched_t = [t for k, t in truths.items() if k not in preds]
    return pairs, unmatched_p, unmatched_t


def score(pred: np.ndarray, truth: np.ndarray, iou: float) -> tuple[dict, dict]:
    """One image's scores, as `fluorostats validate` reports them: ``(row, average
    precision per IoU threshold)``."""
    f1 = validate.instance_f1(pred, truth, iou)
    ap = validate.average_precision(pred, truth)
    return {"dice": validate.dice(pred, truth), **f1, "mAP": ap["mAP"]}, ap["per_threshold"]


def _interval(values: np.ndarray) -> dict:
    return stats.bootstrap_mean_ci(values, n_boot=N_BOOT, ci=table_stats.CI, seed=SEED)


def summary(scores: pd.DataFrame) -> pd.DataFrame:
    """Each measure's mean over the images with its percentile-bootstrap interval:
    over every image, then per condition when there are several."""
    groups = [(ALL_IMAGES, scores)]
    if scores["condition"].nunique() > 1:
        groups += list(scores.groupby("condition", sort=False))
    rows = [
        {"condition": c, "measure": m, "n_images": len(g), **_interval(g[m].to_numpy(float))}
        for c, g in groups
        for m in MEASURES
    ]
    return pd.DataFrame(rows).assign(ci=table_stats.CI, n_boot=N_BOOT, seed=SEED)


def wilcoxon_p(diff: np.ndarray) -> float:
    """The two-sided Wilcoxon signed-rank p of paired differences: 1 when every one
    is 0 (nothing differs)."""
    if not np.any(diff):
        return 1.0
    return float(wilcoxon(diff).pvalue)


def paired(scores: pd.DataFrame, other: pd.DataFrame) -> pd.DataFrame:
    """Each measure's mean difference, image by image (``scores`` minus ``other``,
    matched on the truth image), with its percentile-bootstrap interval and the
    Wilcoxon signed-rank p. ValueError when no image was scored by both."""
    both = scores.merge(other, on="truth", suffixes=("", "_other"))
    if both.empty:
        raise ValueError("the two segmentations share no scored ground truth image")
    rows = []
    for m in MEASURES:
        diff = both[m].to_numpy(float) - both[f"{m}_other"].to_numpy(float)
        rows.append(
            {
                "measure": m,
                "n_images": len(diff),
                "mean": float(both[m].mean()),
                "mean_other": float(both[f"{m}_other"].mean()),
                **{f"{k}_difference" if k == "mean" else k: v for k, v in _interval(diff).items()},
                "p_value": wilcoxon_p(diff),
            }
        )
    return pd.DataFrame(rows).assign(
        test="Wilcoxon signed-rank", ci=table_stats.CI, n_boot=N_BOOT, seed=SEED
    )


__all__ = [
    "ALL_IMAGES",
    "LABEL_SUFFIXES",
    "MEASURES",
    "label_files",
    "match_pairs",
    "name_key",
    "paired",
    "prediction_root",
    "score",
    "summary",
]

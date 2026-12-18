"""Scoring a whole set of segmentations against their ground truths
(``fluorostats validate --batch``): pairing prediction and truth label images by
their path inside the chosen folders, else by name, and summarising the per-image scores per condition.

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

from . import ground_truth, report, stats, table_stats, validate

LABEL_SUFFIXES = (".tif", ".tiff", ".png")
# Trailing tags a label image's name may carry beside its image's name.
NAME_TAGS = ground_truth.NAME_TAGS
# The per-image scores summarised, in reading order.
MEASURES = ("dice", "f1", "precision", "recall", "mAP")
# --strict-f1's column: the F1 averaged over IoU 0.5-0.9 (`validate.mean_f1_over_iou`).
STRICT_F1 = "f1_iou50_90"
# The condition of the summary rows over every image.
ALL_IMAGES = "all"
N_BOOT = 5000
SEED = 0
# The fewest images a bootstrap interval is given over: below it a percentile bootstrap
# covers far less than its nominal 95%, so no interval is given (``ci_note`` says why).
MIN_BOOT_N = 5
# The per-image column, kept in memory only, naming each truth image by its path: two
# condition folders may hold truths of the same name.
TRUTH_PATH = "truth_path"


def prediction_root(path: Path) -> Path:
    """The folder whose label images are the predictions: a run's ``labels/`` when
    ``path`` is a quant run's folder (it has a run record and that folder), else
    ``path``."""
    labels = path / report.LABELS_DIR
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


def _rel(path: Path, root: Path) -> str:
    """``path`` as named inside ``root`` (the chosen folder's own name first): never
    an absolute path."""
    return (Path(root.name) / path.relative_to(root)).as_posix()


def _folder(path: Path, root: Path) -> str:
    """The sub-folder of ``root`` holding ``path`` (``"."`` for ``root`` itself)."""
    return path.parent.relative_to(root).as_posix()


def _index(files: list[Path], root: Path) -> dict[tuple[str, str], Path]:
    """Each file by ``(its sub-folder, its matching name)``; ValueError when two files
    of one folder share a matching name."""
    by_key: dict[tuple[str, str], Path] = {}
    for f in files:
        key = (_folder(f, root), name_key(f))
        if key in by_key:
            raise ValueError(
                f"{_rel(by_key[key], root)} and {_rel(f, root)} have the same name once "
                "tags such as _mask are dropped; images are matched by name, so each in a "
                "folder must be unique"
            )
        by_key[key] = f
    return by_key


def _truth_for(key: tuple[str, str], preds: dict, truths: dict, truth_root: Path) -> Path | None:
    """The truth of the prediction at ``key``: the one at the same sub-folder and name,
    else the only truth of that name anywhere when no other prediction has it.
    ValueError when the name is ambiguous."""
    if key in truths:
        return truths[key]
    name = key[1]
    same = [t for (_, n), t in truths.items() if n == name]
    if len(same) == 1 and sum(n == name for _, n in preds) == 1:
        return same[0]
    if not same:
        return None
    folders = sorted(d for d, n in preds if n == name)
    raise ValueError(
        f"{preds[key].name} is in both {' and '.join(folders)}, so it can't be matched by "
        f"name alone. Put the ground truth in matching sub-folders "
        f"({', '.join(f'{truth_root.name}/{d}' for d in folders)})."
    )


# How --batch pairs images: "name" (the default, as above) or "stem" (`ground_truth`).
PAIR_BY = ("name", "stem")
# How one pair was found (validation.csv's ``paired_by``): by name, by the names' shared
# part, or by order in the folder.
BY_NAME = "name"

Pairs = list[tuple[str, Path, Path, str]]


def match_stems(pred_root: Path, truth_root: Path) -> tuple[Pairs, list[Path], list[Path]]:
    """`match_pairs` by the part of the names an image and its truth share
    (`ground_truth.propose_pairs`: ``image-final_7`` with ``image-labels_7``, else by
    order in the folder when the names say nothing; each pair's last item says which,
    `ground_truth.BY_NAME` or `ground_truth.BY_POSITION`); only the label images of ``truth_root`` are truths, so it may
    be the data folder itself. ValueError when no pair is found."""
    truths = [t for t in label_files(truth_root) if ground_truth.holds_labels(t)]
    pairs, lone_p, lone_t = ground_truth.propose_pairs(
        label_files(pred_root), pred_root, truths, truth_root
    )
    if not pairs:
        raise ValueError(
            f"no label image in {pred_root.name} could be paired with a ground truth in "
            f"{truth_root.name}"
        )
    return pairs, lone_p, lone_t


def match_pairs(
    pred_root: Path, truth_root: Path, by: str = "name"
) -> tuple[Pairs, list[Path], list[Path]]:
    """``(pairs, predictions without a truth, truths without a prediction)``; each
    pair is ``(condition, prediction, truth, how)``, ``how`` `BY_NAME` or as
    `match_stems` found it. A prediction matches the truth at the
    same path inside the truth folder (``crowded/img_1.tif`` with
    ``truth/crowded/img_1_mask.tif``), else the only truth of its name. ValueError when
    two images of one folder share a name, a name is ambiguous, or no pair matches;
    errors name files inside the chosen folders, never by absolute path. ``by="stem"``
    pairs by `match_stems` instead. Each image's condition is its sub-folder, or for an
    image straight in the folder that folder's name, except in a run's ``labels/``,
    where the run's per-file table names it (`run_conditions`)."""
    truth_root = own_truths(pred_root, truth_root)
    pairs, lone_p, lone_t = (
        match_stems(pred_root, truth_root) if by == "stem" else _match_names(pred_root, truth_root)
    )
    return _run_conditions(pairs, pred_root), lone_p, lone_t


def own_truths(pred_root: Path, truth_root: Path) -> Path:
    """``truth_root``, or its sub-folder named as the one condition of the run whose
    ``labels/`` ``pred_root`` is: a run of one condition folder scored against the folder
    holding every condition's folder reads its own folder's truths, not every
    condition's truths of the same names."""
    conditions = set(run_conditions(pred_root).values())
    if len(conditions) == 1:
        own = truth_root / next(iter(conditions))
        if own.is_dir():
            return own
    return truth_root


def run_conditions(pred_root: Path) -> dict[str, str]:
    """Each image's condition by its name without extension, from the per-file table of
    the quant run whose ``labels/`` folder ``pred_root`` is (names the table gives two
    conditions are left out); empty for any other folder."""
    table = pred_root.parent / report.QUANT_OUTPUTS["per_sample"]
    if pred_root.name != report.LABELS_DIR or not (pred_root.parent / report.RUN_RECORD).is_file():
        return {}
    try:
        rows = pd.read_csv(table, usecols=["file", "condition"], dtype=str, keep_default_na=False)
    except (OSError, ValueError):
        return {}
    by_name: dict[str, set[str]] = {}
    for f, c in zip(rows["file"], rows["condition"]):
        by_name.setdefault(Path(f).stem, set()).add(c)
    return {name: next(iter(cs)) for name, cs in by_name.items() if len(cs) == 1}


def _run_conditions(pairs: Pairs, pred_root: Path) -> Pairs:
    """``pairs`` with each image saved straight into a run's ``labels/`` (a run of one
    folder of images) given its condition from the run's per-file table
    (`run_conditions`), not the folder's name; images in a sub-folder keep it."""
    conditions = run_conditions(pred_root)
    return [
        (conditions.get(p.stem, c) if p.parent == pred_root else c, p, t, how)
        for c, p, t, how in pairs
    ]


def _match_names(pred_root: Path, truth_root: Path) -> tuple[Pairs, list[Path], list[Path]]:
    """`match_pairs` by name (its docstring)."""
    preds = _index(label_files(pred_root), pred_root)
    truths = _index(label_files(truth_root), truth_root)
    pairs, used, unmatched_p = [], set(), []
    for key, p in preds.items():
        t = _truth_for(key, preds, truths, truth_root)
        if t is None:
            unmatched_p.append(p)
            continue
        used.add(t)
        pairs.append((pred_root.name if key[0] == "." else key[0], p, t, BY_NAME))
    if not pairs:
        raise ValueError(
            f"no label image in {pred_root.name} has a ground truth of the same name in "
            f"{truth_root.name}"
        )
    unmatched_t = [t for t in truths.values() if t not in used]
    return pairs, unmatched_p, unmatched_t


def score(
    pred: np.ndarray, truth: np.ndarray, iou: float, strict: bool = False
) -> tuple[dict, dict]:
    """One image's scores, as `fluorostats validate` reports them: ``(row, average
    precision per IoU threshold)``; with ``strict``, the row ends with the strict mean F1
    (`STRICT_F1`, `validate.mean_f1_over_iou`)."""
    f1 = validate.instance_f1(pred, truth, iou)
    ap = validate.average_precision(pred, truth)
    row = {"dice": validate.dice(pred, truth), **f1, "mAP": ap["mAP"]}
    if strict:
        row[STRICT_F1] = validate.mean_f1_over_iou(pred, truth)
    return row, ap["per_threshold"]


def measures(scores: pd.DataFrame) -> tuple[str, ...]:
    """The measures a score table holds: `MEASURES`, and the strict mean F1 when scored."""
    return MEASURES + ((STRICT_F1,) if STRICT_F1 in scores else ())


def _interval(values: np.ndarray) -> dict:
    """The mean with its percentile-bootstrap interval, and ``ci_note``: empty, or why
    there is no interval (fewer than `MIN_BOOT_N` values: NaN bounds)."""
    n = int(np.sum(~np.isnan(values)))
    if n < MIN_BOOT_N:
        mean = float(np.nanmean(values)) if n else float("nan")
        note = f"no interval: fewer than {MIN_BOOT_N} images"
        return {"mean": mean, "ci_low": float("nan"), "ci_high": float("nan"), "ci_note": note}
    ci = stats.bootstrap_mean_ci(values, n_boot=N_BOOT, ci=table_stats.CI, seed=SEED)
    return {**ci, "ci_note": ""}


def summary(scores: pd.DataFrame) -> pd.DataFrame:
    """Each measure's mean over the images with its percentile-bootstrap interval
    (none below `MIN_BOOT_N` images, ``ci_note`` saying so): over every image, then per
    condition when there are several."""
    groups = [(ALL_IMAGES, scores)]
    if scores["condition"].nunique() > 1:
        groups += list(scores.groupby("condition", sort=False))
    rows = [
        {"condition": c, "measure": m, "n_images": len(g), **_interval(g[m].to_numpy(float))}
        for c, g in groups
        for m in measures(scores)
    ]
    return _note_last(pd.DataFrame(rows).assign(ci=table_stats.CI, n_boot=N_BOOT, seed=SEED))


def _note_last(df: pd.DataFrame) -> pd.DataFrame:
    """``df`` with ``ci_note`` its last column: the columns before it stay where they were."""
    return df[[c for c in df.columns if c != "ci_note"] + ["ci_note"]]


def wilcoxon_p(diff: np.ndarray) -> float:
    """The two-sided Wilcoxon signed-rank p of paired differences: 1 when every one
    is 0 (nothing differs)."""
    if not np.any(diff):
        return 1.0
    return float(wilcoxon(diff).pvalue)


def paired(scores: pd.DataFrame, other: pd.DataFrame) -> pd.DataFrame:
    """Each measure's mean difference, image by image (``scores`` minus ``other``,
    matched on the truth image: its ``truth_path`` when given, else its name), with its percentile-bootstrap interval and the
    Wilcoxon signed-rank p. ValueError when no image was scored by both."""
    on = TRUTH_PATH if TRUTH_PATH in scores else "truth"
    both = scores.merge(other, on=on, suffixes=("", "_other"))
    if both.empty:
        raise ValueError("the two segmentations share no scored ground truth image")
    rows = []
    for m in measures(scores):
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
    return _note_last(
        pd.DataFrame(rows).assign(
            test="Wilcoxon signed-rank", ci=table_stats.CI, n_boot=N_BOOT, seed=SEED
        )
    )


__all__ = [
    "ALL_IMAGES",
    "LABEL_SUFFIXES",
    "MEASURES",
    "MIN_BOOT_N",
    "TRUTH_PATH",
    "label_files",
    "PAIR_BY",
    "match_pairs",
    "match_stems",
    "run_conditions",
    "own_truths",
    "name_key",
    "paired",
    "prediction_root",
    "score",
    "summary",
]

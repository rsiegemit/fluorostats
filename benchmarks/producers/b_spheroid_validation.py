"""Produce results/b_spheroid_validation.csv — 3D nucleus instance F1 on three spheroid test sets.

A check on volumes the paper's pipelines were not built on, scored per volume by
``validate.instance_f1`` at IoU 0.5 against the 3D instance annotation. Datasets, each reported
on its own: HT-29 spheroid (3 patches of one specimen: n = 1 specimen), CellTouch LSS (2 volumes),
CellTouch MaCS test (3 volumes). Layout, sources and licences in ``spheroid.py``.

Pipelines (watershed rows on the raw-Otsu mask, as ``b_clustering_curve``):
  - ``fluorostats(raw Otsu+CC)``, ``fluorostats(denoised Otsu+CC)``: ``common``'s, ``min_size`` 30 voxels.
  - ``fluorostats_watershed (calibrated)``: the BBBC024 seeding (``min_distance`` 6, chosen there in voxel
    units) carried over unchanged with ``sampling`` = the volume's (z, y, x) µm, so 6 µm. The untuned
    headline.
  - ``fluorostats_watershed (voxel units)``: ``b_clustering_curve``'s call literally (no ``sampling``).
  - ``fluorostats_watershed (tuned on separate spheroids: MaCS train/val)``: the one setting
    ``b_spheroid_tuning`` selected on the MaCS train/val volumes, frozen and applied unchanged here.
  - ``fluorostats_watershed (+ candidate features, tuned on separate spheroids)``: that setting plus the
    combination of ``spheroid.FEATURES`` (seeding, depth correction, local thresholding) that
    ``b_spheroid_tuning_features`` selected on the same volumes, frozen the same way.
  - ``fluorostats_watershed (min_distance tuned on this dataset)``: the best ``min_distance`` of
    ``TUNED_GRID_UM`` scored on the very volumes it is reported on (everything else as the calibrated
    row: Otsu, 30 voxels). Not a held-out result, and not an upper bound for the other rows, which
    change more than ``min_distance``.
  - ``Cellpose 3D nuclei``: predictions of ``cluster/spheroid_cellpose_infer.py`` under
    ``$FLUOROSTATS_DATA/spheroid/cellpose`` (GPU, optional).

Per volume: precision, recall, object count against the annotated count, and the same score in
thirds of z (f1_z1 the lowest z index). A third holds the objects (prediction and annotation alike)
whose centroid lies in it, whole, so an object cut by a third's edge is not scored as a fragment; a
third without annotated nuclei has no F1. ``f1_iou50_90`` is the mean F1 over IoU 0.50, 0.55, ..., 0.90.
Wall-clock seconds are single runs on the machine in run.json (``device``: CPU or GPU); the candidate-features
row spreads its top-hat over ``TOPHAT_WORKERS`` processes, so its seconds are not one core's.
"""
from __future__ import annotations

import json
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd
import tifffile

from common import (DENOISED_OTSU_CC, RAW_OTSU_CC, RESULTS, SMALL_OBJECT_RULE, denoised_otsu_cc, raw_otsu_cc,
                    require, write_table)
from fluorostats.validate import instance_f1, match_instances
from spheroid import (MIN_SIZE, PAPER_MIN_DISTANCE, ROOT, celltouch_volumes, ht29_volumes, load, segment,
                      watershed)

IOU = 0.5
IOU_GRID = np.arange(0.5, 0.9001, 0.05)   # the mean-F1 range of the CellTouch paper (grid step assumed)
N_THIRDS = 3
TUNED_GRID_UM = (0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0, 8.0)   # candidates of the "tuned on this dataset" row
WS_CAL = "fluorostats_watershed (calibrated)"
WS_VOX = "fluorostats_watershed (voxel units)"
WS_SEP = "fluorostats_watershed (tuned on separate spheroids: MaCS train/val)"
WS_FEAT = "fluorostats_watershed (+ candidate features, tuned on separate spheroids)"
WS_TUNED = "fluorostats_watershed (min_distance tuned on this dataset)"
# Cellpose 3D predictions of cluster/spheroid_cellpose_infer.py under ROOT/cellpose/<tag>/<dataset>/ (optional, GPU).
CELLPOSE = {"isotropic": "Cellpose 3D nuclei (BBBC024 call: isotropic voxels)",
            "calibrated": "Cellpose 3D nuclei (anisotropy from calibration)"}
# Processes of each dataset's min_distance sweep (memory: the MaCS test volumes are up to 300 M voxels).
TOPHAT_WORKERS = 16   # processes the candidate row's top-hat is spread over (one plane per task)
WORKERS = {"HT29": 8, "LSS": 4, "MaCS_test": 5}


def centroid_z(labels: np.ndarray) -> np.ndarray:
    """Mean z index of each label 0..max (NaN for absent labels), one plane at a time."""
    n = int(labels.max()) + 1
    total, count = np.zeros(n), np.zeros(n)
    for z, plane in enumerate(labels):
        c = np.bincount(plane.ravel(), minlength=n)
        total += z * c
        count += c
    with np.errstate(invalid="ignore", divide="ignore"):
        return total / count


def in_third(labels: np.ndarray, third: int) -> np.ndarray:
    """``labels`` with every object whose centroid is not in z-third ``third`` removed."""
    t = np.minimum(((np.nan_to_num(centroid_z(labels)) + 0.5) * N_THIRDS / labels.shape[0]).astype(int), N_THIRDS - 1)
    keep = t == third
    keep[0] = False
    return np.where(keep[labels], labels, 0)


def score(pred: np.ndarray, gt: np.ndarray) -> dict:
    s = instance_f1(pred, gt, IOU)
    row = {k: s[k] for k in ("f1", "precision", "recall", "mean_iou", "tp", "fp", "fn", "n_pred", "n_gt")}
    # Above IoU 0.5 a match is unique, so one matching at 0.5 gives the F1 at every stricter threshold.
    ious = np.array(match_instances(pred, gt, IOU)["matched_ious"])
    row["f1_iou50_90"] = float(np.mean([2 * (ious >= t).sum() / (s["n_pred"] + s["n_gt"]) for t in IOU_GRID]))
    for i in range(N_THIRDS):
        t = instance_f1(in_third(pred, i), in_third(gt, i), IOU)
        # a third with no annotated nucleus has no F1 (instance_f1 would call an empty-vs-empty third 1.0)
        row.update({f"f1_z{i + 1}": t["f1"] if t["n_gt"] else float("nan"),
                    f"n_gt_z{i + 1}": t["n_gt"], f"n_pred_z{i + 1}": t["n_pred"]})
    return row


def timed(fn):
    t0 = time.perf_counter()
    out = fn()
    return out, time.perf_counter() - t0


def frozen_setting() -> tuple[dict, float]:
    """The setting ``b_spheroid_tuning`` selected, and its mean F1 on the tuning tiles."""
    tab = pd.read_csv(require(RESULTS / "b_spheroid_tuning.csv"), dtype={"min_distance_um": str})
    r = tab[tab["selected"]].iloc[0]
    setting = {"method": r["method"], "sigma_um": float(r["sigma_um"]), "min_size_um3": float(r["min_size_um3"]),
               "min_distance_um": None if r["min_distance_um"] == "cc" else float(r["min_distance_um"])}
    return setting, float(r["mean_F1"])


def frozen_features(sep: dict) -> tuple[dict, float]:
    """``sep`` plus the combination of candidate features ``b_spheroid_tuning_features`` selected, and its
    mean F1 on the tuning tiles."""
    tab = pd.read_csv(require(RESULTS / "b_spheroid_tuning_features.csv"))
    r = tab[tab["selected"]].iloc[0]
    return {**sep, "seeds": r["seeds"], "depth": r["depth"], "local": r["local"]}, float(r["mean_F1"])


def pipelines(img: np.ndarray, spacing: tuple[float, ...], sep: dict, feat: dict, tuned_um: float | None) -> dict:
    """``{name: (labels, seconds)}``; each pipeline is timed from the raw image."""
    runs = {RAW_OTSU_CC: lambda: raw_otsu_cc(img, MIN_SIZE),
            DENOISED_OTSU_CC: lambda: denoised_otsu_cc(img, MIN_SIZE),
            WS_CAL: lambda: watershed(img, PAPER_MIN_DISTANCE, spacing),
            WS_VOX: lambda: watershed(img, PAPER_MIN_DISTANCE),
            WS_SEP: lambda: segment(img, spacing, **sep),
            WS_FEAT: lambda: segment(img, spacing, **feat, workers=TOPHAT_WORKERS)}
    if tuned_um is not None:
        runs[WS_TUNED] = lambda: watershed(img, tuned_um, spacing)
    return {name: timed(fn) for name, fn in runs.items()}


def cellpose_predictions(vol: dict) -> tuple[dict, dict]:
    """``({name: (labels, seconds)}, {tag: versions.json})`` of the Cellpose predictions found for ``vol``."""
    found, versions = {}, {}
    for tag, name in CELLPOSE.items():
        path = ROOT / "cellpose" / tag / vol["dataset"] / f"{vol['image'].stem}.tif"
        if path.exists():
            record = json.loads((path.parent / "versions.json").read_text())
            found[name] = (tifffile.imread(path).astype(np.int32), record["volumes"][path.stem]["seconds"])
            # the weights' path and the command line are the machine's, not the record's
            versions[f"{tag}/{vol['dataset']}"] = {k: v for k, v in record.items() if k not in ("weights", "command")}
    return found, versions


def f1_at(task: tuple) -> float:
    vol, um = task
    img, gt = load(vol)
    return instance_f1(watershed(img, um, vol["spacing"]), gt, IOU)["f1"]


def tune(vols: list[dict], workers: int) -> tuple[float, dict]:
    """The ``TUNED_GRID_UM`` value with the best mean F1 over ``vols`` (ties: the smaller)."""
    with ProcessPoolExecutor(workers) as pool:
        f1 = np.array(list(pool.map(f1_at, [(v, um) for um in TUNED_GRID_UM for v in vols]))).reshape(len(TUNED_GRID_UM), -1)
    mean_f1 = dict(zip(TUNED_GRID_UM, f1.mean(axis=1).tolist()))
    for um, m in mean_f1.items():
        print(f"  tune min_distance {um} µm: mean F1 {m:.3f}", flush=True)
    return max(mean_f1, key=lambda u: (round(mean_f1[u], 6), -u)), mean_f1


def pooled(rows: list[dict]) -> dict:
    """Counts of ``rows`` (one pipeline, several volumes of one dataset) summed, F1 from the sums."""
    tp, fp, fn = (sum(r[k] for r in rows) for k in ("tp", "fp", "fn"))
    return {"dataset": rows[0]["dataset"], "volume": "all (counts summed)", "pipeline": rows[0]["pipeline"],
            "spacing_zyx_um": "", "shape_zyx": "", "tp": tp, "fp": fp, "fn": fn, "n_pred": tp + fp, "n_gt": tp + fn,
            "f1": 2 * tp / (2 * tp + fp + fn), "precision": tp / (tp + fp), "recall": tp / (tp + fn),
            "seconds": round(sum(r["seconds"] for r in rows), 2), "device": rows[0]["device"]}


def main():
    sep, sep_tuning_f1 = frozen_setting()
    feat, feat_tuning_f1 = frozen_features(sep)
    print(f"frozen setting (tuned on MaCS train/val, mean F1 {sep_tuning_f1:.3f}): {sep}", flush=True)
    print(f"frozen setting + features (mean F1 {feat_tuning_f1:.3f}): {feat}", flush=True)
    lss, lss_missing = celltouch_volumes("LSS")
    macs, macs_missing = celltouch_volumes("MaCS", "test", label="MaCS_test")
    for name, missing in (("LSS", lss_missing), ("MaCS test", macs_missing)):
        if missing:
            print(f"WARNING: {name} volumes not found, not scored: {missing}", flush=True)
    rows, tuned_params, cellpose_versions = [], {}, {}
    for name, vols in (("HT29", ht29_volumes()), ("LSS", lss), ("MaCS_test", macs)):
        tuned_um, mean_f1 = tune(vols, WORKERS[name])
        tuned_params[name] = {"chosen_um": tuned_um, "mean_f1_by_um": mean_f1}
        tuned_um = None if tuned_um == PAPER_MIN_DISTANCE else tuned_um   # the same run as the calibrated row
        ds_rows = []
        for vol in vols:
            img, gt = load(vol)
            dl, versions = cellpose_predictions(vol)
            cellpose_versions.update(versions)
            for pipe, (lab, seconds) in {**pipelines(img, vol["spacing"], sep, feat, tuned_um), **dl}.items():
                ds_rows.append({"dataset": name, "volume": vol["volume"], "pipeline": pipe,
                                "spacing_zyx_um": "/".join(f"{s:.4g}" for s in vol["spacing"]),
                                "shape_zyx": "x".join(map(str, img.shape)), **score(lab, gt),
                                "seconds": round(seconds, 2), "device": "GPU" if pipe in dl else "CPU"})
            print(f"done {name} {vol['volume']}", flush=True)
        rows += ds_rows
        rows += [pooled([r for r in ds_rows if r["pipeline"] == p]) for p in dict.fromkeys(r["pipeline"] for r in ds_rows)]
    df = pd.DataFrame(rows)
    rounded = ["f1", "precision", "recall", "mean_iou", "f1_iou50_90"] + [c for c in df if c.startswith("f1_z")]
    df[rounded] = df[rounded].round(3)
    write_table(df, "b_spheroid_validation",
                {"datasets": {"HT29": "Zenodo 11240362, 3 patches of one specimen (n = 1 specimen)",
                              "LSS": "Zenodo 24563346 LSS.zip, spacing from metadata.csv passed explicitly",
                              "MaCS_test": "Zenodo 24563346 MaCS.zip test volumes, spacing from metadata.csv"},
                 "volumes_not_found": {"LSS": lss_missing, "MaCS_test": macs_missing},
                 "min_size": MIN_SIZE, "small_object_rule": SMALL_OBJECT_RULE,
                 "watershed_paper_min_distance": PAPER_MIN_DISTANCE,
                 "watershed_calibrated_min_distance_unit": "µm (sampling = (z, y, x) µm)",
                 "tuned_on_separate_spheroids": {"table": "b_spheroid_tuning.csv", "setting": sep,
                                                 "mean_F1_on_tuning_tiles": sep_tuning_f1},
                 "tuned_features_on_separate_spheroids": {"table": "b_spheroid_tuning_features.csv", "setting": feat,
                                                          "mean_F1_on_tuning_tiles": feat_tuning_f1},
                 "iou_threshold": IOU, "scorer": "validate.instance_f1",
                 "z_thirds": "objects assigned whole by centroid z; none without annotated nuclei",
                 "tuned_row_grid_um": list(TUNED_GRID_UM), "tuned_row_selection": tuned_params,
                 "cellpose": cellpose_versions,
                 "seconds": "single run each; the device column says CPU (the machine of run.json) or GPU (Cellpose)"},
                timing=True)
    show = ["dataset", "volume", "pipeline", "f1", "precision", "recall", "n_pred", "n_gt", "f1_z1", "f1_z2", "f1_z3", "seconds"]
    print(df[[c for c in show if c in df]].to_string(index=False))


if __name__ == "__main__":
    main()

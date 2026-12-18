"""Produce results/b_dense_nuclei.csv (Table S6) — 3D nuclei on nine public sets of dense nuclei.

Also ``b_dense_nuclei_per_volume.csv`` (every volume x method) and ``b_dense_nuclei_depth.csv`` (HT-29 by
z-third). Scoring only: nothing here is tuned.

Methods:
  - ``fluorostats default``: ``fluorostats quant3d`` at its defaults.
  - ``fluorostats dense_nuclei preset``: ``quant3d --preset dense_nuclei`` as shipped (chosen on the
    CellTouch MaCS train/val volumes only: ``b_spheroid_tuning``, ``b_spheroid_tuning_features``,
    ``presets.py``).
  - ``fluorostats(raw Otsu+CC)``: ``common.raw_otsu_cc`` (Otsu on the raw image, objects of >= 30 voxels,
    connected components), the first row of the earlier spheroid check, computed in this process.
    The first two run the installed CLI (``REUSE_RUNS=1`` re-scores runs this same checkout made and kept
    under ``RUNS``, with their recorded seconds, instead of rerunning them), one process per volume (``--workers 1``, skeleton, overlays and plots off:
    they do not change the labels; ``--save-labels``); seconds are that process's wall clock on the machine
    in run.json, other volumes running beside it, so they are not one core's alone.
  - Baselines, re-scored here from stored label predictions made on a GPU elsewhere (``BASELINES``):
    ``StarDist-3D (ours)``, trained on the same MaCS train/val volumes; ``Cellpose 3D, tuned on MaCS``,
    the best of 20 settings declared beforehand, chosen on the same volumes (nuclei, calibrated diameter,
    cellprob -2); ``Cellpose 3D nuclei, as shipped`` with isotropic voxels (``cluster/
    spheroid_cellpose_infer.py`` with anisotropy 1) and with the anisotropy of the calibration. A set a
    baseline was not run on has no row for it.

Sets (``SETS``), data under ``$FLUOROSTATS_DATA/dense_nuclei/<set>/``: ``images/<stem>.tif`` (one nucleus
channel, (z, y, x)) and ``masks/<stem>.tif`` (3D instance labels) or ``points/<stem>.csv`` (nucleus
centres, columns axis-0..2 = z, y, x in voxels); NIS3D also ``conf/<stem>.tif``. Voxel size (z, y, x) µm
as given in ``SETS`` (passed to quant3d), or the file's own (HT-29).
  HT29          Bruch et al. 2025, Zenodo 11240362 (CC BY 4.0): the 3 annotated patches (one specimen).
  LSS, MaCS_test CellTouch, Grexa et al., Zenodo 24563346 (CC BY-NC 4.0): the 2 LSS volumes and the 3
                MaCS test volumes (MaCS: the nucleus plane, channel 2 of the last axis, of each RGB file).
  LSFM          Van De Looverbosch et al. 2025, Zenodo 11636385 (newest version 14138806, same data files;
                CC BY 4.0): the 18 SH-SY5Y test patches (centroids).
  Platynereis, Mouse_skull  EmbedSeg (Lalit et al., MIDL 2021, PMLR 143:399-415; GitHub release v0.1.0,
                CC BY-NC 4.0 repository licence) Platynereis-Nuclei-CBG test (2) and Mouse-Skull-Nuclei-CBG
                test (1).
  BlastoSPIM1   BlastoSPIM 1.0 test set, modified-SNR volumes (30), from the project website's zips
                (also deposited CC0 at Figshare+, doi 10.25452/figshare.plus.26540593.v1).
  NIS3D_zf1     NIS3D, Zenodo 11456029 (CC BY 4.0), Zebrafish_1 (1); truth in its undefined regions
                (conf 1) removed and predictions mostly inside them dropped.
  Organoids     Kok, Zheng et al. (preprint, Research Square doi 10.21203/rs.3.rs-5452594/v1), Zenodo
                21320892 (CC BY 4.0): 29 SiR-DNA volumes (3 organoids, every 10th frame), OrganoidTracker
                nucleus centres of crypt cells only.

Scoring: instance sets by ``validate.match_instances`` at IoU 0.5 (F1 at 0.5, and ``strict`` = the mean
F1 over IoU 0.50, 0.55, ..., 0.90); LSFM and Organoids by a centroid rule (a truth point matches the
object its voxel lies in, one-to-one, greedy by centroid-to-point distance in µm). For Organoids only
crypt cells are annotated, so an unmatched object counts as a false positive only when its centroid
lies inside the convex hull of the volume's truth points: precision and F1 there are lower bounds.
Per set the table gives counts pooled over volumes and the mean over volumes (with a 95% percentile
bootstrap interval over volumes, 10000 resamples, seed 0, when a set has more than one); ``convention``
names the one Table S6 prints (pooled for the sets scored as such in the spheroid check, else mean).
Depth (HT-29): an object belongs to the z-third its centroid lies in (third 1 = lowest z), prediction
and annotation alike, and is scored there whole.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import NamedTuple

import numpy as np
import pandas as pd
import tifffile
from scipy import ndimage as ndi
from scipy.spatial import Delaunay

import fluorostats
from common import DATA, RAW_OTSU_CC, git_commit, raw_otsu_cc, require, write_table
from fluorostats.validate import match_instances

ROOT = DATA / "dense_nuclei"
BASE_ROOT = DATA / "dense_nuclei_baselines"   # <method dir>/<set>/<stem>.tif (+ <stem>.json {"seconds"})
RUNS = DATA / "dense_nuclei_runs"             # quant3d outputs (labels), kept for the figure
IOU_GRID = np.round(np.arange(0.5, 0.9001, 0.05), 2)
N_THIRDS = 3
DEPTH_SETS = ("HT29",)
DEFAULT, PRESET = "fluorostats default", "fluorostats dense_nuclei preset"
RAW_OTSU = RAW_OTSU_CC   # common's raw Otsu + connected components, the spheroid check's first row
RAW_MIN_SIZE = 30        # voxels, as that row (b_clustering_curve's)
BASELINES = {"stardist3d": "StarDist-3D (ours)",
             "cellpose_tuned": "Cellpose 3D, tuned on MaCS",
             "cellpose_shipped_isotropic": "Cellpose 3D nuclei, as shipped (isotropic voxels)",
             "cellpose_shipped_calibrated": "Cellpose 3D nuclei, as shipped (anisotropy from calibration)"}


class Set(NamedTuple):
    kind: str                                   # "instance", "centroid" or "hull" (centroids, sparse truth)
    spacing: tuple[float, float, float] | None  # (z, y, x) µm; None = the file's
    convention: str                             # "pooled" or "mean"
    channel: int | None = None                  # nucleus plane of the last axis of an RGB file


SETS = {
    "HT29": Set("instance", None, "pooled"),
    "LSS": Set("instance", (3.7, 0.14370117, 0.14370117), "pooled"),
    "MaCS_test": Set("instance", (3.7, 0.14370117, 0.14370117), "pooled", channel=2),
    "LSFM": Set("centroid", (1.9999, 0.3594, 0.3594), "pooled"),
    "Platynereis": Set("instance", (2.031, 0.406, 0.406), "mean"),
    "Mouse_skull": Set("instance", (0.2, 0.073, 0.073), "mean"),
    "BlastoSPIM1": Set("instance", (2.0, 0.208, 0.208), "mean"),
    "NIS3D_zf1": Set("instance", (2.5, 0.43, 0.43), "mean"),
    "Organoids": Set("hull", (2.0, 0.38, 0.38), "mean"),
}


def stems(name: str) -> list[str]:
    return sorted(p.stem for p in require(ROOT / name / "images").glob("*.tif"))


def read_image(name: str, stem: str) -> np.ndarray:
    img = tifffile.imread(ROOT / name / "images" / f"{stem}.tif")
    c = SETS[name].channel
    return img[..., c] if c is not None else img


def run_quant3d(name: str, stem: str, method: str) -> tuple[np.ndarray, float, str]:
    """(labels, wall seconds, voxel size the run used) of one ``quant3d`` run on one volume."""
    s = SETS[name]
    out = RUNS / ("preset" if method == PRESET else "default") / name / stem
    if os.environ.get("REUSE_RUNS") == "1" and (out / "seconds.json").exists():
        # a run of this same checkout kept from before (checked below), so a re-scoring need not rerun it
        labels, vox = finished(out, stem)
        return labels, json.loads((out / "seconds.json").read_text())["seconds"], vox
    shutil.rmtree(out, ignore_errors=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        src = ROOT / name / "images" / f"{stem}.tif"
        if s.channel is None:
            os.symlink(src.resolve(), f"{tmp}/{stem}.tif")
        else:
            tifffile.imwrite(f"{tmp}/{stem}.tif", read_image(name, stem))
        cmd = [sys.executable, "-m", "fluorostats", "quant3d", "--input", tmp, "--output", str(out),
               "--save-labels", "--no-skeleton", "--no-overlays", "--no-plots", "--workers", "1"]
        if s.spacing:
            cmd += ["--pixel-size-um", str(s.spacing[2]), "--z-step-um", str(s.spacing[0])]
        if method == PRESET:
            cmd += ["--preset", "dense_nuclei"]
        # the CLI runs the library this producer imported, not another one installed
        env = {**os.environ, "PYTHONPATH": os.pathsep.join([str(Path(fluorostats.__file__).parents[1]),
                                                            os.environ.get("PYTHONPATH", "")])}
        t0 = time.perf_counter()
        done = subprocess.run(cmd, capture_output=True, text=True, env=env)
        sec = time.perf_counter() - t0
    if done.returncode:
        raise SystemExit(f"quant3d failed on {name}/{stem}:\n{done.stdout[-2000:]}\n{done.stderr[-2000:]}")
    (out / "seconds.json").write_text(json.dumps({"seconds": sec}))
    labels, vox = finished(out, stem)
    return labels, sec, vox


def finished(out: Path, stem: str) -> tuple[np.ndarray, str]:
    """(labels, voxel size) of a finished quant3d run, which must have run this checkout's fluorostats."""
    ran = json.loads((out / "run_config.json").read_text())["_environment"]["fluorostats_commit"]
    if str(ran)[:7] != git_commit()[:7]:
        raise SystemExit(f"quant3d ran fluorostats {ran}, not this checkout's {git_commit()}")
    vox = str(pd.read_csv(out / "per_file.csv")["voxel_size_um"].iloc[0])
    return tifffile.imread(out / "labels" / f"{stem}.tif").astype(np.int32), vox


def truth(name: str, stem: str) -> np.ndarray:
    """Instance labels, or the (n, 3) centre points in voxels."""
    if SETS[name].kind == "instance":
        return tifffile.imread(ROOT / name / "masks" / f"{stem}.tif").astype(np.int32)
    return pd.read_csv(ROOT / name / "points" / f"{stem}.csv")[["axis-0", "axis-1", "axis-2"]].to_numpy(float)


def nis_rule(pred: np.ndarray, gt: np.ndarray, conf_path) -> tuple[np.ndarray, np.ndarray]:
    """NIS3D's undefined regions (conf == 1): truth there removed, predictions mostly inside dropped."""
    und = tifffile.imread(conf_path) == 1
    gt = np.where(np.isin(gt, np.unique(gt[und])), 0, gt)
    ps, pu = np.bincount(pred.ravel()), np.bincount(pred[und].ravel(), minlength=int(pred.max()) + 1)
    drop = np.flatnonzero(pu > ps / 2)
    return np.where(np.isin(pred, drop[drop > 0]), 0, pred), gt


def centroid_match(lab: np.ndarray, pts: np.ndarray, vox, hull: bool) -> dict:
    """Centroid rule (module docstring): tp, n_gt, n_pred and the objects scored (all, or with ``hull``
    the matched ones plus the unmatched whose centroid lies inside the truth points' convex hull)."""
    ids = np.unique(lab)
    ids = ids[ids > 0]
    idx = np.clip(np.round(pts).astype(int), 0, np.array(lab.shape) - 1)
    hit = lab[tuple(idx.T)]
    cents = dict(zip(ids, ndi.center_of_mass(np.ones_like(lab), lab, ids))) if len(ids) else {}
    pairs = sorted((float(np.linalg.norm((np.array(cents[h]) - p) * np.array(vox))), i, h)
                   for i, (h, p) in enumerate(zip(hit, pts)) if h > 0)
    used_p, used_o = set(), set()
    for _, i, h in pairs:
        if i not in used_p and h not in used_o:
            used_p.add(i)
            used_o.add(h)
    scored = len(ids)
    if hull:
        rest = [cents[h] for h in ids if h not in used_o]
        inside = Delaunay(pts * np.array(vox)).find_simplex(np.array(rest) * np.array(vox)) >= 0 if rest else []
        scored = len(used_o) + int(np.sum(inside))
    return {"tp": len(used_p), "n_gt": len(pts), "n_pred": len(ids), "n_pred_scored": scored, "ious": None}


def instance_counts(pred: np.ndarray, gt: np.ndarray) -> dict:
    m = match_instances(pred, gt, 0.5)
    return {"tp": int(m["tp"]), "n_gt": int(m["n_gt"]), "n_pred": int(m["n_pred"]),
            "n_pred_scored": int(m["n_pred"]), "ious": np.asarray(m["matched_ious"], float)}


def f1(c: dict) -> float:
    d = c["n_pred_scored"] + c["n_gt"]
    return 2 * c["tp"] / d if d else float("nan")


def strict(c: dict) -> float:
    d = c["n_pred_scored"] + c["n_gt"]
    if c["ious"] is None or not d:
        return float("nan")
    return float(np.mean([2 * (c["ious"] >= t).sum() / d for t in IOU_GRID]))


def centroid_z(labels: np.ndarray) -> np.ndarray:
    """Mean z index of each label 0..max (NaN for absent labels)."""
    n = int(labels.max()) + 1
    total, count = np.zeros(n), np.zeros(n)
    for z, plane in enumerate(labels):
        c = np.bincount(plane.ravel(), minlength=n)
        total += z * c
        count += c
    with np.errstate(invalid="ignore", divide="ignore"):
        return total / count


def in_third(labels: np.ndarray, third: int) -> np.ndarray:
    """``labels`` keeping only the objects whose centroid lies in z-third ``third`` (0 = lowest z)."""
    t = np.minimum(((np.nan_to_num(centroid_z(labels)) + 0.5) * N_THIRDS / labels.shape[0]).astype(int),
                   N_THIRDS - 1)
    keep = t == third
    keep[0] = False
    return np.where(keep[labels], labels, 0)


def score(name: str, stem: str, pred: np.ndarray) -> tuple[dict, list[dict]]:
    """(counts of one volume, its depth rows)."""
    s, gt = SETS[name], truth(name, stem)
    if s.kind != "instance":
        vox = s.spacing
        return centroid_match(pred, gt, vox, s.kind == "hull"), []
    pred = pred.reshape(gt.shape) if pred.size == gt.size else pred
    if pred.shape != gt.shape:
        raise SystemExit(f"{name}/{stem}: prediction {pred.shape} and truth {gt.shape} differ")
    conf = ROOT / name / "conf" / f"{stem}.tif"
    if conf.exists():
        pred, gt = nis_rule(pred, gt, conf)
    depth = []
    if name in DEPTH_SETS:
        for i in range(N_THIRDS):
            c = instance_counts(in_third(pred, i), in_third(gt, i))
            depth.append({"third": i + 1, **{k: c[k] for k in ("tp", "n_pred", "n_gt")}})
    return instance_counts(pred, gt), depth


def one(job: tuple[str, str, str]) -> dict:
    name, stem, method = job
    if method in (DEFAULT, PRESET):
        pred, sec, vox = run_quant3d(name, stem, method)
    elif method == RAW_OTSU:
        img = read_image(name, stem).astype(np.float32)
        t0 = time.perf_counter()
        pred, vox = raw_otsu_cc(img, RAW_MIN_SIZE).astype(np.int32), ""
        sec = time.perf_counter() - t0
    else:
        key = next(k for k, v in BASELINES.items() if v == method)
        p = BASE_ROOT / key / name / f"{stem}.tif"
        pred, vox = tifffile.imread(p).astype(np.int32), ""
        meta = p.with_suffix(".json")
        sec = json.loads(meta.read_text()).get("seconds", np.nan) if meta.exists() else np.nan
    c, depth = score(name, stem, pred)
    row = {"set": name, "volume": stem, "method": method, "seconds": sec, "voxel_size_um": vox,
           **{k: c[k] for k in ("tp", "n_pred", "n_pred_scored", "n_gt")}, "f1_50": f1(c), "strict": strict(c),
           "_ious": c["ious"]}
    print(name, stem, method, round(row["f1_50"], 4), flush=True)
    return {"row": row, "depth": [{"volume": stem, "method": method, **d} for d in depth]}


def jobs() -> list[tuple[str, str, str]]:
    out = []
    for name in SETS:
        for stem in stems(name):
            out += [(name, stem, DEFAULT), (name, stem, PRESET), (name, stem, RAW_OTSU)]
            out += [(name, stem, v) for k, v in BASELINES.items() if (BASE_ROOT / k / name / f"{stem}.tif").exists()]
    # the largest volumes first, so the pool does not end on one of them
    size = {(n, s): (ROOT / n / "images" / f"{s}.tif").stat().st_size for n, s, _ in out}
    return sorted(out, key=lambda j: -size[j[:2]])


def boot_ci(v: np.ndarray, rng) -> tuple[float, float]:
    if len(v) < 2:
        return float("nan"), float("nan")
    b = v[rng.integers(0, len(v), (10000, len(v)))].mean(1)
    lo, hi = np.percentile(b, [2.5, 97.5])
    return float(lo), float(hi)


def summary(per: pd.DataFrame, ious: dict) -> pd.DataFrame:
    rng, out = np.random.default_rng(0), []
    for (name, method), g in per.groupby(["set", "method"], sort=False):
        pooled = {k: int(g[k].sum()) for k in ("tp", "n_pred", "n_pred_scored", "n_gt")}
        all_ious = None if SETS[name].kind != "instance" else np.concatenate([ious[(name, v, method)] for v in g.volume])
        lo, hi = boot_ci(g.f1_50.to_numpy(), rng)
        out.append({"set": name, "method": method, "n_volumes": len(g), "convention": SETS[name].convention,
                    "f1_50": f1(pooled) if SETS[name].convention == "pooled" else g.f1_50.mean(),
                    "strict": strict({**pooled, "ious": all_ious}) if SETS[name].convention == "pooled"
                    else g.strict.mean(),
                    "f1_50_pooled": f1(pooled), "strict_pooled": strict({**pooled, "ious": all_ious}),
                    "f1_50_mean": g.f1_50.mean(), "f1_50_mean_lo": lo, "f1_50_mean_hi": hi,
                    "strict_mean": g.strict.mean(), **pooled,
                    "precision": pooled["tp"] / pooled["n_pred_scored"] if pooled["n_pred_scored"] else np.nan,
                    "recall": pooled["tp"] / pooled["n_gt"], "pred_over_gt": pooled["n_pred"] / pooled["n_gt"],
                    "seconds_per_volume": g.seconds.mean()})
    return pd.DataFrame(out)


def depth_table(rows: list[dict]) -> pd.DataFrame:
    d = pd.DataFrame(rows)
    pooled = d.groupby(["method", "third"], sort=False)[["tp", "n_pred", "n_gt"]].sum().reset_index().assign(volume="pooled")
    d = pd.concat([d, pooled], ignore_index=True)
    d["f1_50"] = [2 * r.tp / (r.n_pred + r.n_gt) if r.n_gt else np.nan for r in d.itertuples()]
    return d[["method", "volume", "third", "n_gt", "n_pred", "tp", "f1_50"]]


def main() -> None:
    js = jobs()
    with ProcessPoolExecutor(int(os.environ.get("WORKERS", 16))) as pool:
        res = list(pool.map(one, js))
    per = pd.DataFrame([r["row"] for r in res])
    ious = dict(zip(zip(per.set, per.volume, per.method), per["_ious"]))
    per = per.drop(columns="_ious")
    order = {m: i for i, m in enumerate([PRESET, DEFAULT, RAW_OTSU, *BASELINES.values()])}
    sets_order = {n: i for i, n in enumerate(SETS)}
    per = per.sort_values(["set", "method", "volume"], key=lambda c: c.map(sets_order) if c.name == "set"
                          else (c.map(order) if c.name == "method" else c), kind="stable")
    params = {"sets": {n: s._asdict() for n, s in SETS.items()}, "methods": [DEFAULT, PRESET, RAW_OTSU, *BASELINES.values()],
              "raw_otsu_cc_min_size_voxels": RAW_MIN_SIZE,
              "quant3d_args": "--save-labels --no-skeleton --no-overlays --no-plots --workers 1 "
                              "[--pixel-size-um X --z-step-um Z] [--preset dense_nuclei]",
              "iou": 0.5, "strict_iou_grid": IOU_GRID.tolist(), "bootstrap": {"resamples": 10000, "seed": 0},
              "workers": int(os.environ.get("WORKERS", 16)),
              "baselines": "stored predictions under $FLUOROSTATS_DATA/dense_nuclei_baselines, re-scored"}
    write_table(per, "b_dense_nuclei_per_volume", params, timing=True)
    sm = summary(per, ious)
    sm = sm.sort_values(["set", "method"], key=lambda c: c.map(sets_order) if c.name == "set" else c.map(order))
    write_table(sm, "b_dense_nuclei", params, timing=True)
    write_table(depth_table([d for r in res for d in r["depth"]]), "b_dense_nuclei_depth",
                {**params, "depth_sets": list(DEPTH_SETS), "thirds": N_THIRDS})
    print(sm[["set", "method", "convention", "f1_50", "strict", "n_volumes"]].round(4).to_string(index=False))


if __name__ == "__main__":
    main()

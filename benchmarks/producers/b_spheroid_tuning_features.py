"""Produce results/b_spheroid_tuning_features.csv — candidate features, tuned on the same separate spheroids.

Second stage of the honest-tuning protocol. Starting from the setting ``b_spheroid_tuning`` selected
(threshold method, denoise sigma, minimum size and ``min_distance`` stay fixed at it), the full factorial
of ``spheroid.FEATURES`` (declared before it was run; prototypes, not in ``src/``) is scored on the same
MaCS train/val tiles: seeding (the library's distance peaks with and without the volume's spacing as
sampling, LoG blob seeds, h-maxima seeds), the library's depth-attenuation correction, and local
thresholding (top-hat background subtraction, adaptive threshold). The combination with the highest mean
3D instance F1 (IoU 0.5) is selected, the first in grid order on ties (the stage-1 behaviour is first, so
it stays when nothing beats it), and frozen. The shipped ``dense_nuclei`` preset is it plus a refinement of the split's objects
chosen later on tiles of the same volumes (``presets.py``); ``b_dense_nuclei`` scores the preset once on
volumes that took no part in the choice. One row per combination: the mean F1 and the F1 of each tile.
"""
from __future__ import annotations

import itertools
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

from common import RESULTS, require, write_table
from fluorostats.validate import instance_f1
from spheroid import FEATURES, foreground, instances, tuning_tiles

IOU = 0.5
WORKERS = int(os.environ.get("FLUOROSTATS_WORKERS", 16))


def f1s_for(task: tuple) -> dict:
    """F1 of every seeding for one tile, depth correction and local step."""
    img, gt, spacing, base, depth, local = task
    mask, cut = foreground(img, spacing, base["method"], base["sigma_um"], depth, local)
    return {s: instance_f1(instances(mask, cut, spacing, base["min_size_um3"], base["min_distance_um"], s), gt, IOU)["f1"]
            for s in FEATURES["seeds"]}


def stage1_setting() -> dict:
    tab = pd.read_csv(require(RESULTS / "b_spheroid_tuning.csv"), dtype={"min_distance_um": str})
    r = tab[tab["selected"]].iloc[0]
    if r["min_distance_um"] == "cc":
        raise SystemExit("stage 1 selected connected components: there is no split to take seeds for")
    return {"method": r["method"], "sigma_um": float(r["sigma_um"]), "min_size_um3": float(r["min_size_um3"]),
            "min_distance_um": float(r["min_distance_um"])}


def main():
    base, tiles = stage1_setting(), tuning_tiles()
    combos = list(itertools.product(FEATURES["seeds"], FEATURES["depth"], FEATURES["local"]))   # defaults first
    tasks = [(t["img"], t["gt"], t["spacing"], base, d, loc) for t in tiles
             for d, loc in itertools.product(FEATURES["depth"], FEATURES["local"])]
    with ProcessPoolExecutor(WORKERS) as pool:
        out = list(pool.map(f1s_for, tasks))
    per_combo: dict[tuple, list[float]] = {}
    for (_, _, _, _, d, loc), res in zip(tasks, out):
        for s, f1 in res.items():
            per_combo.setdefault((s, d, loc), []).append(f1)
    df = pd.DataFrame([{"seeds": s, "depth": d, "local": loc, "mean_F1": float(np.mean(per_combo[(s, d, loc)])),
                        **{f"f1_tile{i + 1}": x for i, x in enumerate(per_combo[(s, d, loc)])}} for s, d, loc in combos])
    df["selected"] = False
    df.loc[df["mean_F1"].idxmax(), "selected"] = True   # first maximum: the stage-1 behaviour wins ties
    chosen = df[df["selected"]].iloc[0]
    scores = [c for c in df if c == "mean_F1" or c.startswith("f1_tile")]
    df[scores] = df[scores].round(4)
    axes, mean = list(FEATURES), {c: float(np.mean(f)) for c, f in per_combo.items()}
    one_at_a_time = {k: {v: mean[tuple(v if a == k else FEATURES[a][0] for a in axes)] for v in vals}
                     for k, vals in FEATURES.items()}
    best_with = {k: {v: max(m for c, m in mean.items() if c[axes.index(k)] == v) for v in vals}
                 for k, vals in FEATURES.items()}
    write_table(df, "b_spheroid_tuning_features",
                {"base_setting_from_stage_1": base, "features": {k: list(v) for k, v in FEATURES.items()},
                 "n_combinations": len(df), "tuning_set": "CellTouch MaCS train + val tiles, as b_spheroid_tuning",
                 "selection": "highest mean F1 over the tiles, first in grid order on ties", "iou_threshold": IOU,
                 "mean_F1_one_candidate_at_a_time": one_at_a_time, "mean_F1_best_combination_with": best_with,
                 "chosen": {k: chosen[k] for k in ("seeds", "depth", "local")} | {"mean_F1": float(chosen["mean_F1"])}})
    print(df.sort_values("mean_F1", ascending=False).head(12).to_string(index=False))
    print("one at a time:", one_at_a_time)


if __name__ == "__main__":
    main()

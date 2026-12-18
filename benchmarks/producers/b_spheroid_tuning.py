"""Produce results/b_spheroid_tuning.csv — one segmentation setting tuned on separate spheroids.

The author's honest-tuning protocol for the spheroid check: ``spheroid.GRID`` (threshold method,
denoise sigma, minimum object size, watershed ``min_distance``; 5 x 3 x 3 x 5 = 225 settings,
declared before this was run) is scored on the CellTouch MaCS train/val volumes (8 volumes of
HeLa / MRC-5, T-47D, 5-8F and mini spheroids) and the setting with the highest mean 3D instance F1
(IoU 0.5, ``validate.instance_f1``) is selected (ties: the first in grid order). It is frozen here;
``b_spheroid_tuning_features`` builds on it, and ``b_dense_nuclei`` scores the shipped ``dense_nuclei``
preset on volumes that took no part in the choice.

Each volume is tuned on one 384 x 384 px (xy, all z) tile: the tile of a 384-px grid holding the most
annotated nuclei (the first on ties), so a setting costs seconds rather than minutes on volumes of up
to 2048 x 2048 x 150. One row per setting: the mean F1 and the F1 of each tile.
Data: ``$FLUOROSTATS_DATA/spheroid`` (layout in ``spheroid.py``); needs ``MaCS/`` and ``metadata.csv``.
"""
from __future__ import annotations

import itertools
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

from common import write_table
from fluorostats.validate import instance_f1
from spheroid import GRID, TILE, foreground, instances, tuning_tiles

IOU = 0.5
WORKERS = int(os.environ.get("FLUOROSTATS_WORKERS", 16))


def f1s_for(task: tuple) -> dict:
    """F1 of every (min_size_um3, min_distance_um) of the grid for one tile, method and sigma."""
    img, gt, spacing, method, sigma_um = task
    mask, cut = foreground(img, spacing, method, sigma_um)
    return {(ms, md): instance_f1(instances(mask, cut, spacing, ms, md), gt, IOU)["f1"]
            for ms, md in itertools.product(GRID["min_size_um3"], GRID["min_distance_um"])}


def main():
    tiles = tuning_tiles()
    tasks = [(t["img"], t["gt"], t["spacing"], m, s) for t in tiles
             for m, s in itertools.product(GRID["method"], GRID["sigma_um"])]
    with ProcessPoolExecutor(WORKERS) as pool:
        out = list(pool.map(f1s_for, tasks))
    per_setting: dict[tuple, list[float]] = {}
    for (_, _, _, m, s), res in zip(tasks, out):
        for (ms, md), f1 in res.items():
            per_setting.setdefault((m, s, ms, md), []).append(f1)
    rows = []
    for m, s, ms, md in itertools.product(*GRID.values()):
        f1 = per_setting[(m, s, ms, md)]    # one per tile, in tile order
        rows.append({"method": m, "sigma_um": s, "min_size_um3": ms, "min_distance_um": "cc" if md is None else md,
                     "mean_F1": float(np.mean(f1)), **{f"f1_tile{i + 1}": x for i, x in enumerate(f1)}})
    df = pd.DataFrame(rows)
    df["selected"] = False
    df.loc[df["mean_F1"].idxmax(), "selected"] = True   # first maximum in grid order
    chosen = df[df["selected"]].iloc[0]
    scores = [c for c in df if c == "mean_F1" or c.startswith("f1_tile")]
    df[scores] = df[scores].round(4)
    write_table(df, "b_spheroid_tuning",
                {"grid": {k: [("cc" if x is None else x) for x in v] for k, v in GRID.items()},
                 "n_settings": len(df), "tuning_set": "CellTouch MaCS train + val (Zenodo 24563346)",
                 "tiles": [{"volume": t["volume"], "spacing_zyx_um": t["spacing"], "tile_origin_yx_px": t["origin_yx_px"],
                            "tile_px": TILE, "n_nuclei_in_tile": t["n_nuclei"]} for t in tiles],
                 "selection": "highest mean F1 over the tiles, first in grid order on ties", "iou_threshold": IOU,
                 "scorer": "validate.instance_f1", "denoise": "preprocess.denoise, sigma_um / xy_um px in-plane",
                 "threshold": "segment.binarize(opening='none', min_size=0)",
                 "chosen": {k: (chosen[k] if isinstance(chosen[k], str) else float(chosen[k]))
                            for k in ("method", "sigma_um", "min_size_um3", "min_distance_um", "mean_F1")}})
    print(df.sort_values("mean_F1", ascending=False).head(12).to_string(index=False))


if __name__ == "__main__":
    main()

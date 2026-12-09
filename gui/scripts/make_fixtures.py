"""Synthetic data for the GUI end-to-end tests.

    python gui/scripts/make_fixtures.py DEST

Fills the empty or missing folder DEST with the pytest GUI tree
(``tests/gui_data.make_tree``: conditions ``A``/``B``, a blank, a 2D image, a
manifest and a finished run) plus a two-condition experiment folder::

    experiment/Control/{blank,c1,c2}.tif
    experiment/Treated/{blank,t1,t2}.tif

and a three-condition folder for the folder analyses, one file of it not an image::

    quant/{Control,Treated,Mixed}/{c,t,m}{1,2}.tif, quant/Treated/broken.tif

and a per-sample results table for the table commands (statistics, figures)::

    tables/samples.csv: group (Control, Treated), sample, area_fraction, n_components
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "tests"))

import numpy as np  # noqa: E402
from gui_data import SHAPE, droplets, make_tree, write_stack  # noqa: E402

EXPERIMENT = {"Control": ("c1", "c2"), "Treated": ("t1", "t2")}


def make_experiment(root: Path) -> dict[str, str]:
    """Two conditions, each with a blank and two stacks; treated stacks are brighter."""
    paths: dict[str, str] = {}
    for i, (condition, labels) in enumerate(EXPERIMENT.items()):
        folder = root / "experiment" / condition
        folder.mkdir(parents=True)
        paths[f"{condition}/blank"] = write_stack(folder / "blank.tif", np.full(SHAPE, 100.0))
        for j, label in enumerate(labels):
            vol = droplets(seed=10 * i + j, factor=1.5 + 1.5 * i)
            paths[f"{condition}/{label}"] = write_stack(folder / f"{label}.tif", vol)
    return paths


QUANT = {"Control": ("c1", "c2"), "Treated": ("t1", "t2"), "Mixed": ("m1", "m2")}


def make_quant(root: Path) -> dict[str, str]:
    """A three-condition folder for the folder analyses (all-pairs tests), with one
    file that is not an image, so the run skips it and writes failures.csv."""
    paths: dict[str, str] = {}
    for i, (condition, labels) in enumerate(QUANT.items()):
        folder = root / "quant" / condition
        folder.mkdir(parents=True)
        for j, label in enumerate(labels):
            vol = droplets(seed=20 + 10 * i + j, factor=1.5 + i)
            paths[f"quant/{condition}/{label}"] = write_stack(folder / f"{label}.tif", vol)
    broken = root / "quant" / "Treated" / "broken.tif"
    broken.write_bytes(b"not a TIFF")
    paths["quant/broken"] = str(broken)
    return paths


def make_table(root: Path) -> dict[str, str]:
    """Four samples per group; Treated covers more area and has more pieces."""
    folder = root / "tables"
    folder.mkdir()
    rows = ["group,sample,area_fraction,n_components"]
    for g, (group, base) in enumerate((("Control", 0.20), ("Treated", 0.45))):
        rows += [
            f"{group},{group[0]}{i + 1},{base + 0.02 * i:.2f},{10 + 5 * g + i}" for i in range(4)
        ]
    table = folder / "samples.csv"
    table.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return {"tables/samples": str(table)}


def make_fixtures(dest: Path) -> dict[str, str]:
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        raise SystemExit(f"{dest} is not empty")
    return {**make_tree(dest), **make_experiment(dest), **make_quant(dest), **make_table(dest)}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    for name, path in make_fixtures(Path(sys.argv[1])).items():
        print(f"{name}: {path}")

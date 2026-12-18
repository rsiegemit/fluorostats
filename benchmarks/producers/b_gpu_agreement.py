"""Produce results/b_gpu_agreement.csv — every analysis on the CPU and on the GPU: time and agreement.

Each analysis (quant3d with objects, skeleton and saved labels; quant2d; viability; depth;
domains) runs on synthetic stacks of a realistic size (seeded: a tubular network, nuclei-like
Live/Dead cells, a decaying tracer with bright domains) and on the public cells3d stack
(skimage.data, nuclei channel), once with ``--device cpu`` and once with ``--device gpu``.
Every table and label image the two runs write is compared: ``discrete_mismatches`` counts
the values of integer, text and label columns (and label images) that differ, and of float
columns whose NaNs fall elsewhere; ``max_abs_diff`` / ``max_rel_diff`` are the largest
differences of the float values. Times are wall-clock seconds of the whole command (reading
and writing included; figures off, but depth always draws its own), the fastest of ``REPEATS`` runs, one stack at a time (--workers 1):
they depend on the machine, recorded in the .run.json.

Needs an NVIDIA GPU with ``pip install -e ".[gpu]"``. Run from the repo root::

    PYTHONPATH=src python benchmarks/producers/b_gpu_agreement.py [Z Y X]
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import tifffile
from click.testing import CliRunner
from scipy import ndimage as ndi

from common import write_table
from fluorostats import backend
from fluorostats.cli import cli

SHAPE = (64, 1024, 1024)  # z, y, x voxels of the synthetic stacks
XY_UM, Z_UM = 0.6, 2.0
REPEATS = 2


def _write(path: Path, vol: np.ndarray, axes: str = "ZYX") -> str:
    tifffile.imwrite(path, vol, imagej=True, resolution=(1 / XY_UM, 1 / XY_UM),
                     metadata={"spacing": Z_UM, "unit": "um", "axes": axes})
    return str(path)


def network(shape, seed: int) -> np.ndarray:
    """A random tubular network (dilated random walks), blurred, with noise; uint16."""
    rng = np.random.default_rng(seed)
    m = np.zeros(shape, bool)
    for _ in range(max(4, shape[1] * shape[2] // 6000)):
        p, d = rng.uniform(0, 1, 3) * shape, rng.normal(size=3)
        for _ in range(400):
            d = d + rng.normal(scale=0.3, size=3)
            d[0] *= 0.6
            d /= np.linalg.norm(d)
            p = p + 2 * d
            m[tuple(np.clip(p.astype(int), 0, np.array(shape) - 1))] = True
    img = ndi.gaussian_filter(ndi.binary_dilation(m, iterations=2).astype(np.float32) * 2000,
                              (0.7, 1.2, 1.2))
    img += rng.normal(150, 30, shape).astype(np.float32)
    return np.clip(img, 0, 65535).astype(np.uint16)


def cells(shape, n: int, seed: int, radius: float = 4.0) -> np.ndarray:
    """``n`` nuclei-like Gaussian blobs, some touching, with noise; float32."""
    rng = np.random.default_rng(seed)
    img = np.zeros(shape, np.float32)
    img[tuple((rng.uniform(0, 1, (n, 3)) * shape).astype(int).T)] = 1.0
    img = ndi.gaussian_filter(img, (radius / 3, radius, radius)) * (2 * np.pi * radius**2) * 1500
    return np.clip(img + rng.normal(100, 15, shape).astype(np.float32), 0, None)


def tracer(shape, lam_um: float, seed: int) -> np.ndarray:
    """A tracer decaying with depth (``lam_um``) with a dozen bright domains; float32."""
    rng = np.random.default_rng(seed)
    z = np.arange(shape[0])[:, None, None] * Z_UM
    vol = 1000 * np.exp(-z / lam_um) * (1 + 0.05 * rng.standard_normal(shape, dtype=np.float32))
    for _ in range(12):
        c = rng.uniform(0, 1, 3) * shape
        vol[tuple(slice(max(0, int(ci - r)), int(ci + r)) for ci, r in zip(c, (8, 40, 40)))] *= 2.5
    return (vol + 100).astype(np.float32)


def make_data(root: Path, shape=SHAPE) -> dict[str, list[str]]:
    """Write the synthetic stacks and manifests under ``root``; each analysis's command line
    (without --output and --device)."""
    for g, seed in (("A", 1), ("B", 2)):
        (root / "net" / g).mkdir(parents=True, exist_ok=True)
        (root / "img" / g).mkdir(parents=True, exist_ok=True)
        vol = network(shape, seed)
        _write(root / "net" / g / f"{g}1.tif", vol)
        tifffile.imwrite(root / "img" / g / f"{g}1.tif", vol.max(axis=0))
    n_live = shape[0] * shape[1] * shape[2] // 16000
    via = [{"label": f"v{i}", "path": _write(root / f"via{i}.tif", np.stack(
        [cells(shape, n_live, 10 + i), cells(shape, n_live // 5, 20 + i)], 1), "ZCYX")}
        for i in range(2)]
    blank = _write(root / "blank.tif", np.full(shape, 100, np.float32))
    groups = [{"name": g, "background": blank, "stacks": [
        {"label": f"{g}{i}", "path": _write(root / f"tracer_{g}{i}.tif", tracer(shape, lam, i))}
        for i in range(2)]} for g, lam in (("fast", 20.0), ("slow", 60.0))]
    manifests = {
        "viability": {"live_channel": 0, "dead_channel": 1, "count_method": "all",
                      "groups": [{"name": "g", "stacks": via}]},
        "depth": {"channel": 0, "surface": "detect", "groups": groups},
        "domains": {"params": {"background_sigma_um": 100.0}, "figures": False, "groups": groups},
    }
    for name, m in manifests.items():
        (root / f"{name}.json").write_text(json.dumps(m))
    quant = ["--no-plots", "--no-overlays", "--workers", "1"]
    return {
        "quant3d": ["quant3d", "--input", str(root / "net"), "--count-objects", "--save-labels", *quant],
        "quant2d": ["quant2d", "--input", str(root / "img"), *quant],
        **{name: [name, str(root / f"{name}.json"), "--workers", "1"] for name in manifests},
    }


def cells3d_data(root: Path) -> dict[str, list[str]]:
    """The public cells3d stack (skimage.data; 60 x 256 x 256, 0.29 x 0.26 x 0.26 µm), its
    nuclei channel measured as objects."""
    from skimage import data

    (root / "cells3d" / "nuclei").mkdir(parents=True, exist_ok=True)
    nuclei = data.cells3d()[:, 1]
    tifffile.imwrite(root / "cells3d" / "nuclei" / "cells3d.tif", nuclei, imagej=True,
                     resolution=(1 / 0.26, 1 / 0.26),
                     metadata={"spacing": 0.29, "unit": "um", "axes": "ZYX"})
    return {"quant3d": ["quant3d", "--input", str(root / "cells3d"), "--count-objects",
                        "--save-labels", "--no-plots", "--no-overlays", "--workers", "1"]}


def run(args: list[str], out: Path, device: str, repeats: int) -> float:
    """The fastest of ``repeats`` runs of ``fluorostats <args>`` on ``device``, in seconds."""
    best = float("inf")
    for _ in range(repeats):
        t = time.perf_counter()
        r = CliRunner().invoke(cli, [*args, "--output", str(out), "--device", device,
                                     "--overwrite"], catch_exceptions=False)
        if r.exit_code:
            raise SystemExit(f"{' '.join(args[:1])} on {device} failed:\n{r.output}")
        best = min(best, time.perf_counter() - t)
    return best


def compare(cpu: Path, gpu: Path) -> dict:
    """How the tables and label images of two output folders differ (module docstring)."""
    out = {"tables": 0, "values": 0, "discrete_mismatches": 0, "max_abs_diff": 0.0,
           "max_rel_diff": 0.0}
    for a in sorted(cpu.rglob("*.csv")):
        ta, tb = pd.read_csv(a), pd.read_csv(gpu / a.relative_to(cpu))
        assert list(ta.columns) == list(tb.columns) and len(ta) == len(tb), a.name
        out["tables"] += 1
        out["values"] += ta.size
        for col in ta.columns:
            x, y = ta[col], tb[col]
            if x.dtype.kind == "f" and y.dtype.kind == "f":
                nan = x.isna().to_numpy()
                out["discrete_mismatches"] += int((nan != y.isna().to_numpy()).sum())
                d = (x - y).abs().to_numpy()[~nan]
                if d.size:
                    rel = d / np.maximum(x.abs().to_numpy()[~nan], np.finfo(float).tiny)
                    out["max_abs_diff"] = max(out["max_abs_diff"], float(np.nanmax(d)))
                    out["max_rel_diff"] = max(out["max_rel_diff"], float(np.nanmax(rel)))
            else:
                same = (x == y) | (x.isna() & y.isna())
                out["discrete_mismatches"] += int((~same).sum())
    for a in sorted(cpu.rglob("*.tif")):  # saved label images
        la, lb = tifffile.imread(a), tifffile.imread(gpu / a.relative_to(cpu))
        out["tables"] += 1
        out["values"] += la.size
        out["discrete_mismatches"] += int((la != lb).sum())
    return out


def compare_all(data: dict[str, list[str]], out: Path, repeats: int = REPEATS,
                dataset: str = "synthetic") -> pd.DataFrame:
    """Each analysis of ``data`` on both devices: seconds, speed-up, agreement."""
    rows = []
    for name, args in data.items():
        times = {d: run(args, out / name / d, d, repeats) for d in ("cpu", "gpu")}
        rows.append({"dataset": dataset, "analysis": name, "cpu_s": round(times["cpu"], 2),
                     "gpu_s": round(times["gpu"], 2),
                     "speedup": round(times["cpu"] / times["gpu"], 2),
                     **compare(out / name / "cpu", out / name / "gpu")})
    return pd.DataFrame(rows)


def main(shape=SHAPE) -> None:
    if backend.gpu() is None:
        raise SystemExit(f"{backend.NO_GPU}: this table needs {backend.GPU_EXTRA}")
    work = Path("b_gpu_agreement_work").resolve()  # manifests name their stacks by full path
    table = pd.concat([
        compare_all(make_data(work / "data", shape), work / "out"),
        compare_all(cells3d_data(work / "data"), work / "out_cells3d", dataset="cells3d"),
    ])
    with backend.using("gpu"):
        device = backend.record()
    write_table(table, "b_gpu_agreement",
                {"shape_zyx": list(shape), "repeats": REPEATS, "workers": 1,
                 "cores_used": len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count(),
                 **device},
                timing=True)
    print(table.to_string(index=False))


if __name__ == "__main__":
    main(tuple(int(v) for v in sys.argv[1:4]) if len(sys.argv) > 1 else SHAPE)

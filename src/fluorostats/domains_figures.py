"""Per-stack figures for `domains_batch`: a QC overlay and a 3D reconstruction.

``<label>_qc.png`` shows three depths with domain outlines in magenta (the colour the
GUI reserves for what an analysis found) and tracer-depleted voxels in cyan, plus an
XZ section; ``<label>_3d.png`` is an isosurface of every domain on a micrometre grid
(`render3d.render_isosurface`).
"""

from __future__ import annotations

import re
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.colors import to_rgba
import numpy as np
from skimage.segmentation import find_boundaries

from .domains import DomainSegmentation
from .pubfig import save_figure
from .render3d import render_isosurface

# What an analysis found: the GUI's overlay ink (`--found` in gui/src/styles/tokens.css).
FOUND_COLOR = "#ff4fc4"
FOUND_RGBA = to_rgba(FOUND_COLOR)


def safe_name(label: str) -> str:
    """A file-name stem for a stack label (anything but letters, digits, ``.-_`` → ``_``)."""
    return re.sub(r"[^A-Za-z0-9._-]+", "_", label).strip("_") or "stack"


def write_stack_figures(
    out_dir: Path, label: str, volume: np.ndarray, seg: DomainSegmentation
) -> list[Path]:
    """Write the QC overlay and the 3D render for one stack; return their paths."""
    stem = Path(out_dir) / safe_name(label)
    qc, render = stem.with_name(stem.name + "_qc.png"), stem.with_name(stem.name + "_3d.png")
    _qc_figure(label, volume, seg, qc)
    _render_figure(label, seg, render)
    return [qc, render]


def _qc_figure(label: str, volume: np.ndarray, seg: DomainSegmentation, path: Path) -> None:
    vs = seg.voxel_size_um
    nz = volume.shape[0]
    zs = sorted({min(nz - 1, int(nz * f)) for f in (0.08, 0.2, 0.35)})
    hi = float(np.percentile(volume[seg.usable], 99.5)) if seg.usable.any() else float(volume.max())
    fig, axes = plt.subplots(1, len(zs) + 1, figsize=(4.4 * (len(zs) + 1), 4.4))
    for ax, z in zip(axes, zs):
        ax.imshow(volume[z], cmap="gray", vmin=0, vmax=hi or 1)
        _tint(ax, find_boundaries(seg.labels[z]), FOUND_RGBA)
        _tint(ax, seg.depleted[z], (0.0, 0.8, 0.8, 0.35))
        ax.set_title(f"z = {z * vs[0]:.0f} µm", fontsize=9)
        ax.axis("off")
    y = volume.shape[1] // 2
    xz = axes[-1]
    xz.imshow(volume[:, y, :], cmap="gray", vmin=0, vmax=hi or 1, aspect=vs[0] / vs[2])
    _tint(xz, find_boundaries(seg.labels[:, y, :]), FOUND_RGBA)
    xz.set_title("XZ section (depth ↓)", fontsize=9)
    xz.axis("off")
    fig.suptitle(f"{label}: domains (magenta), tracer-depleted (cyan)", fontsize=10)
    fig.tight_layout()
    save_figure(fig, {path: 110})


def _tint(ax, mask: np.ndarray, rgba: tuple[float, float, float, float]) -> None:
    overlay = np.zeros((*mask.shape, 4), np.float32)
    overlay[mask] = rgba
    ax.imshow(overlay)


def _render_figure(label: str, seg: DomainSegmentation, path: Path) -> None:
    fig = plt.figure(figsize=(6, 5))
    ax = fig.add_subplot(111, projection="3d")
    if seg.labels.any():
        render_isosurface(
            seg.labels > 0,
            voxel_size_um=seg.voxel_size_um,
            ax=ax,
            downsample=(1, 1, 1),
            smooth_iter=2,
            color=FOUND_COLOR,
            scalebar_um=200.0,
            title=label,
        )
    else:
        ax.set_title(f"{label}: no domains", fontsize=10)
    save_figure(fig, {path: 150}, bbox_inches="tight")


__all__ = ["safe_name", "write_stack_figures"]

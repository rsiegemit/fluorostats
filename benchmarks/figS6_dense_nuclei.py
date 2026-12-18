"""Figure S6 — dense nuclei: raw, annotation, fluorostats default and the dense_nuclei preset, one plane.

Rows: HT-29 (Bruch et al.), CellTouch MaCS test and the Kok/Zheng intestinal organoids. In each set the
volume shown is the one whose preset F1 is closest to the set's mean over volumes (the representative
volume, not the best); the plane is the middle z plane, or for the organoids, whose truth is sparse
centre points, the plane holding the most of them (points within one plane drawn). Planes wider than
512 px are cropped to the centre; the organoid plane to 256 px around its annotated points. F1 (IoU 0.5; organoids: the centroid rule's lower bound) and object
counts are those of the whole volume, read from ``results/b_dense_nuclei_per_volume.csv``; the labels
are the ones ``producers/b_dense_nuclei.py`` saved, so run it first. Usage::

    PYTHONPATH=src python benchmarks/figS6_dense_nuclei.py <output folder>
"""
import sys
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import tifffile
from matplotlib.colors import to_rgb
from scipy.ndimage import binary_dilation
from skimage.segmentation import find_boundaries

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "producers"))
import b_dense_nuclei as D  # noqa: E402
import figstyle as F  # noqa: E402
from figstyle import panel, scalebar  # noqa: E402

F.apply_style()
NAME = "spheroid_check"
CROP = 512
CROP_POINTS = 256   # px: the organoid crop, centred on the plane's annotated points
ROWS = (("HT29", "HT-29 spheroid"), ("MaCS_test", "CellTouch MaCS test"), ("Organoids", "intestinal organoid"))
OUTLINE = {"annotation": F.OKABE["orange"], D.DEFAULT: F.OKABE["sky"], D.PRESET: F.OKABE["green"]}
TITLES = ("raw", "annotation", "fluorostats default", "dense_nuclei preset")


def boundaries(ax, labels, rgb):
    b = find_boundaries(labels, mode="inner") & (labels > 0)
    if b.shape[-1] > 300:  # a 1-px line vanishes at print size on a wide crop
        b = binary_dilation(b)
    ov = np.zeros((*b.shape, 4))
    ov[b] = (*to_rgb(rgb), 1.0)
    ax.imshow(ov, interpolation="nearest")


def window(shape, size=CROP, centre=None):
    """A ``size`` square of the plane around ``centre`` (y, x; default the middle), kept inside it."""
    h, w = shape[-2:]
    cy, cx = centre if centre is not None else (h / 2, w / 2)
    y = int(np.clip(round(cy - size / 2), 0, max(h - size, 0)))
    x = int(np.clip(round(cx - size / 2), 0, max(w - size, 0)))
    return slice(y, y + size), slice(x, x + size)


def representative(per: pd.DataFrame, name: str) -> str:
    g = per[(per.set == name) & (per.method == D.PRESET)]
    return g.loc[(g.f1_50 - g.f1_50.mean()).abs().idxmin(), "volume"]


def row(per: pd.DataFrame, name: str, label: str) -> dict:
    stem = representative(per, name)
    img, gt = D.read_image(name, stem).astype(np.float32), D.truth(name, stem)
    labels = {m: tifffile.imread(D.RUNS / tag / name / stem / "labels" / f"{stem}.tif").reshape(img.shape)
              for m, tag in ((D.DEFAULT, "default"), (D.PRESET, "preset"))}
    if gt.ndim == 2:  # centre points: the plane holding most, cropped around them
        zs = np.round(gt[:, 0]).astype(int)
        z = int(np.bincount(zs[(zs >= 0) & (zs < img.shape[0])]).argmax())
        near = gt[np.abs(gt[:, 0] - z) <= 1]
        ys, xs = window(img.shape, CROP_POINTS, near[:, 1:].mean(0))
        pts = near[(near[:, 1] >= ys.start) & (near[:, 1] < ys.stop) & (near[:, 2] >= xs.start) & (near[:, 2] < xs.stop)]
        ann, n_note = pts[:, 1:] - [ys.start, xs.start], f"{len(gt)} centres"
    else:
        z = img.shape[0] // 2
        ys, xs = window(img.shape)
        ann, n_note = gt[z, ys, xs], f"{len(np.unique(gt)) - 1} nuclei"
    notes = [n_note]
    for m in (D.DEFAULT, D.PRESET):
        t = per[(per.set == name) & (per.volume == stem) & (per.method == m)].iloc[0]
        notes.append(f"F1 {'≥ ' if gt.ndim == 2 else ''}{t.f1_50:.2f}, {int(t.n_pred)} objects")
    vox = D.SETS[name].spacing[-1] if D.SETS[name].spacing else float(
        per[(per.set == name) & (per.volume == stem) & (per.method == D.PRESET)].voxel_size_um.iloc[0].strip("()").split(",")[-1])
    return {"name": label, "um_per_px": vox, "image": img[z, ys, xs], "annotation": ann, "points": gt.ndim == 2,
            "labels": {m: v[z, ys, xs] for m, v in labels.items()}, "notes": notes}


def draw(rows: list[dict], out: Path):
    fig, axes = plt.subplots(len(rows), 4, figsize=(F.TW, 0.27 * F.TW * len(rows) + 0.55))
    for r, p in enumerate(rows):
        for c, key in enumerate((None, "annotation", D.DEFAULT, D.PRESET)):
            ax = axes[r, c]
            ax.imshow(F.pubfig.imnorm(p["image"]), cmap="gray", interpolation="nearest")
            if key == "annotation" and p["points"]:
                ax.scatter(p["annotation"][:, 1], p["annotation"][:, 0], s=14, facecolors="none",
                           edgecolors=OUTLINE["annotation"], linewidths=0.7)
            elif key == "annotation":
                boundaries(ax, p["annotation"], OUTLINE[key])
            elif key:
                boundaries(ax, p["labels"][key], OUTLINE[key])
            F.image_axes(ax)
            if r == 0:
                ax.set_title(TITLES[c], fontsize=F.FS["label"], loc="center")
            if c:
                ax.set_xlabel(p["notes"][c - 1], fontsize=F.FS["annot"], labelpad=2)
        axes[r, 0].set_ylabel(p["name"], fontsize=F.FS["label"])
        bar_um = F.pubfig.scalebar_length(p["image"].shape[1] * p["um_per_px"])
        scalebar(axes[r, 0], bar_um / p["um_per_px"], f"{bar_um:g} µm")
        panel(axes[r, 0], "abc"[r], pad=(-14, 3))
    F.pubfig.tight_layout(fig, pad=0.4, rect=(0, 0.035, 1, 1))
    fig.text(0.5, 0.008, "One plane per volume; F1 (IoU 0.5; organoid: a lower bound) and object counts "
             "are for the whole volume.",
             ha="center", fontsize=F.FS["annot"])
    F.pubfig.save(fig, NAME, out, tight=False)


def main(out: Path):
    per = pd.read_csv(F.require(Path(__file__).resolve().parent / "results" / "b_dense_nuclei_per_volume.csv"))
    draw([row(per, name, label) for name, label in ROWS], out)


if __name__ == "__main__":
    main(Path(sys.argv[1]))

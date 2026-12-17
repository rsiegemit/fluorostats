"""Spheroid check panel — raw, annotation and fluorostats output at the middle z plane.

One row per dataset: HT-29 Patch1, the first CellTouch LSS volume and the first MaCS test volume
(central 512 x 512 px crop where larger). Columns: raw, annotation, the untuned watershed (the BBBC024
seeding with the volume's calibrated spacing) and the setting tuned on separate spheroids (MaCS
train/val, frozen; with the candidate features that tuning selected). F1 and counts are read from ``results/b_spheroid_validation.csv``, so run that
producer first. Usage::

    PYTHONPATH=src python benchmarks/fig_spheroid_check.py <output folder>
"""
import sys
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.colors import to_rgb
from skimage.segmentation import find_boundaries

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "producers"))
import b_spheroid_validation as V  # noqa: E402
import figstyle as F  # noqa: E402
import spheroid as S  # noqa: E402
from figstyle import panel, scalebar  # noqa: E402

F.apply_style()
CROP = 512   # px: central square of a plane larger than this
OUTLINE = {"annotation": F.OKABE["orange"], "untuned": F.OKABE["sky"], "tuned": F.OKABE["green"]}


def boundaries(ax, labels, rgb):
    b = find_boundaries(labels, mode="inner") & (labels > 0)
    ov = np.zeros((*b.shape, 4))
    ov[b] = (*to_rgb(rgb), 1.0)
    ax.imshow(ov, interpolation="nearest")


def crop(a):
    h, w = a.shape[-2:]
    y, x = max((h - CROP) // 2, 0), max((w - CROP) // 2, 0)
    return a[..., y:y + CROP, x:x + CROP]


def main(out: Path):
    table = pd.read_csv(F.require(Path(__file__).resolve().parent / "results" / "b_spheroid_validation.csv"))
    feat, _ = V.frozen_features(V.frozen_setting()[0])
    rows = ((S.ht29_volumes()[0], "HT-29 (Patch1)"), (S.celltouch_volumes("LSS")[0][0], "CellTouch LSS"),
            (S.celltouch_volumes("MaCS", "test", label="MaCS_test")[0][0], "CellTouch MaCS test"))
    cols = (("raw", None, None), ("annotation", "annotation", None),
            ("fluorostats, untuned", "untuned", V.WS_CAL), ("fluorostats, tuned on MaCS train/val", "tuned", V.WS_FEAT))
    fig, axes = plt.subplots(len(rows), len(cols), figsize=(F.TW, 0.27 * F.TW * len(rows) + 0.25))
    for r, (vol, name) in enumerate(rows):
        img, gt = S.load(vol)
        z = img.shape[0] // 2
        labels = {"annotation": gt, "untuned": S.watershed(img, S.PAPER_MIN_DISTANCE, vol["spacing"]),
                  "tuned": S.segment(img, vol["spacing"], **feat, workers=V.TOPHAT_WORKERS)}
        for c, (title, key, pipeline) in enumerate(cols):
            ax = axes[r, c]
            ax.imshow(F.pubfig.imnorm(crop(img[z])), cmap="gray", interpolation="nearest")
            if key:
                boundaries(ax, crop(labels[key][z]), OUTLINE[key])
            F.image_axes(ax)
            if r == 0:
                ax.set_title(title, fontsize=F.FS["label"])
            if pipeline:
                t = table[(table.dataset == vol["dataset"]) & (table.volume == vol["volume"]) & (table.pipeline == pipeline)].iloc[0]
                ax.set_xlabel(f"F1 {t.f1:.2f}; {int(t.n_pred)} objects (volume)", fontsize=F.FS["annot"], labelpad=2)
            elif key:
                ax.set_xlabel(f"{len(np.unique(gt)) - 1} annotated nuclei (volume)",
                              fontsize=F.FS["annot"], labelpad=2)
            if c == 0:
                ax.set_ylabel(name, fontsize=F.FS["label"])
                px_um = vol["spacing"][-1]
                bar_um = F.pubfig.scalebar_length(crop(img[z]).shape[1] * px_um)
                scalebar(ax, bar_um / px_um, f"{bar_um:g} µm")
        panel(axes[r, 0], "abc"[r], pad=(-6, 4))
    fig.text(0.5, 0.005, f"middle z plane of each volume; planes wider than {CROP} px shown as the central crop",
             ha="center", fontsize=F.FS["annot"])
    F.pubfig.save(fig, "spheroid_check", out)


if __name__ == "__main__":
    main(Path(sys.argv[1]))

"""Spheroid check panel — raw, annotation and fluorostats output at the middle z plane.

One row per dataset: HT-29 Patch1, the first CellTouch LSS volume and the first MaCS test volume
(central 512 x 512 px crop where larger). Columns: raw, annotation, the untuned watershed (the BBBC024
seeding with the volume's calibrated spacing) and the setting tuned on separate spheroids (MaCS
train/val, frozen; with the candidate features that tuning selected). F1 and counts are those of the
whole volume, read from ``results/b_spheroid_validation.csv``, so run that producer first. Usage::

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
TITLES = ("raw", "annotation", "fluorostats,\nuntuned", "fluorostats, tuned on\nMaCS train/val")


def boundaries(ax, labels, rgb):
    b = find_boundaries(labels, mode="inner") & (labels > 0)
    ov = np.zeros((*b.shape, 4))
    ov[b] = (*to_rgb(rgb), 1.0)
    ax.imshow(ov, interpolation="nearest")


def crop(a):
    h, w = a.shape[-2:]
    y, x = max((h - CROP) // 2, 0), max((w - CROP) // 2, 0)
    return a[..., y:y + CROP, x:x + CROP]


def middle_planes(table: pd.DataFrame) -> list[dict]:
    """Per dataset: the cropped middle plane of the image and of the three label volumes, the
    micrometres per pixel and the note under each column."""
    feat, _ = V.frozen_features(V.frozen_setting()[0])
    rows = ((S.ht29_volumes()[0], "HT-29 (Patch1)"), (S.celltouch_volumes("LSS")[0][0], "CellTouch LSS"),
            (S.celltouch_volumes("MaCS", "test", label="MaCS_test")[0][0], "CellTouch MaCS test"))
    out = []
    for vol, name in rows:
        img, gt = S.load(vol)
        z = img.shape[0] // 2
        labels = {"annotation": gt, "untuned": S.watershed(img, S.PAPER_MIN_DISTANCE, vol["spacing"]),
                  "tuned": S.segment(img, vol["spacing"], **feat, workers=V.TOPHAT_WORKERS)}
        notes = [f"{len(np.unique(gt)) - 1} nuclei"]
        for pipeline in (V.WS_CAL, V.WS_FEAT):
            t = table[(table.dataset == vol["dataset"]) & (table.volume == vol["volume"]) & (table.pipeline == pipeline)].iloc[0]
            notes.append(f"F1 {t.f1:.2f}, {int(t.n_pred)} objects")
        out.append({"name": name, "um_per_px": vol["spacing"][-1], "image": crop(img[z]),
                    "labels": {k: crop(v[z]) for k, v in labels.items()}, "notes": notes})
    return out


def draw(planes: list[dict], out: Path):
    fig, axes = plt.subplots(len(planes), 4, figsize=(F.TW, 0.27 * F.TW * len(planes) + 0.55))
    for r, p in enumerate(planes):
        keys, notes = (None, "annotation", "untuned", "tuned"), ("", *p["notes"])
        for c, key in enumerate(keys):
            ax = axes[r, c]
            ax.imshow(F.pubfig.imnorm(p["image"]), cmap="gray", interpolation="nearest")
            if key:
                boundaries(ax, p["labels"][key], OUTLINE[key])
            F.image_axes(ax)
            if r == 0:
                ax.set_title(TITLES[c], fontsize=F.FS["label"], loc="center")
            if notes[c]:
                ax.set_xlabel(notes[c], fontsize=F.FS["annot"], labelpad=2)
        axes[r, 0].set_ylabel(p["name"], fontsize=F.FS["label"])
        bar_um = F.pubfig.scalebar_length(p["image"].shape[1] * p["um_per_px"])
        scalebar(axes[r, 0], bar_um / p["um_per_px"], f"{bar_um:g} µm")
        panel(axes[r, 0], "abc"[r], pad=(-14, 3))
    F.pubfig.tight_layout(fig, pad=0.4, rect=(0, 0.035, 1, 1))
    fig.text(0.5, 0.008, "Middle z plane; wider planes cropped to the centre. F1 (IoU 0.5) and object counts are for the whole volume.",
             ha="center", fontsize=F.FS["annot"])
    F.pubfig.save(fig, "spheroid_check", out, tight=False)


def main(out: Path):
    table = pd.read_csv(F.require(Path(__file__).resolve().parent / "results" / "b_spheroid_validation.csv"))
    draw(middle_planes(table), out)


if __name__ == "__main__":
    main(Path(sys.argv[1]))

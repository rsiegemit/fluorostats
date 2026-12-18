"""Cellpose 3D label predictions re-scored by ``producers/b_dense_nuclei.py`` (as shipped).

Run on a GPU/CPU node with Cellpose 3 installed (not a fluorostats dependency). The model and
settings are ``bbbc024_dl_infer.py``'s Cellpose 3D: the pretrained ``nuclei`` model in its 3D
mode (``do_3D``), the diameter estimated once on the volume's mid plane by Cellpose's size model
(the model's default if that fails), nothing tuned. The one addition is the z-anisotropy
Cellpose's 3D mode takes: ``1`` reproduces the BBBC024 call (isotropic voxels assumed),
the volume's z-step / xy-pixel ratio uses its calibration.

    python spheroid_cellpose_infer.py OUT_DIR IMAGE ANISOTROPY [IMAGE ANISOTROPY ...]

Each IMAGE is a (z, y, x) TIFF, or ``<file>:<c>`` for an RGB (z, y, x, 3) file whose nucleus
stain is plane ``c`` of the last axis; writes ``OUT_DIR/<IMAGE stem>.tif`` (int32 labels) and
``OUT_DIR/versions.json`` (versions, weights SHA-256, diameter, anisotropy and seconds per
volume). A model that fails to load or run stops the script: nothing is substituted.
"""
from __future__ import annotations

import json
import os
import platform
import sys
import time

import numpy as np
import tifffile
from bbbc024_dl_infer import weights_record


def main() -> None:
    out, rest = sys.argv[1], sys.argv[2:]
    if not rest or len(rest) % 2:
        raise SystemExit(__doc__)
    import torch
    from cellpose import models, version

    model = models.Cellpose(gpu=torch.cuda.is_available(), model_type="nuclei")
    os.makedirs(out, exist_ok=True)
    meta = {"tool": "cellpose", "cellpose": str(version), "torch": torch.__version__, "model": "nuclei",
            "gpu": torch.cuda.is_available(), **weights_record(model.cp.pretrained_model), "volumes": {}}
    for path, aniso in zip(rest[::2], rest[1::2]):
        path, _, channel = path.partition(":")
        img = tifffile.imread(path)
        img = (img[..., int(channel)] if channel else img).astype(np.float32)
        t0 = time.perf_counter()
        diam = float(model.sz.eval(img[img.shape[0] // 2], channels=[0, 0])[0])
        if not np.isfinite(diam) or diam <= 0:
            diam = float(model.diam_mean)
        lab = np.asarray(model.eval(img, channels=[0, 0], diameter=diam, do_3D=True,
                                    anisotropy=float(aniso))[0]).astype(np.int32)
        stem = os.path.splitext(os.path.basename(path))[0]
        meta["volumes"][stem] = {"diameter_px": diam, "anisotropy": float(aniso),
                                 "seconds": round(time.perf_counter() - t0, 2)}
        tifffile.imwrite(os.path.join(out, f"{stem}.tif"), lab, compression="zlib")
        print(f"{stem} objects={len(np.unique(lab)) - 1} {meta['volumes'][stem]}", flush=True)
    meta.update({"python": platform.python_version(), "command": " ".join(["python", *sys.argv])})
    with open(os.path.join(out, "versions.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)


if __name__ == "__main__":
    main()

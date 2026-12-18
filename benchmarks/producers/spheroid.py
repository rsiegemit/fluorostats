"""Volumes, loader and segmentation of the spheroid check, shared by ``b_spheroid_tuning`` and
``b_spheroid_tuning_features``.

Data (``$FLUOROSTATS_DATA/spheroid``), each volume ``images/<stem>.tif`` + ``masks/<stem>.tif``:
  HT29/   Bruch et al., Commun Biol 8:43 (2025), Zenodo 11240362 (CC BY 4.0), members of Data.zip
          ``Data/Segmentation/Ground_Truth/HT29_1024x_Speed400_LineAve2_2um_Crop_3_Patch{1_sl69,
          2_sl99,3_sl125}.tif`` (images/) and ``..._GT.tif`` (masks/). Three patches of one
          specimen. Voxel size from the image headers (the masks' headers are wrong).
  LSS/ MaCS/   CellTouch, Grexa et al., Zenodo 24563346 (CC BY-NC 4.0): the images/ and masks/
          TIFFs of ``LSS.zip`` and ``MaCS.zip``, and ``metadata.csv`` saved as
          ``spheroid/metadata.csv``. The image files carry no calibration: xy_um and z_um are read
          from metadata.csv and passed explicitly. A volume with a ``nucleus_channel`` is an RGB
          file (last axis) whose nucleus stain is that plane.
"""
from __future__ import annotations

from concurrent.futures import ProcessPoolExecutor
from functools import partial

import numpy as np
import pandas as pd
import tifffile
from scipy import ndimage as ndi
from skimage import filters
from skimage.morphology import h_maxima
from skimage.segmentation import watershed as flood

from common import DATA, require
from fluorostats import io as fs_io
from fluorostats.objects import label_3d, watershed_split
from fluorostats.preprocess import background_subtract, denoise
from fluorostats.segment import binarize, remove_small
from fluorostats.viability import attenuation_correct

ROOT = DATA / "spheroid"
MIN_SIZE = 30            # as b_clustering_curve (voxels)
PAPER_MIN_DISTANCE = 6   # as b_clustering_curve; chosen on BBBC024 (voxel units there)
TILE = 384               # px: side of the xy tile each tuning volume is cut to
HT29_PATCHES = ("HT29_1024x_Speed400_LineAve2_2um_Crop_3_Patch1_sl69",
                "HT29_1024x_Speed400_LineAve2_2um_Crop_3_Patch2_sl99",
                "HT29_1024x_Speed400_LineAve2_2um_Crop_3_Patch3_sl125")
# The settings ``b_spheroid_tuning`` searches (declared before it is run). min_distance_um None =
# connected components only. min_size is in µm³, sigma in µm (in-plane, as ``preprocess.denoise``).
GRID = {"method": ("otsu", "li", "triangle", "auto", "consensus"),
        "sigma_um": (0.0, 1.0, 2.0),
        "min_size_um3": (10.0, 50.0, 150.0),
        "min_distance_um": (None, 1.0, 2.0, 3.0, 5.0)}
# The candidate features of the second tuning stage (``b_spheroid_tuning_features``), prototyped here
# and not in ``src/``: each an axis, its first value the stage-1 behaviour.
#   seeds: "edt" the library's distance-peak seeding (``watershed_split``) with the volume's spacing as
#          sampling; "edt-voxel" the same in voxel units (not anisotropy-aware); "log:<s>" local maxima of
#          the scale-normalised LoG of the denoised image at sigma s µm (per axis in voxels from the
#          spacing); "hmax:<h>" h-maxima of the denoised image, h = that fraction of the mask's 1-99
#          percentile intensity range.
#   depth: "none" or "attenuation" (``viability.attenuation_correct``: each z plane scaled to the
#          brightest plane's mean) before denoising and thresholding.
#   local: "none"; "tophat:<r>" ``preprocess.background_subtract`` at radius r µm; "adaptive:<b>" the
#          method's global threshold AND ``skimage.filters.threshold_local`` over b µm blocks.
FEATURES = {"seeds": ("edt", "edt-voxel", "log:2", "log:3", "log:4", "hmax:0.05", "hmax:0.15"),
            "depth": ("none", "attenuation"),
            "local": ("none", "tophat:8", "tophat:15", "adaptive:15")}


def ht29_volumes() -> list[dict]:
    """The three HT-29 patches; spacing (z, y, x) µm from the image header via the library's loader."""
    out = []
    for stem in HT29_PATCHES:
        img, gt = require(ROOT / "HT29/images" / f"{stem}.tif"), require(ROOT / "HT29/masks" / f"{stem}_GT.tif")
        out.append({"dataset": "HT29", "volume": stem.split("_Crop_3_")[1], "image": img, "mask": gt,
                    "spacing": fs_io.read_voxel_size(img)[0], "channel": None})
    return out


def celltouch_volumes(dataset: str, part: str | None = None, label: str | None = None) -> tuple[list[dict], list[str]]:
    """The volumes of CellTouch ``dataset`` (LSS or MaCS; ``part`` trainval or test) found under
    ROOT, and the stems metadata.csv lists that are absent. ``label`` names them in the tables."""
    meta = pd.read_csv(require(ROOT / "metadata.csv"))
    meta = meta[(meta["dataset"] == dataset) & ((meta["part"] == part) if part else True)]
    found, missing = [], []
    for r in meta.itertuples():
        img, gt = ROOT / dataset / "images" / f"{r.stem}.tif", ROOT / dataset / "masks" / f"{r.stem}.tif"
        if not (img.exists() and gt.exists()):
            missing.append(r.stem)
            continue
        found.append({"dataset": label or dataset, "volume": r.stem, "image": img, "mask": gt,
                      "spacing": (float(r.z_um), float(r.xy_um), float(r.xy_um)),   # (z, y, x) µm
                      "channel": None if pd.isna(r.nucleus_channel) else int(r.nucleus_channel)})
    return found, missing


def load(vol: dict) -> tuple[np.ndarray, np.ndarray]:
    """(image float32 (z, y, x), instance labels int32) of one volume."""
    if vol["channel"] is None:
        img = fs_io.load_volume(vol["image"])[0][0]   # (C, Z, Y, X) -> channel 0
    else:
        img = tifffile.imread(vol["image"])[..., vol["channel"]]
    img, gt = img.astype(np.float32), tifffile.imread(vol["mask"]).astype(np.int32)
    if img.shape != gt.shape:
        raise SystemExit(f"{vol['volume']}: image {img.shape} and mask {gt.shape} differ")
    return img, gt


def tuning_tiles() -> list[dict]:
    """The MaCS train/val volumes, each cut (all z) to the ``TILE``-px tile of its grid with the most
    annotated nuclei (the first on ties): the tuning set of both tuning stages."""
    vols, missing = celltouch_volumes("MaCS", "trainval")
    if missing:
        raise SystemExit(f"MaCS train/val volumes not found: {missing}")
    tiles = []
    for v in vols:
        img, gt = load(v)
        cells = [(slice(y * TILE, (y + 1) * TILE), slice(x * TILE, (x + 1) * TILE))
                 for y in range(gt.shape[1] // TILE) for x in range(gt.shape[2] // TILE)]
        counts = [len(np.unique(gt[:, ys, xs])) - 1 for ys, xs in cells]
        i = int(np.argmax(counts))
        ys, xs = cells[i]
        tiles.append({"volume": v["volume"], "spacing": v["spacing"], "img": img[:, ys, xs].copy(),
                      "gt": gt[:, ys, xs].copy(), "origin_yx_px": (ys.start, xs.start), "n_nuclei": counts[i]})
    return tiles


def watershed(img: np.ndarray, min_distance: float, spacing: tuple[float, ...] | None = None) -> np.ndarray:
    """``b_clustering_curve``'s watershed: Otsu mask, objects of >= MIN_SIZE voxels, ``watershed_split``."""
    otsu = remove_small(img > filters.threshold_otsu(img), MIN_SIZE)
    return watershed_split(otsu, min_size=MIN_SIZE, min_distance=min_distance, sampling=spacing)[0]


def tophat(img: np.ndarray, radius: int, workers: int = 1) -> np.ndarray:
    """``preprocess.background_subtract`` of a stack; with ``workers`` > 1 the same plane-by-plane
    computation spread over processes (a 2048 x 2048 plane at radius 56 px takes about a minute)."""
    if workers == 1:
        return background_subtract(img, radius=radius)
    with ProcessPoolExecutor(workers) as pool:
        return np.stack(list(pool.map(partial(background_subtract, radius=radius), img)))


def foreground(img: np.ndarray, spacing: tuple[float, ...], method: str, sigma_um: float,
               depth: str = "none", local: str = "none", workers: int = 1) -> tuple[np.ndarray, np.ndarray]:
    """``(mask, image)``: optional depth correction, Gaussian denoise (``sigma_um`` in-plane; none at 0),
    optional local step (``FEATURES``), then the global ``method`` threshold; ``image`` is what was cut.
    ``workers`` only spreads the top-hat over processes."""
    if depth == "attenuation":
        img = attenuation_correct(img)
    if sigma_um > 0:
        img = denoise(img, sigma=sigma_um / spacing[-1])
    kind, _, size = local.partition(":")
    if kind == "tophat":
        img = tophat(img, max(1, round(float(size) / spacing[-1])), workers)
    mask = binarize(img, method=method, min_size=0, opening="none")
    if kind == "adaptive":
        block = tuple(2 * max(1, round(float(size) / s / 2)) + 1 for s in spacing)   # odd, ~ size µm per axis
        mask &= img > filters.threshold_local(img, block_size=block)
    return mask, img


def seeded(mask: np.ndarray, img: np.ndarray, spacing: tuple[float, ...], seeds: str, min_vox: int) -> np.ndarray:
    """Instances of ``mask`` from the LoG (``log:<s>``) or h-maxima (``hmax:<h>``) seeds of ``img``: a
    watershed of -response (-image), a seedless component one object, objects under ``min_vox`` dropped."""
    kind, _, par = seeds.partition(":")
    if kind == "log":
        sigma = float(par)
        resp = -(sigma ** 2) * ndi.gaussian_laplace(img.astype(np.float32), sigma=[sigma / s for s in spacing])
        size = tuple(2 * max(1, round(sigma / s)) + 1 for s in spacing)
        seed, landscape = (resp == ndi.maximum_filter(resp, size=size)) & mask & (resp > 0), -resp
    else:
        inside = img[mask]
        h = float(par) * float(np.percentile(inside, 99) - np.percentile(inside, 1))
        seed, landscape = h_maxima(img, h).astype(bool) & mask, -img
    lab = flood(landscape, ndi.label(seed)[0], mask=mask)
    rest = ndi.label(mask & (lab == 0))[0]
    lab = np.where(rest > 0, rest + lab.max(), lab)
    keep = np.bincount(lab.ravel(), minlength=int(lab.max()) + 1) >= min_vox
    keep[0] = False
    return np.where(keep[lab], lab, 0)


def instances(mask: np.ndarray, img: np.ndarray, spacing: tuple[float, ...], min_size_um3: float,
              min_distance_um: float | None, seeds: str = "edt") -> np.ndarray:
    """Objects of >= ``min_size_um3`` of ``mask``: connected components (``min_distance_um`` None), or split
    from ``seeds`` (``FEATURES``): the library's distance peaks (``watershed_split``) at ``min_distance_um``,
    with the volume's spacing as sampling ("edt") or without ("edt-voxel"), or LoG / h-maxima seeds of ``img``."""
    min_vox = max(1, int(np.ceil(min_size_um3 / float(np.prod(spacing)))))
    mask = remove_small(mask, min_vox)
    if min_distance_um is None:
        return label_3d(mask, min_vox)[0]
    if seeds.startswith("edt"):
        return watershed_split(mask, min_size=min_vox, min_distance=min_distance_um,
                               sampling=spacing if seeds == "edt" else None)[0]
    return seeded(mask, img, spacing, seeds, min_vox)


def segment(img: np.ndarray, spacing: tuple[float, ...], method: str, sigma_um: float, min_size_um3: float,
            min_distance_um: float | None, seeds: str = "edt", depth: str = "none", local: str = "none",
            workers: int = 1) -> np.ndarray:
    """One setting of ``GRID`` (and of ``FEATURES``, whose defaults are the stage-1 behaviour) on a volume."""
    mask, cut = foreground(img, spacing, method, sigma_um, depth, local, workers)
    return instances(mask, cut, spacing, min_size_um3, min_distance_um, seeds)

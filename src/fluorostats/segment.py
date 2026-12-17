"""Thresholding and binary segmentation for 2D and 3D arrays."""

from __future__ import annotations

import math
from collections.abc import Callable
from typing import Any

import numpy as np
from skimage.filters import (
    threshold_isodata,
    threshold_li,
    threshold_local,
    threshold_mean,
    threshold_otsu,
    threshold_triangle,
    threshold_yen,
)
from scipy import ndimage as ndi
from skimage.morphology import (
    ball,
    dilation,
    disk,
    erosion,
)
from skimage.morphology import opening as binary_opening

from . import backend, notes
from .preprocess import attenuation_correct, background_radii, background_subtract, denoise

# quant3d's default threshold scale (--threshold-scale) and in-plane Gaussian sigma (--sigma, px):
# named here, the measurement layer, for the options and for `dense_hint`, which checks a stack as
# the default segmentation would see it
DEFAULT_THRESHOLD_SCALE = 0.9
DEFAULT_SIGMA = 1.0

# A size limit (``min_size``) that leaves less than this share of a channel's segmented
# signal is noted (``size_limit``): at a low magnification a cell is fewer pixels than it.
SIZE_LIMIT_KEPT = 0.5

# Global thresholding algorithms fluorostats implements (all in-library).
THRESHOLD_METHODS: dict[str, Callable[..., Any]] = {
    "otsu": threshold_otsu,
    "li": threshold_li,
    "isodata": threshold_isodata,
    "triangle": threshold_triangle,
    "yen": threshold_yen,
    "mean": threshold_mean,
}

# Every accepted ``binarize(method=...)``: the algorithms above plus the two
# meta-methods that choose among them. The CLI builds its --threshold choices here.
METHODS = (*THRESHOLD_METHODS, "auto", "consensus")

# `choose_threshold_method`'s rule: Otsu has missed a dim, sparse foreground when it
# keeps under AUTO_OTSU_MIN_FRACTION of the pixels while Li keeps more than
# AUTO_LI_RATIO times as much. Hand-set heuristics (v0.7), checked only on the
# synthetic sparse-signal case in tests/test_segment.py; no benchmark table chose them.
AUTO_OTSU_MIN_FRACTION = 0.01
AUTO_LI_RATIO = 3.0

# Salt-noise opening applied after thresholding, by name: the footprint for a mask
# of the given ndim, or None for no opening. "ball" (3x3x3 cross in 3D, disk(1) in
# 2D) removes any structure thinner than 3 z-slices; "disk" opens each z-slice in
# 2D only, so thin sheets/vessels that span 1-2 slices survive.
OPENINGS: dict[str, Callable[[int], np.ndarray | None]] = {
    "ball": lambda ndim: ball(1) if ndim == 3 else disk(1),
    "disk": lambda ndim: disk(1)[None] if ndim == 3 else disk(1),
    "none": lambda ndim: None,
}


def size_in_voxels(size_um: float, voxel_size_um: tuple[float, ...]) -> int:
    """A size limit of ``size_um`` µm³ (µm² for a 2D ``voxel_size_um`` of two entries) as
    the voxels (pixels) it covers, rounded up: objects that small or larger are kept."""
    return max(1, math.ceil(size_um / float(np.prod(voxel_size_um))))


def local_block(block_um: float, voxel_size_um: tuple[float, ...]) -> tuple[int, ...]:
    """A `binarize` ``local_block`` of about ``block_um`` µm on each axis of
    ``voxel_size_um``: per axis the odd voxel count ``2 round(block / size / 2) + 1``,
    at least 3."""
    return tuple(2 * max(1, round(block_um / float(s) / 2)) + 1 for s in voxel_size_um)


def segment_channel(
    img: np.ndarray,
    *,
    method: str = "otsu",
    min_size: int = 64,
    threshold_scale: float = 1.0,
    sigma: float = 1.0,
    bg_radius: int = 0,
    opening: str = "ball",
    valid: np.ndarray | None = None,
    attenuation_correction: str | None = None,
    local_block_um: float = 0.0,
    voxel_size_um: tuple[float, ...] | None = None,
    bg_radius_um: float = 0.0,
) -> tuple[np.ndarray, np.ndarray]:
    """The full single-channel segmentation the CLI runs: optional depth-attenuation
    correction of a (Z, Y, X) stack (``attenuation_correction``, a
    `preprocess.ATTENUATION_REFERENCES` name: every z-slice scaled to that reference's
    mean, `preprocess.attenuation_correct`), Gaussian denoise, optional white-top-hat
    background subtraction (``bg_radius > 0``), then `binarize` (``opening`` and
    ``valid`` as there: the default 3D opening erases structures thinner than 3
    z-slices), with ``local_block_um > 0`` a local threshold over blocks of about that
    many µm (`local_block` of ``voxel_size_um``, the image's per-axis voxel size, its
    last ``img.ndim`` entries) as well. The background radius is ``bg_radius`` pixels, or
    with ``bg_radius_um > 0`` about that many µm on y and x (`preprocess.background_radii`
    of ``voxel_size_um``); not both. Returns ``(preprocessed_image, mask)``.
    """
    if attenuation_correction is not None:
        if img.ndim != 3:
            raise ValueError("attenuation correction scales z-slices: it needs a (Z, Y, X) stack")
        img = attenuation_correct(img, reference=attenuation_correction)
    if bg_radius_um > 0 and bg_radius > 0:
        raise ValueError("give the background radius in pixels or in µm, not both")
    block = None
    radius: int | tuple[int, int] = bg_radius
    if local_block_um > 0 or bg_radius_um > 0:
        if voxel_size_um is None:
            raise ValueError("a local threshold or background radius in µm needs the voxel size")
        vs = tuple(voxel_size_um)
        block = local_block(local_block_um, vs[-img.ndim :]) if local_block_um > 0 else None
        radius = background_radii(bg_radius_um, vs) if bg_radius_um > 0 else bg_radius
    img = denoise(img, sigma=sigma, valid=valid)
    if radius:
        img = background_subtract(img, radius=radius, valid=valid)
    return img, binarize(
        img,
        method=method,
        min_size=min_size,
        threshold_scale=threshold_scale,
        opening=opening,
        valid=valid,
        local_block=block,
    )


# The noise guard (`noise_guarded`). The pixel noise is estimated from neighbouring pixels'
# differences, which cancel smooth signal: sigma = 1.4826 x the median absolute deviation of
# the in-plane differences / sqrt(2). A threshold lies in the noise when it is under the median
# plus NOISE_CLOSE_SIGMA noise sigmas and the mask is in more pieces than objects of the size
# limit could fill the field with (`pieces_per_room` > NOISE_PIECES_CLOSE), or under the median
# plus NOISE_DETECT_SIGMA sigmas with more than NOISE_PIECES times that. It is then raised, in
# steps of NOISE_STEP_SIGMA from the median plus NOISE_DETECT_SIGMA, to the first at which the
# pieces could all be objects (at most NOISE_MAX_SIGMA). On the development data (MaCS train/val
# tiles, synthetic sparse and dense fields) thresholds that held sat 2.47 noise sigmas up or more
# with at most 0.47 pieces per room, thresholds in the noise of sparse fields within 0.17 sigmas
# with 1.6 or more. A first rule (one sigma, one room) also acted on a held-out HT-29 patch
# (0.95 sigmas, 1.4 rooms) and on sparse BlastoSPIM stacks the preset failed on (0.3-0.95
# sigmas, 7.6 rooms or more); the second branch's limits were set after seeing both.
NOISE_DETECT_SIGMA = 1.0
NOISE_CLOSE_SIGMA = 0.5
NOISE_PIECES = 2.0
NOISE_PIECES_CLOSE = 1.0
NOISE_STEP_SIGMA = 0.5
NOISE_MAX_SIGMA = 10.0
# The median and the noise are taken over every n-th voxel, so that at most this many are read.
NOISE_SAMPLE = 4_000_000


def pixel_noise(img: np.ndarray, valid: np.ndarray | None = None) -> tuple[float, float]:
    """``(median, sigma)``: the median of the measured voxels of ``img`` and the pixel noise's
    standard deviation, from the differences between neighbours along the last axis (each over
    every n-th value, at most `NOISE_SAMPLE`)."""
    seen = (img if valid is None else img[valid]).ravel()
    seen = seen[:: max(1, seen.size // NOISE_SAMPLE)].astype(np.float64)
    step = np.diff(np.asarray(img, dtype=np.float64), axis=-1).ravel()
    step = step[:: max(1, step.size // NOISE_SAMPLE)].astype(np.float64)
    mad = float(np.median(np.abs(step - np.median(step))))
    return float(np.median(seen)), 1.4826 * mad / float(np.sqrt(2.0))


def pieces_per_room(mask: np.ndarray, min_size: int) -> float:
    """The connected pieces of ``mask`` (face-connected, as `objects.label_3d`) over the most
    objects of ``min_size`` voxels its field could hold: above 1, they cannot all be objects."""
    return float(ndi.label(mask)[1]) * min_size / mask.size


def noise_guarded(
    img: np.ndarray, mask: np.ndarray, min_size: int, valid: np.ndarray | None = None
) -> tuple[np.ndarray, dict[str, float] | None]:
    """``(mask, None)``, or, when ``mask``'s threshold (its dimmest voxel of ``img``) lies in
    the noise (see `NOISE_DETECT_SIGMA`), ``mask`` above the lowest floor of the median plus
    ``k`` noise sigmas at which `pieces_per_room` is at most 1, and what was found."""
    if min_size <= 0 or not mask.any():
        return mask, None
    median, sigma = pixel_noise(img, valid)
    threshold = float(img[mask].min())
    if sigma <= 0 or threshold >= median + NOISE_DETECT_SIGMA * sigma:
        return mask, None
    close = threshold < median + NOISE_CLOSE_SIGMA * sigma
    pieces = pieces_per_room(mask, min_size)
    if pieces <= (NOISE_PIECES_CLOSE if close else NOISE_PIECES):
        return mask, None
    k = NOISE_DETECT_SIGMA
    while True:
        guarded = mask & (img > median + k * sigma)
        if k >= NOISE_MAX_SIGMA or pieces_per_room(guarded, min_size) <= 1:
            break
        k += NOISE_STEP_SIGMA
    found = {"threshold": threshold, "median": median, "noise_sigma": sigma, "pieces": pieces}
    return guarded, {**found, "floor_sigmas": k, "floor": float(median + k * sigma)}


def finite_region(channel: np.ndarray) -> np.ndarray | None:
    """The voxels of ``channel`` that hold a number, as a boolean array of its shape, or
    None when every one does (an integer channel always): a field masked with NaN
    (stitched, registered or rotated images) has a measured region and an outside."""
    if channel.dtype.kind != "f":
        return None
    finite = np.isfinite(channel)
    return None if finite.all() else finite


def choose_threshold_method(arr: np.ndarray) -> dict:
    """Pick a thresholding algorithm from the intensity histogram shape.

    Transparent heuristic (returns its reasoning; always overridable). It targets
    the one failure mode that is detectable from image statistics — Otsu missing a
    dim, sparse foreground (thin/dim vessels, low label): Otsu's bimodal assumption
    then puts the threshold above most signal and keeps almost nothing, while ``li``
    finds the dim foreground. When Otsu keeps an implausibly tiny fraction yet other
    methods find several times more signal, ``li`` is chosen; otherwise ``otsu``.

    This is a best-effort heuristic, NOT an oracle — Otsu can also *over*-segment
    noisy backgrounds, which histogram statistics cannot cleanly separate from a
    real dim foreground. When in doubt use ``binarize(method="consensus")`` (a
    majority vote of all six algorithms), which needs no regime guess.

    Returns dict: method, reason, skew, and the foreground fraction each method
    would select (so the caller can see the spread).
    """
    a = arr.astype(np.float64).ravel()
    mu, sd = a.mean(), a.std() + 1e-12
    skew = float(((a - mu) ** 3).mean() / sd**3)
    fracs = {}
    for name, fn in THRESHOLD_METHODS.items():
        try:
            fracs[name] = float((a > fn(a)).mean())
        except (ValueError, IndexError) as exc:  # non-finite or degenerate histogram
            notes.warn(
                f"choose_threshold_method: {name} failed ({type(exc).__name__}: "
                f"{exc}); its foreground fraction is NaN.",
                RuntimeWarning,
                stacklevel=2,
            )
            fracs[name] = float("nan")
    otsu_f = fracs.get("otsu", 0.0)
    li_f = fracs.get("li", 0.0)
    if otsu_f < AUTO_OTSU_MIN_FRACTION and li_f > AUTO_LI_RATIO * otsu_f:
        method, reason = (
            "li",
            (
                f"Otsu keeps {otsu_f:.4f} of the pixels and Li {li_f:.4f}: the foreground "
                "is too dim or sparse for Otsu, so Li is used"
            ),
        )
    else:
        method, reason = "otsu", f"Otsu keeps {otsu_f:.4f} of the pixels (skew {skew:.1f})"
    return {"method": method, "reason": reason, "skew": skew, "fractions": fracs}


def _scaled(thresh: float, threshold_scale: float) -> float:
    """``thresh * threshold_scale``, with a RuntimeWarning when the scale flips
    direction: for a threshold <= 0 a scale > 1 keeps more pixels, not fewer."""
    if thresh <= 0 and threshold_scale != 1.0:
        # in words, as the interface shows it beside the Sensitivity setting (r14 ood L25)
        notes.warn(
            f"the automatic threshold ({thresh:g}) is not positive (the data go below "
            f"zero), so multiplying it by {threshold_scale:g} moves it the opposite way: a "
            "factor above 1 counts more as signal, not less",
            RuntimeWarning,
            stacklevel=3,
        )
    return thresh * threshold_scale


def _threshold(method: str, arr: np.ndarray) -> float:
    """``THRESHOLD_METHODS[method](arr)``; Otsu's of a z-stack by `otsu_by_slice`."""
    if method == "otsu" and arr.ndim == 3 and arr.shape[-1] not in (3, 4):
        return otsu_by_slice(arr)  # (skimage warns on a last axis of 3 or 4: RGB-like)
    return THRESHOLD_METHODS[method](arr)


# The histogram bins of `skimage.filters.threshold_otsu`'s default.
OTSU_BINS = 256
# The fewest measured voxels a masked field may hold: a threshold is found from a histogram of
# OTSU_BINS bins, and a region with fewer voxels than bins gives it no shape.
MIN_MEASURED = OTSU_BINS


def otsu_by_slice(stack: np.ndarray) -> float:
    """``skimage.filters.threshold_otsu(stack)`` of a finite float (Z, Y, X) stack, with
    its 256-bin histogram counted one z-slice at a time over the stack's range.

    The same counts, bin centres and so the same threshold (np.histogram bins each value
    on its own), without the whole-stack copy skimage flattens it into first (8 bytes a
    voxel, the largest allocation of a default quant3d run)."""
    lo = min(plane.min() for plane in stack)
    hi = max(plane.max() for plane in stack)
    if lo == hi:  # one value throughout: skimage returns it
        return stack.reshape(-1)[0]
    counts = np.zeros(OTSU_BINS, np.int64)
    for plane in stack:
        n, edges = np.histogram(plane, bins=OTSU_BINS, range=(lo, hi))
        counts += n
    centres = (edges[:-1] + edges[1:]) / 2.0
    return threshold_otsu(hist=(counts, centres))


def binarize(
    arr: np.ndarray,
    method: str = "otsu",
    min_size: int = 64,
    threshold_scale: float = 1.0,
    opening: str = "ball",
    valid: np.ndarray | None = None,
    local_block: tuple[int, ...] | None = None,
) -> np.ndarray:
    """Segment fluorescence signal into a binary mask.

    Parameters
    ----------
    arr : ndarray (2D or 3D, float or uint)
        Single-channel intensity array.
    method : {"otsu", "li", "isodata", "triangle", "yen", "mean", "auto", "consensus"}
        Global thresholding algorithm. ``"auto"`` selects one from the histogram
        shape via :func:`choose_threshold_method` (no single algorithm is best on
        all data — sparse/dim signal breaks Otsu). ``"consensus"`` majority-votes
        the six algorithms per pixel (robust when you cannot pick one).
    min_size : int
        Minimum object size in pixels/voxels. Smaller objects are removed.
    threshold_scale : float
        Multiply the computed threshold by this factor. Values < 1.0
        capture more dim signal; values > 1.0 are more conservative. This
        assumes a positive threshold: for a threshold <= 0 (zero-centred or
        background-subtracted data) the direction flips, with a RuntimeWarning.
    opening : {"ball", "disk", "none"}
        Salt-noise opening after thresholding (see `OPENINGS`). The default
        ``"ball"`` opens 3D masks with a 3x3x3 cross, which erases any structure
        thinner than 3 z-slices (thin sheets, monolayers, vessels on a coarse
        z-step); ``"disk"`` opens each z-slice in 2D and keeps them; ``"none"``
        skips the opening. 2D masks: ``"ball"`` and ``"disk"`` are both disk(1).
    valid : ndarray[bool], optional
        The measured region (`finite_region`): the threshold is found from its
        voxels alone, and the mask is False outside it. ``arr`` must still be finite
        everywhere (the caller fills what lies outside).
    local_block : tuple of odd ints, optional
        Adaptive thresholding for uneven signal (deep or dense tissue): a voxel is
        foreground only if it is also above ``skimage.filters.threshold_local`` over a
        block of these many voxels per axis (its last ``arr.ndim`` entries; `local_block`
        makes one from µm), i.e. the global threshold AND the local one.

    Returns
    -------
    ndarray[bool]
        Binary mask, same shape as input. A NaN or infinite pixel raises
        ValueError (the thresholds are undefined on non-finite data).
    """
    arr_float = np.asarray(arr, dtype=np.float64)  # no copy of an already float64 image
    # checked a z-slice at a time: no whole-volume boolean copy
    planes = arr_float if arr_float.ndim == 3 else (arr_float,)
    if not all(np.isfinite(plane).all() for plane in planes):
        raise ValueError(
            "binarize: the image has NaN or infinite pixels; thresholds need finite data"
        )

    # Global threshold, from the measured region alone
    seen = arr_float if valid is None else arr_float[valid]
    if method == "consensus":
        votes = np.zeros(arr_float.shape, dtype=np.uint8)
        for name, fn in THRESHOLD_METHODS.items():
            try:
                votes += (arr_float > _scaled(fn(seen), threshold_scale)).astype(np.uint8)
            except Exception as exc:
                # A failed method still counts toward the majority, i.e. it votes
                # background everywhere; say so rather than skipping it silently.
                notes.warn(
                    f"consensus threshold: {name} failed ({type(exc).__name__}: "
                    f"{exc}); it counts as a background vote.",
                    RuntimeWarning,
                    stacklevel=2,
                )
        mask = votes >= (len(THRESHOLD_METHODS) // 2 + 1)
    else:
        if method == "auto":
            method = choose_threshold_method(seen)["method"]
        if method not in THRESHOLD_METHODS:
            raise ValueError(f"Unknown threshold method: {method!r}")
        thresh = _scaled(_threshold(method, seen), threshold_scale)
        mask = arr_float > thresh
    if local_block is not None:
        mask &= arr_float > threshold_local(arr_float, block_size=local_block[-arr_float.ndim :])
    if valid is not None:
        mask &= valid

    if opening not in OPENINGS:
        raise ValueError(f"Unknown opening: {opening!r}; choose from {sorted(OPENINGS)}")
    footprint = OPENINGS[opening](arr.ndim)
    if footprint is not None:
        mask = _open(mask, footprint, valid)

    return remove_small(mask, min_size)


def _open(mask: np.ndarray, footprint: np.ndarray, valid: np.ndarray | None) -> np.ndarray:
    """The binary opening of ``mask``; with ``valid``, the voxels outside the measured region
    are foreground to the erosion, as the image border is, so a structure the region's edge
    cuts is not eroded there, and the dilation sets nothing outside."""
    if (out := backend.offload(_open_gpu, mask, footprint, valid)) is not None:
        return out
    if valid is None:
        return binary_opening(mask, footprint=footprint)
    eroded = erosion(mask | ~valid, footprint=footprint) & valid
    return dilation(eroded, footprint=footprint) & valid


def _open_gpu(g, mask: np.ndarray, footprint: np.ndarray, valid) -> np.ndarray:
    morph, m, fp = g.ski.morphology, g.xp.asarray(mask), g.xp.asarray(footprint)
    if valid is None:
        return backend.to_host(morph.opening(m, footprint=fp))
    v = g.xp.asarray(valid)
    eroded = morph.erosion(m | ~v, footprint=fp) & v
    return backend.to_host(morph.dilation(eroded, footprint=fp) & v)


def remove_small(mask: np.ndarray, min_size: int) -> np.ndarray:
    """Drop connected objects smaller than ``min_size`` pixels/voxels (objects of
    exactly ``min_size`` are kept); a new bool mask.

    Objects are face-connected components (`scipy.ndimage.label`), and the rule
    is `remove_small_labels`, the one small-object rule of the package (also
    used by `binarize`, `objects.label_3d` and `objects.watershed_split`);
    ``min_size <= 0`` returns the mask unchanged.
    """
    if min_size <= 0:
        return mask
    if (kept := backend.offload(_remove_small_gpu, mask, min_size)) is not None:
        return kept
    labels, n = label_compact(mask)
    keep = label_sizes(labels, n) >= min_size
    keep[0] = False  # background
    return keep[labels]  # the survivors' voxels, without a relabelled copy


def _remove_small_gpu(g, mask: np.ndarray, min_size: int) -> np.ndarray:
    labels, n = g.ndi.label(g.xp.asarray(mask))
    keep = g.xp.bincount(labels.ravel(), minlength=n + 1) >= min_size
    keep[0] = False  # background
    return backend.to_host(keep[labels])


# The label image dtypes `label_compact` tries, smallest first.
_LABEL_DTYPES = (np.uint16, np.int32)


def label_compact(mask: np.ndarray) -> tuple[np.ndarray, int]:
    """``scipy.ndimage.label(mask)`` (face-connected) in the smallest of `_LABEL_DTYPES`
    that holds its count: the same labels and count, at half the memory of int32 for up
    to 65,535 objects (a larger count is labelled again in int32)."""
    if (found := backend.offload(_label_compact_gpu, mask)) is not None:
        return found
    for dtype in _LABEL_DTYPES[:-1]:
        try:
            return ndi.label(mask, output=dtype)
        except RuntimeError:  # scipy: "insufficient bit-depth in requested output type"
            continue
    return ndi.label(mask, output=_LABEL_DTYPES[-1])


def _label_compact_gpu(g, mask: np.ndarray) -> tuple[np.ndarray, int]:
    labels, n = g.ndi.label(g.xp.asarray(mask))
    small = n <= np.iinfo(_LABEL_DTYPES[0]).max
    return backend.to_host(labels.astype(_LABEL_DTYPES[0] if small else _LABEL_DTYPES[-1])), int(n)


def label_sizes(labels: np.ndarray, n: int) -> np.ndarray:
    """Voxels of each label 0..``n`` of ``labels`` (``np.bincount(labels.ravel())`` with
    ``n + 1`` bins), counted a z-slice at a time: bincount's int64 copy of a whole
    volume is never made."""
    if (sizes := backend.offload(_label_sizes_gpu, labels, n)) is not None:
        return sizes
    planes = labels if labels.ndim == 3 else (labels,)
    sizes = np.zeros(n + 1, np.int64)
    for plane in planes:
        sizes += np.bincount(plane.ravel(), minlength=n + 1)
    return sizes


def _label_sizes_gpu(g, labels: np.ndarray, n: int) -> np.ndarray:
    sizes = g.xp.bincount(g.xp.asarray(labels).ravel(), minlength=n + 1)
    return backend.to_host(sizes).astype(np.int64)


def remove_small_labels(labels: np.ndarray, min_size: int) -> tuple[np.ndarray, int]:
    """``(labels, n)`` with every label of fewer than ``min_size`` pixels/voxels
    removed and the survivors relabelled 1..n in their original order (labels of
    exactly ``min_size`` are kept). ``labels`` is an integer label image, 0 the
    background; touching objects keep their own labels."""
    sizes = np.bincount(labels.ravel())
    keep = sizes >= min_size
    keep[0] = False  # background
    if not keep.any():
        return np.zeros_like(labels), 0
    remap = np.zeros(sizes.size, dtype=labels.dtype)
    remap[keep] = np.arange(1, keep.sum() + 1, dtype=labels.dtype)
    return remap[labels], int(keep.sum())

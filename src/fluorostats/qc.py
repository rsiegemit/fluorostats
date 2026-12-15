"""Quality control: overlay images for visual verification, and the checks of a loaded
array's values an analysis cannot see past (saturation, NaN, negative values, no
contrast), which `io` runs on every file it reads and re-exports."""

from __future__ import annotations

import math
from pathlib import Path

import imageio.v3 as iio
import numpy as np
from skimage import measure

from . import notes
from .colors import FOUND_RGB

# The colour a mask is drawn in over its image: what an analysis found, as on screen.
MASK_OVERLAY_RGB: tuple[int, int, int] = (FOUND_RGB[0], FOUND_RGB[1], FOUND_RGB[2])


def overlay_3d(
    vol: np.ndarray,
    mask: np.ndarray,
    out_path: Path,
    alpha: float = 0.5,
) -> None:
    """Save a MIP overlay: grayscale intensity + magenta mask.

    Parameters
    ----------
    vol : ndarray (Z, Y, X)
        Single-channel intensity volume.
    mask : ndarray (Z, Y, X)
        Binary mask, same shape as vol.
    out_path : Path
        Output PNG path.
    alpha : float
        Mask overlay opacity (0–1).
    """
    # Maximum intensity projection along Z
    mip_intensity = vol.max(axis=0).astype(np.float64)
    mip_mask = mask.max(axis=0)

    _save_overlay(mip_intensity, mip_mask, out_path, alpha)


def overlay_2d(
    img: np.ndarray,
    mask: np.ndarray,
    out_path: Path,
    alpha: float = 0.5,
) -> None:
    """Save a 2D overlay: grayscale intensity + magenta mask.

    Parameters
    ----------
    img : ndarray (Y, X)
        Single-channel intensity image.
    mask : ndarray (Y, X)
        Binary mask.
    out_path : Path
        Output PNG path.
    alpha : float
        Mask overlay opacity (0–1).
    """
    _save_overlay(img.astype(np.float64), mask, out_path, alpha)


def overlay_rgb(
    intensity: np.ndarray,
    mask: np.ndarray,
    color: tuple[int, int, int] = MASK_OVERLAY_RGB,
    alpha: float = 0.5,
) -> np.ndarray:
    """A 2D image stretched min-max to grey, with ``mask`` blended in ``color``.

    Returns a ``uint8`` (Y, X, 3) image; a flat image is black. The one overlay
    rule shared by the QC PNGs and `projections.mip_overlay`.
    """
    intensity = np.asarray(intensity, dtype=np.float64)
    vmin, vmax = intensity.min(), intensity.max()
    if vmax > vmin:
        gray = ((intensity - vmin) / (vmax - vmin) * 255).astype(np.uint8)
    else:
        gray = np.zeros_like(intensity, dtype=np.uint8)
    rgb = np.stack([gray, gray, gray], axis=-1).astype(np.float64)
    sel = np.asarray(mask, dtype=bool)
    rgb[sel] = rgb[sel] * (1 - alpha) + np.asarray(color, dtype=float) * alpha
    return rgb.astype(np.uint8)


# The fewest pixels an overlay's longer side is written at: a smaller image is enlarged by a
# whole factor, each pixel a block of equal ones (nearest neighbour, nothing smoothed or
# invented), so a tiny field is still legible where the overlay is shown.
OVERLAY_MIN_PX = 512


def legible(rgb: np.ndarray, min_px: int = OVERLAY_MIN_PX) -> np.ndarray:
    """``rgb`` enlarged by the smallest whole factor that brings its longer side to
    ``min_px`` (each pixel repeated); unchanged when it is that big already."""
    factor = -(-min_px // max(1, max(rgb.shape[:2])))
    return rgb if factor <= 1 else np.repeat(np.repeat(rgb, factor, axis=0), factor, axis=1)


def _save_overlay(
    intensity: np.ndarray,
    mask: np.ndarray,
    out_path: Path,
    alpha: float,
) -> None:
    """Write `overlay_rgb` (the mask in `MASK_OVERLAY_RGB`) to ``out_path``, a small image enlarged (`legible`)."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    iio.imwrite(str(out_path), legible(overlay_rgb(intensity, mask, alpha=alpha)))


# A channel with at least this fraction of its pixels at the largest value its data
# type holds is saturated: its brightest structures are clipped.
SATURATED_FRACTION = 1e-3

# The start of the NaN note a load makes (`check_values`), as `notes.quiet` matches it: a
# segmentation says the share itself, with what it did about it (`cli_measure`).
NAN_NOTE = r".*of the voxels are not a number \(NaN:"


def check_values(arr: np.ndarray, path: Path) -> None:
    """Note what an analysis cannot see in a loaded array (`notes.DataNote`): channels
    with saturated pixels (`SATURATED_FRACTION` at the data type's maximum), voxels that
    are not a number, values below zero, and one value everywhere: a file with no contrast
    when every channel holds one, else an empty channel beside channels that vary (an RGB
    picture's unused blue), which says nothing of a measure of the others (r14 ood N3)."""
    named = [
        f"{path.name}: channel {c + 1}" if len(arr) > 1 else path.name for c in range(len(arr))
    ]
    flat = [_check_channel(channel, which) for channel, which in zip(arr, named)]
    site = "voxel" if arr.ndim > 3 else "pixel"
    for c, (which, value) in enumerate(zip(named, flat)):
        if value is None:
            continue
        if all(v is not None for v in flat):
            notes.note(
                f"{which}: every {site} holds {value:g}: there is no contrast to measure.",
                "no_contrast",
                stacklevel=3,
            )
        else:
            notes.note(
                f"{which} holds {value:g} at every {site}; the file's other channels vary, "
                "so this says nothing of a measure of them.",
                "empty_channel",
                stacklevel=3,
                channel=c,  # counted from 0, as a run's record counts channels
            )


def value_range(arr: np.ndarray) -> tuple[float, float]:
    """The lowest and highest value of ``arr``, voxels that are not a number left out
    ((nan, nan) when every one is NaN). Read plane by plane, so it warns of nothing and
    touches no warning filter (not thread-safe, and requests run in threads), and it
    never holds a mask of the whole array."""
    if arr.dtype.kind != "f":
        return float(arr.min()), float(arr.max())
    lo, hi = math.inf, -math.inf
    for plane in arr.reshape(-1, *arr.shape[-2:]) if arr.ndim > 1 else [arr]:
        if not np.isnan(plane).all():
            lo, hi = min(lo, float(np.nanmin(plane))), max(hi, float(np.nanmax(plane)))
    return (lo, hi) if lo <= hi else (math.nan, math.nan)


def two_values(channel: np.ndarray) -> tuple[float, float] | None:
    """The lower and the higher value of ``channel`` when it holds exactly those two (voxels
    that are not a number left out): an image already segmented, a mask exported from another
    tool. None for a channel of one value or of more."""
    lo, hi = value_range(channel)
    if not lo < hi:
        return None
    planes = channel.reshape(-1, *channel.shape[-2:])
    # `p != p` is true where a float is NaN, and false for every integer and bool
    held = sum(np.count_nonzero((p == lo) | (p == hi) | (p != p)) for p in planes)
    return (lo, hi) if held == channel.size else None


# What tells a label image from a photograph is how the pixels of one value lie. A label id
# fills about one region (an object), so the regions number about the distinct ids; a photograph's
# equal values form bands and speckle, many regions to a value, and where two values touch they
# differ by one step. A lossy JPEG never meets this: its blocks and ringing leave regions by the
# hundred to an id. One id is a two-valued channel, a mask (`two_values`).
LABEL_MIN_IDS = 2
LABEL_REGIONS_PER_ID = 1.5
LABEL_REGIONS_SLACK = 2  # an object cut in two by a plane, a mask's stray speck
LABEL_ONE_STEP_SHARE = 0.9  # of the touching pairs of different ids: a photograph's bands


def _is_banded(plane: np.ndarray) -> bool:
    """True when at least `LABEL_ONE_STEP_SHARE` of the touching pairs of different non-zero
    values of ``plane`` differ by exactly one (a photograph's levels, not a segmenter's ids)."""
    gaps = []
    for a, b in ((plane[:, :-1], plane[:, 1:]), (plane[:-1], plane[1:])):
        touching = (a != b) & (a > 0) & (b > 0)
        gaps.append(np.abs(a[touching] - b[touching]))
    gap = np.concatenate(gaps)
    return gap.size > 0 and np.mean(gap == 1) >= LABEL_ONE_STEP_SHARE


def label_ids(channel: np.ndarray) -> int | None:
    """The largest id of ``channel`` when it is a label image (a segmenter's export: whole
    numbers from 0, the background, up; at least `LABEL_MIN_IDS` ids, about one region to an id
    and not a photograph's bands, counted on the plane holding the most non-zero pixels); else
    None. A float is one when all its values are whole numbers. Two values alone make a mask
    (`two_values`)."""
    if channel.dtype.kind not in "uif":
        return None
    lo, hi = value_range(channel)
    if lo != 0 or not 1 <= hi < math.inf:
        return None
    planes = channel.reshape(-1, *channel.shape[-2:])
    if channel.dtype.kind == "f" and not all(np.all((p == np.floor(p)) | (p != p)) for p in planes):
        return None
    plane = np.nan_to_num(max(planes, key=np.count_nonzero)).astype(np.int64)
    regions = measure.label(plane, background=0, return_num=True)[1]
    if regions > LABEL_REGIONS_PER_ID * hi + LABEL_REGIONS_SLACK:  # ids <= hi: no need to count
        return None
    ids = np.unique(plane[plane > 0]).size
    if ids < LABEL_MIN_IDS or regions > LABEL_REGIONS_PER_ID * ids + LABEL_REGIONS_SLACK:
        return None
    return None if _is_banded(plane) else int(hi)


def read_as_mask(channel: np.ndarray, valid: np.ndarray | None = None) -> np.ndarray | None:
    """The foreground of ``channel`` when it is a segmentation already (two values, the higher
    foreground: `two_values`; or a label image, every id foreground: `label_ids`), as given,
    with a note (``read_as_mask``) that says so; None for a picture. ``valid`` is the region
    measured (`segment.finite_region`): nothing outside it is foreground."""
    if (pair := two_values(channel)) is not None:
        low, high = pair
        notes.note(
            f"this channel holds only two values ({low:g} and {high:g}): it was read as a mask "
            f"({high:g} is foreground) and measured as given, with no smoothing, background "
            "subtraction, threshold, opening or --min-size.",
            "read_as_mask",
            stacklevel=3,
            low=low,
            high=high,
        )
        mask = channel == high
    elif (ids := label_ids(channel)) is not None:
        notes.note(
            f"this channel looks like a label image (whole numbers from 0 to {ids}, each in "
            "regions of its own): it was read as a mask (every pixel above 0 is foreground) "
            "and measured as given, with no smoothing, background subtraction, threshold, "
            "opening or --min-size.",
            "read_as_mask",
            stacklevel=3,
            ids=ids,
        )
        mask = channel > 0
    else:
        return None
    return mask if valid is None else mask & valid


def _check_channel(channel: np.ndarray, which: str) -> float | None:
    """Note saturated, missing and negative values; the one value ``channel`` holds
    everywhere, else None."""
    if channel.dtype.kind in "ui":
        top = np.iinfo(channel.dtype).max
        # plane by plane: a comparison of a whole channel would copy it
        share = sum(np.count_nonzero(plane == top) for plane in channel) / channel.size
        if share >= SATURATED_FRACTION and two_values(channel) is None:  # not a mask
            notes.note(
                f"{which}: {share:.2%} of the pixels are at {top}, the largest value the "
                "file's data type holds: they are saturated, so the brightest intensities "
                "are clipped.",
                "saturated",
                stacklevel=4,
            )
    elif channel.dtype.kind == "f" and (missing := sum(np.isnan(p).sum() for p in channel)):
        notes.note(
            f"{which}: {missing / channel.size:.2%} of the voxels are not a number (NaN: "
            "masked, or outside a registered field).",
            "nan",
            stacklevel=4,
        )
    lo, hi = value_range(channel)
    if lo < 0:
        notes.note(f"{which}: values go down to {lo:g}, below zero.", "negative", stacklevel=4)
    return lo if lo == hi else None

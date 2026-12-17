"""Quality control: overlay images for visual verification, and the checks of a loaded
array's values an analysis cannot see past (saturation, NaN, negative values, no
contrast), which `io` runs on every file it reads and re-exports."""

from __future__ import annotations

import math
from collections.abc import Sequence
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


def _is_placeholder(name: str) -> bool:
    """A name the reader made up for an unnamed channel ("Ch2"), not one the file gives."""
    return name.lower().startswith("ch") and name[2:].isdigit()


def _signal_words(signal: list[int], names: Sequence[str]) -> str:
    """The channels holding signal, as a reader names them: "the green channel" for
    colours the file names, else "channel 2" (counted from 1)."""
    colours = [names[c].lower() for c in signal if c < len(names) and not _is_placeholder(names[c])]
    if len(colours) == len(signal):
        return f"the {' and '.join(colours)} {'channel' if len(signal) == 1 else 'channels'}"
    return f"channel{'' if len(signal) == 1 else 's'} {' and '.join(str(c + 1) for c in signal)}"


def check_values(arr: np.ndarray, path: Path, names: Sequence[str] = ()) -> None:
    """Note what an analysis cannot see in a loaded array (`notes.DataNote`): channels
    with saturated pixels (`SATURATED_FRACTION` at the data type's maximum), voxels that
    are not a number, values below zero, and one value everywhere: a file with no contrast
    when every channel holds one, else an empty channel beside channels that vary (an RGB
    picture's unused blue), which says nothing of a measure of the others (r14 ood N3).
    Several empty channels beside those that vary (a green-only picture's red and blue)
    are said once for the file, of the channels that hold signal (`names`: the file's
    channel names)."""
    named = [
        f"{path.name}: channel {c + 1}" if len(arr) > 1 else path.name for c in range(len(arr))
    ]
    flat = [_check_channel(channel, which) for channel, which in zip(arr, named)]
    site = "voxel" if arr.ndim > 3 else "pixel"
    empty = [c for c, v in enumerate(flat) if v is not None]
    if 1 < len(empty) < len(flat):
        signal = [c for c in range(len(flat)) if c not in empty]
        notes.note(
            f"{path.name}: only {_signal_words(signal, names)} "
            f"{'holds' if len(signal) == 1 else 'hold'} signal; the other channels hold one "
            f"value at every {site}, so this says nothing of a measure of them.",
            "signal_channels",
            stacklevel=3,
            signal=signal,  # counted from 0, as a run's record counts channels
            empty=empty,
        )
        return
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


# A label image is never read on a guess: the user says so (`read_as_mask`'s ``labels``,
# ``--channel-is-labels``). What tells one from a photograph is only a hint (`label_ids`): how the
# pixels of one value lie. A label id fills about one region (an object), so the regions number
# about the distinct ids; a photograph's equal values form bands and speckle, many regions to a
# value, and where two values touch they differ by one step. A class image (a few ids, many
# objects each) has few ids and large regions. A lossy JPEG never meets this: its blocks and
# ringing leave regions by the hundred to an id. One id is a two-valued channel (`two_values`).
LABEL_MIN_IDS = 2
LABEL_REGIONS_PER_ID = 1.5
LABEL_REGIONS_SLACK = 2  # an object cut in two by a plane, a mask's stray speck
LABEL_ONE_STEP_SHARE = 0.9  # of the touching pairs of different ids: a photograph's bands
LABEL_MIN_TOUCHING = 20  # fewer touching pairs say nothing of bands (a few cells, ids in a row)
LABEL_CLASSES = 8  # the most ids of a class image: whole numbers 1..8 ...
LABEL_CLASS_REGION_PX = 16  # ... in regions of at least this many pixels on average
LABEL_FLAT_REGION_PX = (
    2  # a region of one pixel is a picture's speck, not an object (a masked 16-bit picture)
)


def _is_banded(plane: np.ndarray) -> bool:
    """True when at least `LABEL_ONE_STEP_SHARE` of the touching pairs of different non-zero
    values of ``plane`` differ by exactly one (a photograph's levels, not a segmenter's ids);
    False for fewer than `LABEL_MIN_TOUCHING` pairs."""
    gaps = []
    for a, b in ((plane[:, :-1], plane[:, 1:]), (plane[:-1], plane[1:])):
        touching = (a != b) & (a > 0) & (b > 0)
        gaps.append(np.abs(a[touching] - b[touching]))
    gap = np.concatenate(gaps)
    return gap.size >= LABEL_MIN_TOUCHING and np.mean(gap == 1) >= LABEL_ONE_STEP_SHARE


def label_ids(channel: np.ndarray) -> int | None:
    """The largest id of ``channel`` when it looks like a label image (whole numbers from 0,
    the background, up; at least `LABEL_MIN_IDS` ids; about one region to an id, of
    at least `LABEL_FLAT_REGION_PX` pixels on average, and not a photograph's bands, or at most `LABEL_CLASSES` ids in large regions, counted on the plane
    holding the most non-zero pixels); else None. A float looks like one when all its values
    are whole numbers. It only gives a hint (`read_as_mask`): a label image is measured as one
    when the user says so. Two values alone make a mask (`two_values`)."""
    if channel.dtype.kind not in "uif":
        return None
    lo, hi = value_range(channel)
    if lo not in (0, -1) or not 1 <= hi < math.inf:  # -1: a segmenter's background or void
        return None
    planes = channel.reshape(-1, *channel.shape[-2:])
    if channel.dtype.kind == "f" and not all(np.all((p == np.floor(p)) | (p != p)) for p in planes):
        return None
    plane = np.maximum(np.nan_to_num(max(planes, key=np.count_nonzero)), 0).astype(np.int64)
    regions = measure.label(plane, background=0, return_num=True)[1]
    classes = hi <= LABEL_CLASSES and np.count_nonzero(plane) >= LABEL_CLASS_REGION_PX * regions
    if regions > LABEL_REGIONS_PER_ID * hi + LABEL_REGIONS_SLACK and not classes:  # ids <= hi
        return None
    ids = np.unique(plane[plane > 0]).size
    if ids < LABEL_MIN_IDS:
        return None
    objects = np.count_nonzero(plane) >= LABEL_FLAT_REGION_PX * regions
    flat = (
        regions <= LABEL_REGIONS_PER_ID * ids + LABEL_REGIONS_SLACK
        and objects
        and not _is_banded(plane)
    )
    return int(hi) if classes or flat else None


LABEL_SWITCH = "--channel-is-labels"  # what a hint and a note call the label switch by default
LABEL_NEARLY_ALL = 0.95  # of the measured pixels: more foreground than this is not a label image's


def read_as_mask(
    channel: np.ndarray,
    valid: np.ndarray | None = None,
    *,
    channel_is_labels: bool = False,
    switch: str = LABEL_SWITCH,
    which: str | None = None,
) -> np.ndarray | None:
    """The foreground of ``channel`` when it is a segmentation already, as given, with a note
    (``read_as_mask``) that says so; None for a picture. A channel of exactly two values is a
    mask, the higher foreground (`two_values`), with or without ``channel_is_labels``. With it
    (the user says it is a label or class image) every value above the background is
    foreground: 0 when any pixel is 0 (a void below it, such as -1, is not foreground), else
    the lowest value, which the note names. The note also asks whether it is the right channel when the foreground is
    more than `LABEL_NEARLY_ALL` of the measured pixels. A picture that looks like a label
    image (`label_ids`) gets a note (``looks_like_labels``) naming the option, and is
    thresholded; ``switch`` is how that note names the option the caller reads
    ``channel_is_labels`` from; ``which`` names the channel ("dead") in the note's ``channel`` field, so a
    caution about the right channel can say which. ``valid`` is the region measured (`segment.finite_region`): nothing outside
    it is foreground."""
    if (pair := two_values(channel)) is not None:
        low, high = pair
        notes.note(
            f"{_this(which)} holds only two values ({low:g} and {high:g}): it was read as a mask "
            f"({high:g} is foreground) and measured as given, with no smoothing, background "
            "subtraction, threshold, opening or --min-size.",
            "read_as_mask",
            stacklevel=3,
            low=low,
            high=high,
        )
        mask = channel == high
    elif channel_is_labels:
        lo, hi = value_range(channel)
        has_zero = any((p == 0).any() for p in channel.reshape(-1, *channel.shape[-2:]))
        floor = 0 if has_zero else lo
        mask = channel > floor
        foreground = np.count_nonzero(mask if valid is None else mask & valid)
        measured = channel.size if valid is None else np.count_nonzero(valid)
        clauses = [
            f"every pixel above {floor:g} is foreground, measured as given, with no smoothing, "
            "background subtraction, threshold, opening or --min-size"
        ]
        if not has_zero:
            clauses.append(f"no pixel is 0: the lowest value, {lo:g}, was taken as background")
        nearly_all = foreground > LABEL_NEARLY_ALL * max(measured, 1)
        not_numbered = not nearly_all and label_ids(np.where(mask, channel - floor, 0)) is None
        # the question names its channel when the caller does (two channels, one note each: r38 synthetic N49)
        ask = f"is the {which} channel the right one?" if which else "is this the right channel?"
        if nearly_all:
            clauses.append(f"nearly every pixel is a labelled object: {ask}")
        elif not_numbered:  # a picture, not numbered objects
            clauses.append(
                f"its values do not look like numbered objects (whole numbers, about one region to each): {ask}"
            )
        notes.note(
            f"{_this(which)} was read as a label image, as asked "
            "(each object numbered): "
            + "; ".join(clauses)
            + ("" if clauses[-1].endswith("?") else "."),
            "read_as_mask",
            stacklevel=3,
            ids=int(np.nan_to_num(hi)),
            background=float(floor),
            right_channel=bool(
                nearly_all or not_numbered
            ),  # the note asks if it is the right channel
            channel=which,
        )
    else:
        hint_labels(channel, stacklevel=4, switch=switch, which=which)
        return None
    return mask if valid is None else mask & valid


def _this(which: str | None) -> str:
    """How a note opens on its channel: "the dead channel" when the caller names it (Live/Dead
    has two, one note each: r40 synthetic L-1), else "this channel"."""
    return f"the {which} channel" if which else "this channel"


def hint_labels(
    channel: np.ndarray,
    stacklevel: int = 3,
    switch: str = LABEL_SWITCH,
    which: str | None = None,
) -> None:
    """Note (``looks_like_labels``) when ``channel``, measured as a picture, looks like a label
    image (`label_ids`): a hint that names the option (``switch``) and the channel (``which``),
    never a reading."""
    if (ids := label_ids(channel)) is not None:
        notes.note(
            f"{_this(which)} looks like a label image (whole numbers from 0 to {ids}, each in "
            "regions of its own) but was measured as a picture; if it is one, say so "
            f"({switch}).",
            "looks_like_labels",
            stacklevel=stacklevel,
            ids=ids,
            switch=switch,
        )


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

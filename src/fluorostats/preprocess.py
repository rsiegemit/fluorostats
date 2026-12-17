"""Preprocessing: channel selection, denoising, background subtraction, auto-crop,
depth-attenuation correction."""

from __future__ import annotations

import contextlib
import json
import math
import re
import shutil
import tempfile
import time
from collections.abc import Callable, Iterator
from contextvars import ContextVar
from pathlib import Path

import numpy as np
from scipy import ndimage
from skimage.filters import gaussian
from skimage.morphology import dilation, disk, ellipse, erosion

from . import backend, notes


# `auto_crop`: an edge row or column is padding only when its intensity SD is below this
# fraction of the image's line noise (the median, over rows and columns with any, of the
# noise measured from neighbouring-pixel differences), i.e. flatter than any real sample
# background. Hand-set; no benchmark table chose it.
AUTO_CROP_FLAT_FRACTION = 0.1

# `auto_crop`: a strip is never padding when the sample inside holds a square of this many
# pixels a side all at the strip's value: empty sample between or around objects (a
# background clipped to 0), which padding cannot be told from. Random dark texture (a
# 15 %-occupied 8-bit sample) holds no such square; the gaps between cells do. Hand-set.
AUTO_CROP_SAMPLE_PATCH = 9

# `background_subtract` of a stack says how far it has got about this often (seconds), in
# the run's log: a large radius on a large stack takes minutes before the stack is done.
PROGRESS_SECONDS = 10.0

# Where a long step says how far it has got (`reporting`): nowhere unless the caller asks, so a
# library call or the interface's preview writes nothing of its own.
_progress: ContextVar[Callable[[str], None] | None] = ContextVar(
    "preprocess_progress", default=None
)


@contextlib.contextmanager
def reporting(say: Callable[[str], None]) -> Iterator[None]:
    """Long steps in the block (`background_subtract` of a stack) tell ``say`` how far they
    have got, about every `PROGRESS_SECONDS`: a command passes a line printer."""
    token = _progress.set(say)
    try:
        yield
    finally:
        _progress.reset(token)


# A denoised stack larger than this many bytes is kept in an unnamed temporary file
# that the system pages in and out (`scratch_array`), not in memory: a real-size
# Keyence BZ-X tube channel (2748 x 3664 x 106) is 8.5 GB of float64.
DISK_BACKED_BYTES = 2**30

# Real dye/fluorophore names that indicate the green / F-actin channel: dyes.json's
# "signal", the vocabulary the interface reads too. Deliberately NOT a positional token
# like "ch2": the loader pads missing channel names with placeholders "Ch1", "Ch2", …
# (always placeholders for Leica), so a "ch2" pattern would match invented metadata as
# if it were a real dye. The "channel 2 is green" convention is instead handled by the
# positional fallback below (n_ch == 2 → index 1).
_DYES = json.loads(Path(__file__).with_name("dyes.json").read_text(encoding="utf-8"))
_GREEN_PATTERNS = re.compile("|".join(_DYES["signal"]), re.IGNORECASE)
# Nuclear stains and transmitted light (dyes.json): never the signal while another is left.
_NOT_SIGNAL = re.compile("|".join(_DYES["nuclear_or_transmitted"]), re.IGNORECASE)


def green_channel_index(
    channel_names: list[str],
    n_channels: int,
    override: int | str | None = None,
) -> int:
    """Index of the signal (green / F-actin / dye) channel among ``n_channels``.

    Resolution order: an explicit ``override`` (index or name substring); else the
    first channel whose name matches a signal dye (dyes.json ``signal``; a note when
    several do); else the one
    channel that is no nuclear stain or transmitted light (DAPI beside a TRITC
    tracer); else a positional convention (1 channel -> 0; 2, 3 or 4 channels -> 1,
    i.e. the green of RGB/RGBA or the usual confocal second channel; otherwise 0),
    passing over a nuclear stain or transmitted light to the first channel that is
    neither. The positional fallback is a guess and is announced with a RuntimeWarning.
    """
    if override is not None:
        return _resolve_override(override, channel_names, n_channels)
    if green := [i for i, name in enumerate(channel_names) if _GREEN_PATTERNS.search(name)]:
        if len(green) > 1:
            dyes = ", ".join(channel_names[i] for i in green)
            places = ", ".join(str(i + 1) for i in green[:-1]) + f" and {green[-1] + 1}"
            notes.note(
                f"channels {places} ({dyes}) {'both' if len(green) == 2 else 'all'} name a "
                f"green dye; measured channel "
                f"{green[0] + 1}, the first. Choose the channel to measure if that is not "
                "the signal.",
                "channel_first_of_several",
                stacklevel=2,
            )
        return green[0]
    if n_channels == 1:
        return 0
    named = [*channel_names, *[""] * n_channels][:n_channels]
    stained = [i for i in range(n_channels) if not _NOT_SIGNAL.search(named[i])]
    if len(stained) == 1:
        i = stained[0]
        others = ", ".join(n for j, n in enumerate(named) if j != i)
        notes.note(
            f"channel {i + 1} ({named[i] or 'unnamed'}) measured: the other "
            f"channel{'s are' if n_channels > 2 else ' is'} a nuclear stain or transmitted "
            f"light ({others}). Choose the channel to measure if that is not the signal.",
            "channel_by_elimination",
            stacklevel=2,
        )
        return i
    idx = 1 if n_channels in (2, 3, 4) else 0
    if stained and idx not in stained:
        idx = stained[0]
    name = f" ({channel_names[idx]})" if idx < len(channel_names) else ""
    names = ", ".join(channel_names) or "no names"
    notes.note(
        f"no channel name shows which of the {n_channels} channels ({names}) to measure; "
        f"measured channel {idx + 1}{name}, taken by position. Choose the channel to "
        "measure if that is not the signal.",
        "channel_position",
        stacklevel=2,
    )
    return idx


def measured_channel(index: int, names: list[str]) -> str:
    """The measured channel as ``"<index> (<name>)"`` for a run's per-stack record
    (``channel_used``)."""
    return f"{index} ({names[index]})" if index < len(names) else str(index)


def select_green_channel(
    arr: np.ndarray,
    channel_names: list[str],
    override: int | str | None = None,
) -> np.ndarray:
    """Select the green / F-actin channel from a multi-channel array.

    Parameters
    ----------
    arr : ndarray
        Array with leading channel axis: (C, ...).
    channel_names : list[str]
        Names for each channel.
    override : int or str, optional
        Force a specific channel by index or name substring.

    Returns
    -------
    ndarray
        Single-channel array with channel axis removed. See
        `green_channel_index` for how the channel is chosen.
    """
    return arr[green_channel_index(channel_names, arr.shape[0], override)]


def _resolve_override(override: int | str, channel_names: list[str], n_ch: int) -> int:
    if isinstance(override, int):
        if 0 <= override < n_ch:
            return override
        raise ValueError(f"Channel index {override} out of range (0..{n_ch - 1})")
    # String match
    for i, name in enumerate(channel_names):
        if override.lower() in name.lower():
            return i
    raise ValueError(f"No channel matching '{override}' in {channel_names}")


def denoise(arr: np.ndarray, sigma: float = 1.0, valid: np.ndarray | None = None) -> np.ndarray:
    """Gaussian denoise a 2D image or a 3D (Z, Y, X) stack.

    A 3D stack is blurred in-plane, one z-slice at a time (no cross-slice
    blur) — cheap on memory and matched to confocal sampling, where the
    in-plane PSF dominates; its float64 result is a `scratch_array`. Pass a
    single channel, not a (C, Z, Y, X) volume.

    ``valid`` is the measured region (`segment.finite_region`): each measured voxel is then
    the Gaussian-weighted mean of the measured voxels around it (normalised convolution),
    so the region's edge is not darkened by what lies outside it. ``arr`` must be finite
    everywhere; the voxels outside the region keep its value there.
    """
    if valid is None:
        return _blur(arr, sigma)
    weight = _blur(valid.astype(np.float64), sigma)
    out = _blur(np.where(valid, arr, 0.0), sigma)
    np.divide(out, weight, out=out, where=valid)
    out[~valid] = arr[~valid]
    return out


def _blur(arr: np.ndarray, sigma: float) -> np.ndarray:
    """`denoise` of a whole array."""
    if arr.ndim not in (2, 3):
        raise ValueError(
            f"denoise expects a 2D (Y, X) image or a 3D (Z, Y, X) stack, got "
            f"shape {arr.shape}; pass one channel of a (C, Z, Y, X) volume"
        )
    if (out := backend.offload(_blur_gpu, arr, sigma)) is not None:
        return out
    if arr.ndim == 2:
        return gaussian(arr, sigma=sigma, preserve_range=True)

    # 3D: per-slice
    out = scratch_array(arr.shape, np.float64)
    for z in range(arr.shape[0]):
        out[z] = gaussian(arr[z], sigma=sigma, preserve_range=True)
    return out


def _blur_gpu(g, arr: np.ndarray, sigma: float) -> np.ndarray:
    """`_blur` on the GPU: the whole stack at once, blurred in-plane only, in the float type
    skimage blurs ``arr`` in (float32 for float16/32, else float64)."""
    single = arr.dtype in (np.float16, np.float32)
    a = g.xp.asarray(arr, dtype=np.float32 if single else np.float64)
    sig = sigma if arr.ndim == 2 else (0, sigma, sigma)
    out = backend.to_host(g.ski.filters.gaussian(a, sigma=sig, preserve_range=True))
    return out if arr.ndim == 2 else out.astype(np.float64, copy=False)


def scratch_array(shape: tuple[int, ...], dtype) -> np.ndarray:
    """An uninitialised array, in memory up to `DISK_BACKED_BYTES` and above that in an
    unnamed temporary file (removed when the array is freed) that the system pages in and
    out, so that one large intermediate does not have to fit in memory beside the stack.
    It holds the same numbers either way. Falls back to memory when the temporary
    folder has less than twice the array's size free."""
    nbytes = math.prod(shape) * np.dtype(dtype).itemsize
    if nbytes > DISK_BACKED_BYTES:
        folder = tempfile.gettempdir()
        if shutil.disk_usage(folder).free > 2 * nbytes:
            backing = tempfile.TemporaryFile(dir=folder)
            return np.memmap(backing, dtype=dtype, mode="w+", shape=shape).view(np.ndarray)
    return np.empty(shape, dtype)


def background_subtract(
    arr: np.ndarray, radius: int | tuple[int, int] = 15, valid: np.ndarray | None = None
) -> np.ndarray:
    """White top-hat background subtraction.

    Removes slowly varying background illumination. Applied per-slice
    for 3D data to handle confocal z-dependent intensity.

    ``radius`` is the disk structuring-element (footprint) radius in pixels
    for the white top-hat; it should exceed the largest foreground feature. A
    ``(ry, rx)`` pair of unequal radii is an ellipse (pixels that are not square,
    `background_radii`); an equal pair is the disk.
    ``valid`` is the measured region (`segment.finite_region`): the voxels outside it are
    neutral to the opening, as the image border is, so its edge is not read as dark.
    """
    ry, rx = (radius, radius) if isinstance(radius, int) else radius
    selem = disk(ry) if ry == rx else ellipse(rx, ry)
    if (out := backend.offload(_background_gpu, arr, selem, valid)) is not None:
        return out

    if arr.ndim == 2:
        return _tophat(arr, selem, valid)

    out = scratch_array(arr.shape, arr.dtype)
    said = time.monotonic()
    for z in range(arr.shape[0]):
        out[z] = _tophat(arr[z], selem, None if valid is None else valid[z])
        say = _progress.get()
        if say and time.monotonic() - said > PROGRESS_SECONDS:  # a long stack shows it is moving
            say(notes.labelled(f"background removed from {z + 1} of {len(arr)} planes"))
            said = time.monotonic()
    return out


def background_radii(radius_um: float, voxel_size_um: tuple[float, ...]) -> tuple[int, int]:
    """A `background_subtract` ``radius`` of about ``radius_um`` µm on the y and x axes of
    ``voxel_size_um`` (its last two entries): per axis ``round(radius_um / size)``, at least 1.
    For square pixels, the disk of ``round(radius_um / pixel)`` pixels."""
    ry, rx = (max(1, round(radius_um / float(s))) for s in tuple(voxel_size_um)[-2:])
    return ry, rx


def _tophat(plane: np.ndarray, selem: np.ndarray, valid: np.ndarray | None) -> np.ndarray:
    """The white top-hat of one plane; with ``valid``, the erosion sees the voxels outside it
    as the plane's highest value and the dilation as its lowest, so neither takes anything
    from them (the same as at the image border)."""
    if valid is None:
        return plane - _flat(_flat(plane, selem, np.minimum), selem, np.maximum)
    eroded = _flat(np.where(valid, plane, plane.max()), selem, np.minimum)
    return plane - _flat(np.where(valid, eroded, plane.min()), selem, np.maximum)


def _flat(plane: np.ndarray, selem: np.ndarray, op) -> np.ndarray:
    """The erosion (``op`` `np.minimum`) or dilation (`np.maximum`) of ``plane`` by a
    footprint whose rows are each one centred run (a disk or ellipse), with the image's
    border reflected: exactly skimage's `erosion` / `dilation` (mode "reflect"), but as the
    minimum or maximum of one 1D running filter per row width, shifted over the rows, so it
    costs the footprint's height, not its area: for a 65-pixel disk on a 1024 × 1024 float
    plane, about 20× faster (0.24 s against 5.3 s; 6× for a 17-pixel disk)."""
    half, h = selem.shape[0] // 2, plane.shape[0]
    if 2 * half >= h or selem.shape[1] > plane.shape[1]:
        # a footprint wider than the plane is reflected more than once, which ndimage's 2D
        # filters do differently from its 1D ones: there, skimage itself (a small plane)
        return (erosion if op is np.minimum else dilation)(plane, footprint=selem)
    filt = ndimage.minimum_filter1d if op is np.minimum else ndimage.maximum_filter1d
    padded = np.pad(plane, ((half, half), (0, 0)), mode="symmetric")  # ndimage's "reflect"
    widths = selem.sum(axis=1)
    out: np.ndarray | None = None
    for w in np.unique(widths[widths > 0]):
        line = filt(padded, size=int(w), axis=1, mode="reflect")
        for dy in np.flatnonzero(widths == w):
            rows = line[dy : dy + h]
            out = rows.copy() if out is None else op(out, rows, out=out)
    assert out is not None  # a footprint has at least its centre
    return out


def _background_gpu(g, arr: np.ndarray, selem: np.ndarray, valid) -> np.ndarray:
    """`background_subtract` on the GPU: every plane at once (a footprint one plane deep),
    each as `_tophat` does it."""
    xp, morph = g.xp, g.ski.morphology
    a = xp.asarray(arr if arr.ndim == 3 else arr[None])
    fp = xp.asarray(selem[None])
    if valid is None:
        out = morph.white_tophat(a, footprint=fp)
    else:
        v = xp.asarray(valid if arr.ndim == 3 else valid[None])
        top = a.max(axis=(1, 2), keepdims=True)
        eroded = morph.erosion(xp.where(v, a, top), footprint=fp)
        out = a - morph.dilation(
            xp.where(v, eroded, a.min(axis=(1, 2), keepdims=True)), footprint=fp
        )
    return backend.to_host(out).reshape(arr.shape)


def _note_crop(box: tuple[int, int, int, int], h: int, w: int) -> None:
    """Say how much of an ``h`` × ``w`` image `auto_crop` cut away as a border (none: silent)."""
    y0, y1, x0, x1 = box
    kept = (y1 - y0) * (x1 - x0)
    if kept == h * w:
        return
    share = round(100 * (1 - kept / (h * w)))
    notes.note(
        f"cropped {share} % of the image as a uniform border "
        f"(kept rows {y0}–{y1}, columns {x0}–{x1} of {h} × {w}); turn off cropping "
        "if that was the sample.",
        "cropped",
        stacklevel=3,
        cropped_pct=share,
    )


def _leading(flat: np.ndarray) -> int:
    """How many lines from the start of ``flat`` are flat, without a break."""
    return int(np.argmin(flat)) if not flat.all() else len(flat)


def auto_crop(arr: np.ndarray, margin: int = 5) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """Crop away constant padding that microscope software added around an image.

    A side is cropped only when the strip along it reaches the edge and is one value
    throughout: its SD is below `AUTO_CROP_FLAT_FRACTION` of the image's typical line
    noise (from neighbouring-pixel differences). Empty sample between sparse or clustered
    objects carries that noise, so it is never taken for a border; and a strip with the
    value of a line of the sample that is as flat (noise-free background between objects)
    is kept, since padding cannot be told from that sample.

    Parameters
    ----------
    arr : ndarray (Y, X) or (C, Y, X)
        Image array. If multi-channel, uses the mean across channels.
    margin : int
        Extra pixels to trim inward after detecting the border.

    Returns
    -------
    (cropped_array, (y0, y1, x0, x1))
        Cropped array and the crop coordinates applied.
    """
    has_channel = arr.ndim == 3
    work = arr.mean(axis=0) if has_channel else arr.astype(np.float64)
    h, w = work.shape
    if min(h, w) < 2:  # one row or column: no neighbouring pixels to measure line noise from
        return arr, (0, h, 0, w)

    # candidate border: edge lines flatter than the lines' typical noise (each line's
    # robust SD from its median neighbouring-pixel difference, which objects do not move)
    noise = np.concatenate([np.median(np.abs(np.diff(work, axis=a)), axis=a) for a in (1, 0)]) * (
        1.4826 / math.sqrt(2)
    )
    noisy = noise[noise > 0]  # NaN (a masked line) is neither: a mask's lines may all be flat
    tol = AUTO_CROP_FLAT_FRACTION * float(np.median(noisy)) if noisy.size else 0.0
    top, bottom = _leading(work.std(axis=1) <= tol), _leading(work.std(axis=1)[::-1] <= tol)
    left, right = _leading(work.std(axis=0) <= tol), _leading(work.std(axis=0)[::-1] <= tol)
    if top + bottom >= h or left + right >= w:  # flat throughout: nothing to keep apart
        return arr, (0, h, 0, w)

    # the values of the sample's own flat lines: empty, noise-free background between its
    # objects, which a strip of the same value cannot be told from
    inside = work[top : h - bottom, left : w - right]
    flat_in = [inside.mean(axis=a)[inside.std(axis=a) <= tol] for a in (1, 0)]
    sample_flat = np.concatenate(flat_in)
    square = np.ones((AUTO_CROP_SAMPLE_PATCH, AUTO_CROP_SAMPLE_PATCH), bool)

    def sample_has(value: float) -> bool:
        """Whether the sample itself has empty patches of ``value``: a flat line, or a
        square of `AUTO_CROP_SAMPLE_PATCH` pixels (the gaps around clipped-to-0 cells)."""
        at = np.abs(inside - value) <= tol
        return bool((np.abs(sample_flat - value) <= tol).any()) or bool(
            ndimage.binary_erosion(at, square, border_value=0).any()
        )

    def padding(strip: np.ndarray) -> bool:
        """One value throughout (not one per line), and not a value of the sample's own
        empty background."""
        return strip.size > 0 and float(strip.std()) <= tol and not sample_has(float(strip.mean()))

    # the inward margin applies only on sides with padding, so a borderless image is
    # not trimmed by `margin` on every side
    y0 = top + margin if padding(work[:top]) else 0
    y1 = h - bottom - margin if padding(work[h - bottom :]) else h
    x0 = left + margin if padding(work[:, :left]) else 0
    x1 = w - right - margin if padding(work[:, w - right :]) else w

    if y1 <= y0 or x1 <= x0:
        return arr, (0, h, 0, w)

    _note_crop((y0, y1, x0, x1), h, w)
    if has_channel:
        return arr[:, y0:y1, x0:x1], (y0, y1, x0, x1)
    return arr[y0:y1, x0:x1], (y0, y1, x0, x1)


# The reference slices `attenuation_correct` can scale every slice to.
ATTENUATION_REFERENCES = ("max", "first", "mean")


def attenuation_correct(
    volume: np.ndarray,
    z_axis: int = 0,
    *,
    reference: str = "max",
) -> np.ndarray:
    """Per-z intensity normalisation to compensate depth attenuation.

    Each z slice is scaled so its mean matches a reference slice (the brightest
    slice by default, i.e. shallow, least-attenuated). Signal that then *stays*
    low with depth reflects genuine biology, not optical decay — use before
    `viability.viability_depth_profile` to check a death gradient is real, or before
    thresholding a deep stack (`segment.segment_channel`).

    ``reference`` is ``"max"``, ``"first"`` (the first slice) or ``"mean"`` (the
    mean of the slice means). Returns a new float array; the input is not modified.
    """
    if reference not in ATTENUATION_REFERENCES:
        raise ValueError(f"reference must be one of {ATTENUATION_REFERENCES}, got {reference!r}")
    vol = volume.astype(np.float32)
    axes = tuple(a for a in range(vol.ndim) if a != z_axis)
    slice_means: np.ndarray = vol.mean(axis=axes)
    if reference == "max":
        ref = slice_means.max()
    elif reference == "first":
        ref = slice_means.flat[0]
    else:  # "mean"
        ref = slice_means.mean()
    scale = np.divide(ref, slice_means, out=np.ones_like(slice_means), where=slice_means > 0)
    shape = [1] * vol.ndim
    shape[z_axis] = -1
    return vol * scale.reshape(shape)

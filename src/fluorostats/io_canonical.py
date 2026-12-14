"""Canonical array layout for loaded microscopy files.

Every loader hands its reader's array to ``canonicalize_volume`` -> ``(C, Z, Y, X)``
or ``canonicalize_image`` -> ``(C, Y, X)``. When the reader names its axes
(tifffile, nd2, czifile letters) the array is reordered by name; otherwise the
order is guessed from the shape, with a warning wherever the guess is ambiguous.
Both return the array and a new ``meta`` whose ``channel_names`` are padded up to
the channel count; the ``meta`` passed in is not modified.
"""

from __future__ import annotations

import contextlib
import contextvars
import os
from collections.abc import Iterator
from typing import cast

import numpy as np

from . import notes
from .notes import DataNote

__all__ = [
    "NOT_2D",
    "PLANES_ENV",
    "SERIES_AXES",
    "TIME_POINTS_ENV",
    "TIME_POINT",
    "canonical_layout",
    "chosen_series",
    "canonicalize_volume",
    "canonicalize_image",
    "image_axes",
    "planes",
    "planes_mode",
    "series",
    "series_at",
    "squeeze_singleton_dims",
    "time_points",
    "time_points_mode",
]

# What the readers call a time axis (an ``index_axes`` value).
TIME_POINT = "time point"
# How a time-lapse is read, set for a whole run (and its worker processes) by the
# analysis commands' --time-points: "first" (the first time point, the default) or
# "max" (the maximum over time, voxel by voxel). One file's frame (`time_points` with
# a 0-based index, a `Frame`) is read on its own.
TIME_POINTS_ENV = "FLUOROSTATS_TIME_POINTS"


# The same choice for one thread's reads (the GUI's previews), before the run's.
_time_points: contextvars.ContextVar[str | int | None] = contextvars.ContextVar(
    "time_points", default=None
)


# Which image of a container a read takes (an OME-TIFF's series, a LIF's image, a CZI's
# scene, an ND2's position), 0-based, set for one read by a `io.Frame`'s ``series``;
# None: nobody chose, the first is read and the others announced.
_series: contextvars.ContextVar[int | None] = contextvars.ContextVar("series", default=None)
# The index axes (`_by_axis_names`) that are a container's images, chosen by `series`.
SERIES_AXES = ("position", "scene")


def chosen_series() -> int | None:
    """The image of a container this thread's read takes (`series`); None when unchosen."""
    return _series.get()


@contextlib.contextmanager
def series(index: int | None) -> Iterator[None]:
    """Read the ``index``-th image (0-based) of a container in this thread while the block runs."""
    token = _series.set(index)
    try:
        yield
    finally:
        _series.reset(token)


def series_at(n: int) -> int:
    """The chosen image (`chosen_series`, else the first) of a container of ``n``; a
    ValueError when the container has no such image."""
    i = chosen_series() or 0
    if i >= n:
        raise ValueError(f"image (series) {i + 1} was asked for; the file has {n}")
    return i


def time_points_mode() -> str | int:
    """How a time-lapse is read: a frame's index, or "max", when this thread
    (`time_points`) or else the run asks for it; otherwise "first"."""
    mode = _time_points.get()
    if isinstance(mode, int):
        return mode
    # exception CFG-3: worker processes inherit the run's reading choices through the environment
    return "max" if (mode or os.environ.get(TIME_POINTS_ENV)) == "max" else "first"


@contextlib.contextmanager
def time_points(mode: str | int) -> Iterator[None]:
    """Read time-lapses in this thread by ``mode`` ("first", "max", or a 0-based time
    point) while the block runs."""
    token = _time_points.set(mode)
    try:
        yield
    finally:
        _time_points.reset(token)


# What the planes of a file that does not name its plane axis are (tifffile's Q or I
# beside named Y and X, no Z or C): "z" (slices of one z-stack, the default) or
# "channels", set for a whole run by the analysis commands' --planes, or for one
# thread's reads (the GUI's, by the answer given for the file). Unset: z, said in a note.
PLANES_ENV = "FLUOROSTATS_PLANES"
PLANES = ("z", "channels")
_planes: contextvars.ContextVar[str | None] = contextvars.ContextVar("planes", default=None)


def planes_mode() -> str | None:
    """What unlabelled planes are read as, when this thread (`planes`) or else the run
    says (`PLANES`); None when nobody said, and they are read as z."""
    # exception CFG-3: worker processes inherit the run's reading choices through the environment
    mode = _planes.get() or os.environ.get(PLANES_ENV)
    return mode if mode in PLANES else None


@contextlib.contextmanager
def planes(mode: str | None) -> Iterator[None]:
    """Read unlabelled planes in this thread as ``mode`` (`PLANES`; None: as the run
    says) while the block runs."""
    token = _planes.set(mode)
    try:
        yield
    finally:
        _planes.reset(token)


def _time_points_of(axes: str | None, shape: tuple[int, ...]) -> dict:
    """``{"time_points": n}`` for a file whose axes name a time axis of n > 1 points."""
    n = dict(zip(axes or "", shape)).get("T", 1)
    return {"time_points": n} if n > 1 else {}


# A colour picture's samples, named by colour (`_per_sample_names` of an unnamed file).
_COLOUR_NAMES = {3: ["Red", "Green", "Blue"], 4: ["Red", "Green", "Blue", "Alpha"]}


def squeeze_singleton_dims(arr: np.ndarray) -> np.ndarray:
    """Remove singleton dimensions (common in CZI: B, S, T axes)."""
    while arr.ndim > 4 and arr.shape[0] == 1:
        arr = arr[0]
    while arr.ndim > 4 and arr.shape[-1] == 1:
        arr = arr[..., 0]
    if arr.ndim > 4:
        notes.warn(
            f"array of shape {arr.shape} has more than 4 non-singleton axes; keeping "
            "only the first index of each extra leading axis (e.g. time point, scene).",
            RuntimeWarning,
            stacklevel=4,
        )
    while arr.ndim > 4:
        arr = arr[0]
    return arr


# Axis letters kept in a canonical array (tifffile convention); S = colour samples,
# which become extra channels.
_CANONICAL_AXES = "CSZYX"


def _by_axis_names(arr: np.ndarray, axes: str, index_axes: dict[str, str]) -> np.ndarray | None:
    """(C, Z, Y, X) from the reader's axis letters (C, S, Z, Y, X), or None when
    the letters do not fit the array or a non-singleton axis is neither one of
    them nor an ``index_axes`` letter (then only the shape can be used).

    Colour samples become extra channels (channel-major). Each ``index_axes``
    axis (time point, position, ...) is reduced to its first index, announced.
    """
    sizes = dict(zip(axes, arr.shape))
    if len(axes) != arr.ndim or len(sizes) != arr.ndim or not {"Y", "X"} <= set(axes):
        return None
    if any(n > 1 and a not in _CANONICAL_AXES and a not in index_axes for a, n in sizes.items()):
        return None
    mode = time_points_mode()
    over_time = mode == "max"
    frame = mode if isinstance(mode, int) else None
    # a container's images (positions, scenes): the one chosen (`series`), else the first, said
    picked = {a: series_at(n) for a, n in sizes.items() if index_axes.get(a) in SERIES_AXES}
    for a, n in sizes.items():
        if a in index_axes and index_axes[a] == TIME_POINT and frame is not None:
            if frame >= n:
                raise ValueError(f"time point {frame + 1} was asked for; the file has {n}")
        elif a in picked and chosen_series() is not None:
            continue
        elif a in index_axes and n > 1:
            if over_time and index_axes[a] == TIME_POINT:
                text = f"a time-lapse of {n} time points: taking the maximum over time."
            elif index_axes[a] == TIME_POINT:
                text = f"a time-lapse of {n} time points: only the first is measured."
            else:
                text = f"keeping only {index_axes[a]} 0 of {n} (axis {a!r} of the file)."
            code = "time_points" if index_axes[a] == TIME_POINT else "index_axis"
            notes.warn(DataNote(text, code), stacklevel=4)
    for i in reversed(range(len(axes))):  # time first: the maximum over it, or one frame
        if index_axes.get(axes[i]) == TIME_POINT and over_time:
            arr = arr.max(axis=i, keepdims=True)
        elif index_axes.get(axes[i]) == TIME_POINT and frame is not None:
            arr = np.take(arr, [frame], axis=i)
    arr = arr[tuple(slice(None) if a in _CANONICAL_AXES else picked.get(a, 0) for a in axes)]
    order = [a for a in "CSZ" if a not in sizes] + [a for a in axes if a in _CANONICAL_AXES]
    arr = arr[(np.newaxis,) * (len(order) - arr.ndim)]
    arr = arr.transpose([order.index(a) for a in _CANONICAL_AXES])
    return arr.reshape(-1, *arr.shape[2:])


def _per_sample_names(names: list[str], axes: str, shape: tuple[int, ...]) -> list[str]:
    """``names`` with each one expanded to ``name[s]`` per colour sample when the
    named ``axes`` carry S > 1 samples (they become channel-major channels, see
    `_by_axis_names`), so every name stays on its data; otherwise ``names``."""
    n_samples = dict(zip(axes, shape)).get("S", 1)
    if n_samples == 1:
        return names
    if not names and n_samples in _COLOUR_NAMES:  # an unnamed colour picture
        return _COLOUR_NAMES[n_samples]
    return [f"{n}[{s}]" for n in names for s in range(n_samples)]


def _padded_names(names: list[str], n_channels: int) -> list[str]:
    """``names`` extended with ``Ch<i+1>`` up to ``n_channels``, as a new list."""
    return [*names, *(f"Ch{i + 1}" for i in range(len(names), n_channels))]


# tifffile's letters for an axis it cannot name (sequence, image index).
_UNLABELLED_AXES = "QI"


# The note kind (`notes.CODES`) of unlabelled planes read as nobody said.
PLANES_UNSAID = "planes_unsaid"


def _lone_unlabelled(axes: str, shape: tuple[int, ...], index_axes: dict[str, str]) -> int | None:
    """The index of ``axes``' one unlabelled axis, when it is the only one, is longer
    than 1, and Y and X are labelled but Z is not; otherwise None."""
    unlabelled = [i for i, a in enumerate(axes) if a in _UNLABELLED_AXES and a not in index_axes]
    if (
        len(unlabelled) != 1
        or len(axes) != len(shape)
        or shape[unlabelled[0]] == 1
        or "Z" in axes
        or not {"Y", "X"} <= set(axes)
    ):
        return None
    return unlabelled[0]


# A z-stack given to a 2D image read (`io.load_image`), refused rather than cut to one
# plane or read as channels.
NOT_2D = (
    "{name} is a z-stack of {n} planes, not a 2D image; measure it with the 3D network "
    "and coverage analysis, or export one plane."
)


def image_axes(axes: str, shape: tuple[int, ...], index_axes: dict[str, str], name: str) -> str:
    """``axes`` of a file read as a 2D image (`canonicalize_image`): its one unlabelled
    plane axis named C, the planes read as channels (announced unless `planes_mode`
    says so). A z-stack ``name`` is refused (ValueError, `NOT_2D`): Z labelled with
    more than one plane, or unlabelled planes the run says are z-slices."""
    i = _lone_unlabelled(axes, shape, index_axes)
    n = shape[i] if i is not None else dict(zip(axes, shape)).get("Z", 1)
    mode = planes_mode()
    if (i is None and n > 1) or (i is not None and mode == "z"):
        raise ValueError(NOT_2D.format(name=name, n=n))
    if i is None or {"C", "S"} & set(axes):
        return axes
    if mode is None:  # recorded, so the board and Methods say it (`PLANES_UNSAID`)
        notes.note(
            f"the file does not say whether its {n} planes are z-slices or channels; "
            "they are read as channels of one image (nothing said otherwise). If it is "
            "a z-stack, measure it with the 3D network and coverage analysis.",
            PLANES_UNSAID,
            stacklevel=3,
        )
    return axes[:i] + "C" + axes[i + 1 :]


def _unlabelled_axis(
    axes: str, shape: tuple[int, ...], index_axes: dict[str, str]
) -> tuple[str, int]:
    """``axes`` with its one unlabelled axis named (announced): Z, or C when the
    planes are channels (`planes_mode`) and no axis is C or S already; and its length,
    when that axis is the only one, is longer than 1, and Y and X are labelled but Z is
    not. Otherwise ``axes`` unchanged and 0 (two unlabelled axes are left to the shape
    rule)."""
    i = _lone_unlabelled(axes, shape, index_axes)
    if i is None:
        return axes, 0
    mode = planes_mode()
    as_channels = mode == "channels" and not {"C", "S"} & set(axes)
    said = "channels, as asked" if as_channels else "z-slices of one stack"
    text = f"the file does not say whether its {shape[i]} planes are z-slices or channels; "
    # a reading nobody chose is recorded (`PLANES_UNSAID`): the board and Methods say it
    notes.warn(
        notes.labelled(f"{text}they are read as {said}.")
        if mode
        else DataNote(f"{text}they are read as {said} (nothing said otherwise).", PLANES_UNSAID),
        RuntimeWarning,
        stacklevel=4,
    )
    return axes[:i] + ("C" if as_channels else "Z") + axes[i + 1 :], shape[i]


# More channels than any realistic fluorescence acquisition: a labelled file with
# this many unnamed channels and one z-slice is most likely a mislabelled z-stack
# (e.g. tifffile's imagej=True writes a 3D array without axes as channels=N).
_MAX_PLAUSIBLE_CHANNELS = 4


def canonicalize_volume(
    arr: np.ndarray, meta: dict, axes: str | None = None, index_axes: dict[str, str] | None = None
) -> tuple[np.ndarray, dict]:
    """``(arr, meta)`` with ``arr`` as (C, Z, Y, X): by axis name when the reader
    labels its axes (``axes``), otherwise by shape; ``meta`` is a new dict with
    the channel names padded."""
    index_axes = index_axes or {}
    axes, unlabelled = _unlabelled_axis(axes, arr.shape, index_axes) if axes else (None, 0)
    # few planes may be channels as well as z-slices: the interface asks (r14 ood M5)
    if unlabelled and unlabelled <= _MAX_GUESSED_CHANNELS:
        meta = {**meta, "unlabelled_planes": unlabelled}
    named = _by_axis_names(arr, axes, index_axes) if axes else None
    names = meta["channel_names"]
    if named is None:
        arr, guesses = _volume_by_shape(arr, _layout_advice(meta))
        _checked(arr, meta)
        for note in guesses:  # announced only once the guess is accepted
            notes.warn(note, RuntimeWarning, stacklevel=2)
    else:
        names = _per_sample_names(names, cast(str, axes), arr.shape)
        meta = {**meta, **_time_points_of(axes, arr.shape)}
        arr = named
    # A file that names its channels declared them on purpose: no warning.
    many = arr.shape[0] > _MAX_PLAUSIBLE_CHANNELS and not meta["channel_names"] and not unlabelled
    if named is not None and arr.shape[1] == 1 and many:
        notes.warn(
            f"the file declares {arr.shape[0]} channels and one z-slice; if it is a "
            f"z-stack, re-save it with axes 'ZYX' (or slices={arr.shape[0]}).",
            RuntimeWarning,
            stacklevel=4,
        )
    return arr, {**meta, "channel_names": _padded_names(names, arr.shape[0])}


def canonical_layout(
    shape: tuple[int, ...], meta: dict, axes: str | None, index_axes: dict[str, str]
) -> tuple[tuple[int, ...], dict]:
    """The (C, Z, Y, X) shape and meta `canonicalize_volume` gives a reader's array of
    ``shape``, without the array: an array of that shape holding no bytes is laid out
    instead, so a file's layout is known from its header alone."""
    hollow = np.broadcast_to(np.empty((), dtype="V0"), shape)
    arr, meta = canonicalize_volume(hollow, meta, axes, index_axes)
    return arr.shape, meta


# The shape rule's guess is refused beyond these: no fluorescence acquisition has
# more channels, and an image this narrow is a misread colour axis.
_MAX_GUESSED_CHANNELS = 10
_MIN_GUESSED_WIDTH = 5


def _layout_advice(meta: dict) -> str:
    """How to make a file's layout explicit, for its format: a NumPy array has no
    axis names, so it is saved in canonical order instead."""
    if meta.get("format") == "numpy":
        return "save the array in (C, Z, Y, X) order"
    return "save it with its axes named (OME-TIFF, or an ImageJ hyperstack)"


def _checked(arr: np.ndarray, meta: dict) -> np.ndarray:
    """The shape rule's (C, Z, Y, X) ``arr``, or a ValueError when it is implausible."""
    n_c, n_x = arr.shape[0], arr.shape[-1]
    if n_c > _MAX_GUESSED_CHANNELS or n_x < _MIN_GUESSED_WIDTH:
        advice = _layout_advice(meta)
        raise ValueError(
            f"the file names no usable axes, and its shape read as (C, Z, Y, X) = {arr.shape} "
            f"gives {n_c} channels and X = {n_x}, which is not a plausible layout. "
            f"{advice[0].upper()}{advice[1:]}."
        )
    return arr


def _volume_by_shape(arr: np.ndarray, advice: str) -> tuple[np.ndarray, list[str]]:
    """(C, Z, Y, X) guessed from the array shape alone (no axis labels), and the
    warnings that announce the guess (``advice`` says how to avoid it)."""
    ndim, guesses = arr.ndim, []
    if ndim == 3:
        arr = arr[np.newaxis]
    elif ndim == 4:
        # Axis-order heuristic: a leading axis longer than any channel count, or a
        # short last axis after a leading axis longer than any colour count, is far
        # more likely Z than C, so the array is taken as channel-LAST. Either way the
        # layout is a guess, and it is announced.
        n_first, n_last = arr.shape[0], arr.shape[-1]
        if n_first > _MAX_GUESSED_CHANNELS or (n_last <= _MAX_PLAUSIBLE_CHANNELS < n_first):
            why = (
                f"leading axis = {n_first} (> {_MAX_GUESSED_CHANNELS})"
                if n_first > _MAX_GUESSED_CHANNELS
                else f"last axis = {n_last} (<= {_MAX_PLAUSIBLE_CHANNELS}) after a leading "
                f"axis of {n_first}"
            )
            guesses.append(
                f"4D array {why}; assuming channel-last and transposing to (C, Z, Y, X)."
            )
            arr = np.moveaxis(arr, -1, 0)
        elif n_first > 1:
            guesses.append(
                f"4D array of shape {arr.shape} has no axis labels; read as "
                f"(C, Z, Y, X) with {n_first} channels. If it is (Z, Y, X, C) "
                f"or (Z, C, Y, X), {advice} to avoid the guess."
            )
    elif ndim == 5:
        if arr.shape[0] > 1:
            guesses.append(
                f"5D array of shape {arr.shape}: keeping only the first of "
                f"{arr.shape[0]} entries along the leading axis (e.g. time point)."
            )
        arr, more = _volume_by_shape(arr[0], advice)  # the 4D rule applies to what is left
        guesses += more
    elif ndim == 2:
        arr = arr[np.newaxis, np.newaxis]
    elif ndim > 5:
        return _volume_by_shape(squeeze_singleton_dims(arr), advice)
    else:
        raise ValueError(f"Unexpected array shape {arr.shape} with {ndim} dims")
    return arr, guesses


def canonicalize_image(
    arr: np.ndarray, meta: dict, axes: str | None = None, index_axes: dict[str, str] | None = None
) -> tuple[np.ndarray, dict]:
    """``(arr, meta)`` with the 2D image ``arr`` as (C, Y, X): by axis name when the
    reader labels a single plane (``axes``), otherwise by shape (a labelled z-stack
    keeps the shape rule); ``meta`` is a new dict with the channel names padded."""
    named = _by_axis_names(arr, axes, index_axes or {}) if axes else None
    names = meta["channel_names"]
    if named is not None and named.shape[1] == 1:
        names = _per_sample_names(names, cast(str, axes), arr.shape)
        meta = {**meta, **_time_points_of(axes, arr.shape)}
        arr = named[:, 0]
    elif arr.ndim == 2:
        arr = arr[np.newaxis]
    elif arr.ndim == 3:
        if arr.shape[2] <= _MAX_PLAUSIBLE_CHANNELS:
            if not names and arr.shape[2] in _COLOUR_NAMES:  # a colour picture (Y, X, RGB)
                names = _COLOUR_NAMES[arr.shape[2]]
            arr = np.moveaxis(arr, -1, 0)
        elif arr.shape[0] > _MAX_PLAUSIBLE_CHANNELS:
            notes.warn(
                f"3D array of shape {arr.shape} read as a 2D image: its {arr.shape[0]} "
                "planes are treated as channels. If it is a z-stack, measure it with a "
                "3D analysis instead.",
                RuntimeWarning,
                stacklevel=3,
            )
    else:
        raise ValueError(
            f"Unexpected 2D image shape: {arr.shape}; if it is a z-stack, measure it "
            "with a 3D analysis instead."
        )

    return arr, {**meta, "channel_names": _padded_names(names, arr.shape[0])}

"""Facts about the data that a run must disclose, recorded with the run.

A reader or an analysis that changes or guesses something about the data (a pixel
size it did not find, a time-lapse cut to one time point, a channel taken by
position, saturated or NaN pixels) warns with a `DataNote`: a RuntimeWarning that
names its kind (``code``). Every command of the command line records the notes
raised while it runs (`recording`), the ones its worker processes raised
included, and `report.write_run_config` writes them to ``run_config.json`` under
``notes``, so the run's results and Methods can say them, not only its log. A note
that states a number keeps it as a field too (`DataNote.fields`, recorded beside its
code and text), so a reader takes the number, never parses it out of the text.
"""

from __future__ import annotations

import contextlib
import re
import sys
import warnings
from collections.abc import Iterator
from contextvars import ContextVar
from pathlib import Path
from typing import Any

__all__ = [
    "CODES",
    "DataNote",
    "about",
    "collecting",
    "labelled",
    "note",
    "plain",
    "plain_warnings",
    "quiet",
    "recorded",
    "recording",
    "warn",
]

# The kinds of note, by code.
CODES = (
    "uncalibrated",  # a voxel axis has no size in the file: 1 µm per pixel assumed
    "pixel_size_given",  # the pixel size (or z-step) the user gave for a file that has none
    "time_points",  # a time-lapse read as one time point, or as the maximum over time
    "index_axis",  # another axis (a position, a lambda step) read at its first index only
    "time_points_as_samples",  # a file's time points measured as samples of one condition
    "time_points_as_conditions",  # a file measured at a time point in each of several conditions
    "series_as_samples",  # a container's images (series, scenes, positions) measured as samples
    "channel_position",  # the measured channel was taken by its position, not its name
    "channel_by_elimination",  # the measured channel was the one no nuclear stain or light
    "channel_first_of_several",  # several channel names show a green dye: the first was measured
    "saturated",  # pixels at the largest value the file's data type holds
    "read_as_mask",  # a channel of two values, measured as the mask it is (not thresholded)
    "looks_like_labels",  # a thresholded channel that looks like a label image (a hint, not a reading)
    "nan",  # voxels that are not a number
    "negative",  # values below zero (signed data)
    "no_contrast",  # every voxel of every channel holds one value
    "empty_channel",  # one channel holds one value everywhere while the others vary
    "signal_channels",  # several channels hold one value everywhere while only some vary (a green-only picture)
    "lossy",  # a lossily compressed (JPEG) picture
    "cropped",  # an image's uniform border cropped before measuring (`preprocess.auto_crop`)
    "blanks_common_depth",  # replicate blanks of different depths averaged over their common depth
    "blank_named",  # a file whose name says it holds no dye (a blank), measured as a sample
    "blank_maybe",  # a file whose name has a word that may say it holds no dye, measured as a sample
    "conditions_pooled",  # one condition named by the files of two or more different folders
    "loose_file",  # a file beside the condition folders: a condition of one file, named after the data folder
    "mixed_units",  # files with a pixel size and files without one, measured and compared together
    "planes_unsaid",  # unlabelled planes read as z-slices (a volume) or channels (an image), unasked
    "read_as_2d",  # a file that could not be read as a stack, read as one 2D image
    "size_limit",  # a size limit in pixels removed most of a channel's signal (low magnification)
    "um_in_pixels",  # settings in µm measured along an uncalibrated axis (1 µm per pixel or slice)
    "spheroid",  # --spheroid-geometry's limits: no voxel size, or a spheroid cut by the stack
)


class DataNote(RuntimeWarning):
    """A RuntimeWarning that a run records (`recording`); ``code`` is its kind (`CODES`)
    and ``fields`` the numbers its text states, by name (JSON values)."""

    def __init__(self, text: str, code: str, fields: dict[str, Any] | None = None):
        super().__init__(text)
        self.code = code
        self.fields = dict(fields or {})

    def __reduce__(self):  # a worker process sends it back to the run whole
        return DataNote, (str(self), self.code, self.fields)


def note(text: str, code: str, stacklevel: int = 2, **fields: Any) -> None:
    """Warn with a `DataNote` of kind ``code`` and ``fields``, attributed ``stacklevel``
    frames up."""
    warn(DataNote(text, code, fields), stacklevel=stacklevel + 1)


# What the current call (thread or task) collects (`collecting`), the files it reads
# (`about`, outermost first) and the notes it keeps quiet (`quiet`). Context variables,
# not the warnings module's process-wide filters and hook: calls running at once in
# threads (the interface's stack reads and previews) each keep only their own warnings.
_sink: ContextVar[list[warnings.WarningMessage] | None] = ContextVar("notes_sink", default=None)
_files: ContextVar[tuple[tuple[str, str], ...]] = ContextVar("notes_files", default=())
_quiet: ContextVar[tuple[re.Pattern[str] | None, ...]] = ContextVar("notes_quiet", default=())


def warn(
    message: str | Warning, category: type[Warning] = UserWarning, stacklevel: int = 1
) -> None:
    """`warnings.warn` for the library's warnings to the user, attributed ``stacklevel``
    frames up: a `DataNote` named for the file being read (`about`), dropped when kept
    `quiet`, and inside `collecting` kept for this call only (every time, whatever the
    warning filters say) instead of shown."""
    if isinstance(message, Warning):
        category = type(message)
    else:
        message = category(message)
    for label, name in reversed(_files.get()):  # the innermost file first, as read
        text = str(message)
        if isinstance(message, DataNote) and not text.startswith(label):
            message = DataNote(
                f"{label}: {text.removeprefix(f'{name}: ')}", message.code, message.fields
            )
    if any(q is None or q.match(str(message)) for q in _quiet.get()):
        return
    sink = _sink.get()
    if sink is None:
        warnings.warn(message, stacklevel=stacklevel + 1)
        return
    frame = sys._getframe(stacklevel)
    sink.append(
        warnings.WarningMessage(message, category, frame.f_code.co_filename, frame.f_lineno)
    )


@contextlib.contextmanager
def collecting(
    into: list[warnings.WarningMessage] | None = None,
) -> Iterator[list[warnings.WarningMessage]]:
    """Collect the library's warnings (`warn`) raised in this call while the block runs,
    into ``into`` (or a new list), in order, instead of showing them. Thread-safe: a
    call running at the same time in another thread collects its own; threads that
    `parallel.map_slices` starts for this call collect into the same list."""
    caught: list[warnings.WarningMessage] = [] if into is None else into
    token = _sink.set(caught)
    try:
        yield caught
    finally:
        _sink.reset(token)


@contextlib.contextmanager
def quiet(pattern: str | None = None) -> Iterator[None]:
    """Drop the library's warnings (`warn`) raised in this call while the block runs:
    those whose text matches ``pattern`` from its start, ignoring case (as
    `warnings.filterwarnings` matches), or all of them."""
    token = _quiet.set((*_quiet.get(), None if pattern is None else re.compile(pattern, re.I)))
    try:
        yield
    finally:
        _quiet.reset(token)


@contextlib.contextmanager
def about(path: str | Path) -> Iterator[None]:
    """The block reads the file ``path``: its `DataNote` warnings start with the file's
    folder and name ("Day 1/s1.tif: …"), so a run's notes say which file each is about."""
    path = path if isinstance(path, Path) else Path(path)
    label = f"{path.parent.name}/{path.name}" if path.parent.name else path.name
    frame = getattr(path, "frame", None)  # one time point of a time-lapse (`io.Frame`)
    label += "" if frame is None else f" [t {frame + 1}]"
    token = _files.set((*_files.get(), (label, path.name)))
    try:
        yield
    finally:
        _files.reset(token)


def labelled(text: str) -> str:
    """``text`` starting with the file being read (`about`), as a `DataNote` does: for a
    warning the run does not record that still says which file it is about."""
    files = _files.get()
    return f"{files[-1][0]}: {text}" if files else text


def plain(message, category, filename, lineno, line=None) -> str:
    """A warning as one plain line ("note: …" for a `DataNote`, else "warning: …"), not
    Python's "file.py:123: RuntimeWarning: …" with its source line."""
    return f"{'note' if issubclass(category, DataNote) else 'warning'}: {message}\n"


@contextlib.contextmanager
def plain_warnings() -> Iterator[None]:
    """Warnings shown while the block runs print as `plain` lines, each note once per
    command even if an earlier command in this process showed it (`fresh`)."""
    previous = warnings.formatwarning
    warnings.formatwarning = plain
    try:
        with fresh():
            yield
    finally:
        warnings.formatwarning = previous


@contextlib.contextmanager
def fresh() -> Iterator[None]:
    """Notes shown again in this block although shown before in this process: changing
    the filters resets Python's once-per-location registry (the interface runs in-process)."""
    with warnings.catch_warnings():
        warnings.simplefilter("default", DataNote)
        yield


_recorded: list[dict[str, Any]] | None = None


@contextlib.contextmanager
def recording() -> Iterator[None]:
    """Record the `DataNote` warnings shown while the block runs (`recorded`); they
    are still shown as before, but a note once per text (it names its file): one raised from
    several places (each count method, each caller) is said once, as `recorded` has it.
    Forgotten when the block ends."""
    global _recorded
    previous_show = warnings.showwarning
    _recorded = []
    said: set[tuple[str, str]] = set()

    def show(message, category, filename, lineno, file=None, line=None):
        if isinstance(message, DataNote) and _recorded is not None:
            _recorded.append({"code": message.code, "text": str(message), **message.fields})
            if (message.code, str(message)) in said:
                return
            said.add((message.code, str(message)))
        previous_show(message, category, filename, lineno, file, line)

    warnings.showwarning = show
    try:
        with fresh():  # each run records its own notes
            yield
    finally:
        warnings.showwarning = previous_show
        _recorded = None


def recorded() -> list[dict[str, Any]]:
    """The distinct notes recorded so far (`recording`), in the order first shown, each
    its code, text and fields; none outside a recording."""
    seen: dict[tuple[str, str], dict[str, Any]] = {}
    for n in _recorded or []:
        seen.setdefault((n["code"], n["text"]), n)
    return list(seen.values())

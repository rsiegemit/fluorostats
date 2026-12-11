"""Facts about the data that a run must disclose, recorded with the run.

A reader or an analysis that changes or guesses something about the data (a pixel
size it did not find, a time-lapse cut to one time point, a channel taken by
position, saturated or NaN pixels) warns with a `DataNote`: a RuntimeWarning that
names its kind (``code``). Every command of the command line records the notes
raised while it runs (`recording`), the ones its worker processes raised
included, and `report.write_run_config` writes them to ``run_config.json`` under
``notes``, so the run's results and Methods can say them, not only its log.
"""

from __future__ import annotations

import contextlib
import warnings
from collections.abc import Iterator
from pathlib import Path

__all__ = ["CODES", "DataNote", "about", "note", "recorded", "recording"]

# The kinds of note, by code.
CODES = (
    "uncalibrated",  # a voxel axis has no size in the file: 1 µm per pixel assumed
    "pixel_size_given",  # the pixel size (or z-step) the user gave for a file that has none
    "time_points",  # a time-lapse read as one time point, or as the maximum over time
    "index_axis",  # another axis (a position, a lambda step) read at its first index only
    "time_points_as_samples",  # a file's time points measured as samples of one condition
    "time_points_as_conditions",  # a file measured at a time point in each of several conditions
    "channel_position",  # the measured channel was taken by its position, not its name
    "saturated",  # pixels at the largest value the file's data type holds
    "nan",  # voxels that are not a number
    "negative",  # values below zero (signed data)
    "no_contrast",  # every voxel of a channel holds one value
    "lossy",  # a lossily compressed (JPEG) picture
)


class DataNote(RuntimeWarning):
    """A RuntimeWarning that a run records (`recording`); ``code`` is its kind (`CODES`)."""

    def __init__(self, text: str, code: str):
        super().__init__(text)
        self.code = code

    def __reduce__(self):  # a worker process sends it back to the run whole
        return DataNote, (str(self), self.code)


def note(text: str, code: str, stacklevel: int = 2) -> None:
    """Warn with a `DataNote` of kind ``code``, attributed ``stacklevel`` frames up."""
    warnings.warn(DataNote(text, code), stacklevel=stacklevel + 1)


@contextlib.contextmanager
def about(path: str | Path) -> Iterator[None]:
    """The block reads the file ``path``: its `DataNote` warnings start with the file's
    folder and name ("Day 1/s1.tif: …"), so a run's notes say which file each is about."""
    path = path if isinstance(path, Path) else Path(path)
    label = f"{path.parent.name}/{path.name}" if path.parent.name else path.name
    frame = getattr(path, "frame", None)  # one time point of a time-lapse (`io.Frame`)
    label += "" if frame is None else f" [t {frame + 1}]"
    caught: list[warnings.WarningMessage] = []
    try:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            yield
    finally:
        for w in caught:
            message = w.message
            if isinstance(message, DataNote) and not str(message).startswith(label):
                text = str(message).removeprefix(f"{path.name}: ")
                message = DataNote(f"{label}: {text}", message.code)
            warnings.warn_explicit(message, w.category, w.filename, w.lineno)


_recorded: list[dict[str, str]] | None = None


@contextlib.contextmanager
def recording() -> Iterator[None]:
    """Record the `DataNote` warnings shown while the block runs (`recorded`); they
    are still shown as before, and forgotten when the block ends."""
    global _recorded
    previous_show = warnings.showwarning
    _recorded = []

    def show(message, category, filename, lineno, file=None, line=None):
        if isinstance(message, DataNote) and _recorded is not None:
            _recorded.append({"code": message.code, "text": str(message)})
        previous_show(message, category, filename, lineno, file, line)

    warnings.showwarning = show
    try:
        yield
    finally:
        warnings.showwarning = previous_show
        _recorded = None


def recorded() -> list[dict[str, str]]:
    """The distinct notes recorded so far (`recording`), in the order first shown;
    none outside a recording."""
    seen: dict[tuple[str, str], dict[str, str]] = {}
    for n in _recorded or []:
        seen.setdefault((n["code"], n["text"]), n)
    return list(seen.values())

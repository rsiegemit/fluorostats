"""What every preview shares: how it reads its stack, as the run will (`Reading`,
`read_stack`), its blank (`given_path`, `blank_value`, computed once), how it runs the
batch command's own per-stack function (`run_analysis`: a data problem is HTTP 422, its
warnings said) and how it answers (`PreviewOut`, `clean`, `found_per_slice`)."""

from __future__ import annotations

import dataclasses
import math
from pathlib import Path
from typing import Any, Literal

import numpy as np
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from scipy import ndimage as ndi

from ..io import READ_ERRORS, given_size
from ..io_canonical import planes as planes_read
from ..io_vendors import MissingReader
from ..manifest import Bound
from ..notes import DataNote, collecting
from .security import confine
from .stacks import MISSING_PART, Stack, note_codes, request_stack, user_notes


def blank_value(request: Request, path: Path, settings: tuple, compute) -> tuple[Any, list[str]]:
    """A blank's level or profile, computed once per (file, mtime, ``settings``)."""
    key = (str(path), path.stat().st_mtime_ns, *settings)
    return request.app.state.blanks.get(key, compute)


def clean(obj: Any) -> Any:
    """JSON-safe copy: NaN/inf become None, numpy scalars and arrays become Python."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return clean(obj.tolist())
    if isinstance(obj, (np.bool_, bool)):
        return bool(obj)
    if isinstance(obj, (np.integer, int)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        return float(obj) if math.isfinite(float(obj)) else None
    return obj


def given_path(request: Request, value: str | None) -> Path | None:
    if not value:
        return None
    p = confine(value, request.app.state.settings.readable)
    if not p.exists():
        raise HTTPException(404, f"{p} does not exist")
    return p


def run_analysis(
    fn,
    *args,
    notes: list[str] | None = None,
    again: Stack | None = None,
    coded: list[dict[str, Any]] | None = None,
    **kw,
):
    """Run an analysis, turning a data or settings problem into HTTP 422; the
    warnings it raises (missing calibration, a window past the stack) are appended
    to ``notes`` for the interface to show; ``again`` is the stack ``notes`` start from (``fn``
    may read its file again): its notes of a kind ``fn`` raised are dropped from ``notes``, and
    so are the notes ``fn`` raised in the stack's own words of a kind it also said in words
    of its own, so a kind is said once, by the analysis that measured it. ``coded`` takes each
    `DataNote` as its kind and fields, for a reading the interface shows by its numbers."""
    try:
        with collecting() as caught:
            out = fn(*args, **kw)
    except READ_ERRORS as e:
        # a part of this install missing (an app build without a decoder) is no data problem
        missing = isinstance(e, ImportError) and not isinstance(e, MissingReader)
        raise HTTPException(422, MISSING_PART if missing else str(e)) from e
    if notes is not None:
        said = user_notes(caught)
        if again is not None:
            codes = note_codes(caught)
            own = {kind for text, kind in codes.items() if text not in again.codes}
            notes[:] = [n for n in notes if again.codes.get(n) not in set(codes.values())]
            said = [n for n in said if again.codes.get(n) not in own]
        notes.extend(said)
    if coded is not None:
        coded.extend({"code": m.code, **m.fields} for w in caught if isinstance(m := w.message, DataNote))  # fmt: skip
    return out


def size_limit_of(coded: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The size limit's note among ``coded`` (`run_analysis`), without its kind; None when
    the limit removed little of what the threshold found."""
    found = next((n for n in coded if n.get("code") == "size_limit"), None)
    return None if found is None else {k: v for k, v in found.items() if k != "code"}


def found_per_slice(found: np.ndarray) -> list[int]:
    """How many structures each z slice of ``found`` (Z, Y, X) cuts through: the distinct
    labels of an integer label volume, or the connected regions of a boolean mask (the
    regions the overlay outlines on that plane)."""
    if found.dtype == bool:
        return [int(ndi.label(plane)[1]) for plane in found]
    return [int(np.unique(plane[plane > 0]).size) for plane in found]


def z_stack(st: Stack, analysis: str) -> Stack:
    """``st`` when it has more than one z slice; HTTP 422 for a single 2D image, which an
    analysis of depth measures as nonsense (one slice has no depth), as 2D coverage refuses
    a z-stack."""
    if st.data.shape[1] == 1:
        raise HTTPException(
            422, f"{st.path.name} is a single 2D image; {analysis} measures z-stacks"
        )
    return st


# A region of a stack, (y0, y1, x0, x1) in its pixels.
Region = tuple[int, int, int, int]


class PreviewOut(BaseModel):
    id: str
    seconds: float
    scale: int
    shape: tuple[int, int, int]  # `Result.shape`: the overlay has no plane past these (z, y, x)
    summary: dict[str, Any]
    table: list[dict[str, Any]] = []
    warnings: list[str] = []
    # the size limit's note (`cli_measure._note_size_limit`'s fields) when it removed most of what the
    # threshold found, for the readout to say beside its numbers (review r1b M1); None otherwise
    size_limit: dict[str, Any] | None = None
    per_slice: list[int] = []  # `found_per_slice` of a 3D preview, top slice first
    # the central region previewed (y0, y1, x0, x1, stack pixels); None: the whole stack
    region: Region | None = None
    # the objects counted, which the viewer can show one by one; None: it counted none
    objects: int | None = None


def bounded(default: Any, bound: Bound) -> Any:
    """A request model's field: its default, and the values it accepts (`manifest.Bound`)."""
    return Field(default, **bound.field())


class Reading(BaseModel):
    """How a preview reads its stack, as the run will (`cli_measure.reading_options`):
    a time-lapse by ``time_points``, and the pixel size and z-step given for the axes
    the file does not calibrate."""

    path: str
    time_points: Literal["first", "max"] = "first"
    pixel_size_um: float | None = Field(None, gt=0)
    z_step_um: float | None = Field(None, gt=0)

    @field_validator("pixel_size_um", "z_step_um", mode="before")
    @classmethod
    def _empty_is_unset(cls, v: Any) -> Any:
        """The settings form's empty field: no size given."""
        return None if isinstance(v, str) and not v.strip() else v


def read_stack(request: Request, body: Reading) -> Stack:
    """The stack a preview measures (`Reading`): from the cache, its voxel size taking
    the size given for the axes its file does not calibrate, as the run takes it."""
    st = request_stack(request, body.path, body.time_points)
    meta, note = given_size(st.meta, body.pixel_size_um, body.z_step_um)
    return st if note is None else dataclasses.replace(st, meta=meta, warnings=[*st.warnings, note])


def run_on_file(request: Request, st: Stack, fn, *args, notes: list[str], **kw):
    """`run_analysis` of ``fn``, which reads ``st``'s file again by its path (2D coverage,
    Live/Dead): its unlabelled planes as the user answered, as ``st`` was read, and the
    reading notes it raises in place of the stack's own of their kind, so none is said twice."""
    with planes_read(request.app.state.stacks.planes.get(str(st.path))):
        return run_analysis(fn, *args, notes=notes, again=st, **kw)


__all__ = [
    "PreviewOut",
    "Reading",
    "Region",
    "run_on_file",
    "size_limit_of",
    "blank_value",
    "bounded",
    "clean",
    "found_per_slice",
    "given_path",
    "read_stack",
    "run_analysis",
    "z_stack",
]

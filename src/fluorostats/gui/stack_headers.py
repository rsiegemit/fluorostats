"""What a stack's file header says, read without its pixels: whether each stack of an
experiment can be read and how it was imaged (`post_headers`), what the unlabelled planes of
some files are as the user said (`post_planes`); and a channel's histogram."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import io as fio
from ..io_canonical import planes as planes_read
from ..notes import collecting
from .refusals import RefusalRoute
from .security import confine
from .stacks import (
    PLANES_SAID,
    UNREAD_UNIT,
    channel_index,
    channel_label,
    imaging_of,
    live_dead_note,
    refusal_of,
    request_stack,
    unread_unit,
    unreadable_reason,
)

router = APIRouter(prefix="/api/stack", tags=["stack"], route_class=RefusalRoute)


class HeadersIn(BaseModel):
    paths: list[str]


class Header(BaseModel):
    path: str
    # "read": its header was read, and ``imaging`` says how it was imaged (its
    # ``constant`` unknown: no pixel was read); "unreadable": ``reason`` says why;
    # "unknown": a format read only with its pixels, or a path its picture must answer for
    state: Literal["read", "unreadable", "unknown"]
    reason: str = ""
    imaging: dict | None = None
    # its channels as the GUI names them (`channel_label`) and their `live_dead_note`,
    # from the header alone: Run's channel check waits for these, not for the pixels
    channel_labels: list[str] = []
    live_dead_note: str = ""
    # how many images the file holds (an OME-TIFF's series, a LIF's images): a folder analysis
    # measures each as a sample, so Experiment counts them before the run
    series: int = 1


def _header(path: str, readable: tuple[Path, ...], said: dict[str, str]) -> Header:
    try:
        p = confine(path, readable)
    except HTTPException:  # outside the folders read: its picture says why
        return Header(path=path, state="unknown")
    if not p.exists():
        return Header(path=path, state="unreadable", reason="it is no longer there")
    try:
        with collecting() as caught, planes_read(said.get(str(p))):  # its notes are said when read
            shape, meta = fio.read_volume_layout(p)
    except NotImplementedError:  # read with its pixels only, yet it may hold several images
        return Header(path=path, state="unknown", series=len(fio.series_names(p)))
    except fio.READ_ERRORS as e:
        return Header(path=path, state="unreadable", reason=unreadable_reason(refusal_of(p, e)))
    names = list(meta.get("channel_names") or [])
    return Header(
        path=path,
        state="read",
        imaging=imaging_of(
            shape, {**meta, PLANES_SAID: said.get(str(p)), UNREAD_UNIT: unread_unit(caught)}, None
        ),
        channel_labels=[channel_label(names, c) for c in range(int(shape[0]))],
        live_dead_note=live_dead_note(names, int(shape[0])),
        series=len(fio.series_names(p)),
    )


@router.post("/headers", response_model=list[Header])
def post_headers(request: Request, body: HeadersIn) -> list[Header]:
    """Whether each stack can be read, and how it was imaged, from its file's header
    alone (`fio.read_volume_layout`): an experiment of hundreds of stacks is checked in
    seconds, before their pictures (each a whole read) are drawn."""
    readable = request.app.state.settings.readable
    said = request.app.state.stacks.planes
    return [_header(path, readable, said) for path in body.paths]


class PlanesIn(BaseModel):
    paths: list[str]
    planes: Literal["z", "channels"]  # `io_canonical.PLANES`


@router.post("/planes")
def post_planes(request: Request, body: PlanesIn) -> dict:
    """What the unlabelled planes of these files are, as the user said (`PLANES`): every
    read of them in this launch takes it (`StackCache.planes`), its pictures, previews
    and headers alike (r14 ood M5)."""
    readable = request.app.state.settings.readable
    paths = [str(confine(p, readable)) for p in body.paths]
    request.app.state.stacks.planes.update(dict.fromkeys(paths, body.planes))
    return {"paths": paths, "planes": body.planes}


class Histogram(BaseModel):
    counts: list[int]
    display_min: float
    display_max: float


@router.get("/histogram", response_model=Histogram)
def get_histogram(request: Request, path: str, channel: int = 0) -> Histogram:
    st = request_stack(request, path)
    c = channel_index(st, channel)
    # slice by slice: bincount widens its input to 8-byte integers, 8x a whole channel
    counts = np.zeros(256, np.int64)
    for plane in st.channel8(c):
        counts += np.bincount(plane.ravel(), minlength=256)
    return Histogram(
        counts=counts.tolist(), display_min=st.display[c][0], display_max=st.display[c][1]
    )


__all__ = ["Header", "Histogram", "router"]

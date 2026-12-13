"""Stack data for the viewer: metadata, 8-bit planes and projections, 3D textures.

Stacks are loaded with `fluorostats.io` (the reader the analyses use) and kept in
an LRU cache keyed by path and modification time, bounded by bytes (the data plus
its 8-bit copies), which the live previews share. Each channel is mapped to
8 bits once, over its 0.1–99.9th percentile ("display range"); the browser then
applies contrast, gamma and colour maps to those bytes without asking again.
"""

from __future__ import annotations

import io
import json
import logging
import os
import re
import threading
import warnings
from collections import OrderedDict
from collections.abc import Iterable
from concurrent.futures import Future
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal
from urllib.parse import quote

import numpy as np
import tifffile
from fastapi import APIRouter, HTTPException, Query, Request, Response
from PIL import Image
from pydantic import BaseModel

from .. import io as fio
from ..gui_defaults import APP_NAME
from ..notes import collecting
from ..io_canonical import planes as planes_read
from ..io_canonical import time_points as time_points_read
from ..io_vendors import MissingReader
from ..viability import channel_note
from .refusals import RefusalRoute
from .security import confine

Axis = Literal["z", "y", "x"]
router = APIRouter(prefix="/api/stack", tags=["stack"], route_class=RefusalRoute)


@dataclass
class Stack:
    """One loaded stack, ``data`` canonical (C, Z, Y, X)."""

    path: Path
    data: np.ndarray
    meta: dict
    display: list[tuple[float, float]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)  # raised while reading (e.g. no calibration)
    _bytes: dict[int, np.ndarray] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def channel8(self, c: int) -> np.ndarray:
        """Channel ``c`` as uint8 over its display range (computed once, cached;
        concurrent requests for it wait for the one computing it). Mapped one z-slice at
        a time, so a full-resolution stack never needs a float copy of a whole channel."""
        with self._lock:
            if c not in self._bytes:
                out = np.empty(self.data.shape[1:], np.uint8)
                for z in range(self.data.shape[1]):
                    out[z] = self.slice8(c, z)
                self._bytes[c] = out
            return self._bytes[c]

    def slice8(self, c: int, z: int) -> np.ndarray:
        """One z-slice of `channel8`, from its copy when made, else mapped on its own: the
        first plane of a large stack is shown without waiting for the whole channel."""
        made = self._bytes.get(c)
        if made is not None:
            return made[z]
        lo, hi = self.display[c]
        scaled = (self.data[c, z].astype(np.float32) - lo) * (255.0 / max(hi - lo, 1e-12))
        # a voxel that is not a number is drawn black, as the darkest value
        return np.nan_to_num(np.clip(scaled, 0, 255), nan=0.0).astype(np.uint8)

    @property
    def nbytes(self) -> int:
        """Memory held: the data and the 8-bit channel copies made so far."""
        return self.data.nbytes + sum(b.nbytes for b in list(self._bytes.values()))


def _display_range(channel: np.ndarray) -> tuple[float, float]:
    """The 0.1-99.9th percentile of a channel's values, leaving out voxels that are not
    a number (0-1 when none is); a channel of one value spans 1 above it."""
    sample = channel.ravel()[:: max(1, channel.size // 2_000_000)].astype(np.float32)
    sample = sample[np.isfinite(sample)]
    if not sample.size:
        return 0.0, 1.0
    lo, hi = np.percentile(sample, [0.1, 99.9])
    return float(lo), float(hi if hi > lo else lo + 1)


_LOG = logging.getLogger(__name__)
# A library's notices to developers: logged, never shown as a note on the analysis.
DEVELOPER_WARNINGS = (DeprecationWarning, PendingDeprecationWarning, FutureWarning)


def user_notes(caught: Iterable[warnings.WarningMessage]) -> list[str]:
    """The distinct messages of ``caught`` for the interface to show, in order; the
    developer warnings among them go to the engine's log only."""
    notes = []
    for w in caught:
        if issubclass(w.category, DEVELOPER_WARNINGS):
            _LOG.warning("%s: %s (%s:%s)", w.category.__name__, w.message, w.filename, w.lineno)
        else:
            notes.append(str(w.message))
    return list(dict.fromkeys(notes))


# The meta key holding what the user said a stack's unnamed planes are (`StackCache.planes`).
PLANES_SAID = "planes_said"


def load_stack(path: Path, time_points: str = "first", planes: str | None = None) -> Stack:
    """A volume (or a 2D image, as one z-slice) with its display ranges and the
    reader's warnings; a time-lapse read by ``time_points`` (`io_canonical.time_points`),
    unlabelled planes as ``planes`` (`io_canonical.planes`)."""
    with collecting() as caught, time_points_read(time_points), planes_read(planes):
        if path.is_dir() or path.suffix.lower() in fio.VOLUME_SUFFIXES:
            data, meta = fio.load_volume(path)
        else:
            img, meta = fio.load_image(path)  # (C, Y, X)
            data = img[:, None]
            vs = meta.get("voxel_size_um", (1.0, 1.0))
            meta = {**meta, "voxel_size_um": (1.0, *tuple(vs)[-2:])}
    notes = user_notes(caught)
    meta = {**meta, PLANES_SAID: planes} if planes else meta
    return Stack(path, data, meta, [_display_range(data[c]) for c in range(data.shape[0])], notes)


FALLBACK_BUDGET = 2 * 2**30  # bytes, where physical memory cannot be read
MAX_BUDGET = 4 * 2**30


def default_budget() -> int:
    """Bytes the stack cache may hold: a quarter of physical memory, at most 4 GB."""
    try:
        physical = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (AttributeError, ValueError, OSError):  # e.g. Windows has no sysconf
        return FALLBACK_BUDGET
    return min(physical // 4, MAX_BUDGET) if physical > 0 else FALLBACK_BUDGET


# Failures of the file itself (malformed, truncated, not an image), which reading it again
# cannot change; a system's (a drive gone, a permission, a missing reader) may pass.
UNREADABLE_CONTENT: tuple[type[Exception], ...] = (ValueError, tifffile.TiffFileError)


class StackCache:
    """Thread-safe LRU of loaded stacks, keyed by (path, mtime) and bounded by
    ``max_bytes`` (`Stack.nbytes`; the newest stack is kept even when larger). A
    stack requested while it is loading is loaded once: later callers wait for it. A file
    whose content cannot be read (`UNREADABLE_CONTENT`) is refused again from memory until
    it changes, never read again for every thumbnail and check that asks. ``planes``
    holds what the user said the unlabelled planes of a file are (`io_canonical.PLANES`),
    by path, for this launch: every read of that file takes it."""

    def __init__(self, max_bytes: int | None = None):
        self.max_bytes = default_budget() if max_bytes is None else max_bytes
        self._items: OrderedDict[tuple[str, int, str, str | None], Stack] = OrderedDict()
        self._loading: dict[tuple[str, int, str, str | None], Future[Stack]] = {}
        self._failed: dict[tuple[str, int, str, str | None], Exception] = {}
        self._lock = threading.Lock()
        self.planes: dict[str, str] = {}

    def get(self, path: Path, time_points: str = "first") -> Stack:
        """The stack at ``path`` (a time-lapse read by ``time_points``, its unlabelled
        planes as the user said, `planes`)."""
        planes = self.planes.get(str(path))
        key = (str(path), path.stat().st_mtime_ns, time_points, planes)
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                self._trim()  # channel copies made since the last call count now
                return self._items[key]
            if key in self._failed:
                raise self._failed[key].with_traceback(None)  # never a growing traceback
            pending = self._loading.get(key)
            if pending is None:
                future: Future[Stack] = Future()
                self._loading[key] = future
        if pending is not None:
            return pending.result()
        try:
            stack = load_stack(path, time_points, planes)
        except BaseException as e:
            future.set_exception(e)
            if isinstance(e, UNREADABLE_CONTENT):
                with self._lock:
                    self._failed[key] = e
            raise
        else:
            future.set_result(stack)
            with self._lock:
                self._items[key] = stack
                self._trim()
            return stack
        finally:
            with self._lock:
                self._loading.pop(key, None)

    def _trim(self) -> None:
        """Drop least recently used stacks until the rest fit (caller holds the lock)."""
        total = sum(st.nbytes for st in self._items.values())
        while len(self._items) > 1 and total > self.max_bytes:
            total -= self._items.popitem(last=False)[1].nbytes


class ChannelInfo(BaseModel):
    index: int
    name: str
    display_min: float
    display_max: float


class StackMeta(BaseModel):
    path: str
    name: str
    shape: tuple[int, int, int, int]
    dtype: str
    voxel_size_um: tuple[float, float, float]
    voxel_size_source: str
    channels: list[ChannelInfo]
    warnings: list[str]
    # `viability.channel_note` of the channel names: why a Live/Dead run would take
    # this stack's live or dead channel by position (no dye name shows it), else "".
    live_dead_note: str = ""
    # the time points of a time-lapse file (1: not a time-lapse); one of them is shown
    time_points: int = 1
    # the planes of a file that does not say whether they are z-slices or channels (0:
    # none such), and what the user said they are (None: not asked yet, read as z)
    unlabelled_planes: int = 0
    planes: str | None = None
    # a single picture (PNG, JPEG, BMP…), read only as a 2D image: an analysis of z-stacks
    # and Live/Dead read none (`io.VOLUME_SUFFIXES`)
    picture: bool = False


def png(arr: np.ndarray) -> Response:
    buf = io.BytesIO()
    Image.fromarray(np.ascontiguousarray(arr)).save(buf, format="PNG", compress_level=1)
    return Response(buf.getvalue(), media_type="image/png", headers={"Cache-Control": "no-store"})


def take_plane(vol: np.ndarray, axis: Axis, index: int) -> np.ndarray:
    """The plane of a (Z, Y, X) array at ``index`` along ``axis`` (HTTP 400 if out of range)."""
    ax = "zyx".index(axis)
    if not 0 <= index < vol.shape[ax]:
        raise HTTPException(400, f"index {index} is outside 0..{vol.shape[ax] - 1} along {axis}")
    return np.take(vol, index, axis=ax)


def request_stack(request: Request, path: str, time_points: str = "first") -> Stack:
    """The stack at ``path`` from this launch's cache (a time-lapse read by
    ``time_points``), the path confined to the readable roots: HTTP 404 when it does
    not exist, 422 when it cannot be read."""
    s = request.app.state
    p = confine(path, s.settings.readable)
    if not p.exists():
        raise HTTPException(404, f"{p} does not exist")
    try:
        return s.stacks.get(p, time_points)
    except fio.READ_ERRORS as e:
        raise refusal_of(p, e) from e


def refusal_of(p: Path, e: Exception) -> HTTPException:
    """Why the file ``p`` could not be read (``e``, one of `fio.READ_ERRORS`), as the
    interface says it: 403 when the system refused, else 422."""
    if isinstance(e, PermissionError):
        # the system refused (macOS privacy settings, the file's own permissions): the
        # interface says what to allow, as for a folder (`files.get_files`)
        return HTTPException(
            403,
            {
                "reason": "permission",
                "message": f"cannot read {p.name}: the system did not let {APP_NAME} read it",
            },
        )
    if isinstance(e, ImportError) and not isinstance(e, MissingReader):
        # a decoder of this install is missing, not the file at fault: no file name or
        # module name the user cannot act on
        return HTTPException(
            422, {"reason": "missing-part", "message": f"cannot read {p.name}: {MISSING_PART}"}
        )
    return HTTPException(422, f"cannot read {p.name}: {e}")


UNREADABLE_HEADER = "X-Unreadable"
# Why a file that is gone has no picture, as Experiment says it of a moved stack.
GONE = "it is no longer there"
# why a stack cannot be read or measured when this install lacks a part it needs (an app
# build without one of the decoders a file's compression asks for)
MISSING_PART = (
    f"this copy of {APP_NAME} lacks a part it needs to read this file. "
    f"Install {APP_NAME} again; if that does not help, report it"
)


def unreadable_reason(e: HTTPException) -> str:
    """Why `request_stack` could not read a stack, without the file's name it repeats
    ("cannot read a.tif: a.tif: the file is empty" → "the file is empty")."""
    detail = e.detail["message"] if isinstance(e.detail, dict) else str(e.detail)
    name = detail.removeprefix("cannot read ").split(": ", 1)[0]
    return detail.removeprefix(f"cannot read {name}: ").removeprefix(f"{name}: ")


def _channel(stack: Stack, c: int) -> int:
    if not 0 <= c < stack.data.shape[0]:
        # counted from 1, as the interface counts channels
        raise HTTPException(
            400, f"there is no channel {c + 1}: this stack has {stack.data.shape[0]}"
        )
    return c


_PLACEHOLDER = re.compile(r"(?i)^(ch|c)\s*\d+$")


def channel_label(names: list[str], c: int) -> str:
    """Channel ``c`` by its dye when the file names one, else "Channel 1", "Channel 2"…

    A reader's stand-in ("Ch1", "CH0") is not a dye; its number may count from 0 or 1,
    so the label counts from 1 by place.
    """
    name = names[c].strip() if c < len(names) else ""
    return f"Channel {c + 1}" if not name or _PLACEHOLDER.match(name) else name


def live_dead_note(names: list[str], n_channels: int) -> str:
    """`viability.channel_note` of a stack's channels as the GUI names them ("Channel 1",
    not the reader's "Ch1"); "" for a one-channel stack, which has no live and dead pair
    to take by position (the run says it has one channel)."""
    if n_channels < 2:
        return ""
    return channel_note([channel_label(names, c) for c in range(n_channels)])


@router.get("/meta", response_model=StackMeta)
def get_meta(request: Request, path: str) -> StackMeta:
    st = request_stack(request, path)
    names = list(st.meta.get("channel_names") or [])
    vz, vy, vx = (float(v) for v in st.meta.get("voxel_size_um", (1.0, 1.0, 1.0))[-3:])
    return StackMeta(
        path=str(st.path),
        name=st.path.name,
        shape=st.data.shape,
        dtype=str(st.data.dtype),
        voxel_size_um=(vz, vy, vx),
        voxel_size_source=st.meta.get("voxel_size_source", ""),
        channels=[
            ChannelInfo(
                index=c,
                name=channel_label(names, c),
                display_min=st.display[c][0],
                display_max=st.display[c][1],
            )
            for c in range(st.data.shape[0])
        ],
        warnings=st.warnings,
        # a one-channel stack has no live and dead pair to take by position: the run says
        # it has one channel, so no note on the wrong stain; the channels as the GUI names
        # them ("Channel 1", not the reader's "Ch1")
        live_dead_note=live_dead_note(names, st.data.shape[0]),
        time_points=int(st.meta.get("time_points", 1)),
        unlabelled_planes=int(st.meta.get("unlabelled_planes", 0)),
        planes=request.app.state.stacks.planes.get(str(st.path)),
        picture=not st.path.is_dir() and st.path.suffix.lower() not in fio.VOLUME_SUFFIXES,
    )


@router.get("/plane")
def get_plane(request: Request, path: str, channel: int = 0, axis: Axis = "z", index: int = 0):
    st = request_stack(request, path)
    c = _channel(st, channel)
    if axis == "z":  # one slice: no need to map the whole channel first
        take_plane(st.data[c], axis, index)  # HTTP 400 when out of range
        return png(st.slice8(c, index))
    return png(take_plane(st.channel8(c), axis, index))


@router.get("/mip")
def get_mip(
    request: Request, path: str, channel: int = 0, axis: Axis = "z", max_dim: int | None = None
):
    """The channel's maximum projection along ``axis``; with ``max_dim`` (a thumbnail),
    strided so neither side exceeds it."""
    st = request_stack(request, path)
    mip = st.channel8(_channel(st, channel)).max(axis="zyx".index(axis))
    if max_dim is not None:
        step = max(1, -(-max(mip.shape) // max(8, max_dim)))
        mip = mip[::step, ::step]
    return png(mip)


#: The header naming an all-channel thumbnail's channels, in order (percent-encoded JSON).
CHANNELS_HEADER = "X-Channels"


def _binned(plane: np.ndarray, step: int) -> np.ndarray:
    """``plane`` shrunk by ``step`` on each side, each pixel the mean of its block (a
    strided picture of sparse cells reads as speckle); edge rows short of a block are
    dropped, so the picture is never stretched."""
    if step == 1:
        return plane
    h, w = (plane.shape[0] // step) * step, (plane.shape[1] // step) * step
    if h == 0 or w == 0:
        return plane[::step, ::step]
    blocks = plane[:h, :w].reshape(h // step, step, w // step, step)
    return blocks.mean(axis=(1, 3)).round().astype(np.uint8)


def _all_channels_thumb(st: Stack, max_dim: int) -> Response:
    """Every channel's plane at the one z with the most contrast over all of them, each
    block-averaged to at most ``max_dim`` a side, side by side in one grey PNG (channel
    0 leftmost); the ``X-Channels`` header names them as the GUI does, so it paints each
    in the colour the stage would (any number of channels, named or not)."""
    n = st.data.shape[0]
    vols = [st.channel8(c) for c in range(n)]
    depth = vols[0].shape[0]
    z = int(np.argmax([sum(float(v[i].std()) for v in vols) for i in range(depth)]))
    step = max(1, -(-max(vols[0].shape[1:]) // max_dim))
    tiles = [_binned(v[z], step) for v in vols]
    names = list(st.meta.get("channel_names") or [])
    labels = [channel_label(names, c) for c in range(n)]
    response = png(np.concatenate(tiles, axis=1))
    response.headers[CHANNELS_HEADER] = quote(json.dumps(labels))
    return response


@router.get("/thumb")
def get_thumb(
    request: Request,
    path: str,
    channel: int = 0,
    max_dim: int = Query(192, ge=8, le=1024),
    all_channels: bool = False,
):
    """A stack's small picture (lists, rails, experiment tiles): its z-plane with the
    most contrast, at the display range Explore draws planes with, strided so neither
    side exceeds ``max_dim``. A maximum projection of a deep stack is near white
    wherever any slice is bright, so it makes a poor picture. A stack that cannot be
    read, or is gone (moved or renamed), has no picture: 204, so a list showing it logs no
    error, with why in its ``X-Unreadable`` header (percent-encoded: "the file is empty (0
    bytes)", "it is no longer there"). A picture
    carries how the stack was imaged in its ``X-Imaging`` header (`imaging`), so a list
    of stacks is checked before a run without reading each again. With ``all_channels``,
    every channel side by side (``_all_channels_thumb``)."""
    try:
        st = request_stack(request, path)
    except HTTPException as e:
        if e.status_code == 404:  # a tile of a moved file: no console error (r15 Live/Dead L-q)
            return Response(status_code=204, headers={UNREADABLE_HEADER: quote(GONE)})
        if e.status_code != 422 and not isinstance(e.detail, dict):
            raise
        return Response(status_code=204, headers={UNREADABLE_HEADER: quote(unreadable_reason(e))})
    if all_channels:
        out = _all_channels_thumb(st, max_dim)
        out.headers[IMAGING_HEADER] = quote(json.dumps(imaging(st)))
        return out
    c = _channel(st, channel)
    vol = st.channel8(c)
    z = int(np.argmax([float(plane.std()) for plane in vol]))  # one slice at a time
    plane = vol[z]
    step = max(1, -(-max(plane.shape) // max_dim))
    out = png(plane[::step, ::step])
    out.headers[IMAGING_HEADER] = quote(json.dumps(imaging(st)))
    return out


IMAGING_HEADER = "X-Imaging"


def _calibrated(shape: tuple[int, ...], meta: dict) -> bool:
    """Whether the file gives the pixel size of every axis the stack has: y and x for a
    single plane (a 2D image has no z step to give), z too for a z-stack. The source reads
    per axis (``"z:default,y:file,x:file"``) or as one word (``"default"``)."""
    source = str(meta.get("voxel_size_source", "default"))
    axes = dict(part.split(":", 1) for part in source.split(",") if ":" in part)
    needed = ("y", "x") if shape[-3] == 1 else ("z", "y", "x")
    return all("default" not in axes.get(axis, source) for axis in needed)


# How many voxels of a channel `snr` reads at most (whole rows, every few slices and rows).
SNR_SAMPLE = 2**21


def snr(channel: np.ndarray) -> float | None:
    """A channel's signal-to-noise: how far its brightest voxels (99.9th percentile) stand
    above its typical level (the median), in units of its noise (a robust SD from the
    median step between neighbouring voxels along x, which structure barely moves; in dark,
    quantised data where most steps are 0, from their mean). Noise
    alone stands about 3 above; a channel with structure, far more. None when the channel
    has no noise to measure against (flat, or noise-free), or no voxel holds a number."""
    every = channel.reshape(-1, channel.shape[-1])  # each row along x, of every slice
    rows = every[:: max(1, every.size // SNR_SAMPLE)].astype(np.float64)
    steps = np.abs(np.diff(rows, axis=-1))
    steps = steps[np.isfinite(steps)]
    noise = 1.4826 / np.sqrt(2) * float(np.median(steps)) if steps.size else 0.0
    if noise == 0 and steps.size:  # dark, quantised data: most steps 0, so their mean
        noise = np.sqrt(np.pi / 2) / np.sqrt(2) * float(steps.mean())
    if noise == 0:
        return None
    hi, mid = np.nanpercentile(rows, [99.9, 50])
    return round(float((hi - mid) / noise), 2)


def _imaging(
    shape: tuple[int, ...], meta: dict, constant: float | None, snrs: list | None = None
) -> dict:
    vz, vy, vx = (float(v) for v in meta.get("voxel_size_um", (1.0, 1.0, 1.0))[-3:])
    return {
        "shape": list(shape),
        "voxel_um": [vz, vy, vx],
        "calibrated": _calibrated(shape, meta),
        "channels": [str(n) for n in meta.get("channel_names") or []],
        "constant": constant,
        "time_points": int(meta.get("time_points", 1)),
        "unlabelled_planes": int(meta.get("unlabelled_planes", 0)),
        "planes": meta.get(PLANES_SAID),  # what the user said they are, else None (asked)
        "snr": snrs,
    }


def imaging(st: Stack) -> dict:
    """How a stack was imaged, for checks across an experiment's stacks: its (C, Z, Y, X)
    shape, voxel size (µm, Z Y X) and whether that was read from the file, its channel
    names, the single value every voxel of every channel holds in an all-zero or
    flat stack (no analysis can measure one), else None (voxels that are not a number
    left out), the time points of a time-lapse file (1 for any other), and each
    channel's signal-to-noise (`snr`; None where it cannot be measured, and for a stack
    known by its header alone)."""
    lo, hi = fio.value_range(st.data)  # NaN left out, warning of nothing
    snrs = [snr(ch) for ch in st.data]
    return _imaging(st.data.shape, st.meta, lo if lo == hi else None, snrs)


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


def _header(path: str, readable: tuple[Path, ...], said: dict[str, str]) -> Header:
    try:
        p = confine(path, readable)
    except HTTPException:  # outside the folders read: its picture says why
        return Header(path=path, state="unknown")
    if not p.exists():
        return Header(path=path, state="unreadable", reason="it is no longer there")
    try:
        with collecting(), planes_read(said.get(str(p))):  # its notes are said when read
            shape, meta = fio.read_volume_layout(p)
    except NotImplementedError:
        return Header(path=path, state="unknown")
    except fio.READ_ERRORS as e:
        return Header(path=path, state="unreadable", reason=unreadable_reason(refusal_of(p, e)))
    names = list(meta.get("channel_names") or [])
    return Header(
        path=path,
        state="read",
        imaging=_imaging(shape, {**meta, PLANES_SAID: said.get(str(p))}, None),
        channel_labels=[channel_label(names, c) for c in range(int(shape[0]))],
        live_dead_note=live_dead_note(names, int(shape[0])),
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


@router.get("/volume")
def get_volume(request: Request, path: str, channel: int = 0, max_dim: int = 256):
    """The channel as raw uint8 bytes (Z, Y, X order), strided so no axis exceeds
    ``max_dim``; ``X-Shape`` and ``X-Spacing-Um`` headers describe the grid."""
    st = request_stack(request, path)
    vol = st.channel8(_channel(st, channel))
    steps = [max(1, -(-n // max(8, max_dim))) for n in vol.shape]
    small = np.ascontiguousarray(vol[:: steps[0], :: steps[1], :: steps[2]])
    vs = st.meta.get("voxel_size_um", (1.0, 1.0, 1.0))[-3:]
    spacing = [float(v) * s for v, s in zip(vs, steps)]
    return Response(
        small.tobytes(),
        media_type="application/octet-stream",
        headers={
            "X-Shape": ",".join(map(str, small.shape)),
            "X-Spacing-Um": ",".join(f"{v:.6g}" for v in spacing),
            "Cache-Control": "no-store",
        },
    )


class Histogram(BaseModel):
    counts: list[int]
    display_min: float
    display_max: float


@router.get("/histogram", response_model=Histogram)
def get_histogram(request: Request, path: str, channel: int = 0) -> Histogram:
    st = request_stack(request, path)
    c = _channel(st, channel)
    # slice by slice: bincount widens its input to 8-byte integers, 8x a whole channel
    counts = np.zeros(256, np.int64)
    for plane in st.channel8(c):
        counts += np.bincount(plane.ravel(), minlength=256)
    return Histogram(
        counts=counts.tolist(), display_min=st.display[c][0], display_max=st.display[c][1]
    )


__all__ = [
    "MISSING_PART",
    "Stack",
    "StackCache",
    "StackMeta",
    "default_budget",
    "load_stack",
    "png",
    "request_stack",
    "router",
    "take_plane",
]

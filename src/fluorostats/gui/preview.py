"""Live previews: one analysis on one stack, through the batch drivers' own code.

Each preview runs the exact per-stack function its batch command runs
(`cli_measure.measure_loaded_volume` for quant3d, `cli_measure.measure_image` for
quant2d, `domains_batch.analyse_volume`, `depth_batch.analyse_volume`,
`viability_batch.analyse_stack`), so what the user tunes is what the run computes.
The stack comes from the viewer's `stacks.StackCache` (never read again per
change), and blank levels / profiles are remembered per file, modification time
and the settings they depend on. Results are kept in a small LRU so the viewer can
fetch overlay planes and a 3D mesh of what was found.
"""

from __future__ import annotations

import inspect
import math
import struct
import threading
import time
import uuid
from collections import OrderedDict
import dataclasses
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator
from scipy import ndimage as ndi

from .. import cli_measure, cli_options, depth_batch, domains_batch, preprocess, segment, surface
from . import budget
from .. import viability as viab
from .. import viability_batch
from ..depth import lambda_reason, parse_window, window_label, window_title
from ..io import READ_ERRORS, given_size, value_range
from ..io_vendors import MissingReader
from ..notes import collecting
from ..manifest import DEPTH_BOUNDS, Bound, depth_reducer_problems, window_problems
from ..colors import DEAD_RGB, LIVE_RGB
from ..qc import FOUND_RGB
from ..render3d import _laplacian_smooth
from ..report import OBJECT_DIAMETERS
from .catalog import GUI_AUC_WINDOWS, click_bounds, click_defaults
from .refusals import RefusalRoute
from .security import confine
from .stacks import MISSING_PART, Axis, Stack, png, request_stack, take_plane, user_notes

# a stack the analysis cannot read is said in words under the preview: an answer, never a failed request
router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)


@dataclass
class Result:
    """One preview's arrays on its own grid (``scale`` = stack pixels per grid pixel in Y/X).

    A preview of a central region found ``found`` at ``origin`` (y, x, in grid pixels)
    of the whole stack's ``grid`` (Z, Y, X); its planes and mesh are placed there."""

    found: np.ndarray  # int labels (domains) or bool mask (quant3d), (Z, Y, X)
    voxel_size_um: tuple[float, float, float]
    scale: int
    origin: tuple[int, int] = (0, 0)
    grid: tuple[int, int, int] | None = None
    # labels are two classes as bits (1 live, 2 dead, 3 both), each in its own ink, not one
    # per structure
    live_dead: bool = False
    # what the mesh draws when it is not ``found`` (a projection's cells at their depths)
    volume: np.ndarray | None = None

    @property
    def nbytes(self) -> int:
        """The bytes the store holds for this preview."""
        return self.found.nbytes + (0 if self.volume is None else self.volume.nbytes)

    def plane(self, axis: Axis, index: int) -> np.ndarray:
        """The plane at ``index`` along ``axis`` of the whole grid, empty outside the region."""
        if self.grid is None:
            return take_plane(self.found, axis, index)
        ax = "zyx".index(axis)
        if not 0 <= index < self.grid[ax]:
            raise HTTPException(
                400, f"index {index} is outside 0..{self.grid[ax] - 1} along {axis}"
            )
        # where the region sits on the grid, per axis (z: all of it)
        place = [
            slice(0, self.grid[0]),
            *(slice(o, o + n) for o, n in zip(self.origin, self.found.shape[1:])),
        ]
        out = np.zeros([n for i, n in enumerate(self.grid) if i != ax], self.found.dtype)
        inside = place.pop(ax)
        if inside.start <= index < inside.stop:
            out[tuple(place)] = np.take(self.found, index - inside.start, axis=ax)
        return out


PREVIEW_BUDGET = 2**30  # bytes of found arrays kept; a full-resolution stack's mask is ~0.4 GB


class PreviewStore:
    """The latest ``size`` previews, as many as fit in ``max_bytes`` (the newest is kept
    even when larger), for their overlays and meshes."""

    def __init__(self, size: int = 4, max_bytes: int = PREVIEW_BUDGET):
        self.size = size
        self.max_bytes = max_bytes
        self._items: OrderedDict[str, Result] = OrderedDict()
        self._lock = threading.Lock()

    def put(self, result: Result) -> str:
        key = uuid.uuid4().hex[:12]
        with self._lock:
            self._items[key] = result
            total = sum(r.nbytes for r in self._items.values())
            while len(self._items) > 1 and (len(self._items) > self.size or total > self.max_bytes):
                total -= self._items.popitem(last=False)[1].nbytes
        return key

    def get(self, key: str) -> Result:
        with self._lock:
            if key not in self._items:
                raise HTTPException(404, "preview expired; run it again")
            return self._items[key]


class Memo:
    """Thread-safe LRU of computed values (blank levels and profiles) with the
    warnings raised computing them, keyed by what they depend on."""

    def __init__(self, size: int = 16):
        self.size = size
        self._items: OrderedDict[tuple, tuple[Any, list[str]]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: tuple, compute) -> tuple[Any, list[str]]:
        """The value for ``key`` and its warnings, from ``compute(notes)`` on a miss."""
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                return self._items[key]
        notes: list[str] = []
        item = (compute(notes), notes)
        with self._lock:
            self._items[key] = item
            while len(self._items) > self.size:
                self._items.popitem(last=False)
        return item


def _blank(request: Request, path: Path, settings: tuple, compute) -> tuple[Any, list[str]]:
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


def _path(request: Request, value: str | None) -> Path | None:
    if not value:
        return None
    p = confine(value, request.app.state.settings.readable)
    if not p.exists():
        raise HTTPException(404, f"{p} does not exist")
    return p


def _run(fn, *args, notes: list[str] | None = None, **kw):
    """Run an analysis, turning a data or settings problem into HTTP 422; the
    warnings it raises (missing calibration, a window past the stack) are appended
    to ``notes`` for the interface to show."""
    try:
        with collecting() as caught:
            out = fn(*args, **kw)
    except READ_ERRORS as e:
        # a part of this install missing (an app build without a decoder) is no data problem
        missing = isinstance(e, ImportError) and not isinstance(e, MissingReader)
        raise HTTPException(422, MISSING_PART if missing else str(e)) from e
    if notes is not None:
        notes.extend(user_notes(caught))
    return out


def found_per_slice(found: np.ndarray) -> list[int]:
    """How many structures each z slice of ``found`` (Z, Y, X) cuts through: the distinct
    labels of an integer label volume, or the connected regions of a boolean mask (the
    regions the overlay outlines on that plane)."""
    if found.dtype == bool:
        return [int(ndi.label(plane)[1]) for plane in found]
    return [int(np.unique(plane[plane > 0]).size) for plane in found]


def _z_stack(st: Stack, analysis: str) -> Stack:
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
    summary: dict[str, Any]
    table: list[dict[str, Any]] = []
    warnings: list[str] = []
    per_slice: list[int] = []  # `found_per_slice` of a 3D preview, top slice first
    # the central region previewed (y0, y1, x0, x1, stack pixels); None: the whole stack
    region: Region | None = None


def bounded(default: Any, bound: Bound) -> Any:
    """A request model's field: its default, and the values it accepts (`manifest.Bound`)."""
    return Field(default, **bound.field())


_Q3 = click_defaults("quant3d")  # the preview's defaults and bounds are the command's
_Q3B = click_bounds("quant3d")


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


class Quant3DIn(Reading):
    channel: int | str | None = _Q3["channel"]
    threshold: str = _Q3["threshold"]
    threshold_scale: float = bounded(_Q3["threshold_scale"], _Q3B["threshold_scale"])
    min_size: int = bounded(_Q3["min_size"], _Q3B["min_size"])
    sigma: float = bounded(_Q3["sigma"], _Q3B["sigma"])
    bg_radius: int = bounded(_Q3["bg_radius"], _Q3B["bg_radius"])
    opening: str = _Q3["opening"]
    measure_skeleton: bool = False  # a preview skips the slow skeleton unless asked
    prune: bool = _Q3["prune"]
    min_branch_length: float = bounded(_Q3["min_branch_length"], _Q3B["min_branch_length"])
    downsample_xy: int = bounded(_Q3["downsample_xy"], _Q3B["downsample_xy"])
    region: Region | None = None  # a central region of the stack only (`budget.central_region`)
    count_objects: bool = _Q3["count_objects"]
    split_min_distance_um: float = Field(_Q3["split_min_distance_um"], ge=0)
    exclude_border_objects: bool = _Q3["exclude_border_objects"]
    tile_grid: str = _Q3["tile_grid"]
    tile_reducer: Literal["mean", "median"] = _Q3["tile_reducer"]
    densities: bool = _Q3["densities"]


def _counted(mask: np.ndarray, meta: dict, body: Quant3DIn) -> dict[str, Any]:
    """quant3d's object count of the previewed mask (`cli_measure.object_metrics`), as
    the run counts it (a split distance counts objects too); {} when it is not asked for.
    The per-object list (objects.csv) is the run's alone."""
    if not (body.count_objects or body.split_min_distance_um > 0 or body.exclude_border_objects):
        return {}
    found = cli_measure.object_labels(
        mask, meta, body.split_min_distance_um, body.min_size, body.exclude_border_objects
    )
    counted = cli_measure.object_metrics(mask, meta, *found)
    counted.pop(OBJECT_DIAMETERS)
    return counted


def _region(data: np.ndarray, region: Region | None, factor: int):
    """``data`` (C, Z, Y, X) cut to ``region`` (y0, y1, x0, x1; the start moved back onto
    whole pooled pixels), with that region and its origin on the pooled grid; the whole
    stack, None and (0, 0) without one. HTTP 422 for a region outside the stack."""
    if region is None:
        return data, None, (0, 0)
    y0, y1, x0, x1 = region
    y0, x0 = y0 - y0 % factor, x0 - x0 % factor
    _, _, ny, nx = data.shape
    if not (0 <= y0 < y1 <= ny and 0 <= x0 < x1 <= nx and y1 - y0 >= factor and x1 - x0 >= factor):
        raise HTTPException(422, f"the region {list(region)} is not inside the {nx} × {ny} stack")
    return data[:, :, y0:y1, x0:x1], (y0, y1, x0, x1), (y0 // factor, x0 // factor)


def _grid(data: np.ndarray, factor: int) -> tuple[int, int, int]:
    """The (Z, Y, X) grid of a (C, Z, Y, X) stack pooled by ``factor``."""
    return data.shape[1], data.shape[2] // factor, data.shape[3] // factor


@router.post("/quant3d", response_model=PreviewOut)
def preview_quant3d(request: Request, body: Quant3DIn) -> PreviewOut:
    st = read_stack(request, body)
    t0 = time.perf_counter()
    notes = list(st.warnings)
    f = body.downsample_xy
    data, region, origin = _region(st.data, body.region, f)
    data, meta = cli_measure.pooled_volume(data, st.meta, f)
    metrics, _vol, mask = _run(
        cli_measure.measure_loaded_volume,
        data,
        meta,
        ch_override=body.channel,
        no_skeleton=not body.measure_skeleton,
        prune=body.prune,
        min_branch_length=body.min_branch_length,
        tile_grid=_run(cli_options.parse_tile_grid, body.tile_grid),
        tile_reducer=body.tile_reducer,
        densities=body.densities,
        sigma=body.sigma,
        bg_radius=body.bg_radius,
        threshold=body.threshold,
        threshold_scale=body.threshold_scale,
        min_size=body.min_size,
        opening=body.opening,
        notes=notes,
    )
    metrics = {**metrics, **_run(_counted, mask, meta, body)}
    vs = tuple(float(v) for v in meta["voxel_size_um"])
    grid = None if region is None else _grid(st.data, f)
    key = request.app.state.previews.put(Result(mask, (vs[0], vs[1], vs[2]), f, origin, grid))
    return PreviewOut(
        id=key,
        seconds=time.perf_counter() - t0,
        scale=f,
        summary=clean(metrics),
        warnings=notes,
        per_slice=found_per_slice(mask),
        region=region,
    )


_Q2 = click_defaults("quant2d")
_Q2B = click_bounds("quant2d")


class Quant2DIn(Reading):
    channel: int | str | None = _Q2["channel"]
    threshold: str = _Q2["threshold"]
    threshold_scale: float = bounded(_Q2["threshold_scale"], _Q2B["threshold_scale"])
    min_size: int = bounded(_Q2["min_size"], _Q2B["min_size"])
    sigma: float = bounded(_Q2["sigma"], _Q2B["sigma"])
    bg_radius: int = bounded(_Q2["bg_radius"], _Q2B["bg_radius"])
    auto_crop: bool = _Q2["auto_crop"]
    count_objects: bool = _Q2["count_objects"]
    split_min_distance_um: float = bounded(
        _Q2["split_min_distance_um"], _Q2B["split_min_distance_um"]
    )


def _quant2d_mask(data: np.ndarray, meta: dict, body: Quant2DIn, seg: dict) -> np.ndarray:
    """The mask quant2d measures, on the full image (the cropped borders empty), for
    the overlay: the same crop, channel rule and segmentation as `measure_image`."""
    arr = data[:, 0]
    y0, y1, x0, x1 = 0, arr.shape[1], 0, arr.shape[2]
    if body.auto_crop:
        arr, (y0, y1, x0, x1) = preprocess.auto_crop(arr)
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], body.channel)
    full = np.zeros(data.shape[1:], bool)
    full[0, y0:y1, x0:x1] = cli_measure.segment_with_options(arr[ch], **seg)[1]
    return full


@router.post("/quant2d", response_model=PreviewOut)
def preview_quant2d(request: Request, body: Quant2DIn) -> PreviewOut:
    st = read_stack(request, body)
    if st.data.shape[1] != 1:
        n = st.data.shape[1]
        raise HTTPException(422, f"{st.path.name} has {n} slices; 2D coverage measures 2D images")
    t0 = time.perf_counter()
    notes = list(st.warnings)
    seg = body.model_dump(include=set(cli_options.SEGMENTATION_KEYWORDS))
    metrics = _run(
        cli_measure.measure_image,
        st.path,
        ch_override=body.channel,
        auto_crop=body.auto_crop,
        overlay_dir=None,
        input_root=None,
        # as `cli.quant2d`: a split distance counts objects
        count_objects=body.count_objects or body.split_min_distance_um > 0,
        split_min_distance_um=body.split_min_distance_um,
        notes=notes,
        **seg,
    )
    mask = _run(_quant2d_mask, st.data, st.meta, body, seg)
    vs = tuple(float(v) for v in st.meta["voxel_size_um"])
    key = request.app.state.previews.put(Result(mask, (vs[0], vs[1], vs[2]), 1))
    return PreviewOut(
        id=key, seconds=time.perf_counter() - t0, scale=1, summary=clean(metrics), warnings=notes
    )


_DOM = domains_batch.DEFAULTS
_DOM_BOUNDS = domains_batch.BOUNDS


class DomainsIn(Reading):
    blank: str | None = None
    channel: int = bounded(_DOM["channel"], _DOM_BOUNDS["channel"])
    surface: Literal["detect", "first_slice"] = _DOM["surface"]
    downsample_xy: int = bounded(_DOM["downsample_xy"], _DOM_BOUNDS["downsample_xy"])
    large_diameter_um: float = bounded(_DOM["large_diameter_um"], _DOM_BOUNDS["large_diameter_um"])
    params: dict[str, Any] = {}
    region: Region | None = None  # a central region of the stack only (`budget.central_region`)


@router.post("/domains", response_model=PreviewOut)
def preview_domains(request: Request, body: DomainsIn) -> PreviewOut:
    problems = domains_batch.param_problems(body.params)
    if problems:
        raise HTTPException(422, "; ".join(problems))
    st = _z_stack(read_stack(request, body), "bright regions in 3D")
    notes = list(st.warnings)
    blank_path = _path(request, body.blank)
    blank = 0.0
    if blank_path is not None:
        blank, blank_notes = _blank(
            request,
            blank_path,
            ("domains", body.channel),
            lambda n: _run(domains_batch.blank_level, str(blank_path), body.channel, notes=n),
        )
        notes += blank_notes
    cfg = body.model_dump(
        include={"channel", "surface", "downsample_xy", "params", "large_diameter_um"}
    )
    t0 = time.perf_counter()
    f = body.downsample_xy
    data, region, origin = _region(st.data, body.region, f)
    res = _run(domains_batch.analyse_volume, data, st.meta, blank, cfg, st.path.name, notes=notes)
    seg = res["seg"]
    grid = None if region is None else _grid(st.data, f)
    key = request.app.state.previews.put(Result(seg.labels, seg.voxel_size_um, f, origin, grid))
    table = res["table"]
    rows = [{k: v[i] for k, v in table.items()} for i in range(len(table["label"]))]
    return PreviewOut(
        id=key,
        seconds=time.perf_counter() - t0,
        scale=body.downsample_xy,
        # the large-structure diameter it counted n_domains_large with, for the interface to name
        summary=clean(
            {**res["row"], "blank_level": blank, "large_diameter_um": body.large_diameter_um}
        ),
        table=clean(rows),
        warnings=notes,
        per_slice=found_per_slice(seg.labels),
        region=region,
    )


class EstimateIn(Reading):
    kind: str
    # the pooling the preview will use; None: the analysis's own default
    downsample_xy: int | None = Field(None, ge=1, le=budget.MAX_DOWNSAMPLE)


@router.post("/estimate", response_model=budget.Estimate | None)
def preview_estimate(request: Request, body: EstimateIn) -> budget.Estimate | None:
    """What a preview of ``kind`` on the stack would need (`budget.estimate`), before it
    runs; None for an analysis whose previews are light."""
    model = PREVIEW_MODELS.get(body.kind)
    if model is None or "downsample_xy" not in model.model_fields:
        return None
    st = read_stack(request, body)
    factor = body.downsample_xy or model.model_fields["downsample_xy"].default
    c, z, y, x = st.data.shape
    return budget.estimate(body.kind, (c, z, y, x), st.data.itemsize, factor)


_DEPTH = depth_batch.DEFAULTS


class DepthIn(Reading):
    blank: str | None = None
    # a run's replicate blanks (one condition's), averaged slice by slice as the run does;
    # given, they replace ``blank``, so a stack opened from a run previews as it was measured
    blanks: list[str] = []
    channel: int = bounded(_DEPTH["channel"], DEPTH_BOUNDS["channel"])
    surface: Literal["detect", "first_slice"] = _DEPTH["surface"]
    n_surface: int = bounded(_DEPTH["n_surface"], DEPTH_BOUNDS["n_surface"])
    reducer: Literal["mean", "median"] = _DEPTH["reducer"]
    windows: list[list[float] | str] = GUI_AUC_WINDOWS  # the Experiment default
    fit_offset: bool = _DEPTH["fit_offset"]
    fit_r2_threshold: float = bounded(_DEPTH["fit_r2_threshold"], DEPTH_BOUNDS["fit_r2_threshold"])


class Window(BaseModel):
    label: str  # `depth.window_label`: the key of ``auc`` (and of the run's AUC columns)
    title: str  # `depth.window_title`: the window in words


class DepthOut(BaseModel):
    seconds: float
    profile: dict[str, Any]
    auc: dict[str, Any]
    fit: dict[str, Any]
    surface: dict[str, Any]
    r2_threshold: float  # the fit is accepted (``fit_ok``) at this R² or above
    windows: list[Window]  # the AUC windows computed, in request order
    warnings: list[str] = []
    # the one value every voxel of the channel holds (no signal to measure), else None
    constant: float | None = None


@router.post("/depth", response_model=DepthOut)
def preview_depth(request: Request, body: DepthIn) -> DepthOut:
    problems = depth_reducer_problems(body.surface, body.reducer) + window_problems(body.windows)
    if problems:
        raise HTTPException(422, "; ".join(problems))
    st = _z_stack(read_stack(request, body), "dye penetration with depth")
    windows = [parse_window(w) for w in body.windows]
    cfg = {
        **body.model_dump(
            include={"channel", "surface", "n_surface", "reducer", "fit_offset", "fit_r2_threshold"}
        ),
        "windows": windows,
    }
    given: list[str | None] = [*body.blanks] or [body.blank]
    paths = [p for p in (_path(request, b) for b in given) if p is not None]
    t0 = time.perf_counter()
    notes = list(st.warnings)
    blank = None
    if paths:
        bg: str | list[str] = [str(p) for p in paths] if len(paths) > 1 else str(paths[0])
        # the replicates after the first, with their times, keep one mean apart from another
        others = tuple((str(p), p.stat().st_mtime_ns) for p in paths[1:])
        blank, blank_notes = _blank(
            request,
            paths[0],
            ("depth", body.channel, body.reducer, *others),
            lambda n: _run(depth_batch.load_blank, bg, cfg, notes=n),
        )
        notes += blank_notes
    r = _run(depth_batch.analyse_volume, st.data, st.meta, blank, cfg, st.path.name, notes=notes)
    if tilted := surface.tilt_note(st.data[body.channel], st.meta):  # r15 timecourse L3
        notes.append(tilted)
    fit = r["fit"]
    lo, hi = value_range(st.data[body.channel])
    return DepthOut(
        seconds=time.perf_counter() - t0,
        profile=clean({k: r[k] for k in ("depth_um", "raw_mean", "bg_subtracted", "normalized")}),
        auc=clean(r["auc"]),
        fit=clean(
            {
                "lambda_um": fit.lambda_um,
                "I0": fit.I0,
                "r_squared": fit.r_squared,
                "fit_ok": fit.fit_ok,
                # why λ is out of range ("above": right-censored, past the stack), as the run says
                "censored": fit.censored,
                "bound_um": fit.bound_um,
                # why no λ is accepted, in words (empty when one is), for the readout
                "reason": lambda_reason(fit, cfg["fit_r2_threshold"]),
            }
        ),
        surface=clean(
            {k: r[k] for k in ("surface_mode", "surface_offset_um", "surface_censored_fraction")}
        ),
        r2_threshold=cfg["fit_r2_threshold"],
        windows=[Window(label=window_label(w), title=window_title(w)) for w in windows],
        warnings=notes,
        constant=lo if lo == hi else None,
    )


class CheckOut(BaseModel):
    # why a run with these settings could not analyse the stack (a profile with no signal
    # at its surface once its blank is subtracted), without its file's name; None when it can
    problem: str | None


@router.post("/depth/check", response_model=CheckOut)
def check_depth(request: Request, body: DepthIn) -> CheckOut:
    """Whether a depth run would analyse this stack with its blanks and settings: the
    preview it would compute, kept to the answer. A stack the run would skip is said
    before the run, never as a refused request (HTTP 200 either way)."""
    try:
        preview_depth(request, body)
    except HTTPException as e:
        if e.status_code != 422:
            raise
        return CheckOut(problem=str(e.detail).removeprefix(f"{Path(body.path).name}: "))
    return CheckOut(problem=None)


_BIN = inspect.signature(segment.binarize).parameters
_VIAB_BOUNDS = viability_batch.BOUNDS


class ViabilityIn(Reading):
    live_channel: int | None = bounded(None, _VIAB_BOUNDS["live_channel"])
    dead_channel: int | None = bounded(None, _VIAB_BOUNDS["dead_channel"])
    method: str = viab.DEFAULT_SEG_METHOD
    count_method: str = viability_batch.DEFAULT_COUNT_METHOD
    min_size: int = bounded(viab.AREA_MIN_SIZE, _VIAB_BOUNDS["min_size"])
    threshold_scale: float = bounded(
        _BIN["threshold_scale"].default, _VIAB_BOUNDS["threshold_scale"]
    )
    opening: str = _BIN["opening"].default
    attenuation_correction: str | None = None


# Live/Dead readouts that compare a stack's 3D segmentation with its 2D shortcuts: on a
# single plane they do not apply (the run writes them NaN), so the preview leaves them out.
VIABILITY_3D = viability_batch.THREE_D_COLUMNS


def _viability_found(data: np.ndarray, meta: dict, cfg: dict) -> tuple[np.ndarray, int, int]:
    """Live (1) and dead (2) signal of the projections `analyse_stack` measures
    coverage on (attenuation-corrected first when asked), as one (Y, X) plane, with the
    live and dead channels' indices. A pixel in both masks is 3 (both bits): the analysis
    counts it in both coverages."""
    li, di = viab.live_dead_channels(
        meta["channel_names"], cfg["live_channel"], cfg["dead_channel"]
    )
    ref = cfg["attenuation_correction"]

    def projected(c: int) -> np.ndarray:
        ch = data[c].astype(np.float32)
        return (ch if ref is None else viab.attenuation_correct(ch, reference=ref)).max(0)

    live, dead = (segment.binarize(projected(c), **cfg["seg"]) for c in (li, di))
    labels = (live.astype(np.uint8) | (dead.astype(np.uint8) << 1)).astype(np.uint8)
    return labels, li, di


def _viability_depths(data: np.ndarray, projected: np.ndarray, live: int, dead: int) -> np.ndarray:
    """The projection's live (bit 1) and dead (bit 2) pixels at the depths their brightness
    came from: each voxel of a found column at half its column's maximum or more, in the
    channel that class was found in (a pixel in both masks takes each class's own depths,
    3 where they meet). A column of one value throughout keeps every depth (nothing says
    where along it the signal is)."""
    out = np.zeros(data.shape[1:], np.uint8)
    for label, c in ((1, live), (2, dead)):
        ch = data[c].astype(np.float32)
        top, low = ch.max(0), ch.min(0)
        near = ch >= np.where(top > low, (top + low) / 2, top)
        out[near & (projected & label > 0)] |= label
    return out


@router.post("/viability", response_model=PreviewOut)
def preview_viability(request: Request, body: ViabilityIn) -> PreviewOut:
    problems = [
        f"{name} must be one of {', '.join(map(str, allowed))}, got {value!r}"
        for name, value, allowed in (
            ("method", body.method, segment.METHODS),
            ("count_method", body.count_method, viability_batch.COUNT_MODES),
            ("opening", body.opening, segment.OPENINGS),
            (
                "attenuation_correction",
                body.attenuation_correction,
                (None, *viab.ATTENUATION_REFERENCES),
            ),
        )
        if value not in allowed
    ]
    if problems:
        raise HTTPException(422, "; ".join(problems))
    st = read_stack(request, body)
    seg = body.model_dump(include={"method", "min_size", "threshold_scale", "opening"})
    top = {"live_channel", "dead_channel", "count_method", "attenuation_correction"}
    cfg = {**body.model_dump(include=top), "seg": seg}
    t0 = time.perf_counter()
    notes = list(st.warnings)
    row = _run(viability_batch.analyse_stack, st.path, cfg, notes=notes)
    if st.data.shape[1] == 1:  # one plane: 3D, projected and per-slice readouts repeat the 2D ones
        row = {k: v for k, v in row.items() if k not in VIABILITY_3D}
    projected, li, di = _run(_viability_found, st.data, st.meta, cfg)
    vs = tuple(float(v) for v in st.meta["voxel_size_um"])
    found = np.broadcast_to(projected, st.data.shape[1:])  # the counts' projection, every slice
    depths = _viability_depths(st.data, projected, li, di)
    result = Result(found, (vs[0], vs[1], vs[2]), 1, live_dead=True, volume=depths)
    key = request.app.state.previews.put(result)
    return PreviewOut(
        id=key, seconds=time.perf_counter() - t0, scale=1, summary=clean(row), warnings=notes
    )


@router.get("/{key}/overlay")
def get_overlay(request: Request, key: str, axis: Axis = "z", index: int = 0):
    """What the preview found on one plane, as RGBA: a translucent fill and a solid outline
    in the reserved overlay ink, on the preview's grid (``scale`` from the preview). Live
    and dead take their own inks (`colors.LIVE_RGB`, `colors.DEAD_RGB`); a pixel in both
    masks (3) alternates the two, pixel by pixel, as it counts in both."""
    res = request.app.state.previews.get(key)
    plane = res.plane(axis, index)
    labels = plane.astype(np.int64) if plane.dtype != bool else ndi.label(plane)[0]
    edge = labels != ndi.grey_erosion(labels, size=3)
    edge &= labels > 0
    rgba = np.zeros((*labels.shape, 4), np.uint8)
    rgba[..., :3] = FOUND_RGB
    if res.live_dead:
        checker = np.indices(labels.shape).sum(0) % 2 == 0
        rgba[(labels == 1) | ((labels == 3) & checker), :3] = LIVE_RGB
        rgba[(labels == 2) | ((labels == 3) & ~checker), :3] = DEAD_RGB
    rgba[..., 3] = np.where(edge, 255, np.where(labels > 0, 56, 0))
    return png(rgba)


# Below this many slices a surface's slice steps are smoothed, by this many passes.
THIN_SLICES = 20
THIN_SMOOTHING = 3


@router.get("/{key}/mesh")
def get_mesh(request: Request, key: str, max_vertices: int = 400_000, label: int | None = None):
    """An isosurface of everything found (or of one class, ``label``, of a two-class
    finding, a voxel in both classes in each), in µm: little-endian ``uint32`` vertex and face counts, then ``float32`` xyz
    vertices and ``uint32`` triangle indices."""
    from skimage.measure import marching_cubes

    res = request.app.state.previews.get(key)
    vol = res.found if res.volume is None else res.volume
    found = vol > 0 if label is None else (vol & label) > 0 if res.live_dead else vol == label
    if not found.any():
        return Response(struct.pack("<II", 0, 0), media_type="application/octet-stream")
    step = 1
    while True:
        verts, faces, _, _ = marching_cubes(
            np.pad(found, 1).astype(np.float32), 0.5, spacing=res.voxel_size_um, step_size=step
        )
        if len(verts) <= max_vertices or step >= 8:
            break
        step *= 2
    # a stack of few slices: each slice is a thick step, and the staircase reads as extruded
    # columns; a few smoothing passes round it as the structures are (`render3d`'s, which keep
    # every face, so nothing found is lost)
    if found.shape[0] < THIN_SLICES:
        verts = _laplacian_smooth(verts, faces, n_iter=THIN_SMOOTHING)
    # unpad, and place a central region's surface where the region is in the stack
    shift = np.array(res.voxel_size_um) * (1, 1 - res.origin[0], 1 - res.origin[1])
    verts = (verts - shift).astype("<f4")[:, ::-1]  # to x, y, z
    body = (
        struct.pack("<II", len(verts), len(faces)) + verts.tobytes() + faces.astype("<u4").tobytes()
    )
    return Response(
        body, media_type="application/octet-stream", headers={"Cache-Control": "no-store"}
    )


__all__ = ["Memo", "PreviewStore", "Result", "clean", "found_per_slice", "router"]


# Each analysis's preview request, by catalog id: the catalog serves which settings a
# preview takes from these, so the interface sends what the server reads.
PREVIEW_MODELS: dict[str, type[BaseModel]] = {
    "quant3d": Quant3DIn,
    "quant2d": Quant2DIn,
    "domains": DomainsIn,
    "depth": DepthIn,
    "viability": ViabilityIn,
}
# The request's own fields, which are not settings: the stack, its blank and the region of it.
_NOT_SETTINGS = ("path", "blank", "blanks", "region")


def preview_fields(kind: str) -> list[str]:
    """The settings the preview of an analysis takes, as its request model names them."""
    model = PREVIEW_MODELS.get(kind)
    return [f for f in model.model_fields if f not in _NOT_SETTINGS] if model else []

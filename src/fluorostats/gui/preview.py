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
import time
from pathlib import Path
from typing import Any, Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .. import cli_units
from .. import (
    cli_measure,
    cli_objects,
    cli_options,
    depth_batch,
    domains_batch,
    preprocess,
    qc,
    segment,
    report,
    split_refine,
    surface,
    viability_batch,
)
from .. import viability as viab
from ..depth import lambda_reason, parse_window, window_label, window_title
from ..io import value_range
from ..manifest import DEPTH_BOUNDS, depth_reducer_problems, window_problems
from ..report import OBJECT_DIAMETERS
from . import budget
from .catalog import GUI_AUC_WINDOWS, click_bounds, click_defaults
from .preview_read import (  # re-exported: callers import clean and found_per_slice from here
    PreviewOut,
    Reading,
    Region,
    blank_value,
    bounded,
    clean,
    size_limit_of,
    found_per_slice,
    given_path,
    read_stack,
    run_analysis,
    run_on_file,
    z_stack,
)
from .preview_store import (
    THIN_SLICES,
    Memo,
    PreviewStore,
    Result,
)  # re-exported: callers import these from here
from .refusals import RefusalRoute

# a stack the analysis cannot read is said in words under the preview: an answer, never a failed request
router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)


_Q3 = click_defaults("quant3d")  # the preview's defaults and bounds are the command's
_Q3B = click_bounds("quant3d")


class Quant3DIn(Reading):
    channel: int | str | None = _Q3["channel"]
    threshold: str = _Q3["threshold"]
    threshold_scale: float = bounded(_Q3["threshold_scale"], _Q3B["threshold_scale"])
    min_size: int = bounded(_Q3["min_size"], _Q3B["min_size"])
    sigma: float = bounded(_Q3["sigma"], _Q3B["sigma"])
    bg_radius: int = bounded(_Q3["bg_radius"], _Q3B["bg_radius"])
    opening: str = _Q3["opening"]
    attenuation_correction: Literal["none", *preprocess.ATTENUATION_REFERENCES] = _Q3[  # type: ignore[valid-type]
        "attenuation_correction"
    ]
    local_block_um: float = bounded(_Q3["local_block_um"], _Q3B["local_block_um"])
    noise_guard: bool = _Q3["noise_guard"]
    bg_radius_um: float = bounded(_Q3["bg_radius_um"], _Q3B["bg_radius_um"])
    min_size_um3: float = bounded(_Q3["min_size_um3"], _Q3B["min_size_um3"])
    channel_is_labels: bool = _Q3["channel_is_labels"]
    measure_skeleton: bool = False  # a preview skips the slow skeleton unless asked
    prune: bool = _Q3["prune"]
    min_branch_length: float = bounded(_Q3["min_branch_length"], _Q3B["min_branch_length"])
    downsample_xy: int = bounded(_Q3["downsample_xy"], _Q3B["downsample_xy"])
    region: Region | None = None  # a central region of the stack only (`budget.central_region`)
    count_objects: bool = _Q3["count_objects"]
    split_min_distance_um: float = Field(_Q3["split_min_distance_um"], ge=0)
    split_seeds: Literal[*cli_objects.SPLIT_SEEDS] = _Q3["split_seeds"]  # type: ignore[valid-type]
    seed_sigma_um: float = bounded(_Q3["seed_sigma_um"], _Q3B["seed_sigma_um"])
    seed_h: float = bounded(_Q3["seed_h"], _Q3B["seed_h"])
    split_flood: Literal[*split_refine.FLOODS] = _Q3["split_flood"]  # type: ignore[valid-type]
    extent_local_otsu_um: float = bounded(_Q3["extent_local_otsu_um"], _Q3B["extent_local_otsu_um"])
    split_core_fraction: float = bounded(_Q3["split_core_fraction"], _Q3B["split_core_fraction"])
    object_opening: Literal[*split_refine.OBJECT_OPENINGS] = _Q3["object_opening"]  # type: ignore[valid-type]
    z_trim: float = bounded(_Q3["z_trim"], _Q3B["z_trim"])
    exclude_border_objects: bool = _Q3["exclude_border_objects"]
    tile_grid: str = _Q3["tile_grid"]
    tile_reducer: Literal["mean", "median"] = _Q3["tile_reducer"]
    densities: bool = _Q3["densities"]


def _seeds(body: Quant3DIn | Quant2DIn) -> str:
    """The run's `objects.watershed_split` seeds for the preview's settings."""
    return cli_objects.seeds_spec(body.split_seeds, body.seed_sigma_um, body.seed_h)


def _refine(body: Quant3DIn | Quant2DIn) -> split_refine.Refine:
    """The run's `split_refine.Refine` for the preview's settings."""
    return cli_objects.refine_of(body.model_dump())


def _counted(
    mask: np.ndarray,
    valid: np.ndarray | None,
    meta: dict,
    body: Quant3DIn | Quant2DIn,
    image: np.ndarray,
    whole: np.ndarray,
    exclude_border: bool = False,
) -> tuple[dict[str, Any], np.ndarray | None]:
    """The object count of the previewed mask (`cli_measure.object_metrics`) cut from
    ``image`` (``whole``: the threshold's mask, which a refined split floods into), as the
    run counts it (a split or a refinement counts objects too), and the objects counted,
    which the viewer shows; ({}, None) when it is not asked for. The per-object list
    (objects.csv) is the run's alone."""
    split = cli_objects.splits(body.split_min_distance_um, body.split_seeds)
    if not (body.count_objects or split or _refine(body).active or exclude_border):
        return {}, None
    size_um = getattr(body, "min_size_um3", 0.0) or getattr(body, "min_size_um2", 0.0)
    found = cli_measure.object_labels(
        mask,
        meta,
        body.split_min_distance_um,
        cli_units.min_size_voxels(body.min_size, size_um, meta["voxel_size_um"]),
        exclude_border,
        seeds=_seeds(body),
        image=image,
        refine=_refine(body),
        threshold_mask=whole,
    )
    counted = cli_measure.object_metrics(mask, meta, *found, valid)
    counted.pop(OBJECT_DIAMETERS)
    return counted, found[0]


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
    coded: list[dict[str, Any]] = []
    f = body.downsample_xy
    data, region, origin = _region(st.data, body.region, f)
    data, meta = cli_measure.pooled_volume(data, st.meta, f)
    metrics, vol, mask, valid, whole = run_analysis(
        cli_measure.measure_loaded_volume,
        data,
        meta,
        ch_override=body.channel,
        no_skeleton=not body.measure_skeleton,
        prune=body.prune,
        min_branch_length=body.min_branch_length,
        tile_grid=run_analysis(cli_options.parse_tile_grid, body.tile_grid),
        tile_reducer=body.tile_reducer,
        densities=body.densities,
        split_um=cli_units.um_split_settings(
            body.split_min_distance_um, _seeds(body), _refine(body)
        ),
        sigma=body.sigma,
        bg_radius=body.bg_radius,
        threshold=body.threshold,
        threshold_scale=body.threshold_scale,
        min_size=body.min_size,
        opening=body.opening,
        attenuation_correction=body.attenuation_correction,
        local_block_um=body.local_block_um,
        noise_guard=body.noise_guard,
        bg_radius_um=body.bg_radius_um,
        min_size_um3=body.min_size_um3,
        channel_is_labels=body.channel_is_labels,
        notes=notes,
        again=st,
        coded=coded,
    )
    counted, labels = run_analysis(
        _counted, mask, valid, meta, body, vol, whole, body.exclude_border_objects
    )
    metrics = {**metrics, **counted}
    vs = tuple(float(v) for v in meta["voxel_size_um"])
    grid = None if region is None else _grid(st.data, f)
    calibrated = not report.missing_axes(meta.get("voxel_size_source", ""))
    result = Result(
        mask, (vs[0], vs[1], vs[2]), f, origin, grid, objects=labels, calibrated=calibrated
    )
    key = request.app.state.previews.put(result)
    return PreviewOut(
        id=key,
        seconds=time.perf_counter() - t0,
        scale=f,
        shape=result.shape,
        summary=clean(metrics),
        warnings=notes,
        size_limit=size_limit_of(coded),
        per_slice=found_per_slice(mask),
        region=region,
        objects=None if labels is None else int(labels.max(initial=0)),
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
    local_block_um: float = bounded(_Q2["local_block_um"], _Q2B["local_block_um"])
    noise_guard: bool = _Q2["noise_guard"]
    bg_radius_um: float = bounded(_Q2["bg_radius_um"], _Q2B["bg_radius_um"])
    min_size_um2: float = bounded(_Q2["min_size_um2"], _Q2B["min_size_um2"])
    opening: Literal["disk", "none"] = _Q2["opening"]
    channel_is_labels: bool = _Q2["channel_is_labels"]
    auto_crop: bool = _Q2["auto_crop"]
    count_objects: bool = _Q2["count_objects"]
    split_min_distance_um: float = bounded(
        _Q2["split_min_distance_um"], _Q2B["split_min_distance_um"]
    )
    split_seeds: Literal[*cli_objects.SPLIT_SEEDS] = _Q2["split_seeds"]  # type: ignore[valid-type]
    seed_sigma_um: float = bounded(_Q2["seed_sigma_um"], _Q2B["seed_sigma_um"])
    seed_h: float = bounded(_Q2["seed_h"], _Q2B["seed_h"])
    split_flood: Literal[*split_refine.FLOODS] = _Q2["split_flood"]  # type: ignore[valid-type]
    extent_local_otsu_um: float = bounded(_Q2["extent_local_otsu_um"], _Q2B["extent_local_otsu_um"])
    split_core_fraction: float = bounded(_Q2["split_core_fraction"], _Q2B["split_core_fraction"])
    object_opening: Literal[*split_refine.OBJECT_OPENINGS] = _Q2["object_opening"]  # type: ignore[valid-type]


def _quant2d_mask(
    data: np.ndarray, meta: dict, body: Quant2DIn, seg: dict
) -> tuple[np.ndarray, np.ndarray | None]:
    """The mask quant2d measures, on the full image (the cropped borders empty), for
    the overlay: the same crop, channel rule and segmentation as `measure_image`; and the
    objects it counts there (`_counted`), None when it counts none."""
    arr = data[:, 0]
    y0, y1, x0, x1 = 0, arr.shape[1], 0, arr.shape[2]
    if body.auto_crop:
        arr, (y0, y1, x0, x1) = preprocess.auto_crop(arr)
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], body.channel)
    full = np.zeros(data.shape[1:], bool)
    vs = meta["voxel_size_um"]
    img, mask, whole = cli_measure.segment_whole(arr[ch], voxel_size_um=vs, **seg)
    full[0, y0:y1, x0:x1] = mask
    # counted on the image plane, as `measure_image` counts it: its (y, x) pixel size only
    plane = {**meta, "voxel_size_um": tuple(vs)[-2:]}
    labels = _counted(mask, None, plane, body, img, whole)[1]
    if labels is None:
        return full, None
    objects = np.zeros(full.shape, labels.dtype)
    objects[0, y0:y1, x0:x1] = labels
    return full, objects


@router.post("/quant2d", response_model=PreviewOut)
def preview_quant2d(request: Request, body: Quant2DIn) -> PreviewOut:
    st = read_stack(request, body)
    if st.data.shape[1] != 1:
        n = st.data.shape[1]
        raise HTTPException(422, f"{st.path.name} has {n} slices; 2D coverage measures 2D images")
    t0 = time.perf_counter()
    notes = list(st.warnings)
    coded: list[dict[str, Any]] = []
    seg = body.model_dump(include={*cli_options.SEGMENTATION_KEYWORDS, "min_size_um2"})
    metrics = run_on_file(
        request,
        st,
        cli_measure.measure_image,
        st.path,
        ch_override=body.channel,
        auto_crop=body.auto_crop,
        overlay_dir=None,
        input_root=None,
        # as `cli.quant2d`: a split counts objects
        count_objects=body.count_objects
        or cli_objects.splits(body.split_min_distance_um, body.split_seeds)
        or _refine(body).active,
        split_min_distance_um=body.split_min_distance_um,
        split_seeds=_seeds(body),
        refine=_refine(body),
        notes=notes,
        coded=coded,
        **seg,
    )
    mask, labels = run_analysis(_quant2d_mask, st.data, st.meta, body, seg)
    vs = tuple(float(v) for v in st.meta["voxel_size_um"])
    # an image has no z-step to give: calibrated when its pixel size is known, as the command saves it
    calibrated = not (report.missing_axes(st.meta.get("voxel_size_source", "")) - {"z"})
    result = Result(mask, (vs[0], vs[1], vs[2]), 1, objects=labels, calibrated=calibrated)
    key = request.app.state.previews.put(result)
    return PreviewOut(
        id=key,
        seconds=time.perf_counter() - t0,
        scale=1,
        shape=result.shape,
        summary=clean(metrics),
        warnings=notes,
        size_limit=size_limit_of(coded),
        objects=None if labels is None else int(labels.max(initial=0)),
    )


_DOM = domains_batch.DEFAULTS
_DOM_BOUNDS = domains_batch.BOUNDS


class DomainsIn(Reading):
    blank: str | None = None
    channel: int | None = bounded(_DOM["channel"], _DOM_BOUNDS["channel"])
    surface: Literal["detect", "first_slice"] = _DOM["surface"]
    downsample_xy: int = bounded(_DOM["downsample_xy"], _DOM_BOUNDS["downsample_xy"])
    large_diameter_um: float = bounded(_DOM["large_diameter_um"], _DOM_BOUNDS["large_diameter_um"])
    channel_is_labels: bool = _DOM["channel_is_labels"]
    params: dict[str, Any] = {}
    region: Region | None = None  # a central region of the stack only (`budget.central_region`)


@router.post("/domains", response_model=PreviewOut)
def preview_domains(request: Request, body: DomainsIn) -> PreviewOut:
    problems = domains_batch.param_problems(body.params)
    if problems:
        raise HTTPException(422, "; ".join(problems))
    st = z_stack(read_stack(request, body), "bright regions in 3D")
    notes = list(st.warnings)
    blank_path = given_path(request, body.blank)
    blank = 0.0
    if blank_path is not None:
        blank, blank_notes = blank_value(
            request,
            blank_path,
            ("domains", body.channel),
            lambda n: run_analysis(
                domains_batch.blank_level, str(blank_path), body.channel, notes=n
            ),
        )
        notes += blank_notes
    cfg = body.model_dump(
        include={
            "channel",
            "surface",
            "downsample_xy",
            "params",
            "large_diameter_um",
            "channel_is_labels",
        }
    )
    t0 = time.perf_counter()
    f = body.downsample_xy
    data, region, origin = _region(st.data, body.region, f)
    res = run_analysis(
        domains_batch.analyse_volume,
        data,
        st.meta,
        blank,
        cfg,
        st.path.name,
        notes=notes,
        again=st,
    )
    seg = res["seg"]
    grid = None if region is None else _grid(st.data, f)
    result = Result(seg.labels, seg.voxel_size_um, f, origin, grid)
    key = request.app.state.previews.put(result)
    table = res["table"]
    rows = [{k: v[i] for k, v in table.items()} for i in range(len(table["label"]))]
    return PreviewOut(
        id=key,
        seconds=time.perf_counter() - t0,
        scale=body.downsample_xy,
        shape=result.shape,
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
    channel: int | None = bounded(_DEPTH["channel"], DEPTH_BOUNDS["channel"])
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
    # the channel it measured, as a run records it (``channel_used``), for Methods to name
    channel_used: str


@router.post("/depth", response_model=DepthOut)
def preview_depth(request: Request, body: DepthIn) -> DepthOut:
    problems = depth_reducer_problems(body.surface, body.reducer) + window_problems(body.windows)
    if problems:
        raise HTTPException(422, "; ".join(problems))
    st = z_stack(read_stack(request, body), "dye penetration with depth")
    windows = [parse_window(w) for w in body.windows]
    cfg = {
        **body.model_dump(
            include={"channel", "surface", "n_surface", "reducer", "fit_offset", "fit_r2_threshold"}
        ),
        "windows": windows,
    }
    given: list[str | None] = [*body.blanks] or [body.blank]
    paths = [p for p in (given_path(request, b) for b in given) if p is not None]
    t0 = time.perf_counter()
    notes = list(st.warnings)
    blank = None
    if paths:
        bg: str | list[str] = [str(p) for p in paths] if len(paths) > 1 else str(paths[0])
        # the replicates after the first, with their times, keep one mean apart from another
        others = tuple((str(p), p.stat().st_mtime_ns) for p in paths[1:])
        blank, blank_notes = blank_value(
            request,
            paths[0],
            ("depth", body.channel, body.reducer, *others),
            lambda n: run_analysis(depth_batch.load_blank, bg, cfg, notes=n),
        )
        notes += blank_notes
    r = run_analysis(
        depth_batch.analyse_volume,
        st.data,
        st.meta,
        blank,
        cfg,
        st.path.name,
        notes=notes,
        again=st,
    )
    if tilted := surface.tilt_note(st.data[r["channel"]], st.meta):  # r15 walk-6 L3
        notes.append(tilted)
    fit = r["fit"]
    lo, hi = value_range(st.data[r["channel"]])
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
        # starts_above_surface: measured from the first slice, whether it seems to start above
        # the sample (`depth.starts_above_surface`); None for a detected surface
        surface=clean(
            {
                k: r.get(k)
                for k in (
                    "surface_mode",
                    "surface_offset_um",
                    "surface_censored_fraction",
                    "starts_above_surface",
                )
            }
        ),
        r2_threshold=cfg["fit_r2_threshold"],
        windows=[Window(label=window_label(w), title=window_title(w)) for w in windows],
        warnings=notes,
        constant=lo if lo == hi else None,
        channel_used=r["channel_used"],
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
    min_diameter_um: float = bounded(viab.AREA_MIN_DIAMETER_UM, _VIAB_BOUNDS["min_diameter_um"])
    threshold_scale: float = bounded(
        _BIN["threshold_scale"].default, _VIAB_BOUNDS["threshold_scale"]
    )
    opening: str = _BIN["opening"].default
    local_block_um: float = bounded(0.0, _VIAB_BOUNDS["local_block_um"])
    bg_radius_um: float = bounded(0.0, _VIAB_BOUNDS["bg_radius_um"])
    live_is_labels: bool = False
    dead_is_labels: bool = False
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

    seg = {
        k: v
        for k, v in viability_batch.resolved_seg(cfg["seg"], meta).items()
        if k not in viab.LABEL_SWITCHES.values()
    }

    def found(
        c: int, side: str
    ) -> np.ndarray:  # a channel that is a mask already is read as the run reads it
        p = projected(c)
        labels = cfg["seg"].get(viab.LABEL_SWITCHES[side], False)
        mask = qc.read_as_mask(
            p, channel_is_labels=labels, switch=f"seg.{viab.LABEL_SWITCHES[side]}"
        )
        return segment.binarize(p, **seg) if mask is None else mask

    live, dead = found(li, "live"), found(di, "dead")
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
    seg = body.model_dump(
        include={
            "method",
            "min_diameter_um",
            "threshold_scale",
            "opening",
            "local_block_um",
            "bg_radius_um",
            *viab.LABEL_SWITCHES.values(),
        }
    )
    top = {"live_channel", "dead_channel", "count_method", "attenuation_correction"}
    cfg = {**body.model_dump(include=top), "seg": seg}
    t0 = time.perf_counter()
    notes = list(st.warnings)
    row = run_on_file(request, st, viability_batch.analyse_stack, st.path, cfg, notes=notes)
    if st.data.shape[1] == 1:  # one plane: 3D, projected and per-slice readouts repeat the 2D ones
        row = {k: v for k, v in row.items() if k not in VIABILITY_3D}
    projected, li, di = run_analysis(_viability_found, st.data, st.meta, cfg)
    vs = tuple(float(v) for v in st.meta["voxel_size_um"])
    found = np.broadcast_to(projected, st.data.shape[1:])  # the counts' projection, every slice
    depths = _viability_depths(st.data, projected, li, di)
    result = Result(found, (vs[0], vs[1], vs[2]), 1, live_dead=True, volume=depths)
    key = request.app.state.previews.put(result)
    return PreviewOut(
        id=key,
        seconds=time.perf_counter() - t0,
        scale=1,
        shape=result.shape,
        summary=clean(row),
        warnings=notes,
    )


__all__ = [
    "THIN_SLICES",
    "Memo",
    "PreviewStore",
    "Result",
    "clean",
    "found_per_slice",
    "router",
]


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

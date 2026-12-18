"""The depth preview: one stack's signal against depth, its windows' AUC and λ, as a depth
run measures them (`depth_batch`), and the check of a run's depth windows before it starts."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import depth_batch, surface
from ..depth import lambda_reason, parse_window, window_label, window_title
from ..io import value_range
from ..manifest import DEPTH_BOUNDS, depth_reducer_problems, window_problems
from .catalog import GUI_AUC_WINDOWS
from .preview_read import (
    Reading,
    blank_value,
    bounded,
    clean,
    given_path,
    read_stack,
    run_analysis,
    z_stack,
)
from .refusals import RefusalRoute

router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)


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


__all__ = ["DepthIn", "router"]

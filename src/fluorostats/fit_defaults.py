"""Defaults fitted to the stacks at hand: one rule for the command line and the interface.

Two defaults suit one scale of stack only. A depth run's AUC windows (``auc_windows_um``)
that end past the shallowest stack become half its depth, its depth and the full profile,
in tidy values, leaving out a window that would end within the slices each profile is
normalised to (it would read the same for every sample). A domains run's structure sizes
that do not fit the stacks' coarsest pixel and narrowest field are scaled by one factor, so
the smallest structure is a few pixels across and well inside the field, and the pooling
is dropped for fields that need every pixel. A value the user set is kept as set.

`fitted` takes the flat settings (the manifest's and the interface's names) and each
stack's layout (`Layout`); the drivers call it for the fields a manifest leaves out
(`depth_batch.run`, `domains_batch.run`) and the interface's server serves it.
"""

from __future__ import annotations

import json
import math
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

from . import io, notes
from .depth import FULL_WINDOW, reference_slices
from .depth_manifest import DEFAULTS as DEPTH_DEFAULTS

# A stack's (C, Z, Y, X) shape and its (z, y, x) voxel size in µm.
Layout = tuple[Sequence[int], Sequence[float]]

WINDOWS = "auc_windows_um"
# The lengths scaled together, in µm (smoothing is three: depth, height, width), and the pooling.
LENGTHS = (
    "min_diameter_um",
    "background_sigma_um",
    "split_min_distance_um",
    "large_diameter_um",
    "smooth_sigma_um",
)
POOL = "downsample_xy"
# A scaled smallest structure is this many pixels across: small enough for small things,
# large enough to be a shape.
SCALED_PX = 8
# The sizes are kept while the smallest structure spans at least this many (pooled) pixels,
# is at most this share of the field, and the surroundings at most this share.
FEWEST_PX = 3
STRUCTURE_SHARE = 1 / 8
SURROUNDINGS_SHARE = 1 / 4
# Pooling is kept only on fields at least this many pixels across; a smaller one needs every pixel.
POOL_FROM_PX = 1024


def n_surface(values: dict) -> int:
    """The slices a depth profile is normalised to in ``values``: the default unless a
    whole number of at least one (a value still being typed)."""
    n = values.get("n_surface")
    if isinstance(n, int) and not isinstance(n, bool) and n >= 1:
        return n
    return DEPTH_DEFAULTS["n_surface"]


def stack_depth_um(layout: Layout) -> float:
    """How deep a stack's profile reaches below its first slice: (slices − 1) × z-step."""
    shape, voxel = layout
    return max(0, int(shape[1]) - 1) * float(voxel[0])


def reference_depth_um(layout: Layout, n_surface: int) -> float:
    """How deep a stack's last reference slice lies (`depth.reference_slices` of
    ``n_surface``): a window ending there or above reads the reference itself. 0 for one slice."""
    shape, voxel = layout
    n = int(shape[1])
    return (reference_slices(n, n_surface) - 1) * float(voxel[0]) if n > 1 else 0.0


def _tidy_step(um: float) -> int:
    return 100 if um >= 1000 else 10 if um >= 20 else 5 if um >= 5 else 1


def _tidy(um: float) -> int:
    """A depth rounded down to a tidy value (never below the step): it stays within the stack."""
    step = _tidy_step(um)
    return max(step, math.floor(um / step) * step)


def _tidy_nearest(um: float) -> int:
    """A depth rounded half up to a tidy value (never below the step): half of 139.2 is 70."""
    step = _tidy_step(um)
    return max(step, math.floor(um / step + 0.5) * step)


def _fits(w: Any, depth_um: float) -> bool:
    return not isinstance(w, list | tuple) or (_number(w[1]) is not None and w[1] <= depth_um)


def fit_windows(windows: Any, depth_um: float | None, reference_um: float = 0.0) -> Any:
    """``windows`` when each lies within ``depth_um`` (or it is unknown); else half the
    depth, the depth and the full profile in tidy values ([0, 70], [0, 140], "full" for
    144 µm), less a window ending at or above ``reference_um``."""
    if depth_um is None or not depth_um > 0 or not isinstance(windows, list):
        return windows
    if all(_fits(w, depth_um) for w in windows):
        return windows
    whole, half = _tidy(depth_um), _tidy_nearest(depth_um / 2)
    ends = [e for e in ([half, whole] if half < whole else [whole]) if e > reference_um]
    return [*([0, e] for e in ends), FULL_WINDOW]


def _number(v: Any) -> float | None:
    ok = isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)
    return float(v) if ok else None


def _two_figures(um: float) -> float:
    """A length to two significant figures (0.16, 4, 30, 400): a value someone would type."""
    return float(f"{um:.2g}")


def _with_surroundings(values: dict, field_um: float) -> dict:
    bg = _number(values.get("background_sigma_um"))
    most = field_um * SURROUNDINGS_SHARE
    return (
        values
        if bg is None or bg <= most
        else {**values, "background_sigma_um": _two_figures(most)}
    )


def fit_sizes(values: dict, field_um: float, field_px: int, pixel_um: float) -> dict:
    """``values`` with the structure sizes fitted to the narrowest field (µm and pixels
    across) and the coarsest pixel: kept when the smallest structure fits (the surroundings
    at most a quarter of the field), else every length scaled so it is `SCALED_PX` pixels
    across (at most an eighth of the field, at least `FEWEST_PX` pixels), with no pooling
    on a field under `POOL_FROM_PX` pixels. As they are without a smallest structure."""
    d = _number(values.get("min_diameter_um"))
    if d is None or d <= 0:
        return values
    pool = _number(values.get(POOL)) or 1.0
    if d / (pixel_um * pool) >= FEWEST_PX and d <= field_um * STRUCTURE_SHARE:
        return _with_surroundings(values, field_um)
    target = max(FEWEST_PX * pixel_um, min(SCALED_PX * pixel_um, field_um * STRUCTURE_SHARE))
    k = _two_figures(target) / d
    out = dict(values)
    for key in LENGTHS:
        v = values.get(key)
        if isinstance(v, list):
            out[key] = [_two_figures(x * k) if _number(x) is not None else x for x in v]
        elif (length := _number(v)) is not None:
            out[key] = _two_figures(length * k)
    if _number(values.get(POOL)) is not None and field_px < POOL_FROM_PX:
        out[POOL] = 1
    return _with_surroundings(out, field_um)


def _geometry(layouts: Sequence[Layout]) -> tuple[float, int, float] | None:
    """The narrowest field (µm, pixels across) and the coarsest pixel of stacks with pixels."""
    fields = [
        (min(s[2] * v[1], s[3] * v[2]), min(s[2], s[3]), max(v[1], v[2]))
        for s, v in layouts
        if s[2] > 0 and s[3] > 0 and v[1] > 0 and v[2] > 0
    ]
    if not fields:
        return None
    return min(f[0] for f in fields), min(f[1] for f in fields), max(f[2] for f in fields)


def fitted(values: dict, layouts: Sequence[Layout], set_keys: Iterable[str] = ()) -> dict:
    """``values`` with the AUC windows fitted to the shallowest stack past every stack's
    reference (when they hold windows the user did not set), and the structure sizes to
    the stacks' field and pixel (when they hold a smallest structure and the user set
    none of the lengths or the pooling). As they are for no stacks."""
    given = set(set_keys)
    out = values
    if WINDOWS in values and WINDOWS not in given and layouts:
        reference = max(reference_depth_um(lay, n_surface(values)) for lay in layouts)
        # a single plane has no depth to fit to: it must not leave the defaults for the others
        depth_um = min((d for d in map(stack_depth_um, layouts) if d > 0), default=None)
        windows = fit_windows(values[WINDOWS], depth_um, reference)
        out = out if windows is values[WINDOWS] else {**out, WINDOWS: windows}
    geometry = _geometry(layouts)
    if geometry is not None and not given & {*LENGTHS, POOL}:
        out = fit_sizes(out, *geometry)
    return out


def given_fields(manifest_path: str | Path) -> set[str]:
    """The settings a manifest file names itself, its ``params`` object's too: a default
    is fitted only where it names none."""
    m = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    params = m.get("params")
    return set(m) | (set(params) if isinstance(params, dict) else set())


def read_stacks(paths: Iterable[str]) -> list[tuple[tuple[int, ...], dict]]:
    """Each readable stack's (C, Z, Y, X) shape and loaded meta, from its header where its
    format allows (else its pixels); a stack that cannot be read is left out (its run reports
    it). Quiet: the run says each stack's notes when it reads it."""
    stacks: list[tuple[tuple[int, ...], dict]] = []
    with notes.quiet():
        for p in paths:
            try:
                try:
                    shape, meta = io.read_volume_layout(p)
                except NotImplementedError:
                    vol, meta = io.load_volume(p)
                    shape = (1,) * (4 - vol.ndim) + vol.shape
            except io.READ_ERRORS:
                continue
            stacks.append((tuple(shape), meta))
    return stacks


def layouts_of(stacks: Iterable[tuple[tuple[int, ...], dict]]) -> list[Layout]:
    """The `Layout` of each of ``stacks`` (`read_stacks`)."""
    return [(shape, tuple(meta["voxel_size_um"])) for shape, meta in stacks]


def read_layouts(paths: Iterable[str]) -> list[Layout]:
    """Each readable stack's `Layout` (`read_stacks`)."""
    return layouts_of(read_stacks(paths))


__all__ = [
    "LENGTHS",
    "POOL",
    "WINDOWS",
    "Layout",
    "fit_sizes",
    "fit_windows",
    "fitted",
    "given_fields",
    "layouts_of",
    "n_surface",
    "read_layouts",
    "read_stacks",
    "reference_depth_um",
    "stack_depth_um",
]

"""How a depth run's blank (no-fluorophore) profile is checked against its stacks.

Only a blank's per-slice level is subtracted, so a blank imaged at another (Y, X)
size than its stack is used as it is, and disclosed: `blank_size` warns and
`size_differs` lists it for the run record. A blank shorter than its stack is held
at its last level past its end (`depth.resample_to_depth`), which `blank_reach_um`
announces and `short_blanks` lists. `depth_batch` composes them.
"""

from __future__ import annotations

import warnings

import numpy as np

from . import depth

__all__ = ["blank_reach_um", "blank_size", "short_blanks", "size_differs"]


def blank_size(blank: depth.DepthProfile | None, vol: np.ndarray, name: str) -> list[int] | None:
    """The (Y, X) size of a blank imaged at another size than the stack ``vol``,
    with a warning (its per-slice level is subtracted all the same); None otherwise."""
    if blank is None or blank.shape_yx is None or blank.shape_yx == vol.shape[-2:]:
        return None
    (y, x), (by, bx) = vol.shape[-2:], blank.shape_yx
    warnings.warn(
        f"{name}: is {y} × {x} pixels but its blank is {by} × {bx}; the blank's "
        "per-slice level is subtracted, so its size does not enter the result.",
        RuntimeWarning,
        stacklevel=3,
    )
    return [by, bx]


def blank_reach_um(
    blank: depth.DepthProfile | float | None, raw: depth.DepthProfile, name: str
) -> float | None:
    """The depth (µm) a blank profile reaches, warning when the stack ``raw`` goes
    deeper: past it, the blank's last level is subtracted (`depth.resample_to_depth`);
    None for no blank or a scalar one (``surface: "detect"``)."""
    if not isinstance(blank, depth.DepthProfile):
        return None
    reach, deepest = float(np.max(blank.depth_um)), float(raw.depth_um[-1])
    if reach < deepest:
        warnings.warn(
            f"{name}: its blank covers 0-{reach:g} µm of its {deepest:g} µm; deeper, "
            "the blank's last level is subtracted (held constant).",
            RuntimeWarning,
            stacklevel=3,
        )
    return reach


def short_blanks(rows: list[dict]) -> list[dict]:
    """The stacks deeper than their blank reaches (`blank_reach_um`), for the record."""
    return [
        {
            "group": r["group"],
            "stack": r["stack"],
            "blank_depth_um": r["result"]["blank_depth_um"],
            "stack_depth_um": r["result"]["max_depth_um"],
        }
        for r in rows
        if r["result"]["blank_depth_um"] is not None
        and r["result"]["blank_depth_um"] < r["result"]["max_depth_um"]
    ]


def size_differs(rows: list[dict]) -> list[dict]:
    """The stacks whose blank was imaged at another (Y, X) size (`blank_size`), for the record."""
    return [
        {
            "group": r["group"],
            "stack": r["stack"],
            "stack_yx": r["result"]["shape_yx"],
            "blank_yx": r["result"]["blank_yx"],
        }
        for r in rows
        if r["result"]["blank_yx"] is not None
    ]

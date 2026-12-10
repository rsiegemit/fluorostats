"""How a depth run's blank (no-fluorophore) profile is checked against its stacks.

A blank imaged at another (Y, X) size than its stack is refused
(`check_blank_size`); a blank shorter than its stack is held at its last level
past its end (`depth.resample_to_depth`), which `blank_reach_um` announces and
`short_blanks` lists for the run record. `depth_batch` composes them.
"""

from __future__ import annotations

import warnings

import numpy as np

from . import depth

__all__ = ["blank_reach_um", "check_blank_size", "short_blanks"]


def check_blank_size(blank: depth.DepthProfile | None, vol: np.ndarray, name: str) -> None:
    """Refuse a blank imaged at another (Y, X) size than the stack ``vol``."""
    if blank is None or blank.shape_yx is None or blank.shape_yx == vol.shape[-2:]:
        return
    (y, x), (by, bx) = vol.shape[-2:], blank.shape_yx
    raise ValueError(
        f"{name}: is {y} × {x} pixels but its blank is {by} × {bx}; image the blank at "
        "its samples' size (the same field of view), or remove it"
    )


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

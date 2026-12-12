"""How a depth run's blank (no-fluorophore) profile is checked against its stacks.

Only a blank's per-slice level is subtracted, so a blank imaged at another (Y, X)
size than its stack is used as it is, and disclosed: `blank_size` records it,
`warn_sizes` warns naming its condition, stack and blank, and `size_differs` lists
it for the run record. A blank shorter than its stack is held
at its last level past its end (`depth.resample_to_depth`), which `blank_reach_um`
announces and `short_blanks` lists. `depth_batch` composes them.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

from . import notes
from . import depth
from .depth_contrasts import same_depth

__all__ = ["blank_reach_um", "blank_size", "short_blanks", "size_differs", "warn_sizes"]


def blank_size(blank: depth.DepthProfile | None, vol: np.ndarray) -> list[int] | None:
    """The (Y, X) size of a blank imaged at another size than the stack ``vol``
    (its per-slice level is subtracted all the same); None otherwise."""
    if blank is None or blank.shape_yx is None or blank.shape_yx == vol.shape[-2:]:
        return None
    return [int(n) for n in blank.shape_yx]


def warn_sizes(rows: list[dict], groups: list[dict]) -> None:
    """A warning per stack whose blank was imaged at another (Y, X) size, naming its
    condition, the stack (label and file) and the blank's file(s)."""
    paths = {g["name"]: dict((st["label"], st["path"]) for st in g["stacks"]) for g in groups}
    blanks = {g["name"]: g["background"] for g in groups if g.get("background")}
    for s in size_differs(rows):
        bg = blanks[s["group"]]
        blank = ", ".join(Path(p).name for p in ([bg] if isinstance(bg, str) else bg))
        (y, x), (by, bx) = s["stack_yx"], s["blank_yx"]
        stack = Path(paths[s["group"]][s["stack"]]).name
        notes.warn(
            f"condition '{s['group']}': stack '{s['stack']}' ({stack}) is {y} × {x} pixels "
            f"but its blank {blank} is {by} × {bx}; the blank's per-slice level is "
            "subtracted, so its size does not enter the result.",
            RuntimeWarning,
            stacklevel=3,
        )


def blank_reach_um(
    blank: depth.DepthProfile | float | None, raw: depth.DepthProfile, name: str
) -> float | None:
    """The depth (µm) a blank profile reaches, warning when the stack ``raw`` goes
    deeper than one depth with it (`shorter`): past it, the blank's last level is
    subtracted (`depth.resample_to_depth`); None for no blank or a scalar one
    (``surface: "detect"``)."""
    if not isinstance(blank, depth.DepthProfile):
        return None
    reach, deepest = float(np.max(blank.depth_um)), float(raw.depth_um[-1])
    step = float(raw.depth_um[1] - raw.depth_um[0]) if len(raw.depth_um) > 1 else float("nan")
    if shorter(reach, deepest, step):
        notes.warn(
            f"{name}: its blank covers 0–{reach:g} µm of its {deepest:g} µm; deeper, "
            "the blank's last level is subtracted (held constant).",
            RuntimeWarning,
            stacklevel=3,
        )
    return reach


def shorter(blank_um: float, stack_um: float, z_step: float) -> bool:
    """Whether a blank reaching ``blank_um`` falls short of a stack ``stack_um`` deep by more
    than one depth allows (`depth_contrasts.same_depth`: a z-step, or 1 % of the deeper):
    one slice's rounding is the same depth, as the run's comparisons decide it."""
    return blank_um < stack_um and not same_depth((blank_um, z_step), (stack_um, z_step))


def short_blanks(rows: list[dict]) -> list[dict]:
    """The stacks deeper than their blank reaches by more than one depth (`shorter`), for the
    record."""
    return [
        {
            "group": r["group"],
            "stack": r["stack"],
            "blank_depth_um": r["result"]["blank_depth_um"],
            "stack_depth_um": r["result"]["max_depth_um"],
        }
        for r in rows
        if r["result"]["blank_depth_um"] is not None
        and shorter(
            r["result"]["blank_depth_um"],
            r["result"]["max_depth_um"],
            r["result"].get("voxel_z_um", float("nan")),
        )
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

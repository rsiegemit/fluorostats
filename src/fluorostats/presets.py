"""Named sets of settings for one kind of sample, chosen on data and citing it (REU-5).

A preset fills a command's settings; any setting given as well wins (`cli_options.preset_option`,
and the interface's preset menu, which fills its form and leaves every setting editable). A run
records the preset it was given, and its Record and Methods name the preset, its values and
where they were chosen (`Preset.evidence`, and `Preset.derived` for a command whose values were
carried over from another's rather than chosen on its own data).
"""

from __future__ import annotations

import math
from typing import Any, NamedTuple


class Preset(NamedTuple):
    """One preset: its name in words; the settings it gives each command it is for (by
    command, the command's option names and values); the data that chose them (for Methods)
    and that in a few words (for the interface); and, by command, how values that were not
    chosen on that command's own data were derived (said in Methods)."""

    label: str
    settings: dict[str, dict[str, Any]]
    evidence: str
    summary: str
    derived: dict[str, str]


# What no preset is called, for a choice that needs a name (`--preset none`).
NO_PRESET = "none"
# The setting a preset is chosen by (`cli_options.preset_option`, the interface's preset menu).
SETTING = "preset"
# The preset for packed nuclei (`PRESETS`), which the interface suggests (`dense_hint`).
DENSE_NUCLEI = "dense_nuclei"


def section_area_um2(volume_um3: float) -> float:
    """The area of the central cross-section of a sphere of ``volume_um3`` µm³, in µm²
    (``π/4 d²`` with ``d = (6V/π)^(1/3)``), to 0.1 µm²: a 3D size limit carried to 2D images."""
    diameter = (6.0 * volume_um3 / math.pi) ** (1.0 / 3.0)
    return round(math.pi / 4.0 * diameter**2, 1)


# dense_nuclei's segmentation, the same in 3D and 2D but for the size limit and the 3D-only steps.
_DENSE = {
    "threshold": "consensus",
    "threshold_scale": 1.0,
    "sigma": 0.0,
    "bg_radius": 0,
    "bg_radius_um": 8.0,
    "opening": "none",
    "split_min_distance_um": 1.0,
    "split_seeds": "distance",
    "local_block_um": 0.0,
}
_DENSE_MIN_UM3 = 50.0
# Its refinement of the split's objects (`split_refine`), in 3D only: an intensity flood from
# each object's core over the mask grown by a local Otsu threshold, an in-plane opening, a z-trim.
_DENSE_REFINE = {
    "split_flood": "intensity",
    "split_core_fraction": 0.3,
    "extent_local_otsu_um": 3.0,
    "object_opening": "plane",
    "z_trim": 0.2,
}

PRESETS: dict[str, Preset] = {
    DENSE_NUCLEI: Preset(
        label="Dense nuclei (spheroids)",
        settings={
            "quant3d": {
                **_DENSE,
                "min_size_um3": _DENSE_MIN_UM3,
                "attenuation_correction": "none",
                "noise_guard": True,
                **_DENSE_REFINE,
            },
            "quant2d": {**_DENSE, "min_size_um2": section_area_um2(_DENSE_MIN_UM3)},
        },
        # tuning tables, kept out of the evidence that Methods and --help print: b_spheroid_tuning(_features).csv in benchmarks/results
        evidence="chosen on the CellTouch MaCS training and validation volumes (Grexa et al., "
        "Zenodo 24563346): the threshold, background radius, split distance and size limit "
        "as the setting with the highest mean 3D instance F1 at IoU 0.5, then the refinement "
        "of the split's objects (an intensity flood from each object's core over a local-Otsu "
        "extent, an in-plane opening and a z-trim) as the one with the highest mean F1 over "
        "IoU 0.5-0.9 on tiles of the same volumes; the test volumes were not used to choose "
        "either. Its noise guard was added after the preset found thousands of noise specks in "
        "sparse embryo stacks (BlastoSPIM); its limits were checked on the training tiles and on "
        "synthetic sparse and dense fields, and its second branch was set after a first rule "
        "acted on a held-out HT-29 patch and with the BlastoSPIM stacks seen",
        summary="Tuned on CellTouch MaCS spheroids (training and validation volumes).",
        derived={
            "quant2d": f"the 2D size limit is the central cross-section of a sphere of the 3D "
            f"limit's volume ({_DENSE_MIN_UM3:g} µm³ gives {section_area_um2(_DENSE_MIN_UM3):g} "
            "µm²), and the other values are the 3D ones, applied to single planes; on 2D "
            "planes of the same training and validation volumes no 2D value was clearly better "
            "(the best split distance, 0.5 µm, raised the mean F1 by 0.02 and won 14 of 24 planes); "
            "the 3D preset's refinement of the split's objects and its noise guard were not tuned "
            "in 2D and are left off",
        },
    ),
}


def for_command(command: str) -> dict[str, Preset]:
    """The presets of ``command``, by name."""
    return {name: p for name, p in PRESETS.items() if command in p.settings}


def chosen_values(
    values: dict[str, Any],
    to: str,
    filled: dict[str, dict[str, Any]],
    defaults: dict[str, Any],
) -> dict[str, Any]:
    """``values`` (a command's settings) at preset ``to``, as the preset menu sets them: the
    settings the current preset (``values[SETTING]``) filled put back to their ``defaults``,
    then those ``to`` fills (``filled``: each preset's settings, by name), so that a run at
    another preset differs only by what that one fills; `NO_PRESET` fills nothing. The
    interface's menu does the same (tests/preset_values_cases.json)."""
    old, new = filled.get(str(values.get(SETTING)), {}), filled.get(str(to), {})
    reset = {k: defaults[k] for k in old if k in defaults}
    return {**values, **reset, **new, SETTING: to}


__all__ = [
    "DENSE_NUCLEI",
    "NO_PRESET",
    "PRESETS",
    "Preset",
    "SETTING",
    "chosen_values",
    "for_command",
    "section_area_um2",
]

"""Named sets of settings for one kind of sample, chosen on data and citing it (REU-5).

A preset fills a command's settings; any setting given as well wins (`cli_options.preset_option`,
and the interface's preset menu, which fills its form and leaves every setting editable). A run
records the preset it was given, and its Record and Methods name the preset, its values and
where they were chosen (`Preset.evidence`, and `Preset.derived` for a command whose values were
carried over from another's rather than chosen on its own data).

A preset chosen at one nucleus size (`Preset.diameter_um`) can be carried to another
(`scaled`): its lengths in proportion to the nucleus diameter, its areas and volumes as
its square and cube (`Preset.scales`).
"""

from __future__ import annotations

import math
from typing import Any, NamedTuple


class Preset(NamedTuple):
    """One preset: its name in words; the settings it gives each command it is for (by
    command, the command's option names and values); the data that chose them (for Methods)
    and that in a few words (for the interface); by command, how values that were not
    chosen on that command's own data were derived (said in Methods); and, for one chosen
    at a nucleus size, that diameter in µm and the power of it each size-dependent
    setting goes with (1 a length, 2 an area, 3 a volume)."""

    label: str
    settings: dict[str, dict[str, Any]]
    evidence: str
    summary: str
    derived: dict[str, str]
    diameter_um: float | None = None
    scales: dict[str, int] = {}


# What no preset is called, for a choice that needs a name (`--preset none`).
NO_PRESET = "none"


def section_area_um2(volume_um3: float) -> float:
    """The area of the central cross-section of a sphere of ``volume_um3`` µm³, in µm²
    (``π/4 d²`` with ``d = (6V/π)^(1/3)``), to 0.1 µm²: a 3D size limit carried to 2D images."""
    diameter = (6.0 * volume_um3 / math.pi) ** (1.0 / 3.0)
    return round(math.pi / 4.0 * diameter**2, 1)


# The power of the nucleus diameter a setting measured in the sample goes with, by the unit its
# name ends in: a length, an area, a volume.
_UNIT_POWER = {"_um": 1, "_um2": 2, "_um3": 3}


def by_unit(settings: dict[str, Any]) -> dict[str, int]:
    """The `Preset.scales` of ``settings``: each one in µm (µm², µm³) with its unit's power, so
    a setting in the sample added to a preset scales with the nucleus diameter by its unit."""
    return {k: p for k in settings for unit, p in _UNIT_POWER.items() if k.endswith(unit)}


# dense_nuclei's segmentation, the same in 3D and 2D but for the size limit and what 2D lacks.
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
# The median equivalent-sphere diameter (6V/π)^(1/3) of the 4671 annotated nuclei of the
# MaCS training and validation volumes (each nucleus's voxels times the voxel size of
# metadata.csv; 12.34 µm): the nucleus size dense_nuclei's values were chosen at.
DENSE_NUCLEUS_DIAMETER_UM = 12.3

PRESETS: dict[str, Preset] = {
    "dense_nuclei": Preset(
        label="Dense nuclei (spheroids)",
        settings={
            "quant3d": {**_DENSE, "min_size_um3": _DENSE_MIN_UM3, "attenuation_correction": "none"},
            "quant2d": {**_DENSE, "min_size_um2": section_area_um2(_DENSE_MIN_UM3)},
        },
        evidence="chosen on the CellTouch MaCS training and validation volumes (Grexa et al., "
        "Zenodo 24563346) as the setting with the highest mean 3D instance F1 at IoU 0.5 "
        "(benchmarks/results/b_spheroid_tuning.csv and b_spheroid_tuning_features.csv)",
        summary="Tuned on CellTouch MaCS spheroids (training and validation volumes).",
        derived={
            "quant2d": f"the 2D size limit is the central cross-section of a sphere of the 3D "
            f"limit's volume ({_DENSE_MIN_UM3:g} µm³ gives {section_area_um2(_DENSE_MIN_UM3):g} "
            "µm²), and the other values are the 3D ones, applied to single planes; on 2D "
            "planes of the same training and validation volumes no 2D value was clearly better "
            "(the best split distance, 0.5 µm, raised the mean F1 by 0.02 and won 14 of 24 planes)",
        },
        diameter_um=DENSE_NUCLEUS_DIAMETER_UM,
        scales=by_unit({**_DENSE, "min_size_um3": 0, "min_size_um2": 0}),
    ),
}


def scaled(name: str, command: str, diameter_um: float) -> dict[str, Any]:
    """Preset ``name``'s settings of ``command`` carried to nuclei of ``diameter_um`` µm: each
    size-dependent one times ``diameter_um / Preset.diameter_um`` to its power
    (`Preset.scales`), the rest as they are; at the preset's own diameter, its settings
    exactly. ValueError for a preset chosen at no nucleus size, or a diameter that is no
    positive number."""
    preset = PRESETS[name]
    if preset.diameter_um is None:
        raise ValueError(f"the {name} preset was not chosen at a nucleus size")
    if not (math.isfinite(diameter_um) and diameter_um > 0):
        raise ValueError(f"a nucleus diameter is a positive number of µm, not {diameter_um}")
    ratio = diameter_um / preset.diameter_um
    # one factor of the ratio at a time, as the interface multiplies (`presetScaling.ts`),
    # so both come to the same number to the last bit
    return {
        k: v * math.prod([ratio] * preset.scales[k]) if k in preset.scales else v
        for k, v in preset.settings[command].items()
    }


def for_command(command: str) -> dict[str, Preset]:
    """The presets of ``command``, by name."""
    return {name: p for name, p in PRESETS.items() if command in p.settings}


__all__ = [
    "DENSE_NUCLEUS_DIAMETER_UM",
    "NO_PRESET",
    "PRESETS",
    "Preset",
    "by_unit",
    "for_command",
    "scaled",
    "section_area_um2",
]

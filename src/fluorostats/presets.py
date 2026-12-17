"""Named sets of settings for one kind of sample, chosen on data and citing it (REU-5).

A preset fills a command's settings; any setting given as well wins (`cli_options.preset_option`,
and the interface's preset menu, which fills its form and leaves every setting editable). A run
records the preset it was given, and its Record and Methods name the preset, its values and
where they were chosen (`Preset.evidence`).
"""

from __future__ import annotations

from typing import Any, NamedTuple


class Preset(NamedTuple):
    """One preset: its name in words, the commands it is for, the settings it gives (the
    commands' option names and values), the data that chose them (for Methods) and that in
    a few words (for the interface)."""

    label: str
    commands: tuple[str, ...]
    settings: dict[str, Any]
    evidence: str
    summary: str


# What no preset is called, for a choice that needs a name (`--preset none`).
NO_PRESET = "none"

PRESETS: dict[str, Preset] = {
    "dense_nuclei": Preset(
        label="Dense nuclei (spheroids)",
        commands=("quant3d",),
        settings={
            "threshold": "consensus",
            "threshold_scale": 1.0,
            "sigma": 0.0,
            "bg_radius": 0,
            "bg_radius_um": 8.0,
            "opening": "none",
            "min_size_um3": 50.0,
            "split_min_distance_um": 1.0,
            "split_seeds": "distance",
            "attenuation_correction": "none",
            "local_block_um": 0.0,
        },
        evidence="chosen on the CellTouch MaCS training and validation volumes (Grexa et al., "
        "Zenodo 24563346) as the setting with the highest mean 3D instance F1 at IoU 0.5 "
        "(benchmarks/results/b_spheroid_tuning.csv and b_spheroid_tuning_features.csv)",
        summary="Tuned on CellTouch MaCS spheroids (training and validation volumes).",
    ),
}


def for_command(command: str) -> dict[str, Preset]:
    """The presets of ``command``, by name."""
    return {name: p for name, p in PRESETS.items() if command in p.commands}


__all__ = ["NO_PRESET", "PRESETS", "Preset", "for_command"]

"""What an analysis the GUI offers is (`Analysis`), and the settings and labels its entries
share: how a stack is read and what a run writes, in a biologist's words, and a command's
defaults and bounds read from its click options (`click_defaults`, `click_bounds`)."""

from __future__ import annotations

import re
from typing import Any, Literal

import click
from pydantic import BaseModel, model_validator

from .. import presets, stats, stats_omnibus, stats_trend
from ..cli import cli as _cli
from ..manifest import (
    RUN_FIELDS,
    Bound,
)
from .forms import (
    WORKERS_TEXT,
    Param,
    Text,
    click_params,
)


class PresetEntry(BaseModel):
    """One preset as the interface offers it for one analysis: its name in words, the settings
    it fills there, where they were chosen, that in a few words, and how values not chosen on
    that analysis's own data were derived ("" when they were) (`presets.Preset`)."""

    label: str
    settings: dict[str, Any]
    evidence: str
    summary: str
    derived: str = ""
    # the nucleus diameter it was chosen at (µm) and the power of it each size-dependent
    # setting goes with, for the nucleus-diameter field (`presets.scaled`); None: none
    diameter_um: float | None = None
    scales: dict[str, int] = {}


def preset_entries(command: str) -> dict[str, PresetEntry]:
    """``command``'s presets (`presets.for_command`) for its catalog entry."""
    return {
        name: PresetEntry(
            label=p.label,
            settings=p.settings[command],
            evidence=p.evidence,
            summary=p.summary,
            derived=p.derived.get(command, ""),
            diameter_um=p.diameter_um,
            scales={k: n for k, n in p.scales.items() if k in p.settings[command]},
        )
        for name, p in presets.for_command(command).items()
    }


def form_fields(fields: tuple[str, ...]) -> list[str]:
    """A batch manifest's keys the settings form writes: how a run reads its files
    (`manifest.READING_FIELDS`) goes as its job options, which the job's manifest then
    keeps (`jobs.cli_args`), and its device is the interface's Settings choice
    (`device`)."""
    return [f for f in fields if f not in RUN_FIELDS]


class Analysis(BaseModel):
    id: str
    title: str
    summary: str
    input: Literal["folder", "manifest"]
    needs: str
    params: list[Param]
    uses_blank: bool = False  # the run takes a blank (no-dye) stack per condition
    previewable: bool = False  # /api/preview/<id> runs it live on one stack
    tested_metrics: list[str] = []  # the per-stack metrics the run compares between conditions
    manifest_fields: list[str] = []  # the top-level keys its batch manifest accepts
    group_fields: list[str] = []  # the keys each manifest group accepts
    roles: list[str] = []  # the roles a manifest stack may take (`manifest.STACK_ROLES`)
    # the settings its live preview takes (the request model's fields; the API fills them in)
    preview_fields: list[str] = []
    # the tables a run writes, by what each holds ("per_sample", "comparisons", ...)
    outputs: dict[str, str] = {}
    # each of those tables in words, by the same roles (`OUTPUT_LABELS`; filled in)
    output_labels: dict[str, str] = {}
    # the per-stack columns each opt-in setting adds (`report.OPTIONAL_METRICS`), by setting
    optional_metrics: dict[str, list[str]] = {}
    # its named presets (`presets.PRESETS`), by name: label, settings and the data that chose them
    presets: dict[str, PresetEntry] = {}
    # What the interface does for it, by what the analysis does rather than by its id.
    # Its blank is a no-dye stack (a dye's penetration), not a no-signal image:
    blank_is_dye: bool = False
    # a stack opened from a run is previewed against the run's blanks, averaged:
    several_blanks: bool = False
    # it records an experiment's extra fields (role "aux") without measuring them:
    extras_unmeasured: bool = False
    # its run draws per-stack figures as it goes, which a stop keeps:
    stack_figures: bool = False
    # its structure sizes are fitted to the stacks' pixels and field:
    fits_field_scale: bool = False
    # its live and dead channels are checked from the stacks' metadata before a run:
    checks_live_dead: bool = False
    # it integrates and fits each stack's profile over depth windows (AUC windows, the λ fit):
    fits_windows: bool = False
    # where each stack's surface lies is checked before a run (a sample that starts above the gel):
    surface_check: bool = False
    # what it measures: single 2D images ("2d"), z-stacks ("3d"), or either (None):
    planes: Literal["2d", "3d"] | None = "3d"
    # its stacks are checked against their condition's blanks before a run:
    blank_check: bool = False
    # the classes its preview outlines, in the overlay's order:
    found_classes: list[Literal["found", "live", "dead"]] = ["found"]
    # its run can save each stack's objects as label images (which a segmentation is scored from):
    saves_labels: bool = False
    # the fewest ordered conditions a trend over its results is tested across (`stats_trend.MIN_GROUPS`):
    trend_min_groups: int = stats_trend.MIN_GROUPS
    # the engine's rank-test limits: the fewest groups a test across all of them (Kruskal–Wallis) is
    # run on, the most values a rank test's p is exact for, and the fewest values in every group
    # Kruskal–Wallis's χ² approximation takes beyond that; and below how many values in every
    # condition a condition mean is drawn ± SD rather than ± SEM (`stats.spread_is_sd`):
    test_limits: dict[str, int] = {
        "omnibus_min_groups": stats_omnibus.MIN_GROUPS,
        "exact_max_n": stats.EXACT_MAX_N,
        "chi2_min_size": stats_omnibus.MIN_CHI2_SIZE,
        "sd_below_n": stats.SD_BELOW_N,
    }
    # the measures its run tests in a family of their own, apart from the main ones:
    secondary_metrics: list[str] = []
    # those are the analysis's own secondary measures, tested in every run (not switched on for one):
    secondary_built_in: bool = False
    # the most general analysis for its planes, opened when the data suits no other:
    general: bool = False

    @model_validator(mode="after")
    def _name_outputs(self) -> Analysis:
        """Name every table in words: a role with no words fails here, at import. An
        analysis of single 2D images calls its samples images, never stacks (`in_images`):
        its tables and its "at once" setting."""
        words = in_images if self.planes == "2d" else str
        self.output_labels = {role: words(OUTPUT_LABELS[role]) for role in self.outputs}
        self.params = [
            p.model_copy(update={"label": words(p.label), "help": words(p.help)})
            if p.name == "workers"
            else p
            for p in self.params
        ]
        return self


def in_images(text: str) -> str:
    """Words about stacks said of single 2D images: "Per stack" → "Per image"."""
    return re.sub(r"\b([Ss])tack(s?)\b", lambda m: f"{'I' if m[1] == 'S' else 'i'}mage{m[2]}", text)


# What each kind of table a run writes holds, in words (`Analysis.outputs` roles): the
# interface names a run's tables by these, never by their file names.
OUTPUT_LABELS = {
    "per_sample": "Per stack",
    "group_summary": "Per condition",
    "comparisons": "Comparisons",
    "omnibus": "Across all conditions",
    "failures": "Stacks not measured",
    "objects": "Per object",
    "per_object": "Per structure",
    "partition": "Depth profile",
    "stack_profiles": "Depth profile per stack",
    "profiles": "Depth profile per condition",
    "stack_depth_profiles": "Depth profile per stack",
    "depth_profiles": "Depth profile per condition",
}


CONDITION_LABELS = {
    "parent": "Folder the file is in",
    "grandparent": "Folder above that",
    "filename": "File name",
}


# How an analysis reads its files (`cli_measure.reading_options`): job options of every
# analysis, never manifest keys.
READING_TEXT: dict[str, Text] = {
    "time_points": Text(
        "Time-lapse files",
        "Which time of a time-lapse is measured: its first time point, the brightest value "
        "over time at every voxel, or each time point as a sample of its own (a folder "
        "analysis; an experiment asks before its run). Other files are not affected.",
        True,
        labels={
            "first": "First time point",
            "max": "Maximum over time",
            "each": "Each time point, as a sample",
        },
    ),
    "pixel_size_um": Text(
        "Pixel size, for files without one",
        "Used only for files that record no pixel size; files that record one keep it. "
        "Empty: such files are measured in pixels.",
        True,
        unit="µm",
        kind="text",
    ),
    "z_step_um": Text(
        "Z-step, for stacks without one",
        "Used only for stacks that record no z-step; stacks that record one keep it. "
        "Empty: such stacks are measured in slices.",
        True,
        unit="µm",
        kind="text",
    ),
}


def workers_param(command: str) -> list[Param]:
    """A manifest analysis's ``--workers`` and reading settings (`READING_TEXT`): job
    options, not manifest keys."""
    return click_params(_cli.commands[command], {"workers": WORKERS_TEXT, **READING_TEXT})


def click_defaults(command: str) -> dict[str, Any]:
    """The default of every option of a CLI command, by parameter name, as click
    resolves it (a flag given no default reads as an unset marker in newer click)."""
    cmd = _cli.commands[command]
    ctx = click.Context(cmd)
    return {p.name: p.get_default(ctx, call=False) for p in cmd.params if p.name}


def click_bounds(command: str) -> dict[str, Bound]:
    """The values every numeric option of a CLI command accepts, by parameter name, as
    its click range type states them (no bound for an unranged option)."""
    return {
        p.name: Bound(
            getattr(p.type, "min", None),
            getattr(p.type, "max", None),
            getattr(p.type, "min_open", False),
            getattr(p.type, "max_open", False),
        )
        for p in _cli.commands[command].params
        if p.name
    }

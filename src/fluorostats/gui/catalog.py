"""The analyses the GUI offers and their settings, in a biologist's words.

Defaults, ranges and choices are read from their source of truth at import time
(the CLI's click options for quant3d / quant2d, the batch drivers' defaults and
`domains.segment_domains`'s signature), so the GUI cannot drift from what the
command line runs. Only the labels and explanations are authored here.
"""

from __future__ import annotations

import re

import click

import inspect
from typing import Any, Literal

from pydantic import BaseModel, model_validator

from .. import depth, depth_batch, depth_contrasts, domains, domains_batch, segment, stats_trend
from .. import viability as viab
from .. import viability_batch
from ..cli import QUANT3D_TESTED
from ..cli_quant import QUANT_OUTPUTS
from ..cli import cli as _cli
from ..point_patterns import MIN_POINTS
from ..manifest import (
    CHANNEL_BOUND,
    DEPTH_BOUNDS,
    DEPTH_FIELDS,
    DEPTH_GROUP_FIELDS,
    READING_FIELDS,
    STACK_ROLES,
    SURFACE_MODES,
    Bound,
)
from ..report import METRICS_2D, OBJECT_METRICS, OPTIONAL_METRICS, SWITCHED_ON_TESTED
from .budget import MAX_DOWNSAMPLE
from .forms import (
    MANN_WHITNEY,
    OPENING_LABELS,
    SEGMENTATION_TEXT,
    THRESHOLD_LABELS,
    WORKERS_TEXT,
    Param,
    Text,
    click_params,
)


def _form_fields(fields: tuple[str, ...]) -> list[str]:
    """A batch manifest's keys the settings form writes: how a run reads its files
    (`manifest.READING_FIELDS`) goes as its job options, which the job's manifest then
    keeps (`jobs.cli_args`)."""
    return [f for f in fields if f not in READING_FIELDS]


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

# The words of every quant command option the GUI shows (`forms.click_params`).
QUANT_TEXT: dict[str, Text] = {
    "condition_from": Text(
        "Condition comes from", "How samples are grouped into conditions.", labels=CONDITION_LABELS
    ),
    **SEGMENTATION_TEXT,
    "auto_crop": Text(
        "Crop microscope borders",
        "Removes constant padding the microscope software added at an image's edges; "
        "empty sample between objects is not cropped. A uniform dark margin beside dense "
        "sample cannot be told from padding: the crop is reported.",
        True,
    ),
    "no_overlays": Text(
        "Save overlay images", "Writes a QC image of each segmentation.", True, invert=True
    ),
    "no_plots": Text(
        "Save comparison plots", "Writes condition comparison figures.", True, invert=True
    ),
    "no_skeleton": Text(
        "Measure network branches",
        "Skeleton analysis of the segmented network (slower).",
        invert=True,
    ),
    "prune": Text(
        "Prune short spurs", "Field-standard branch counts, as Fiji AnalyzeSkeleton.", True
    ),
    "min_branch_length": Text(
        "Shortest branch kept", "Spurs shorter than this are pruned.", True, unit="µm"
    ),
    "count_objects": Text(
        "Count objects (for example nuclei)",
        "Adds the number of objects, their density and typical diameter, and a table of "
        "every object.",
    ),
    "split_min_distance_um": Text(
        "Split touching objects",
        "About the smallest object radius; 0 keeps touching objects together. Changes the "
        "counts, and counts objects even when that is off.",
        True,
        unit="µm",
        range=(0.0, 30.0, 0.5),
    ),
    "save_labels": Text(
        "Save the objects as label images",
        "Writes each stack's objects as a label image, to score them against a ground "
        "truth afterwards. Results do not change.",
        True,
    ),
    "object_shape": Text(
        "Measure object shape",
        "How elongated, how smooth-edged and which way each object points, and whether "
        "the objects line up. Counts objects.",
    ),
    "object_spacing": Text(
        "Measure object spacing",
        "Distance from each object to its nearest neighbour, and whether objects are "
        "clustered, random or evenly spread. Counts objects.",
    ),
    "object_homogeneity": Text(
        "Measure object spread",
        "How evenly the objects' centres spread over the field, as the Gini and CV of "
        "their counts in a grid of tiles. Counts objects.",
    ),
    "point_pattern": Text(
        "Measure clustering of objects",
        "The classical statistics of how the objects' centres lie, clustered, random or "
        "regular: Morisita's index, quadrat variance, lacunarity, Ripley's L and "
        f"Clark–Evans; none for a field of fewer than {MIN_POINTS} objects, too few for a "
        "pattern. Counts objects.",
    ),
    "radial_centre": Text(
        "Position around a centre",
        "Whether objects sit near the middle or the edge, and evenly all around. Counts objects.",
        True,
        labels={"off": "Off", "image": "Field centre", "objects": "Objects' own centre"},
    ),
    "exclude_border_objects": Text(
        "Leave out objects cut by the edge",
        "Objects touching the image edge are not counted or measured. Changes the counts.",
        True,
    ),
    "associate_channel": Text(
        "Distance to a second channel",
        "A second structure, such as vessels: how far each object sits from it. Counts objects.",
        True,
        kind="channel",
    ),
    "texture": Text(
        "Measure network texture",
        "Whether the signal is aligned in one direction, and the typical gap between strands.",
    ),
    "intensity_morphometry": Text(
        "Signal spread without a threshold",
        "How evenly the signal covers the field, and how deep into the stack it reaches.",
    ),
    "ring": Text(
        "Tube cross-sections",
        "Each image is one tube cut across: lumen and wall size, wall thickness and how "
        "round and centred the lumen is.",
        True,
    ),
    "tile_grid": Text(
        "Tiles for coverage uniformity",
        "Rows and columns the field is cut into to judge how evenly it is covered, e.g. 5,5. "
        "Changes the uniformity measures.",
        True,
    ),
    "tile_reducer": Text(
        "Coverage per tile",
        "How each tile's coverage is summarised. Changes the uniformity measures.",
        True,
        labels={"mean": "Mean", "median": "Median"},
    ),
    "densities": Text(
        "Densities per mm³",
        "Network length, junctions and branches per cubic millimetre, comparable across "
        "zoom levels.",
    ),
    "downsample_xy": Text(
        "Pool pixels across",
        "Averages this many pixels across before measuring: far less memory and time for "
        "very large stacks. 1 keeps every pixel. Changes the results.",
        True,
        range=(1.0, float(MAX_DOWNSAMPLE), 1.0),
    ),
    "workers": WORKERS_TEXT,
    **READING_TEXT,
}

# 2D coverage reads single-slice images: its specks and signal are pixels, not voxels.
QUANT2D_TEXT: dict[str, Text] = {
    **{k: t for k, t in QUANT_TEXT.items() if k != "z_step_um"},  # a 2D image has no z
    # which threshold suits what, said where it is chosen; the default itself is the CLI's
    "threshold": QUANT_TEXT["threshold"]._replace(
        help="How bright counts as signal. Li, the default, keeps faint, spread signal such "
        "as a network; Otsu suits bright, separate objects such as nuclei."
    ),
    "threshold_scale": QUANT_TEXT["threshold_scale"]._replace(
        help="Multiplies the automatic threshold: below 1 counts fainter pixels as signal."
    ),
    "min_size": QUANT_TEXT["min_size"]._replace(
        help="Objects with fewer pixels are removed as noise.", unit="px"
    ),
}


def _workers(command: str) -> list[Param]:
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


# The domains settings the GUI shows: label, help, advanced, unit, min, max, step.
# Defaults come from `domains.segment_domains` itself.
DOMAIN_SETTINGS = {
    "enrich": (
        "Brighter than surroundings by",
        "How much brighter than the material around it a region must be.",
        False,
        "×",
        1.1,
        4.0,
        0.05,
    ),
    "min_diameter_um": (
        "Smallest structure",
        "Structures smaller than this are ignored.",
        False,
        "µm",
        5.0,
        200.0,
        1.0,
    ),
    "min_signal_fraction": (
        "Minimum signal fraction",
        "Only depths where the signal is at least this fraction of its peak.",
        True,
        None,
        0.05,
        0.9,
        0.05,
    ),
    "n_sigma": (
        "Noise margin",
        "How many noise levels above the material around it a region must also be.",
        True,
        "σ",
        1.0,
        10.0,
        0.5,
    ),
    "background_sigma_um": (
        "Surroundings scale",
        "How far around a structure counts as its surroundings.",
        True,
        "µm",
        30.0,
        600.0,
        10.0,
    ),
    "split_min_distance_um": (
        "Split touching structures",
        "Larger keeps touching structures together.",
        True,
        "µm",
        4.0,
        100.0,
        1.0,
    ),
}


def _domain_params() -> list[Param]:
    """The segmentation settings, in the order the driver lists them (a manifest's ``params``
    and the Methods sentence follow it)."""
    sig = inspect.signature(domains.segment_domains).parameters
    order = sorted(DOMAIN_SETTINGS, key=domains_batch.PARAM_FIELDS.index)
    return [
        Param(
            name=n,
            label=lab,
            help=h,
            kind="number",
            default=sig[n].default,
            unit=u,
            min=lo,
            **domains_batch.BOUNDS[n].param(),
            max=hi,
            step=st,
            advanced=adv,
            group="params",
        )
        for n in order
        for lab, h, adv, u, lo, hi, st in [DOMAIN_SETTINGS[n]]
    ]


SURFACE_LABELS = {
    "detect": "Detect automatically",
    "first_slice": "First slice",
}


_DOM = domains_batch.DEFAULTS
_DOM_BOUNDS = domains_batch.BOUNDS


def _domains_run_params() -> list[Param]:
    """The domains settings besides the segmentation thresholds: pooling, the large
    size, smoothing and whether to draw figures."""
    smooth = inspect.signature(domains.segment_domains).parameters["smooth_sigma_um"].default
    return [
        Param(
            name="large_diameter_um",
            label="Count as large from",
            help="Structures at least this wide are also counted as large.",
            kind="number",
            default=_DOM["large_diameter_um"],
            unit="µm",
            min=5.0,
            **_DOM_BOUNDS["large_diameter_um"].param(),
            max=500.0,
            step=5.0,
            advanced=True,
        ),
        Param(
            name="downsample_xy",
            label="Pool pixels across",
            help="Averages this many pixels across before finding structures: faster, "
            "coarser. 1 keeps every pixel.",
            kind="integer",
            default=_DOM["downsample_xy"],
            min=1,
            **_DOM_BOUNDS["downsample_xy"].param(),
            max=MAX_DOWNSAMPLE,
            advanced=True,
        ),
        Param(
            name="smooth_sigma_um",
            label="Smoothing (depth, height, width)",
            help="How much the signal is blurred before structures are found, in µm along "
            "depth, then across.",
            kind="numbers",
            count=3,
            default=list(smooth),
            unit="µm",
            min=0.1,
            **_DOM_BOUNDS["smooth_sigma_um"].param(),
            advanced=True,
            group="params",
        ),
        Param(
            name="figures",
            label="Save figures",
            help="Writes overlay slices and a 3D render of every stack (slower).",
            kind="boolean",
            default=_DOM["figures"],
            advanced=True,
        ),
    ]


def _domains_analysis() -> Analysis:
    return Analysis(
        id="domains",
        title="Bright regions in a material",
        summary="Count and measure regions brighter than the material around them (for example phase-separated domains): size, number, depth, and fluorescence inside versus outside. To count cells or nuclei, use 3D network and coverage with Count objects.",
        input="manifest",
        needs="Stacks grouped by condition, ideally with a blank (no-dye) stack per condition.",
        params=[
            Param(
                name="channel",
                label="Signal channel",
                help="The channel to measure.",
                kind="channel",
                **CHANNEL_BOUND.param(),
                default=domains_batch.DEFAULTS["channel"],
            ),
            Param(
                name="surface",
                label="Sample surface",
                help="Where depth 0 is.",
                kind="choice",
                default=domains_batch.DEFAULTS["surface"],
                choices=list(SURFACE_MODES),
                choice_labels=SURFACE_LABELS,
            ),
            *_domain_params(),
            *_domains_run_params(),
            *_workers("domains"),
        ],
        uses_blank=True,
        previewable=True,
        stack_figures=True,
        fits_field_scale=True,
        tested_metrics=list(domains_batch.CONTRAST_METRICS),
        secondary_metrics=list(domains_batch.SECONDARY_METRICS),
        secondary_built_in=True,
        manifest_fields=_form_fields(domains_batch.FIELDS),
        group_fields=list(domains_batch.GROUP_FIELDS),
        roles=list(domains_batch.ROLES),
        outputs=domains_batch.OUTPUT_FILES,
    )


_DEPTH = depth_batch.DEFAULTS
# The GUI's AUC windows (``auc_windows_um``; a "windows" setting): three rather than
# the driver's one, so near-surface and whole-depth uptake both show. A GUI choice,
# not the driver's default; the live preview's default too.
GUI_AUC_WINDOWS: list[list[float] | str] = [[0, 100], [0, 200], depth.FULL_WINDOW]


def _depth_run_params() -> list[Param]:
    """The depth settings besides how the profile is read: the curve fit, the label
    on figures and the requested parametric tests."""
    return [
        Param(
            name="signal_label",
            label="Dye name on figures",
            help="Names the signal on figure axes and titles, e.g. FITC-dextran.",
            kind="text",
            default=_DEPTH["signal_label"],
            advanced=True,
        ),
        Param(
            name="fit_offset",
            label="Fit a background floor",
            help="Fits the decay with a constant floor it levels off at (needs 3 or more "
            "depths). Changes λ.",
            kind="boolean",
            default=_DEPTH["fit_offset"],
            advanced=True,
            sweep=True,
        ),
        Param(
            name="fit_r2_threshold",
            label="Accept a fit from R²",
            help="λ is reported as reliable only when the fit explains at least this share "
            "of the profile.",
            kind="number",
            default=_DEPTH["fit_r2_threshold"],
            min=0.0,
            **DEPTH_BOUNDS["fit_r2_threshold"].param(),
            max=1.0,
            step=0.01,
            advanced=True,
        ),
        Param(
            name="parametric",
            label="Also run Welch t-tests (parametric)",
            help=f"Adds Welch t-tests to the log beside the {MANN_WHITNEY} tests. These assume "
            f"normally distributed values; the {MANN_WHITNEY} tests stay the reported ones.",
            kind="boolean",
            default=_DEPTH["parametric"],
            advanced=True,
        ),
    ]


def _depth_analysis() -> Analysis:
    return Analysis(
        id="depth",
        title="Dye penetration with depth",
        summary="How far a signal reaches below the surface (a dye into a material, a stain into a sample): intensity against depth, area under the curve, and the penetration constant λ.",
        input="manifest",
        needs="Stacks grouped by condition, with a blank (no-dye) stack per condition.",
        params=[
            Param(
                name="channel",
                label="Dye channel",
                help="The channel with the dye.",
                kind="channel",
                **CHANNEL_BOUND.param(),
                default=_DEPTH["channel"],
            ),
            Param(
                name="surface",
                label="Sample surface",
                help="Detect it when stacks start above the sample or the sample is tilted.",
                kind="choice",
                default=_DEPTH["surface"],
                choices=list(SURFACE_MODES),
                choice_labels=SURFACE_LABELS,
            ),
            Param(
                name="auc_windows_um",
                label="Depth ranges for the area under the curve",
                help="Ranges below the surface in µm, separated by commas, each ending within the "
                f"shallowest stack (Experiment fits them to it); {depth.FULL_WINDOW} is each "
                "stack's whole depth.",
                kind="windows",
                default=GUI_AUC_WINDOWS,
                unit="µm",
            ),
            Param(
                name="retention_depths_um",
                label="Signal left at depths",
                help="Depths below the surface in µm, separated by commas, e.g. 50, 150: each "
                "stack's signal there as a share of its surface signal. Empty for none.",
                kind="text",
                default="",
                unit="µm",
                advanced=True,
            ),
            Param(
                name="n_surface",
                label="Surface slices to normalise by",
                help="Profiles are divided by the mean of this many top slices.",
                kind="integer",
                default=_DEPTH["n_surface"],
                min=1,
                **DEPTH_BOUNDS["n_surface"].param(),
                max=20,
                advanced=True,
            ),
            Param(
                name="reducer",
                label="Slice average",
                help="Median resists bright debris and bubbles.",
                kind="choice",
                default=_DEPTH["reducer"],
                choices=list(depth.REDUCERS),
                # in words as the Record says them, never "mean"/"median" (r13 walk-6 L10)
                choice_labels={"mean": "Mean", "median": "Median"},
                advanced=True,
            ),
            *_depth_run_params(),
            *_workers("depth"),
        ],
        uses_blank=True,
        previewable=True,
        blank_is_dye=True,
        several_blanks=True,
        fits_windows=True,
        surface_check=True,
        blank_check=True,
        tested_metrics=list(depth_contrasts.CONTRAST_METRICS),
        manifest_fields=_form_fields(DEPTH_FIELDS),
        group_fields=list(DEPTH_GROUP_FIELDS),
        roles=list(STACK_ROLES),
        outputs=depth_batch.OUTPUT_FILES,
    )


# The viability ``seg`` defaults the driver leaves to `segment.binarize`.
_BINARIZE = inspect.signature(segment.binarize).parameters
COUNT_LABELS = {
    "all": "All, with consensus",
    "auto": "Choose per image",
    # one name per method, the measures' own ("Live cells (separate blobs)")
    "cc": "Separate blobs",
    "watershed": "Blobs split",
    "maxima": "Bright peaks (crowded cells)",
}
# "off" stands for the manifest's null (no correction): a choice needs a name.
ATTENUATION_LABELS = {
    "off": "Off",
    "max": "To the brightest slice",
    "first": "To the first slice",
    "mean": "To the average slice",
}


def _viability_depth_params() -> list[Param]:
    """The viability manifest's optional settings: by depth, dimming correction, the
    2D shortcuts and figures; absent from a manifest, each is off."""
    return [
        Param(
            name="depth_profile",
            label="Live and dead by depth",
            help="Also measures live, dead and viability in every slice, to show whether "
            "cells die deeper in the sample.",
            kind="boolean",
            default=False,
            advanced=True,
        ),
        Param(
            name="attenuation_correction",
            label="Correct for dimming with depth",
            help="Brightens deeper slices to match a reference slice before anything is "
            "measured, so a drop with depth is biology, not optics. Changes results.",
            kind="choice",
            default="off",
            choices=["off", *viab.ATTENUATION_REFERENCES],
            choice_labels=ATTENUATION_LABELS,
            advanced=True,
        ),
        Param(
            name="shortcuts_2d",
            label="Compare 2D shortcuts with 3D",
            help="Also reads each stack's viability and live fraction from its middle "
            "slice, its brightest slice and the mean of its slices, to set beside the "
            "flattened (MIP) and the true 3D values.",
            kind="boolean",
            default=False,
        ),
        Param(
            name="figures",
            label="Save figures",
            help="A live/dead projection of every stack and a box plot of each compared "
            "measure, as PNG files.",
            kind="boolean",
            # on in the app, so that a run has figures to look at (the manifest's default is off)
            default=GUI_VIABILITY_FIGURES,
        ),
    ]


# A Live/Dead run from the app draws its figures; the command line draws them on request.
GUI_VIABILITY_FIGURES = True


def _viability_analysis() -> Analysis:
    analysis = Analysis(
        id="viability",
        title="Live/Dead viability",
        summary="Live and dead coverage, cell counts, viability, and cell density for two-channel Live/Dead stacks.",
        input="manifest",
        needs="Two-channel stacks grouped by condition, for example culture day.",
        params=[
            Param(
                name="live_channel",
                label="Live channel",
                help="Calcein or similar; Automatic chooses it from the channel names.",
                kind="channel",
                **CHANNEL_BOUND.param(),
                default=None,
            ),
            Param(
                name="dead_channel",
                label="Dead channel",
                help="Propidium iodide or similar; Automatic chooses it from the channel names.",
                kind="channel",
                **CHANNEL_BOUND.param(),
                default=None,
            ),
            Param(
                name="method",
                label="Signal threshold",
                help="How bright counts as a cell.",
                kind="choice",
                default=viab.DEFAULT_SEG_METHOD,
                choices=list(segment.METHODS),
                choice_labels=THRESHOLD_LABELS,
            ),
            Param(
                name="count_method",
                label="How cells are counted",
                help="All, with consensus reports each method's count and their consensus; "
                "their spread shows when crowding makes counting uncertain.",
                kind="choice",
                default=viability_batch.DEFAULT_COUNT_METHOD,
                choices=list(viability_batch.COUNT_MODES),
                choice_labels=COUNT_LABELS,
            ),
            Param(
                name="min_size",
                label="Ignore specks smaller than",
                help="In pixels.",
                kind="integer",
                default=viab.AREA_MIN_SIZE,
                min=0,
                **viability_batch.BOUNDS["min_size"].param(),
                unit="px",
                advanced=True,
            ),
            Param(
                name="threshold_scale",
                label="Sensitivity",
                help="Multiplies the automatic threshold: below 1 counts fainter cells as signal.",
                kind="number",
                default=_BINARIZE["threshold_scale"].default,
                min=0.1,
                **viability_batch.BOUNDS["threshold_scale"].param(),
                max=3.0,
                step=0.05,
                advanced=True,
            ),
            Param(
                name="opening",
                label="Speck removal on the 3D masks",
                help="Clean-up of the 3D masks the live volume fraction is measured on; the "
                "projections are always cleaned per pixel. Per slice keeps cells thinner "
                "than 3 slices.",
                kind="choice",
                default=_BINARIZE["opening"].default,
                choices=list(segment.OPENINGS),
                choice_labels=OPENING_LABELS,
                advanced=True,
            ),
            *_viability_depth_params(),
            *_workers("viability"),
        ],
        previewable=True,
        checks_live_dead=True,
        planes=None,
        found_classes=["live", "dead"],
        tested_metrics=list(viability_batch.CONTRAST_METRICS),
        secondary_metrics=list(viability_batch.SECONDARY_METRICS),
        secondary_built_in=True,
        manifest_fields=_form_fields(viability_batch.FIELDS),
        group_fields=list(viability_batch.GROUP_FIELDS),
        roles=list(viability_batch.STACK_ROLES),
        outputs=viability_batch.OUTPUT_FILES,
    )
    # its segmentation settings are nested under ``seg`` in the manifest
    seg = [
        p.model_copy(update={"group": "seg"}) if p.name in viability_batch.SEG_FIELDS else p
        for p in analysis.params
    ]
    return analysis.model_copy(update={"params": seg})


def _optional(command: str) -> dict[str, list[str]]:
    """The opt-in measures of the quant ``command``'s settings, by setting (counting
    objects: its counts, density and size, which pvalues.csv tests in their own family)."""
    names = {p.name for p in _cli.commands[command].params}
    counts = {"count_objects": OBJECT_METRICS[command.removeprefix("quant")]}
    return {k: list(v) for k, v in (counts | OPTIONAL_METRICS).items() if k in names}


def analysis(kind: str) -> Analysis:
    """The catalog's entry for analysis ``kind``; StopIteration for no analysis."""
    return next(a for a in catalog() if a.id == kind)


def inverted(kind: str) -> set[str]:
    """The switches of ``kind`` the interface shows inverted ("Save overlay images" for
    ``--no-overlays``); none for a command, which the catalog does not hold."""
    return {p.name for a in catalog() if a.id == kind for p in a.params if p.invert}


def catalog() -> list[Analysis]:
    """Every analysis the GUI offers, in the order the UI lists them: the general
    ones first, the ones made for one kind of experiment after."""
    return [
        Analysis(
            id="quant3d",
            title="3D network and coverage",
            summary="Volume fraction, connectivity, network branches and how evenly the signal fills each stack, for every stack, compared across the experiment's conditions.",
            input="folder",
            needs="A folder of stacks, one sub-folder per condition.",
            params=click_params(_cli.commands["quant3d"], QUANT_TEXT),
            previewable=True,
            extras_unmeasured=True,
            saves_labels=True,
            general=True,
            tested_metrics=list(QUANT3D_TESTED),
            secondary_metrics=list(SWITCHED_ON_TESTED),
            outputs=QUANT_OUTPUTS,
            optional_metrics=_optional("quant3d"),
        ),
        Analysis(
            id="quant2d",
            title="2D coverage",
            planes="2d",
            summary="Area fraction, clusters and coverage uniformity for every 2D image, compared across the experiment's conditions.",
            input="folder",
            needs="A folder of images, one sub-folder per condition.",
            params=click_params(_cli.commands["quant2d"], QUANT2D_TEXT),
            previewable=True,
            extras_unmeasured=True,
            saves_labels=True,
            general=True,
            tested_metrics=list(METRICS_2D),
            secondary_metrics=list(SWITCHED_ON_TESTED),
            outputs=QUANT_OUTPUTS,
            optional_metrics=_optional("quant2d"),
        ),
        _viability_analysis(),
        _depth_analysis(),
        _domains_analysis(),
    ]


__all__ = ["Analysis", "Param", "catalog", "click_defaults"]

"""The analyses the GUI offers and their settings, in a biologist's words.

Defaults, ranges and choices are read from their source of truth at import time
(the CLI's click options for quant3d / quant2d, the batch drivers' defaults and
`domains.segment_domains`'s signature), so the GUI cannot drift from what the
command line runs. Only the labels and explanations are authored here.
"""

from __future__ import annotations

import inspect
from typing import Any, Literal

import click
from pydantic import BaseModel

from .. import depth, depth_batch, depth_contrasts, domains, domains_batch, segment
from .. import viability as viab
from .. import viability_batch
from ..cli import QUANT3D_TESTED
from ..cli import cli as _cli
from ..manifest import DEPTH_FIELDS, DEPTH_GROUP_FIELDS, SURFACE_MODES
from ..report import METRICS_2D

ParamKind = Literal["number", "integer", "choice", "boolean", "text", "channel", "windows"]


class Param(BaseModel):
    name: str
    label: str
    help: str
    kind: ParamKind
    default: Any = None
    min: float | None = None
    max: float | None = None
    step: float | None = None
    unit: str | None = None
    choices: list[str] | None = None
    choice_labels: dict[str, str] | None = None
    advanced: bool = False
    invert: bool = False  # the CLI flag is the opposite of this switch (e.g. --no-overlays)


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


THRESHOLD_LABELS = {
    "otsu": "Otsu (most stacks)",
    "li": "Li (fainter structures)",
    "isodata": "IsoData",
    "triangle": "Triangle (sparse signal)",
    "yen": "Yen",
    "mean": "Mean",
    "auto": "Choose automatically",
    "consensus": "Consensus of methods",
}
OPENING_LABELS = {
    "ball": "3D (removes structures thinner than 3 slices)",
    "disk": "Per slice",
    "none": "Off",
}
CONDITION_LABELS = {
    "parent": "Folder the file is in",
    "grandparent": "Folder above that",
    "filename": "File name",
}

# label, help, advanced, invert, unit for every CLI option the GUI shows
_QUANT_TEXT: dict[str, tuple[str, str, bool, bool, str | None]] = {
    "condition_from": (
        "Condition comes from",
        "How samples are grouped into conditions.",
        False,
        False,
        None,
    ),
    "channel": (
        "Channel to measure",
        "Leave empty to use the green or F-actin channel.",
        False,
        False,
        None,
    ),
    "threshold": ("Signal threshold", "How bright counts as signal.", False, False, None),
    "threshold_scale": (
        "Sensitivity",
        "Multiplies the automatic threshold: below 1 counts fainter voxels as signal.",
        False,
        False,
        None,
    ),
    "min_size": (
        "Ignore specks smaller than",
        "Objects with fewer voxels are removed as noise.",
        False,
        False,
        "voxels",
    ),
    "sigma": ("Smoothing", "Gaussian blur before thresholding, in pixels.", True, False, "px"),
    "bg_radius": (
        "Uneven background correction",
        "Rolling radius in pixels; 0 turns it off. Recommended for confocal.",
        True,
        False,
        "px",
    ),
    "opening": ("Speck removal", "Clean-up after thresholding.", True, False, None),
    "auto_crop": (
        "Crop microscope borders",
        "Removes black frame borders before measuring.",
        True,
        False,
        None,
    ),
    "no_overlays": (
        "Save overlay images",
        "Writes a QC image of each segmentation.",
        True,
        True,
        None,
    ),
    "no_plots": ("Save comparison plots", "Writes condition comparison figures.", True, True, None),
    "no_skeleton": (
        "Measure network branches",
        "Skeleton analysis of the segmented network (slower).",
        False,
        True,
        None,
    ),
    "prune": (
        "Prune short spurs",
        "Field-standard branch counts, as Fiji AnalyzeSkeleton.",
        True,
        False,
        None,
    ),
    "min_branch_length": (
        "Shortest branch kept",
        "Spurs shorter than this are pruned.",
        True,
        False,
        "µm",
    ),
    "count_objects": (
        "Count objects (for example nuclei)",
        "Adds the number of objects, their density and typical diameter, and a table of "
        "every object.",
        False,
        False,
        None,
    ),
    "split_min_distance_um": (
        "Split touching objects",
        "About the smallest object radius; 0 keeps touching objects together. Changes the "
        "counts, and counts objects even when that is off.",
        True,
        False,
        "µm",
    ),
    "object_shape": (
        "Measure object shape",
        "How elongated, how smooth-edged and which way each object points, and whether "
        "the objects line up. Counts objects.",
        False,
        False,
        None,
    ),
    "object_spacing": (
        "Measure object spacing",
        "Distance from each object to its nearest neighbour, and whether objects are "
        "clustered, random or evenly spread. Counts objects.",
        False,
        False,
        None,
    ),
    "radial_centre": (
        "Position around a centre",
        "Whether objects sit near the middle or the edge, and evenly all around: about the "
        "image centre or the objects' own centre. Counts objects.",
        True,
        False,
        None,
    ),
    "exclude_border_objects": (
        "Leave out objects cut by the edge",
        "Objects touching the image edge are not counted or measured. Changes the counts.",
        True,
        False,
        None,
    ),
    "associate_channel": (
        "Distance to a second channel",
        "Channel number of a second structure, such as vessels: how far each object sits "
        "from it. Leave empty to skip. Counts objects.",
        True,
        False,
        None,
    ),
    "texture": (
        "Measure network texture",
        "Whether the signal is aligned in one direction, and the typical gap between strands.",
        False,
        False,
        None,
    ),
    "intensity_morphometry": (
        "Signal spread without a threshold",
        "How evenly the signal covers the field, and how deep into the stack it reaches.",
        False,
        False,
        None,
    ),
    "ring": (
        "Tube cross-sections",
        "Each image is one tube cut across: lumen and wall size, wall thickness and how "
        "round and centred the lumen is.",
        False,
        False,
        None,
    ),
}
# The slider range of a quant setting whose CLI option has no upper bound.
_QUANT_RANGES: dict[str, tuple[float, float, float]] = {"split_min_distance_um": (0.0, 30.0, 0.5)}


def _option_default(command: click.Command, p: click.Parameter) -> Any:
    """An option's default as click resolves it (a flag given no default reads as an
    unset sentinel in newer click, not False)."""
    return p.get_default(click.Context(command), call=False)


def click_defaults(command: str) -> dict[str, Any]:
    """The default of every option of a CLI command, by parameter name."""
    cmd = _cli.commands[command]
    return {p.name: _option_default(cmd, p) for p in cmd.params if p.name}


def _from_click(command: str) -> list[Param]:
    """The GUI form for a quant command, from its click options."""
    out = []
    cmd = _cli.commands[command]
    for p in cmd.params:
        if p.name not in _QUANT_TEXT:
            continue  # input/output folders and --overwrite are set by the GUI itself
        label, help_, advanced, invert, unit = _QUANT_TEXT[p.name]
        t, value = p.type, _option_default(cmd, p)
        common: dict[str, Any] = {
            "name": p.name,
            "label": label,
            "help": help_,
            "advanced": advanced,
            "unit": unit,
        }
        if p.name == "channel":
            out.append(Param(kind="channel", default=None, **common))
        elif isinstance(t, click.Choice):
            labels = {"threshold": THRESHOLD_LABELS, "opening": OPENING_LABELS}.get(
                p.name, CONDITION_LABELS
            )
            out.append(
                Param(
                    kind="choice",
                    default=value,
                    choices=list(t.choices),
                    choice_labels=labels,
                    **common,
                )
            )
        elif isinstance(t, (click.FloatRange, click.IntRange)):
            kind: ParamKind = "integer" if isinstance(t, click.IntRange) else "number"
            lo, hi, step = _QUANT_RANGES.get(p.name, (t.min, t.max, None))
            out.append(Param(kind=kind, default=value, min=lo, max=hi, step=step, **common))
        else:
            default = (not value) if invert else bool(value)
            out.append(Param(kind="boolean", default=default, invert=invert, **common))
    return out


# The domains settings the GUI shows: label, help, advanced, unit, min, max, step.
# Defaults come from `domains.segment_domains` itself.
DOMAIN_SETTINGS = {
    "enrich": (
        "Brighter than surroundings by",
        "How much brighter than the gel around it a region must be.",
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
        "Analyse down to",
        "Only depths where the tracer is at least this fraction of its peak.",
        True,
        None,
        0.05,
        0.9,
        0.05,
    ),
    "n_sigma": (
        "Noise margin",
        "How many noise levels above the gel a region must also be.",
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
    sig = inspect.signature(domains.segment_domains).parameters
    return [
        Param(
            name=n,
            label=lab,
            help=h,
            kind="number",
            default=sig[n].default,
            unit=u,
            min=lo,
            max=hi,
            step=st,
            advanced=adv,
        )
        for n, (lab, h, adv, u, lo, hi, st) in DOMAIN_SETTINGS.items()
    ]


SURFACE_LABELS = {
    "detect": "Detect automatically",
    "first_slice": "First slice",
}


def _domains_analysis() -> Analysis:
    return Analysis(
        id="domains",
        title="Find rounded structures",
        summary="Count and measure regions brighter than the gel around them, such as dextran-rich droplets: size, number, depth, and fluorescence inside versus outside.",
        input="manifest",
        needs="Stacks grouped by condition, ideally with a blank (no-dye) stack per condition.",
        params=[
            Param(
                name="channel",
                label="Tracer channel",
                help="The channel with the soaked dye.",
                kind="channel",
                default=domains_batch.DEFAULTS["channel"],
            ),
            Param(
                name="surface",
                label="Gel surface",
                help="Where depth 0 is.",
                kind="choice",
                default=domains_batch.DEFAULTS["surface"],
                choices=list(SURFACE_MODES),
                choice_labels=SURFACE_LABELS,
            ),
            *_domain_params(),
        ],
        uses_blank=True,
        previewable=True,
        tested_metrics=list(domains_batch.CONTRAST_METRICS),
        manifest_fields=list(domains_batch.FIELDS),
        group_fields=list(domains_batch.GROUP_FIELDS),
    )


_DEPTH = depth_batch.DEFAULTS
# The GUI's AUC windows (``auc_windows_um``; a "windows" setting): three rather than
# the driver's one, so near-surface and whole-depth uptake both show. A GUI choice,
# not the driver's default; the live preview's default too.
GUI_AUC_WINDOWS: list[list[float] | str] = [[0, 100], [0, 200], "full"]


def _depth_analysis() -> Analysis:
    return Analysis(
        id="depth",
        title="Dye penetration with depth",
        summary="How far a dye gets into a material: intensity against depth below the surface, area under the curve, and the penetration constant λ.",
        input="manifest",
        needs="Stacks grouped by condition, with a blank (no-dye) stack per condition.",
        params=[
            Param(
                name="channel",
                label="Dye channel",
                help="The channel with the dye.",
                kind="channel",
                default=_DEPTH["channel"],
            ),
            Param(
                name="surface",
                label="Gel surface",
                help="Detect it when stacks start above the gel or the gel is tilted.",
                kind="choice",
                default=_DEPTH["surface"],
                choices=list(SURFACE_MODES),
                choice_labels=SURFACE_LABELS,
            ),
            Param(
                name="auc_windows_um",
                label="Depth ranges for the area under the curve",
                help="Ranges below the surface in µm, separated by commas, e.g. 0-100, 0-200, full; "
                "full is each stack's whole depth.",
                kind="windows",
                default=GUI_AUC_WINDOWS,
                unit="µm",
            ),
            Param(
                name="n_surface",
                label="Surface slices to normalise by",
                help="Profiles are divided by the mean of this many top slices.",
                kind="integer",
                default=_DEPTH["n_surface"],
                min=1,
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
                advanced=True,
            ),
        ],
        uses_blank=True,
        previewable=True,
        tested_metrics=list(depth_contrasts.CONTRAST_METRICS),
        manifest_fields=list(DEPTH_FIELDS),
        group_fields=list(DEPTH_GROUP_FIELDS),
    )


# The viability ``seg`` defaults the driver leaves to `segment.binarize`.
_BINARIZE = inspect.signature(segment.binarize).parameters
COUNT_LABELS = {
    "all": "All methods, with their consensus",
    "auto": "Choose per image",
    "cc": "Separate objects",
    "watershed": "Split touching cells",
    "maxima": "Brightness peaks (crowded cells)",
}


def _viability_analysis() -> Analysis:
    return Analysis(
        id="viability",
        title="Live/Dead viability",
        summary="Live and dead coverage, cell counts, viability, and cell density for two-channel Live/Dead stacks.",
        input="manifest",
        needs="Two-channel stacks grouped by condition, for example culture day.",
        params=[
            Param(
                name="live_channel",
                label="Live channel",
                help="Calcein or similar; leave empty to detect from channel names.",
                kind="channel",
                default=None,
            ),
            Param(
                name="dead_channel",
                label="Dead channel",
                help="Propidium iodide or similar; leave empty to detect.",
                kind="channel",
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
                help="All methods reports each count and their consensus; their spread "
                "shows when crowding makes counting uncertain.",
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
                max=3.0,
                step=0.05,
                advanced=True,
            ),
            Param(
                name="opening",
                label="Speck removal",
                help="Clean-up after thresholding. Per slice keeps cells thinner than 3 slices "
                "in the 3D coverage comparison.",
                kind="choice",
                default=_BINARIZE["opening"].default,
                choices=list(segment.OPENINGS),
                choice_labels=OPENING_LABELS,
                advanced=True,
            ),
        ],
        tested_metrics=list(viability_batch.CONTRAST_METRICS),
        manifest_fields=list(viability_batch.FIELDS),
        group_fields=list(viability_batch.GROUP_FIELDS),
    )


def catalog() -> list[Analysis]:
    """Every analysis the GUI offers, in the order the UI lists them."""
    return [
        _domains_analysis(),
        _depth_analysis(),
        _viability_analysis(),
        Analysis(
            id="quant3d",
            title="3D network and coverage",
            summary="Volume fraction, connectivity, network branches and how evenly the signal fills each stack, for every stack in a folder.",
            input="folder",
            needs="A folder of stacks, one sub-folder per condition.",
            params=_from_click("quant3d"),
            previewable=True,
            tested_metrics=list(QUANT3D_TESTED),
        ),
        Analysis(
            id="quant2d",
            title="2D coverage",
            summary="Area fraction, clusters and coverage uniformity for every 2D image in a folder.",
            input="folder",
            needs="A folder of images, one sub-folder per condition.",
            params=_from_click("quant2d"),
            tested_metrics=list(METRICS_2D),
        ),
    ]


__all__ = ["Analysis", "Param", "catalog", "click_defaults"]

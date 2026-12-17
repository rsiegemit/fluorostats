"""The analyses made for one kind of experiment, as the catalog lists them: domains (enriched
regions), depth penetration (FITC-dextran into a gel) and Live/Dead viability, each with
its settings in a biologist's words, read from its batch driver's defaults and bounds."""

from __future__ import annotations

import inspect

from .. import depth, depth_batch, depth_contrasts, domains, domains_batch, report, segment
from .. import viability_batch
from .. import viability as viab
from ..manifest import (
    CHANNEL_BOUND,
    DEPTH_BOUNDS,
    DEPTH_FIELDS,
    DEPTH_GROUP_FIELDS,
    STACK_ROLES,
    SURFACE_MODES,
)
from .budget import MAX_DOWNSAMPLE
from .catalog_model import Analysis, form_fields, workers_param
from . import forms
from .forms import (
    MANN_WHITNEY,
    OPENING_LABELS,
    SEGMENTATION_TEXT,
    THRESHOLD_LABELS,
    Param,
)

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
            help=f"{h} {report.NOT_BENCHMARKED}",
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
            f"depth, then across {report.NOT_BENCHMARKED}.",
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


def domains_analysis() -> Analysis:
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
                help="The channel to measure; Automatic chooses it from the channel names.",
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
            _labels_param(
                "Domains are found in a picture of the material, so a label image is refused, "
                "as a mask is."
            ),
            *_domain_params(),
            *_domains_run_params(),
            *workers_param("domains"),
        ],
        uses_blank=True,
        previewable=True,
        stack_figures=True,
        fits_field_scale=True,
        tested_metrics=list(domains_batch.CONTRAST_METRICS),
        secondary_metrics=list(domains_batch.SECONDARY_METRICS),
        secondary_built_in=True,
        manifest_fields=form_fields(domains_batch.FIELDS),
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
            f"of the profile {report.NOT_BENCHMARKED}.",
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


def _depth_profile_params() -> list[Param]:
    """How each stack's depth profile is normalised and each slice averaged."""
    return [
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
    ]


def _depth_params() -> list[Param]:
    """The depth analysis's settings of what is measured: the dye channel, the surface, and the depth ranges."""
    return [
        Param(
            name="channel",
            label="Dye channel",
            help="The channel with the dye; Automatic chooses it from the channel names.",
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
            f"stack's whole depth {report.NOT_BENCHMARKED}.",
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
    ]


def depth_analysis() -> Analysis:
    return Analysis(
        id="depth",
        title="Dye penetration with depth",
        summary="How far a signal reaches below the surface (a dye into a material, a stain into a sample): intensity against depth, area under the curve, and the penetration constant λ.",
        input="manifest",
        needs="Stacks grouped by condition, with a blank (no-dye) stack per condition.",
        params=[
            *_depth_params(),
            *_depth_profile_params(),
            *_depth_run_params(),
            *workers_param("depth"),
        ],
        uses_blank=True,
        previewable=True,
        blank_is_dye=True,
        several_blanks=True,
        fits_windows=True,
        surface_check=True,
        blank_check=True,
        tested_metrics=list(depth_contrasts.CONTRAST_METRICS),
        manifest_fields=form_fields(DEPTH_FIELDS),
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
ATTENUATION_LABELS = {"off" if k == "none" else k: v for k, v in forms.ATTENUATION_LABELS.items()}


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


def _cell_finding_params() -> list[Param]:
    """How the viability analysis finds and counts cells."""
    return [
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
            help=f"Automatic picks by hand-set thresholds {report.NOT_BENCHMARKED}. "
            "All, with consensus reports each method's count and their consensus; "
            "their spread shows when crowding makes counting uncertain.",
            kind="choice",
            default=viability_batch.DEFAULT_COUNT_METHOD,
            choices=list(viability_batch.COUNT_MODES),
            choice_labels=COUNT_LABELS,
        ),
        Param(
            name="min_diameter_um",
            label="Ignore specks smaller than",
            help="Across, in the sample: each stack turns it into pixels at its own pixel "
            f"size, so a cell counts the same at any magnification {report.NOT_BENCHMARKED}.",
            kind="number",
            default=viab.AREA_MIN_DIAMETER_UM,
            min=0,
            **viability_batch.BOUNDS["min_diameter_um"].param(),
            max=50.0,
            step=0.1,
            unit="µm",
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
        *(
            _um_param(name, top)
            for name, top in (("bg_radius_um", 50.0), ("local_block_um", 100.0))
        ),
        *_viability_label_params(),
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
    ]


# Live/Dead has no pixel radius above it for the quant help's "above" and "not both" to name.
_VIABILITY_HELP = {
    "bg_radius_um": "Removes the haze around each cell, slice by slice, before thresholding; "
    "set it above the radius of the largest cell. Without a calibration, in pixels. 0 turns it "
    "off. Changes the results.",
}


def _um_param(name: str, top: float) -> Param:
    """A ``seg`` length in µm the quant commands also take (`SEGMENTATION_TEXT`), off at 0, its
    slider stopping at ``top``."""
    text = SEGMENTATION_TEXT[name]
    return Param(
        name=name,
        label=text.label,
        help=_VIABILITY_HELP.get(name, text.help),
        kind="number",
        default=0.0,
        **viability_batch.BOUNDS[name].param(),
        max=top,
        step=0.5,
        unit="µm",
        advanced=True,
    )


def _labels_param(effect: str) -> Param:
    """The switch that says the measured channel is a label image (`cli_options`); ``effect`` is
    what the analysis does with it."""
    text = SEGMENTATION_TEXT["channel_is_labels"]
    return Param(
        name="channel_is_labels",
        label=text.label,
        help=f"{effect} A channel of exactly two values is read as a mask either way.",
        kind="boolean",
        default=False,
    )


def _viability_label_params() -> list[Param]:
    """One switch per Live/Dead channel that says it is a label image: a label channel beside a
    photograph is measured as each is (`viability.LABEL_SWITCHES`)."""
    return [
        Param(
            name=name,
            label=f"The {side} channel is a label image",
            help="For a segmenter's label image or a class image (0 is background, 1, 2 ... the "
            "cells or classes): every value above 0 is a cell, with no smoothing or threshold, "
            "and each number is counted as one cell, touching or not. Leave off for a picture, "
            "and turn on only the channel that is one. A channel of exactly two values is read "
            "as a mask either way.",
            kind="boolean",
            default=False,
        )
        for side, name in viab.LABEL_SWITCHES.items()
    ]


def _viability_params() -> list[Param]:
    """The viability analysis's live and dead channels."""
    return [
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
    ]


def viability_analysis() -> Analysis:
    analysis = Analysis(
        id="viability",
        title="Live/Dead viability",
        summary="Live and dead coverage, cell counts, viability, and cell density for two-channel Live/Dead stacks.",
        input="manifest",
        needs="Two-channel stacks grouped by condition, for example culture day.",
        params=[
            *_viability_params(),
            *_cell_finding_params(),
            *_viability_depth_params(),
            *workers_param("viability"),
        ],
        previewable=True,
        checks_live_dead=True,
        planes=None,
        found_classes=["live", "dead"],
        tested_metrics=list(viability_batch.CONTRAST_METRICS),
        secondary_metrics=list(viability_batch.SECONDARY_METRICS),
        secondary_built_in=True,
        manifest_fields=form_fields(viability_batch.FIELDS),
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

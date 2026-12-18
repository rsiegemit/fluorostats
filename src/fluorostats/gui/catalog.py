"""The analyses the GUI offers and their settings, in a biologist's words.

Defaults, ranges and choices are read from their source of truth at import time
(the CLI's click options for quant3d / quant2d, the batch drivers' defaults and
`domains.segment_domains`'s signature), so the GUI cannot drift from what the
command line runs. Only the labels and explanations are authored here.
"""

from __future__ import annotations

from ..cli import QUANT3D_TESTED
from ..cli import cli as _cli
from ..cli_quant import QUANT_OUTPUTS
from .. import presets
from ..point_patterns import MIN_POINTS
from ..report import METRICS_2D, OBJECT_METRICS, OPTIONAL_METRICS, SWITCHED_ON_TESTED
from .budget import MAX_DOWNSAMPLE
from .catalog_assays import GUI_AUC_WINDOWS, depth_analysis, domains_analysis, viability_analysis
from .catalog_model import (  # re-exported: callers import these from here
    CONDITION_LABELS,
    READING_TEXT,
    Analysis,
    click_bounds,
    click_defaults,
    in_images,
    preset_entries,
)
from .forms import (
    SEGMENTATION_TEXT,
    WORKERS_TEXT,
    Param,
    Text,
    click_params,
)

# The words of every quant command option the GUI shows (`forms.click_params`).
QUANT_TEXT: dict[str, Text] = {
    "condition_from": Text(
        "Condition comes from", "How samples are grouped into conditions.", labels=CONDITION_LABELS
    ),
    presets.SETTING: Text(
        "Preset",
        "Fills the settings below with values chosen for one kind of sample; each stays "
        "editable. None keeps your own settings.",
        labels={presets.NO_PRESET: "None", **{n: p.label for n, p in presets.PRESETS.items()}},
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
    # both only mean something while the branches are measured: the form draws them under that switch
    "prune": Text(
        "Prune short spurs",
        "Field-standard branch counts, as Fiji AnalyzeSkeleton.",
        True,
        needs="no_skeleton=true",
    ),
    "min_branch_length": Text(
        "Shortest branch kept",
        "Spurs shorter than this are pruned.",
        True,
        unit="µm",
        needs="no_skeleton=true",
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
        needs="split_seeds=distance",  # Blobs and Bright peaks ignore it
        range=(0.0, 30.0, 0.5),
    ),
    "split_seeds": Text(
        "Split from",
        "Where each object starts when touching objects are split. Shape uses the narrow "
        "necks between objects (the distance set by Split touching objects). Blobs and "
        "Bright peaks use the signal itself and split dense nuclei whose outline has no "
        "neck. Changes the counts, and counts objects.",
        True,
        labels={"distance": "Shape", "log": "Blobs", "hmax": "Bright peaks"},
    ),
    "seed_sigma_um": Text(
        "Blob size",
        "About a nucleus radius divided by 1.7. Without a calibration, in pixels. Changes "
        "the counts.",
        True,
        unit="µm",
        needs="split_seeds=log",
        range=(0.5, 20.0, 0.5),
    ),
    "seed_h": Text(
        "Peak height",
        "How far a bright peak must rise above its surroundings to start an object, as a "
        "share of the signal's range. Higher splits less. Changes the counts.",
        True,
        needs="split_seeds=hmax",
        range=(0.01, 0.5, 0.01),
    ),
    "split_flood": Text(
        "Draw objects by",
        "How each split object's outline is drawn. Shape keeps the split as it is. Signal "
        "grows each object from its core along the signal, so the cut between two nuclei "
        "follows the dark gap between them. Changes the counts, and counts objects.",
        True,
        labels={"distance": "Shape", "intensity": "Signal"},
    ),
    "split_core_fraction": Text(
        "Core size",
        "Each object grows from its core: the part at least this share of its deepest "
        "distance from its own edge. Lower starts from a larger core. Changes the counts.",
        True,
        needs="split_flood=intensity",
        range=(0.0, 1.0, 0.05),
    ),
    "extent_local_otsu_um": Text(
        "Local threshold margin",
        "Adds, around each object, the signal above a threshold found in its box widened "
        "by this much, so dim edges of a nucleus are kept. 0 keeps the mask as it is. "
        "Without a calibration, in pixels. Changes the counts.",
        True,
        unit="µm",
        needs="split_flood=intensity",
        range=(0.0, 10.0, 0.5),
    ),
    "object_opening": Text(
        "Smooth object outlines",
        "Removes one-pixel spurs from each object, within each plane only. Changes the "
        "counts, and counts objects.",
        True,
        labels={"none": "Off", "plane": "In each plane"},
    ),
    "z_trim": Text(
        "Trim object tops and bottoms",
        "Removes the slices of each object whose area is under this share of its largest "
        "slice's, where the microscope's blur along z stretches it. 0 is off. Changes the "
        "counts, and counts objects.",
        True,
        range=(0.0, 1.0, 0.05),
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
    "spheroid_geometry": Text(
        "Spheroid shells and depth",
        "Finds the spheroid's outline from the foreground, then counts the nuclei and their "
        "density in shells from the core to the rim and in bands down from the top, and "
        "lists every nucleus's size, position and depth. Needs a pixel size and z-step for "
        "µm. Counts objects.",
        True,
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
    # a blob's scale is its radius / √ndim: / √2 in an image (`objects.watershed_split`)
    "seed_sigma_um": QUANT_TEXT["seed_sigma_um"]._replace(
        help="About a nucleus radius divided by 1.4. Without a calibration, in pixels. Changes "
        "the counts."
    ),
    "min_size_um2": QUANT_TEXT["min_size_um3"]._replace(
        label="Ignore specks smaller than (area)",
        help="Objects smaller than this are removed as noise: an area in the sample, so it holds "
        "at any magnification, or a pixel count from the menu beside the value. Without a "
        "calibration, in pixels. At 0 the limit in pixels applies.",
        unit="µm²",
        range=(0.0, 100.0, 1.0),
    ),
    "opening": QUANT_TEXT["opening"]._replace(
        help="Clean-up after thresholding: removes specks one pixel across.",
        labels={"disk": "Disk of 1 px", "none": "Off"},
    ),
}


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
            presets=preset_entries("quant3d"),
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
            presets=preset_entries("quant2d"),
        ),
        viability_analysis(),
        depth_analysis(),
        domains_analysis(),
    ]


__all__ = [
    "GUI_AUC_WINDOWS",
    "Analysis",
    "Param",
    "analysis",
    "catalog",
    "click_bounds",
    "click_defaults",
    "in_images",
    "inverted",
]

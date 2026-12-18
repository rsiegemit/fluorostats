"""The table and stack commands' settings in a biologist's words: each command's labels and
explanations (`*_TEXT`); `commands` reads their defaults and choices from the click options.
As `forms` holds the text the analyses share."""

from __future__ import annotations

from .. import table_stats
from .forms import MANN_WHITNEY, SEGMENTATION_TEXT, Text

ANALYSIS_LABELS = {
    # with three or more groups the pairs analysis also writes the Kruskal–Wallis table
    # (`table_stats.ANALYSES`): said here, so its option never reads as off
    "pairs": (
        f"Every pair of groups ({MANN_WHITNEY} U with Cliff's δ), and with 3 or more "
        "groups whether any differs (Kruskal–Wallis)"
    ),
    "omnibus": "Only whether any group differs (Kruskal–Wallis, 3 or more groups)",
    "welch": "Welch t-test (parametric)",
    "stratified": "Within each stratum, pooled (Stouffer)",
    "srh": "Two factors (Scheirer–Ray–Hare)",
    "bootstrap": f"Bootstrap {table_stats.CI:.0%} intervals (fold change and means)",
    "trend": "Trend across ordered groups (Spearman ρ and Jonckheere–Terpstra)",
}

CI_TEXT = f"{table_stats.CI:.0%}"

PANEL_LABELS = {
    "mip": "Grey projection (MIP)",
    "livedead": "Live/dead overlay",
    "grid": "Every channel",
    "depth": "Colour-coded depth",
    "layers": "Top and bottom layers",
}


_GROUP = Text("Groups come from", "The column naming each sample's group.", kind="column")


_METRICS = Text(
    "Measures",
    "The numeric columns to analyse; none ticked analyses every one.",
    kind="metrics",
)


_SEED = Text("Random seed", "The same seed gives the same resamples.", True)


_WHERE = Text(
    "Only rows where",
    "Leaves out every other row, e.g. only one batch or one condition. Several filters "
    "must all hold. Changes results.",
    kind="filters",
)


STATS_TEXT = {
    "group": _GROUP,
    "metrics": _METRICS,
    "where": _WHERE,
    "measure_where": Text(
        "Each measure's accepted values",
        "Set from the measures chosen: a measure with a validity column (e.g. λ's accepted "
        "fit) is tested on its accepted values alone; the other measures keep every row.",
        kind="measure_filters",
        fixed=True,
    ),
    "analyses": Text(
        "Tests",
        f"{MANN_WHITNEY} is the default; Welch's t-test assumes normally distributed values.",
        labels=ANALYSIS_LABELS,
    ),
    "strata": Text(
        "Compare within each",
        "Columns to compare within (e.g. a culture day); the tests are pooled across them.",
        kind="columns",
        needs="analyses=stratified",
        required=True,
    ),
    "factor": Text(
        "Second factor",
        "The column of the second factor (e.g. time point).",
        kind="column",
        needs="analyses=srh",
        required=True,
    ),
    "order": Text(
        "Groups, in order",
        "The order the trend runs in, top to bottom, e.g. from the lowest dose or earliest time to the highest. "
        "Check it: move a group with its arrows, untick it to leave it out of the trend.",
        kind="order",
        needs="analyses=trend",
        required=True,
    ),
    "secondary": Text(
        "Measures corrected apart",
        "Set from the run: a measure it tested in a family of its own is corrected apart "
        "here too, so the other measures' q-values stay those of the run.",
        kind="metrics",
        fixed=True,
    ),
    "n_boot": Text(
        "Resamples",
        "Bootstrap resamples per interval.",
        True,
        needs="analyses=bootstrap",
        range=(100, 20000, 100),
    ),
    "seed": _SEED._replace(needs="analyses=bootstrap"),
}


POWER_TEXT = {
    "group": _GROUP,
    "metrics": _METRICS,
    "where": _WHERE,
    "reference": Text(
        "Compare against",
        "Each other group is compared with this one; with two groups, “First group” compares with the first.",
        kind="group",
        labels={"": "First group"},
        needed_above_groups=2,
    ),
    "ns": Text(
        "Samples per group to try",
        "Planned replicates per group, separated by commas.",
        kind="text",
    ),
    "alpha": Text(
        "Significance level",
        "The p (or q) a simulated test must reach. Changes results.",
        range=(0.001, 0.2, 0.001),
    ),
    "fdr": Text(
        "Correct across measures (FDR)",
        "As a paper reporting these measures together would. Changes results.",
    ),
    "target": Text(
        "Target power",
        "The chance of detecting the pilot's difference that “samples needed” must reach.",
        range=(0.5, 0.99, 0.01),
    ),
    "n_boot": Text(
        "Simulated experiments", "Per group size; more is steadier.", True, range=(100, 10000, 100)
    ),
    "seed": _SEED,
}


AGREEMENT_TEXT = {
    "method_a": Text("First method", "The column of one method's value per sample.", kind="metric"),
    "method_b": Text(
        "Second method",
        "The column of the other method's value, often the reference; differences are first "
        "minus second.",
        kind="metric",
    ),
    "also": Text(
        "Also rank these methods",
        "Further methods' columns, each compared with the second method the same way: every "
        "method is then ranked by its mean absolute error, and its mean error tested against "
        f"0 (one-sample t-test at a Bonferroni level) beside its {CI_TEXT} CI, which is not corrected.",
        kind="metrics",
    ),
    "ratio": Text(
        "Also compare as ratios",
        "Bland–Altman on the log scale, for a proportional offset (one method reading, say, "
        "1.7 times the other): the ratio of the two methods with its interval.",
    ),
    "by": Text(
        "Also within each",
        "A column to report agreement within each of its values as well, e.g. condition.",
        kind="column",
        labels={"": "Every row together only"},
    ),
    "where": _WHERE,
}


JOIN_TEXT = {
    "other": Text(
        "Other table",
        "A CSV with a row per sample, e.g. manual counts; its columns are added to this "
        "table's matching rows.",
        kind="table",
    ),
    "keys": Text(
        "Match rows on",
        "The columns both tables have that name a sample, e.g. condition and stack when "
        "stack names repeat across conditions. Matched as text.",
        kind="columns",
    ),
}


VALIDATE_TEXT = {
    "truth": Text(
        "Ground truth",
        "A label image or stack of the true objects, the same size as the segmentation; "
        "for a whole run, the folder of them, each named as its stack, or the data folder "
        "itself when its label images are named apart from their images (“sample 7 "
        "labels” beside “sample 7 raw”).",
        kind="file",
        folder_when="batch=true",
    ),
    "pair_by": Text(
        "Pair each image with its truth",
        "How a saved label image finds its ground truth in the folder.",
        labels={
            "name": "By name (a tag such as _mask dropped)",
            "stem": "By the part of the names they share (“sample 7 raw” with “sample 7 labels”)",
        },
        needs="batch=true",
    ),
    "batch": Text("Score a whole folder", "Set by where scoring starts.", fixed=True),
    "against": Text(
        "Compare with another segmentation",
        "Optional: a folder (or run) segmenting the same images another way, e.g. another "
        f"tool's labels; adds each score's paired difference with its {CI_TEXT} interval.",
        kind="folder",
        needs="batch=true",
    ),
    "iou": Text(
        "Match at overlap",
        "How much a found object must overlap a true one (intersection over union) to "
        "count as finding it. Changes results.",
    ),
    "strict_f1": Text(
        "Also report the strict F1 (averaged over overlaps)",
        "The F1 at each overlap from 0.5 to 0.9, averaged: it rewards outlines that fit the "
        "true objects closely. Adds a column; other scores do not change.",
    ),
}


STYLE_TEXT = {
    "style": Text(
        "Figure style",
        "The look of the figure.",
        labels={"house": "Standard (11 pt, light grid)", "compact": "Compact (5–7 pt panels)"},
    ),
    "font_scale": Text(
        "Text size",
        "Multiplies every font size, e.g. 1.5 for slides.",
        unit="×",
        range=(0.5, 3, 0.1),
    ),
}


def _col(label: str, help_: str) -> Text:
    return Text(label, help_, kind="column")


FIGURE_TEXT = {
    "group": _col("Groups come from", "The column naming each sample's group."),
    "metric": Text("Measures to plot", "One figure (or panel column) per measure.", kind="metrics"),
    "order": Text(
        "Groups, in order",
        "The order the groups are drawn in, first to last: a series by its doses or times, a group "
        "named without one (the base material) first. Move a group with its arrows; untick it to "
        "leave it out.",
        kind="order",
    ),
    "colors": Text(
        "Group colours",
        "GROUP=#RRGGBB, separated by commas; from a run, each group keeps its colour there.",
        True,
        kind="text",
    ),
    "percent": Text("As percentages", "Draws the measures ×100, for shares stored as 0–1."),
    "center": Text(
        "Bar across each group",
        "The groups' middle value or their mean.",
        labels={"median": "Median", "mean": "Mean"},
    ),
    "xlabel": Text("Groups axis title", "Empty: the group column's name.", True, kind="text"),
    "ylabel": Text("Value axis title", "Empty: the measure's name.", True, kind="text"),
    "where": _WHERE,
    "modality": _col("Staining", "The column naming the staining; one panel row each."),
    "rows": _col("Rows", "The column whose values are the heatmap rows."),
    "columns": _col("Columns", "The column whose values are the heatmap columns."),
    "value": _col("Value", "The effect size or estimate to draw."),
    "sig": _col("Significant", "A yes/no column; its cells are starred."),
    "label": _col("Labels", "The column naming each row."),
    "low": _col("Lower bound", "The lower end of each interval."),
    "high": _col("Upper bound", "The upper end of each interval."),
    "reference": Text("Reference line", "Where no change lies (1 for a fold change)."),
    "linear": Text("Linear axis", "Off draws a log axis, for fold changes."),
    "title": Text("Title", "Printed above the figure.", kind="text"),
    "width": Text("Width", "In inches; set with the height.", True, unit="in", range=(1, 20, 0.5)),
    "height": Text("Height", "In inches.", True, unit="in", range=(1, 20, 0.5)),
    **STYLE_TEXT,
}


# quant3d's segmentation, used by project only to outline the signal (--overlay)
_OUTLINE_TEXT = {
    k: t._replace(advanced=True, needs="overlay=true")
    for k, t in SEGMENTATION_TEXT.items()
    if k != "channel"
}


PROJECT_TEXT = {
    "panels": Text("Panels", "None ticked draws them all.", labels=PANEL_LABELS),
    "channel": Text(
        "Channel",
        "The channel drawn. Automatic uses the channel named green or 488 nm, else the only "
        "or second channel.",
        kind="channel",
    ),
    "dead_channel": Text(
        "Second (dead) channel",
        "Drawn as the dead stain in the live/dead overlay.",
        kind="channel",
        labels={"": "None"},
    ),
    "overlay": Text(
        "Outline the measured signal",
        "Outlines on the projection the signal the 3D network and coverage analysis measures, "
        "with this command's segmentation settings.",
    ),
    **_OUTLINE_TEXT,
    "clip": Text(
        "Display range",
        "The darkest and brightest intensity percentiles shown.",
        True,
        unit="%",
        range=(0, 100, 0.5),
    ),
    "gamma": Text("Gamma", "Below 1 brightens faint signal.", True, range=(0.2, 3, 0.05)),
    "split": Text("Top layer", "Share of the slices in the top layer.", True),
    "scalebar": Text(
        "Scale bar",
        "Its length; blank for the longest round length within a quarter of the width, 0 for none.",
        True,
        unit="µm",
        range=(0, 1000, 10),
    ),
    **STYLE_TEXT,
}


RENDER_TEXT = {
    **SEGMENTATION_TEXT,
    "kinds": Text(
        "Draw",
        "None ticked draws the surface.",
        labels={"isosurface": "Surface", "voxels": "Voxel cloud"},
    ),
    "theme": Text(
        "Background",
        "Light for papers, dark for slides.",
        labels={"light": "Light (publication)", "dark": "Dark (slides)"},
    ),
    "color": Text("Surface colour", "Empty uses the standard red.", kind="color"),
    "downsample": Text(
        "Coarsen by (depth, height, width)",
        "Pools voxels before drawing: faster, coarser.",
        True,
        range=(1, 8, 1),
    ),
    "smooth": Text("Smoothing passes", "1–3 give smoother tubes.", True, range=(0, 5, 1)),
    "shade": Text("Shade the surface", "Off fills it flat.", True),
    "elev": Text(
        "Camera elevation",
        "Degrees above the stack, whose last slice is on top; past ±90 the render turns "
        "over, putting the first slice on top as the 3D view does.",
        unit="°",
        range=(-180, 180, 1),
    ),
    "azim": Text("Camera azimuth", "Degrees around the stack.", unit="°", range=(-180, 180, 1)),
    "scalebar": Text("Scale bar", "Its length; 0 for none.", unit="µm", range=(0, 1000, 10)),
    "title": Text("Title", "Printed above the render.", True, kind="text"),
    "mesh": Text(
        "Export the 3D mesh",
        "The surface as a file for Blender, MeshLab, ParaView or a 3D printer, in µm.",
        labels={"": "No mesh", "obj": "OBJ", "stl": "STL"},
    ),
    **STYLE_TEXT,
}


__all__ = [
    "AGREEMENT_TEXT",
    "ANALYSIS_LABELS",
    "CI_TEXT",
    "FIGURE_TEXT",
    "JOIN_TEXT",
    "PANEL_LABELS",
    "POWER_TEXT",
    "PROJECT_TEXT",
    "RENDER_TEXT",
    "STATS_TEXT",
    "STYLE_TEXT",
    "VALIDATE_TEXT",
]

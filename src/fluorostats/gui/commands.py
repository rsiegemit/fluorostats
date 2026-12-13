"""The table and stack commands the GUI runs as jobs, and their settings in a
biologist's words: statistics and sample-size planning on a results table
(``stats``, ``power``), publication figures from a table (``figure``, one variant
per figure kind) and image panels or a 3D render of one stack (``project``,
``render``).

Every setting, default, range and choice is read from the click command
(`forms.click_params`) and each figure kind's options and their defaults from
`cli_figures.KINDS`, so the GUI cannot drift from what the command line runs; only
the words are authored here.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel

from .. import cli_figures, cli_methods, table_stats
from ..cli_stats import POWER_OUTPUTS
from ..cli import cli as _cli
from .forms import MANN_WHITNEY, SEGMENTATION_TEXT, Param, Text, click_params

CommandId = Literal[
    "stats", "power", "figure", "project", "render", "agreement", "validate", "join"
]
COMMAND_KINDS: tuple[str, ...] = (
    "stats",
    "power",
    "figure",
    "project",
    "render",
    "agreement",
    "validate",
    "join",
)
# The settings that are a command's second input file, by command: a path the job
# passes after the first input, confined to the library's roots like the first.
SECOND_INPUTS: dict[str, tuple[str, ...]] = {"validate": ("truth",), "join": ("other",)}
# The settings that are a path besides the second inputs (``--against``), confined the same way.
PATH_SETTINGS: dict[str, tuple[str, ...]] = {"validate": ("against",)}


class Variant(BaseModel):
    """One kind of a command (a figure kind): the settings it takes and their defaults."""

    id: str
    label: str
    help: str
    takes: list[str]
    defaults: dict[str, Any]
    # the column settings it cannot draw without: the form refuses to run when one names
    # no column of the table
    required: list[str] = []
    # columns a table must have for the kind to be offered at all (a stain column for
    # Measures by stain): another table's columns would only stand in for them
    offered_with: list[str] = []


class Output(BaseModel):
    """A table a command writes, by its file name, with its title and the analysis
    (``stats --analysis``) that writes it."""

    file: str
    title: str
    analysis: str | None = None


class Command(BaseModel):
    id: CommandId
    title: str
    summary: str
    input: Literal["table", "stack", "labels"]
    params: list[Param]
    variants: list[Variant] = []
    # the columns a column setting left empty falls back on, first present first
    column_defaults: dict[str, list[str]] = {}
    # the tables it writes, in reading order (none listed: the GUI shows its files as found)
    outputs: list[Output] = []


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

_CI = f"{table_stats.CI:.0%}"
# Each stats analysis's tables in words, in the order `table_stats.ANALYSES` writes them.
STATS_OUTPUT_TITLES: dict[str, tuple[str, ...]] = {
    "pairs": ("Every pair of conditions", "Across all conditions"),
    "omnibus": ("Across all conditions",),
    "welch": (ANALYSIS_LABELS["welch"],),
    "stratified": ("Within each stratum", "Pooled across strata (Stouffer)"),
    "srh": (ANALYSIS_LABELS["srh"],),
    "bootstrap": (
        f"Fold change of the medians, with {_CI} bootstrap intervals",
        f"Group means, with {_CI} bootstrap intervals",
    ),
    "trend": ("Trend across the ordered groups", "Group means in the order"),
}
POWER_OUTPUT_TITLES = {"power_curve.csv": "Power curve", "power_summary.csv": "Samples needed"}


def _stats_outputs() -> list[Output]:
    """Each table once, under the first analysis that writes it (pairs writes the
    omnibus table too)."""
    by_file: dict[str, Output] = {}
    for a, (_, files) in table_stats.ANALYSES.items():
        for f, t in zip(files, STATS_OUTPUT_TITLES[a], strict=True):
            by_file.setdefault(f, Output(file=f, title=t, analysis=a))
    return list(by_file.values())


METHOD_OUTPUT_TITLES = {
    "agreement.csv": "Agreement of the two methods",
    "agreement_points.csv": "Each sample's two values",
    "agreement_ranking.csv": "Methods ranked against the reference",
    "agreement_ratio.csv": "Agreement as ratios",
    "validation.csv": "Segmentation scores",
    "validation_ap.csv": "Average precision by overlap",
    "validation_summary.csv": f"Mean scores, with {_CI} intervals",
    "validation_against.csv": "The other segmentation's scores",
    "validation_paired.csv": "Difference from the other segmentation",
}


def _method_outputs(files: tuple[str, ...]) -> list[Output]:
    return [Output(file=f, title=METHOD_OUTPUT_TITLES[f]) for f in files]


def _power_outputs() -> list[Output]:
    return [
        Output(file=f, title=POWER_OUTPUT_TITLES[f]) for f in POWER_OUTPUTS if f.endswith(".csv")
    ]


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
        f"0 (one-sample t-test at a Bonferroni level) beside its {_CI} CI, which is not corrected.",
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
        f"tool's labels; adds each score's paired difference with its {_CI} interval.",
        kind="folder",
        needs="batch=true",
    ),
    "iou": Text(
        "Match at overlap",
        "How much a found object must overlap a true one (intersection over union) to "
        "count as finding it. Changes results.",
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

FIGURE_KINDS = {
    "strip": ("Dot plot", "Every sample as a dot, by group, with the median or mean."),
    "box": ("Box plot", "Each group's spread, with every sample shown."),
    "heatmap": ("Effect-size heatmap", "Effect sizes by measure and stratum, e.g. stratified.csv."),
    "forest": ("Forest plot", "Estimates with their intervals, e.g. bootstrap fold changes."),
    "lollipop": ("Lollipop", "Estimates as dots on stems, with intervals when present."),
    "modality": ("Measures by stain", "Measures in columns, one row per stain or channel."),
}

# The figure kinds offered only for a table with these columns: a stain per row is what
# Measures by stain draws, and a run's table without one (a depth run's) has none to offer.
FIGURE_OFFERED_WITH = {"modality": ["modality"]}

# The column settings each figure kind reads from every row (`cli_figures`' `_need` and
# `_groups`); the others it draws without (a lollipop's interval, a heatmap's stars).
FIGURE_REQUIRED = {
    "strip": ["group", "metric"],
    "box": ["group", "metric"],
    "heatmap": ["rows", "value"],
    "forest": ["label", "value", "low", "high"],
    "lollipop": ["label", "value"],
    "modality": ["group", "modality", "metric"],
}

PANEL_LABELS = {
    "mip": "Grey projection (MIP)",
    "livedead": "Live/dead overlay",
    "grid": "Every channel",
    "depth": "Colour-coded depth",
    "layers": "Top and bottom layers",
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
        "with the settings below.",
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
    "scalebar": Text("Scale bar", "Its length; 0 for none.", unit="µm", range=(0, 1000, 10)),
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


def _figure_variants() -> list[Variant]:
    common = ["where", "title", "width", "height", "style", "font_scale"]
    out = []
    for kind, (label, help_) in FIGURE_KINDS.items():
        takes = cli_figures.KINDS[kind][1]
        defaults = {n: cli_figures.library_default(*src) for n, src in takes.items() if src}
        out.append(
            Variant(
                id=kind,
                label=label,
                help=help_,
                takes=[*takes, *common],
                defaults=defaults,
                required=FIGURE_REQUIRED[kind],
                offered_with=FIGURE_OFFERED_WITH.get(kind, []),
            )
        )
    return out


def _params(name: str, text: dict[str, Text]) -> list[Param]:
    return click_params(_cli.commands[name], text)


def commands() -> list[Command]:
    """Every table and stack command the GUI offers."""
    return [
        Command(
            id="stats",
            title="Compare conditions",
            summary="Tests between conditions, with effect sizes, corrected for multiple tests.",
            input="table",
            params=_params("stats", STATS_TEXT),
            column_defaults={"group": list(table_stats.GROUP_COLUMNS)},
            outputs=_stats_outputs(),
        ),
        Command(
            id="power",
            title="Plan sample size",
            summary="The samples per group a test needs, from a pilot table.",
            input="table",
            params=_params("power", POWER_TEXT),
            column_defaults={"group": list(table_stats.GROUP_COLUMNS)},
            outputs=_power_outputs(),
        ),
        Command(
            id="figure",
            title="Make a figure",
            summary="A publication figure from a results table, as PNG, SVG and PDF.",
            input="table",
            params=_params("figure", FIGURE_TEXT),
            variants=_figure_variants(),
            column_defaults={"group": list(table_stats.GROUP_COLUMNS), "label": ["metric"]},
        ),
        Command(
            id="agreement",
            title="Agree with another measure",
            summary=f"Bland–Altman bias and limits, Lin's CCC and ICC, with {_CI} intervals.",
            input="table",
            params=_params("agreement", AGREEMENT_TEXT),
            outputs=_method_outputs(
                (*cli_methods.AGREEMENT_TABLES, *cli_methods.AGREEMENT_EXTRA_TABLES)
            ),
        ),
        Command(
            id="join",
            title="Add another table's columns",
            summary="A second table's values beside this one's, row by matching row.",
            input="table",
            params=_params("join", JOIN_TEXT),
        ),
        Command(
            id="validate",
            title="Score against ground truth",
            summary="Dice, F1, precision, recall and average precision against a ground truth.",
            input="labels",
            params=_params("validate", VALIDATE_TEXT),
            outputs=_method_outputs((*cli_methods.VALIDATE_TABLES, *cli_methods.BATCH_TABLES)),
        ),
        Command(
            id="project",
            title="Export panels",
            summary="Projection panels of one stack, with a scale bar, as PNG, SVG and PDF.",
            input="stack",
            params=_params("project", PROJECT_TEXT),
        ),
        Command(
            id="render",
            title="3D render",
            summary="A 3D render of one stack's thresholded channel, and optionally its mesh.",
            input="stack",
            params=_params("render", RENDER_TEXT),
        ),
    ]


def variant_problem(kind: str, variant: str | None) -> str | None:
    """Why ``variant`` is not one of ``kind``'s (None when it is, or when the command
    has none and none is given)."""
    names = list(cli_figures.KINDS) if kind == "figure" else []
    if variant is None and not names:
        return None
    if variant in names:
        return None
    if not names:
        return f"{kind} takes no kind"
    return f"{kind} needs a kind, one of {', '.join(names)}"


__all__ = [
    "COMMAND_KINDS",
    "Command",
    "CommandId",
    "Variant",
    "commands",
    "variant_problem",
]

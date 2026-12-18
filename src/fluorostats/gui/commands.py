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

from typing import Any, Literal, get_args

from pydantic import BaseModel

from .. import cli_figures, cli_methods, table_stats
from ..cli import cli as _cli
from ..cli_stats import POWER_OUTPUTS
from .command_text import (  # labels re-exported: callers import them from here
    AGREEMENT_TEXT,
    ANALYSIS_LABELS,
    CI_TEXT,
    FIGURE_TEXT,
    JOIN_TEXT,
    PANEL_LABELS,
    POWER_TEXT,
    PROJECT_TEXT,
    RENDER_TEXT,
    STATS_TEXT,
    VALIDATE_TEXT,
)
from .forms import Param, Text, click_params

CommandId = Literal[
    "stats", "power", "figure", "project", "render", "agreement", "validate", "join"
]
COMMAND_KINDS: tuple[str, ...] = get_args(CommandId)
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


# Each stats analysis's tables in words, in the order `table_stats.ANALYSES` writes them.
STATS_OUTPUT_TITLES: dict[str, tuple[str, ...]] = {
    "pairs": ("Every pair of conditions", "Across all conditions"),
    "omnibus": ("Across all conditions",),
    "welch": (ANALYSIS_LABELS["welch"],),
    "stratified": ("Within each stratum", "Pooled across strata (Stouffer)"),
    "srh": (ANALYSIS_LABELS["srh"],),
    "bootstrap": (
        f"Fold change of the medians, with {CI_TEXT} bootstrap intervals",
        f"Group means, with {CI_TEXT} bootstrap intervals",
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
    "validation_summary.csv": f"Mean scores, with {CI_TEXT} intervals",
    "validation_against.csv": "The other segmentation's scores",
    "validation_paired.csv": "Difference from the other segmentation",
    cli_methods.JOINED_TABLE: "The two tables, joined",
}


def _method_outputs(files: tuple[str, ...]) -> list[Output]:
    return [Output(file=f, title=METHOD_OUTPUT_TITLES[f]) for f in files]


def _power_outputs() -> list[Output]:
    return [
        Output(file=f, title=POWER_OUTPUT_TITLES[f]) for f in POWER_OUTPUTS if f.endswith(".csv")
    ]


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


def _stack_commands() -> list[Command]:
    """The commands that read one stack."""
    return [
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
            summary=f"Bland–Altman bias and limits, Lin's CCC and ICC, with {CI_TEXT} intervals.",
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
            outputs=_method_outputs((cli_methods.JOINED_TABLE,)),
        ),
        Command(
            id="validate",
            title="Score against ground truth",
            summary="Dice, F1, precision, recall and average precision against a ground truth.",
            input="labels",
            params=_params("validate", VALIDATE_TEXT),
            outputs=_method_outputs((*cli_methods.VALIDATE_TABLES, *cli_methods.BATCH_TABLES)),
        ),
        *_stack_commands(),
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
    "ANALYSIS_LABELS",
    "COMMAND_KINDS",
    "PANEL_LABELS",
    "Command",
    "CommandId",
    "Variant",
    "commands",
    "variant_problem",
]

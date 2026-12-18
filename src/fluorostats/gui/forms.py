"""Settings forms read from the command line: a `Param` per click option a GUI form
shows, its default, range and choices taken from the option itself, and only its
words (label, help, units) authored here, in `Text` tables kept beside each form.

Shared by the analysis catalog (`catalog`: the quant commands) and the table and
stack commands (`commands`: stats, power, figure, project, render).
"""

from __future__ import annotations

from typing import Any, Literal, NamedTuple

import click
from pydantic import BaseModel

# The rank test every comparison runs, spelt one way wherever the interface names it.
MANN_WHITNEY = "Mann–Whitney"

ParamKind = Literal[
    "number",
    "integer",
    "choice",
    "boolean",
    "text",
    "channel",
    "windows",
    "choices",  # several of the choices
    "numbers",  # a fixed count of numbers (``count``), e.g. a display range
    "column",  # one column of the input table
    "metric",  # one numeric column of the input table (a measure)
    "columns",  # several columns of the input table
    "metrics",  # several numeric columns of the input table
    "group",  # one value of the group column
    "color",  # a colour, as #rrggbb
    "filters",  # rows to keep, each "COLUMN=VALUE" of the input table
    "measure_filters",  # a measure's rows to keep for it alone, each "METRIC:COLUMN=VALUE"
    "order",  # groups of the group column in an order, comma-separated
    "file",  # a second input file (an image or stack), chosen in the library
    "table",  # a second input table (a CSV), chosen in the library
    "folder",  # a second input folder, chosen in the library
]


class Param(BaseModel):
    name: str
    label: str
    help: str
    kind: ParamKind
    default: Any = None
    # the slider's range: a convenience, which may be narrower than what is accepted
    min: float | None = None
    max: float | None = None
    # the lowest and highest values the command accepts (None: no bound); a typed
    # value may be anything between them, whatever the slider's range
    lowest: float | None = None
    highest: float | None = None
    # the value must be strictly above ``lowest`` / below ``highest`` (click's
    # ``min_open`` / ``max_open``, or a manifest's "positive number")
    lowest_open: bool = False
    highest_open: bool = False
    step: float | None = None
    unit: str | None = None
    choices: list[str] | None = None
    choice_labels: dict[str, str] | None = None
    advanced: bool = False
    invert: bool = False  # the CLI flag is the opposite of this switch (e.g. --no-overlays)
    count: int | None = None  # "numbers": how many
    # shown only when another setting holds a value: "<setting>=<value>"
    needs: str | None = None
    # the manifest object this setting is written under ("params", "seg"); None: the top level
    group: str | None = None
    # the command cannot run while this setting is unset (when it is shown): a click
    # argument or required option, or one an analysis it is shown for needs
    required: bool = False
    # set by where the form is opened (e.g. scoring a folder, not a file), never shown
    fixed: bool = False
    # a second input ("file") that is a folder when another setting holds a value
    folder_when: str | None = None
    # needed when the input table has more groups than this (e.g. power's reference)
    needed_above_groups: int | None = None
    # the command-line option it sets ("--stratum"), so that a refusal naming it can be
    # shown with the setting's label instead; None for an argument
    flag: str | None = None
    # a switch a run can be repeated with off and on (`sweeps.swept`): one that changes how
    # the same measures are found, so the two runs compare (a fit's background floor)
    sweep: bool = False


class Text(NamedTuple):
    """The words of one setting, and what its click option cannot say about it."""

    label: str
    help: str
    advanced: bool = False
    invert: bool = False
    unit: str | None = None
    # column / columns / metrics / group / channel / color / text: what a text option holds
    kind: ParamKind | None = None
    labels: dict[str, str] | None = None  # the choices in words
    needs: str | None = None
    # (min, max, step) of the slider when the option has no upper bound
    range: tuple[float, float, float | None] | None = None
    # needed whenever it is shown, though click does not require it (`Param.required`)
    required: bool = False
    fixed: bool = False
    folder_when: str | None = None
    needed_above_groups: int | None = None


THRESHOLD_LABELS = {
    "otsu": "Otsu (most images)",
    "li": "Li (fainter structures)",
    "isodata": "IsoData",
    "triangle": "Triangle (sparse signal)",
    "yen": "Yen",
    "mean": "Mean",
    "auto": "Choose automatically",
    "consensus": "Consensus of methods",
}
OPENING_LABELS = {
    "ball": "3D (below 3 slices)",
    "disk": "Per slice",
    "none": "Off",
}
ATTENUATION_LABELS = {
    "none": "Off",
    "max": "To the brightest slice",
    "first": "To the first slice",
    "mean": "To the average slice",
}

# The segmentation options quant3d, project and render share (`cli_options`).
SEGMENTATION_TEXT: dict[str, Text] = {
    "channel": Text(
        "Channel to measure",
        "Automatic uses the channel named green or 488 nm, else the only or second channel.",
        kind="channel",
    ),
    "threshold": Text("Signal threshold", "How bright counts as signal.", labels=THRESHOLD_LABELS),
    "threshold_scale": Text(
        "Sensitivity",
        "Multiplies the automatic threshold: below 1 counts fainter voxels as signal.",
    ),
    "min_size": Text(
        "Ignore specks smaller than",
        "Objects with fewer voxels are removed as noise.",
        unit="voxels",
    ),
    "sigma": Text("Smoothing", "Gaussian blur before thresholding, in pixels.", True, unit="px"),
    "bg_radius": Text(
        "Uneven background correction",
        "A white top-hat's disk radius in pixels: set it above the radius of the largest "
        "object. 0 turns it off. Recommended for confocal.",
        True,
        unit="px",
    ),
    "opening": Text(
        "Speck removal",
        "Clean-up after thresholding: 3D removes structures thinner than 3 slices; per slice removes specks within each slice.",
        True,
        labels=OPENING_LABELS,
    ),
    "attenuation_correction": Text(
        "Correct for dimming with depth",
        "Deep slices of a thick sample come out dimmer. Brightens every slice to the same "
        "average before thresholding, so deep cells are not lost. Changes the results.",
        True,
        labels=ATTENUATION_LABELS,
    ),
    "bg_radius_um": Text(
        "Background correction radius",
        "Radius of the uneven background correction: removes haze around each object, slice "
        "by slice; set it above the radius of the largest object. In µm, or in pixels from the "
        "menu beside the value. Without a calibration, in pixels. 0 turns it off. Changes the "
        "results.",
        True,
        unit="µm",
        range=(0.0, 50.0, 0.5),
    ),
    "min_size_um3": Text(
        "Ignore specks smaller than (volume)",
        "Objects smaller than this are removed as noise: a volume in the sample, so it holds "
        "at any magnification, or a voxel count from the menu beside the value. Without a "
        "calibration, in voxels. At 0 the limit in voxels applies.",
        unit="µm³",
        range=(0.0, 500.0, 5.0),
    ),
    "local_block_um": Text(
        "Local threshold",
        "For uneven signal, such as dense nuclei or a deep spheroid: signal counts only where "
        "it is also brighter than its surroundings, averaged over about this distance. "
        "Without a calibration, in pixels. 0 turns it off. Changes the results.",
        True,
        unit="µm",
        range=(0.0, 100.0, 1.0),
    ),
    "noise_guard": Text(
        "Guard against a threshold in the noise",
        "In a mostly empty field the threshold can land in the background's noise and find "
        "thousands of specks. When it lies that low, it is raised just far enough that the "
        "pieces could all be objects of the size limit, and the run's notes say so. Changes "
        "the results only then.",
        True,
    ),
    "channel_is_labels": Text(
        "The channel is a label image (each object numbered)",
        "For a segmenter's label image or a class image (0 is background, 1, 2 ... the "
        "objects or classes): every value above 0 is measured as signal, with no smoothing "
        "or threshold. Leave off for a picture. A channel of exactly two values is read as "
        "a mask either way.",
    ),
}


# ``--workers``, which every analysis command takes (`cli_measure.workers_option`).
WORKERS_TEXT = Text(
    "Stacks at once",
    "How many stacks are analysed at the same time, each in its own process: Automatic "
    "lets the processors, the number of stacks and the memory decide; 1 runs them one "
    "after another. Results do not depend on it.",
    True,
    kind="choice",
    labels={"auto": "Automatic", "1": "1", "2": "2", "4": "4", "8": "8"},
)


def option_default(p: click.Parameter) -> Any:
    """An option's default as the GUI shows it: a list for a repeatable option, None
    when it has none (click's unset marker)."""
    d = p.default
    if p.multiple:
        return list(d) if isinstance(d, (tuple, list)) else []
    if isinstance(d, tuple):
        return list(d)
    return d if isinstance(d, (bool, int, float, str)) else None


def _accepted(p: click.Parameter) -> dict[str, Any]:
    """The values an option accepts, as its click range type states them."""
    return {
        "lowest": getattr(p.type, "min", None),
        "highest": getattr(p.type, "max", None),
        "lowest_open": getattr(p.type, "min_open", False),
        "highest_open": getattr(p.type, "max_open", False),
    }


def _number(p: click.Parameter, t: Text, common: dict[str, Any]) -> Param:
    integer = isinstance(p.type, click.types.IntParamType)
    accepted = _accepted(p)
    lo, hi, step = t.range or (accepted["lowest"], accepted["highest"], None)
    kind: ParamKind = "numbers" if p.nargs > 1 else ("integer" if integer else "number")
    count = p.nargs if p.nargs > 1 else None
    return Param(
        kind=kind,
        default=option_default(p),
        min=lo,
        max=hi,
        **accepted,
        step=step,
        count=count,
        **common,
    )


def click_param(p: click.Parameter, t: Text) -> Param:
    """The form setting of one click option, worded by ``t``."""
    common: dict[str, Any] = {
        "name": p.name,
        "label": t.label,
        "help": t.help,
        "advanced": t.advanced,
        "unit": t.unit,
        "needs": t.needs,
        "required": t.required or bool(getattr(p, "required", False)),
        "fixed": t.fixed,
        "folder_when": t.folder_when,
        "needed_above_groups": t.needed_above_groups,
        "flag": next((o for o in p.opts if o.startswith("--")), None)
        if isinstance(p, click.Option)
        else None,
    }
    if t.kind == "choice" and t.labels:  # a text option offered as its usual values
        return Param(
            kind="choice",
            default=option_default(p),
            choices=list(t.labels),
            choice_labels=t.labels,
            **common,
        )
    if t.kind is not None:
        return Param(kind=t.kind, default=option_default(p), **_accepted(p), **common)
    if isinstance(p.type, click.Choice):
        choices = [str(c) for c in p.type.choices]
        kind: ParamKind = "choices" if p.multiple else "choice"
        return Param(
            kind=kind,
            default=option_default(p),
            choices=choices,
            choice_labels=t.labels,
            **common,
        )
    if isinstance(p, click.Option) and p.is_flag:
        value = option_default(p)  # click's unset marker reads as None, i.e. off
        default = (not value) if t.invert else bool(value)
        return Param(kind="boolean", default=default, invert=t.invert, **common)
    if isinstance(p.type, (click.types.IntParamType, click.types.FloatParamType)):
        return _number(p, t, common)
    return Param(kind="text", default=option_default(p), **common)


def click_params(command: click.Command, text: dict[str, Text]) -> list[Param]:
    """The form for ``command``: its options that ``text`` words, in the command's
    order (the input, output and --overwrite are set by the GUI itself)."""
    return [click_param(p, text[p.name]) for p in command.params if p.name in text]


__all__ = [
    "OPENING_LABELS",
    "SEGMENTATION_TEXT",
    "THRESHOLD_LABELS",
    "WORKERS_TEXT",
    "Param",
    "ParamKind",
    "Text",
    "click_param",
    "click_params",
    "option_default",
]

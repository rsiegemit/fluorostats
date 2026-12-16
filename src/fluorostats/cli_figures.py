"""``fluorostats figure``: publication panels from a results table, and what the
figure commands (``figure``, ``project``, ``render``) share.

Each kind of figure is one library function (`plots`, `pubfig`) chosen by name in
:data:`KINDS`; this module only maps options onto it and writes the figure as PNG,
PDF and SVG in the chosen `pubfig` theme. An option left out takes the library
function's own default, read from its signature (`library_default`), so the CLI
restates no default. Every command prints one ``Wrote <path>`` line per file.
"""

from __future__ import annotations

import inspect
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import cast

import click
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.axes import Axes
from matplotlib.figure import Figure

from . import (
    cli_options,
    cli_paths,
    figure_fit,
    measures,
    plots,
    preprocess,
    pubfig,
    report,
    stats_plots,
    table_stats,
)
from . import io as iq_io
from .colors import board_colors
from .natural_order import natural_sorted, run_order
from .table_io import read_table

# The formats every figure command writes, each at the theme's savefig.dpi.
FORMATS = ("png", "pdf", "svg")


def library_default(func: Callable, param: str):
    """The default of ``func``'s parameter ``param``: the one definition of the
    defaults the figure commands show and use."""
    return inspect.signature(func).parameters[param].default


def use_style(style: str, font_scale: float) -> None:
    """Draw in the `pubfig` theme ``style`` from matplotlib's defaults, so a figure
    does not depend on a theme set earlier in the process (REU-4)."""
    plt.rcdefaults()
    pubfig.apply_style(style, font_scale)


def figure_paths(out_dir: Path, stem: str) -> list[Path]:
    """``<out_dir>/<stem>.<ext>`` for each of :data:`FORMATS`."""
    return [out_dir / f"{stem}.{ext}" for ext in FORMATS]


def echo_written(paths: Iterable[Path]) -> None:
    """One ``Wrote <path>`` line per file written (the GUI follows these lines)."""
    for path in paths:
        click.echo(f"Wrote {path}")


def write_figure(fig: Figure, out_dir: Path, stem: str) -> None:
    """Save ``fig`` as each of :data:`FORMATS` (`pubfig.save_figure`) and name the files."""
    paths = figure_paths(out_dir, stem)
    pubfig.save_figure(fig, dict.fromkeys(paths))
    echo_written(paths)


def figure_of(ax: Axes) -> Figure:
    """The figure a library renderer drew its axis in."""
    return cast(Figure, ax.figure)


def finish_run(out_dir: Path, tool: str, params: dict, nested: dict, previous: list[Path]):
    """Record the run (last: it replaces the "incomplete" marker), name it, and name
    the earlier outputs removed and not written again."""
    echo_written([report.write_run_config(out_dir, params, nested, tool=tool)])
    for line in report.stale_notices(previous):
        click.echo(line)


def load_stack(path: Path) -> tuple[np.ndarray, dict]:
    """`io.load_volume` with an unreadable file reported as an error, not a traceback."""
    try:
        return iq_io.load_volume(path)
    except iq_io.READ_ERRORS + (NotImplementedError,) as e:
        raise click.ClickException(f"cannot read {path}: {e}") from e


def channel_index(meta: dict, n_channels: int, value: str | None, option: str) -> int:
    """The channel an option names (index or name substring; None: the green-dye
    rule of quant3d, `preprocess.green_channel_index`); a bad one is a usage error."""
    try:
        return preprocess.green_channel_index(
            meta["channel_names"], n_channels, cli_options.parse_channel(value)
        )
    except ValueError as e:
        raise click.UsageError(f"{option}: {e}") from e


# ---------------------------------------------------------------------------
# figure kinds
# ---------------------------------------------------------------------------


def _need(df: pd.DataFrame, cols: Iterable[str], numeric: Iterable[str] = ()) -> None:
    """Refuse columns the table lacks, or holds no numbers in, naming its columns."""
    numeric = list(numeric)
    missing = [c for c in [*cols, *numeric] if c not in df.columns]
    if missing:
        raise click.UsageError(
            f"column(s) {', '.join(missing)} not in the table; its columns: "
            f"{', '.join(map(str, df.columns))}"
        )
    text = [c for c in numeric if not pd.api.types.is_numeric_dtype(df[c])]
    if text:
        raise click.UsageError(f"column(s) {', '.join(text)} must hold numbers")


def _colors(given: str | None) -> dict[str, str]:
    """``--colors`` ("A=#5e5a54, B=#3584c9") as group -> colour; empty when unset."""
    return cli_options.parse_colors(given)


def _groups(df: pd.DataFrame, o: dict) -> tuple[pd.DataFrame, list[str], dict]:
    """The rows of the groups drawn, their order (``--order``, else the board's,
    `natural_order.run_order`) and their colours (any ``--colors`` given, else the board's
    in that order, `colors.board_colors`, the ``--control`` group in grey)."""
    if not o["metric"]:
        raise click.UsageError("--metric is required: the column(s) to plot")
    group = o["group"]
    _need(df, [group], numeric=o["metric"])
    df = df[df[group].notna()].assign(**{group: lambda d: d[group].astype(str)})
    present = natural_sorted(df[group].unique())  # "Day 2" before "Day 14"
    control = o["control"]
    order = cli_options.split_items(o["order"]) if o["order"] else run_order(present, control)
    unknown = [g for g in [*order, *([control] if control else [])] if g not in present]
    if unknown:
        raise click.UsageError(
            f"--order/--control: no group {', '.join(unknown)} in column {group}; "
            f"its groups: {', '.join(present)}"
        )
    return df[df[group].isin(order)], order, board_colors(order, control, _colors(o["colors"]))


def _heatmap(df, o, title, figsize):
    _need(df, [o["rows"]], numeric=[o["value"]])
    fig = stats_plots.effect_size_heatmap(
        df,
        row_col=o["rows"],
        col_col=o["columns"],
        value_col=o["value"],
        sig_col=o["sig"],
        title=title,
        figsize=figsize,
    )
    return [("heatmap", fig)]


def _forest(df, o, title, figsize):
    values = [o["value"], o["low"], o["high"]]
    _need(df, [o["label"]], numeric=values)
    log = not o["linear"]
    if log and (df[values] <= 0).any().any():
        raise click.UsageError("a log axis needs values above 0: pass --linear")
    fig = stats_plots.forest_plot(
        df,
        label_col=o["label"],
        center_col=o["value"],
        lo_col=o["low"],
        hi_col=o["high"],
        reference=o["reference"],
        log_scale=log,
        title=title,
        figsize=figsize,
    )
    return [("forest", fig)]


def _lollipop(df, o, title, figsize):
    whiskers = [o["low"], o["high"]] if {o["low"], o["high"]} <= set(df.columns) else []
    _need(df, [o["label"]], numeric=[o["value"], *whiskers])
    df = df.dropna(subset=[o["value"]])
    labels = df[o["label"]].astype(str).tolist()
    colors = board_colors(dict.fromkeys(labels), None, _colors(o["colors"]))
    fig, ax = plt.subplots(figsize=figsize or (6, max(2, 0.4 * len(df))))
    pubfig.lollipop(
        ax,
        labels,
        df[o["value"]].tolist(),
        colors=[colors[label] for label in labels],
        los=df[whiskers[0]].tolist() if whiskers else None,
        his=df[whiskers[1]].tolist() if whiskers else None,
        highlight=None,
    )
    ax.set_xlabel(measures.label(o["value"]))
    if title:
        ax.set_title(title)
    pubfig.tight_layout(fig)
    return [("lollipop", fig)]


def _scaled(df: pd.DataFrame, o: dict) -> pd.DataFrame:
    """``df`` with the metrics as percentages when ``--percent`` asks (fractions, ×100)."""
    return df.assign(**{m: df[m] * 100 for m in o["metric"]}) if o["percent"] else df


def _ylabel(o: dict, metric: str) -> str:
    """A metric's axis title: ``--ylabel``, else the board's name of the measure with its
    unit (`measures`), in % when ``--percent`` draws it so."""
    if o["ylabel"]:
        return o["ylabel"]
    if o["percent"]:
        return measures.with_unit(measures.label(metric), "%")
    return measures.axis_title(metric, percent=False)


def _strip(df, o, title, figsize):
    df, order, palette = _groups(df, o)
    df = _scaled(df, o)
    out = []
    for metric in o["metric"]:
        ax = plt.subplots(figsize=figsize)[1] if figsize else None
        ax = stats_plots.condition_strip(
            df, o["group"], metric, ax=ax, palette=palette, order=order, center=o["center"]
        )
        ax.set_xlabel(o["xlabel"] or measures.label(o["group"]))
        ax.set_ylabel(_ylabel(o, metric))
        figure_fit.thousands(ax.yaxis)
        ax.set_title(title or measures.label(metric))  # titled by the measure, as the board
        fig = figure_of(ax)
        pubfig.tight_layout(fig)
        # names that would run into each other are wrapped or angled; names that fit stay as drawn
        if figure_fit.fit_names(fig, ax):
            pubfig.tight_layout(fig)
        out.append((f"strip_{report.safe_name(metric)}", fig))
    return out


def _box(df, o, title, figsize):
    df, order, palette = _groups(df, o)
    df = _scaled(df, o)
    out = []
    for metric in o["metric"]:
        fig = plots.boxplot_by_condition(
            df,
            metric,
            ylabel=_ylabel(o, metric),
            group_col=o["group"],
            order=order,
            palette=palette,
            title=title,
            figsize=figsize,
        )
        # the group axis takes the group column's name, as the strip's does
        name = o["xlabel"] or measures.label(o["group"])
        ax = fig.axes[0]
        axis = ax.yaxis if len(order) >= figure_fit.ROWS_FROM else ax.xaxis
        said = axis.get_label_text()  # the words every name started with, if cut off
        axis.set_label_text(f"{name}: {said}" if said else name)
        out.append((f"box_{report.safe_name(metric)}", fig))
    return out


def _drawn_counts(df: pd.DataFrame, o: dict) -> dict[str, dict[str, int]]:
    """Per measure, the values each group drew (the dots of its strip or box, in the order
    drawn): the n a figure's Methods states, from the table as it was drawn."""
    df, order, _ = _groups(df, o)
    return {
        m: {g: int(df.loc[df[o["group"]] == g, m].notna().sum()) for g in order}
        for m in o["metric"]
    }


def _modality(df, o, title, figsize):
    df, order, palette = _groups(df, o)
    df = _scaled(df, o)
    _need(df, [o["modality"]])
    fig = stats_plots.modality_panel(
        df,
        list(o["metric"]),
        modality_col=o["modality"],
        group_col=o["group"],
        figsize=figsize,
        title=title,
        order=order,
        palette=palette,
    )
    return [("modality", fig)]


_HEAT, _FOREST, _MODALITY = (
    stats_plots.effect_size_heatmap,
    stats_plots.forest_plot,
    stats_plots.modality_panel,
)
_CI = {
    "label": (_FOREST, "label_col"),
    "value": (_FOREST, "center_col"),
    "low": (_FOREST, "lo_col"),
    "high": (_FOREST, "hi_col"),
}
_GROUPED: dict = {
    "group": (_MODALITY, "group_col"),
    "metric": None,
    "order": None,
    "colors": None,
    "control": None,
    "percent": None,
}
_AXES = {"xlabel": None, "ylabel": None}

# Figure kinds by name: the drawing function and the options it takes, each with the
# library (function, parameter) whose default it falls back on (None: no default).
KINDS: dict[str, tuple[Callable, dict]] = {
    "heatmap": (
        _heatmap,
        {
            "rows": (_HEAT, "row_col"),
            "columns": (_HEAT, "col_col"),
            "value": (_HEAT, "value_col"),
            "sig": (_HEAT, "sig_col"),
        },
    ),
    "forest": (_forest, {**_CI, "reference": (_FOREST, "reference"), "linear": None}),
    "lollipop": (_lollipop, {**_CI, "colors": None}),
    "strip": (_strip, {**_GROUPED, **_AXES, "center": (stats_plots.condition_strip, "center")}),
    "box": (_box, {**_GROUPED, **_AXES}),
    "modality": (_modality, {**_GROUPED, "modality": (_MODALITY, "modality_col")}),
}

# The kinds that draw each sample of a group as a dot: their record states how many each group drew.
_COUNTED = ("strip", "box")

# The options naming a table column (checked against the table whenever given).
_COLUMN_OPTIONS = ("rows", "columns", "value", "sig", "label", "low", "high", "group", "modality")


def _resolve(kind: str, given: dict) -> dict:
    """The kind's options: each given one, else its library default; refuses an
    option the kind does not take."""
    takes = KINDS[kind][1]
    stray = [name for name, v in given.items() if v not in (None, (), False) and name not in takes]
    if stray:
        flags = ", ".join(f"--{name}" for name in stray)
        raise click.UsageError(f"figure {kind} does not take {flags}")
    return {
        name: library_default(*src) if given[name] in (None, ()) and src else given[name]
        for name, src in takes.items()
    }


def _read_table(table: Path, where: tuple[str, ...] = ()) -> pd.DataFrame:
    """The table, only its rows matching every ``--where`` (`table_stats.load_table`)."""
    try:
        df = read_table(table)
    except ValueError as e:  # pandas' parser and decoding errors are ValueErrors
        raise click.ClickException(f"cannot read {table} as a CSV table: {e}") from e
    if not where:
        return df
    try:
        return table_stats.load_table(table, where)
    except ValueError as e:
        raise click.UsageError(str(e)) from e


def _taking(name: str) -> str:
    """The kinds that take option ``name`` and the library default each falls back
    on, for --help (so the help restates no default)."""
    kinds_by_default: dict = {}
    for kind, (_, takes) in KINDS.items():
        if name in takes:
            default = library_default(*takes[name]) if takes[name] else None
            kinds_by_default.setdefault(default, []).append(kind)
    return "; ".join(
        "/".join(kinds) + ("" if default is None else f": default {default}")
        for default, kinds in kinds_by_default.items()
    )


def _option(name: str, text: str, **kwargs):
    """An option of some kinds, its help naming them and their defaults."""
    kwargs.setdefault("default", None)
    return click.option(f"--{name}", help=f"{text} [{_taking(name)}]", **kwargs)


def _col(name: str, text: str):
    return _option(name, f"Column of {text}", metavar="COLUMN")


@click.command("figure")
@click.argument("kind", type=click.Choice(list(KINDS)))
@click.argument("table", type=click.Path(exists=True, dir_okay=False))
@click.option("--output", "output_dir", required=True, type=click.Path(), help="Output folder")
@_col("group", "the groups")
@_option(
    "metric",
    "Column to plot by group, repeatable: one figure per metric (strip, box) or one "
    "panel column each (modality); required",
    multiple=True,
    metavar="COLUMN",
)
@_option(
    "order",
    "Groups to draw, comma-separated, in order; quote a name holding a comma "
    "(default: all, sorted; a base before its doses)",
)
@_option(
    "colors",
    "Group colours, comma-separated GROUP=#RRGGBB (default: the board's, in order)",
    metavar="GROUP=COLOR",
)
@_option("control", "The control group, drawn in grey as on the board", metavar="GROUP")
@_option(
    "percent",
    "Draw the metric(s) ×100, as percentages (for fractions in 0-1)",
    is_flag=True,
    default=False,
)
@_option(
    "center",
    "The bar across each group: its median or its mean",
    type=click.Choice(["median", "mean"]),
)
@_option("xlabel", "Group axis title (default: the group column's name)")
@_option("ylabel", "Y-axis title (default: the metric's name and unit)")
@cli_options.where_option("Draw")
@_col("modality", "the staining modality, one panel row each")
@_col("rows", "the heatmap rows")
@_col("columns", "the heatmap columns (absent from the table: one column)")
@_col("value", "the effect size or estimate")
@_col("sig", "booleans starring a heatmap cell (used if present)")
@_col("label", "the row labels")
@_col("low", "the lower CI bound (lollipop: whiskers if both bounds are present)")
@_col("high", "the upper CI bound")
@_option("reference", "Reference line", type=float)
@_option("linear", "Linear x axis (default: log)", is_flag=True, default=False)
@click.option("--title", default=None, help="Figure title")
@click.option("--width", type=click.FloatRange(min=0, min_open=True), help="Width in inches")
@click.option("--height", type=click.FloatRange(min=0, min_open=True), help="Height in inches")
@cli_options.style_options
@cli_options.overwrite_option
def figure(
    kind, table, output_dir, where, title, width, height, style, font_scale, overwrite, **given
):
    """Draw a publication figure from a results table (CSV).

    KIND: heatmap (effect sizes, metric x stratum, e.g. contrasts.csv), forest
    (estimates with CI), lollipop (estimates as dots), strip or box (a metric by
    group, every replicate shown) or modality (metrics x staining modality).
    Writes <kind>.png/.pdf/.svg (strip and box: <kind>_<metric>.*) and
    run_config.json.
    """
    table_path = Path(table)
    out = cli_paths.output_apart(table_path, Path(output_dir))
    if (width is None) != (height is None):
        raise click.UsageError("give --width and --height together")
    figsize = (width, height) if width else None
    opts = _resolve(kind, given)
    df = _read_table(table_path, where)
    _need(df, [given[c] for c in _COLUMN_OPTIONS if given[c] is not None], given["metric"])
    use_style(style, font_scale)
    figures = KINDS[kind][0](df, opts, title, figsize)
    owned = [p for k in KINDS for ext in FORMATS for p in out.glob(f"{k}*.{ext}")]
    previous = cli_paths.claim_folder(out, "figure", owned, overwrite)
    report.mark_output_dir(out, "figure")
    for stem, fig in figures:
        write_figure(fig, out, stem)
    params = {"kind": kind, "table": table_path.resolve(), "output_dir": out.resolve()}
    params.update(title=title, width=width, height=height, style=style, font_scale=font_scale)
    nested = {"options": opts, "where": list(where)}
    if kind in _COUNTED:
        nested["n_per_group"] = _drawn_counts(df, opts)
    finish_run(out, "figure", params, nested, previous)

"""Comparison plots grouped by experimental condition, with replicate support.

Type, colours and frames come from the active `pubfig` theme (the CLI draws in
``pubfig.apply_style("house")``), so these plots share the one figure style;
nothing here sets a font size or weight of its own.
"""

from __future__ import annotations

from itertools import combinations
from pathlib import Path

import matplotlib
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import figure_fit, measures, pubfig, stats
from .colors import INK, PAPER, REFERENCE_LINE, board_colors
from .natural_order import natural_sorted, run_order
from .pubfig import PALETTE, save_figure, tight_layout

# A box needs this many values to say more than its dots; a condition with fewer is drawn
# as its dots and its mean, as the board draws every condition.
_BOX_MIN_N = 5
# An error bar needs this many values; with fewer the spread is not worth a whisker.
_SEM_MIN_N = 3
# The widest a one-measure figure runs: a journal's two-column width (the board's too).
_MAX_WIDTH_IN = pubfig.COLUMN_MM["two"] / pubfig.MM_PER_INCH
# Each condition's height when the conditions are listed in rows, in inches.
_ROW_IN = pubfig.ROW_IN
# The room a rows figure keeps for its title and value axis, in inches.
_ROWS_FRAME_IN = 1.4
# A rows figure's width, and a rows summary panel's, in inches.
_ROWS_WIDTH_IN, _PANEL_ROWS_WIDTH_IN = 6.0, 3.6
# matplotlib 3.10 lays a box plot on its side by ``orientation`` (``vert`` before it).
_MPL_ORIENTATION = tuple(int(p) for p in matplotlib.__version__.split(".")[:2]) >= (3, 10)
# Half the width of the line marking a condition's mean, in condition spacings.
_MEAN_HALF = 0.25
# The gap between a summary panel's title and its panels, in inches.
_TITLE_GAP_IN = 0.15
# The resolution of a run's box, bar and summary PNGs: the publication one every figure a
# run writes takes (`pubfig.EXPORT_DPI`), so their type prints alike.
PNG_DPI = pubfig.EXPORT_DPI
# The most pixels a summary panel's PNG holds: one of many conditions and measures is
# saved at a lower resolution so it stays an image a viewer opens (PIL refuses past ~89 MP).
_SUMMARY_MAX_PIXELS = 40_000_000


# ---------------------------------------------------------------------------
# Shared per-condition statistics
# ---------------------------------------------------------------------------


def _group_stats(df: pd.DataFrame, metric: str, conditions: list[str]):
    """Per-condition (data, means, sems) for *metric*.

    Returns three parallel lists aligned to *conditions*: the raw dropped-NA
    value arrays, the means and the SEMs, NaN where undefined (`stats.describe`).
    """
    data = []
    means = []
    sems = []
    for c in conditions:
        vals = df.loc[df["condition"] == c, metric].dropna().values
        d = stats.describe(vals)
        data.append(vals)
        means.append(d["mean"])
        sems.append(d["sem"])
    return data, means, sems


def _in_rows(conditions: list) -> bool:
    """Whether the conditions are listed in rows (past eight, as the board does)."""
    return len(conditions) >= figure_fit.ROWS_FROM


def _put(rows: bool, at, values):
    """``(x, y)`` of marks at category positions ``at`` with ``values``: the categories
    across the x axis, or down the y axis when they are listed in rows."""
    return (values, at) if rows else (at, values)


def _jitter(rng: np.random.Generator, n: int) -> np.ndarray:
    """``n`` offsets in ±0.05, the one jitter of every strip of points."""
    return rng.uniform(-0.05, 0.05, n)


def _jittered_points(ax, x, data, rows: bool = False, colors=None) -> None:
    """Each condition's values as dots spread ±0.05 around its ``x`` (seeded, so a rerun
    draws the same figure): black, or in ``colors`` (one per condition) edged in ink."""
    rng = np.random.default_rng(42)
    for i, (xi, d) in enumerate(zip(x, data)):
        look = (
            {"color": INK, "alpha": 0.7}
            if colors is None
            else {"color": colors[i], "edgecolors": PALETTE["ink"], "linewidths": 0.4}
        )
        ax.scatter(
            *_put(rows, np.full(len(d), xi) + _jitter(rng, len(d)), d), s=20, zorder=3, **look
        )


def _mean_line(ax, at: float, mean: float, rows: bool) -> None:
    """A condition's mean as a short ink line across its dots."""
    ax.plot(
        *_put(rows, [at - _MEAN_HALF, at + _MEAN_HALF], [mean, mean]),
        color=PALETTE["ink"],
        lw=2,
        zorder=4,
        gid="mean",
    )


def _floor(data) -> float:
    """The lowest an error bar may reach: 0 for a measure with no value below 0 (a count,
    a share, a length), else no floor."""
    values = [v for d in data for v in d]
    return 0.0 if values and min(values) >= 0 else -np.inf


def _whiskers(data, means, sems) -> np.ndarray:
    """Each condition's (below, above) error-bar lengths: its SEM, none (NaN) under
    `_SEM_MIN_N` values, the lower one held at the measure's floor (`_floor`)."""
    floor = _floor(data)
    sem = np.array([s if len(d) >= _SEM_MIN_N else np.nan for d, s in zip(data, sems)])
    below = np.minimum(sem, np.asarray(means, dtype=float) - floor)
    return np.vstack([below, sem])


def _bars_with_points(ax, x, data, means, sems, colors, rows: bool = False) -> None:
    """Mean ± SEM bars with every replicate value on top: the one bar style of
    `bar_mean_sem` and `summary_panel` (no whisker under three values, none below the
    measure's floor)."""
    draw = ax.barh if rows else ax.bar
    err = {"xerr" if rows else "yerr": _whiskers(data, means, sems)}
    draw(
        x,
        means,
        0.6,
        color=colors,
        edgecolor=INK,
        linewidth=0.8,
        capsize=4,
        error_kw={"linewidth": 1.2},
        **err,
    )
    _jittered_points(ax, x, data, rows)
    _zero_base(ax, rows, data, means)


def _zero_base(ax, rows: bool, data, means) -> None:
    """Stand bars on their 0: a value axis that starts at 0 when no value or mean is below
    it, else an ink line at 0, the condition names staying below the lowest bar."""
    values = [v for d in data for v in d] + [m for m in means if np.isfinite(m)]
    if values and min(values) >= 0:
        (ax.set_xlim if rows else ax.set_ylim)(0, None)
    else:
        (ax.axvline if rows else ax.axhline)(0.0, color=INK, lw=0.8, zorder=1, gid="zero")


def _from_zero(ax, rows: bool, data) -> None:
    """Start the value axis at 0 when no value is below it, as the board's axis does (a
    share, a count, a density alike); a measure with values below 0 keeps its range."""
    values = np.concatenate([np.asarray(d, dtype=float) for d in data]) if data else np.array([])
    if values.size and values.min() >= 0:
        (ax.set_xlim if rows else ax.set_ylim)(0, None)


def _title(ax, title: str | None) -> None:
    """Title the plot only with a ``title`` asked for: a saved per-measure figure is named
    by its file and the Figures list, and its value axis names the measure."""
    ax.set_title(title or "")


def _colors_for(conditions: list, palette: dict | None, control: str | None = None) -> list:
    """Each condition's colour: its ``palette`` entry, else the board's for its place in
    ``conditions`` (`colors.board_colors`: the ``control`` grey, the others in turn)."""
    return list(board_colors(conditions, control, palette).values())


def _order(df: pd.DataFrame, col: str, order: list | None, control: str | None) -> list:
    """The groups drawn, left to right: ``order``, else the run's order (`run_order`)."""
    return list(order) if order is not None else run_order(df[col].dropna().unique(), control)


def _size(conditions: list, per_condition_in: float) -> tuple[float, float]:
    """A one-measure figure's size: up to eight conditions across, each ``per_condition_in``
    wide, within a journal's two-column width; past eight, one row each."""
    n = len(conditions)
    if _in_rows(conditions):
        return _ROWS_WIDTH_IN, _ROWS_FRAME_IN + n * _ROW_IN
    return min(_MAX_WIDTH_IN, max(4.0, n * per_condition_in)), 5.0


def _category_axis(ax, conditions: list, rows: bool, first: int = 0) -> None:
    """Name the conditions at positions ``first``, ``first + 1``, …: across the x axis, or
    one per row down the y axis (the first on top), cut so they stay apart."""
    at = range(first, first + len(conditions))
    names = [str(c) for c in conditions]
    if not rows:
        ax.set_xticks(at, names)
        return
    shown, said = figure_fit.short_names(names, figure_fit.ROW_CHARS)
    ax.set_yticks(at, shown)
    ax.set_ylim(first + len(conditions) - 0.5, first - 0.5)
    figure_fit.name_axis(ax.yaxis, said)


def _value_axis(ax, rows: bool, label: str) -> None:
    """Title the value axis (the y axis, or x when the conditions are in rows) and write
    its numbers with thousands separators."""
    axis = ax.xaxis if rows else ax.yaxis
    axis.set_label_text(label)
    figure_fit.thousands(axis)


def _fit(fig, axes) -> None:
    """Lay the figure out, then wrap or angle names under the plots that run into each
    other (`figure_fit.fit_names`), thin numbers that touch along an x value axis
    (`figure_fit.fit_value_ticks`), and lay it out again."""
    tight_layout(fig)
    names = [figure_fit.fit_names(fig, ax) for ax in axes]
    numbers = [figure_fit.fit_value_ticks(fig, ax) for ax in fig.axes if ax.get_visible()]
    if any(names + numbers):
        tight_layout(fig)


def as_percent(df: pd.DataFrame, metrics: list[str]) -> tuple[pd.DataFrame, dict[str, str]]:
    """``df`` with each share among ``metrics`` (a measure the board shows in %,
    `measures.is_share`) as a percentage, and those metrics' axis labels, which say "%"."""
    shown = [m for m in metrics if measures.is_share(m) and m in df.columns]
    return df.assign(**{m: df[m] * 100 for m in shown}), {m: measures.axis_title(m) for m in shown}


# ---------------------------------------------------------------------------
# Single-metric plots
# ---------------------------------------------------------------------------


def _boxes(ax, data, colors, rows: bool) -> None:
    """A box for each condition (black dots on it) when every one has `_BOX_MIN_N` values
    or more, else each condition's dots and mean in its colour, as the board draws them:
    one style for every condition of a figure (positions 1, 2, …)."""
    every = all(len(d) >= _BOX_MIN_N for d in data if len(d))
    big = [i for i, d in enumerate(data) if every and len(d) >= _BOX_MIN_N]
    if big:
        median = {"color": PALETTE["ink"], "linewidth": 1.5}
        side = (
            ({"orientation": "horizontal"} if _MPL_ORIENTATION else {"vert": False}) if rows else {}
        )
        bp = ax.boxplot(
            [data[i] for i in big],
            positions=[i + 1 for i in big],
            patch_artist=True,
            widths=0.5,
            showfliers=False,
            medianprops=median,
            **side,
        )
        for patch, i in zip(bp["boxes"], big):
            patch.set_facecolor(colors[i])
            patch.set_alpha(0.6)
        _jittered_points(ax, [i + 1 for i in big], [data[i] for i in big], rows)
    small = [i for i, d in enumerate(data) if len(d) and i not in big]
    _jittered_points(
        ax, [i + 1 for i in small], [data[i] for i in small], rows, [colors[i] for i in small]
    )
    for i in small:
        _mean_line(ax, i + 1, float(np.mean(data[i])), rows)


def boxplot_by_condition(
    df: pd.DataFrame,
    metric: str,
    out_path: Path | None = None,
    ylabel: str | None = None,
    *,
    group_col: str = "condition",
    order: list | None = None,
    palette: dict | None = None,
    title: str | None = None,
    figsize: tuple[float, float] | None = None,
    angled: bool = False,
    control: str | None = None,
    dpi: int = PNG_DPI,
) -> plt.Figure:
    """Boxplot of *metric* grouped by ``group_col``, with individual data points.

    ``order`` lists the groups drawn, left to right (default: every group in the run's
    order, `natural_order.run_order`: 2 before 10, 10 nM before 1 µM, a base gel before
    its doses); ``palette`` maps groups to their colours (any other group: the board's,
    `colors.board_colors`, the ``control`` in grey). Group names that would run into each
    other are wrapped or leaned (`figure_fit.fit_names`), names that fit never are;
    ``angled`` is kept for callers and changes nothing. A group of fewer than five values
    is drawn as its dots and its mean (a box of three says nothing more); past eight groups
    they are listed in rows. A measure with no value below 0 starts at 0, as on the board.
    Titled only with ``title``. Saved to ``out_path`` at ``dpi`` when given; returns the
    figure.
    """
    conditions = _order(df, group_col, order, control)
    data = [df.loc[df[group_col] == c, metric].dropna().values for c in conditions]
    rows = _in_rows(conditions)

    fig, ax = plt.subplots(figsize=figsize or _size(conditions, 1.5))
    _boxes(ax, data, _colors_for(conditions, palette, control), rows)
    _from_zero(ax, rows, data)
    _category_axis(ax, conditions, rows, first=1)
    _value_axis(ax, rows, ylabel or _label_for(metric))
    _title(ax, title)

    _fit(fig, [] if rows else [ax])
    if out_path is not None:
        save_figure(fig, {out_path: dpi})
    return fig


def bar_mean_sem(
    df: pd.DataFrame,
    metric: str,
    out_path: Path,
    ylabel: str | None = None,
    show_pvalues: bool = False,
    pvalues: pd.DataFrame | None = None,
    *,
    order: list | None = None,
    palette: dict | None = None,
    control: str | None = None,
) -> None:
    """Bar chart with mean +/- SEM and individual replicate points.

    Publication-standard format for n=3-5 replicates (no whisker under three values).
    P-value brackets are off by default; set show_pvalues=True to draw them.
    Their stars use Benjamini–Hochberg q-values: from ``pvalues`` (the table
    `compute_pvalues` returns, so the figure matches it) when given, else
    corrected across the pairs drawn in this panel. ``order``, ``palette`` and ``control``
    as in `boxplot_by_condition`; past eight conditions they are listed in rows.
    """
    conditions = _order(df, "condition", order, control)
    data, means, sems = _group_stats(df, metric, conditions)
    rows = _in_rows(conditions)

    x = np.arange(len(conditions))
    fig, ax = plt.subplots(figsize=_size(conditions, 1.8))
    _bars_with_points(ax, x, data, means, sems, _colors_for(conditions, palette, control), rows)

    if show_pvalues and len(conditions) > 1:
        _add_pvalue_annotations(
            ax, data, x, conditions, q_lookup=_q_lookup(pvalues, metric), rows=rows
        )

    _category_axis(ax, conditions, rows)
    _value_axis(ax, rows, ylabel or _label_for(metric))
    _title(ax, None)

    _fit(fig, [] if rows else [ax])
    save_figure(fig, {out_path: PNG_DPI})


# ---------------------------------------------------------------------------
# Multi-metric summary figure
# ---------------------------------------------------------------------------


def _panel_grid(n: int, ncols: int, conditions: list):
    """The summary panel's figure and its axes, flat: each panel 4.5 in square, or past
    eight conditions a row per condition, the rows of a panel row shared (named once)."""
    nrows = (n + ncols - 1) // ncols
    if _in_rows(conditions):
        height = _ROWS_FRAME_IN + len(conditions) * _ROW_IN
        size = (ncols * _PANEL_ROWS_WIDTH_IN, nrows * height)
        fig, axes = plt.subplots(nrows, ncols, figsize=size, sharey="row", squeeze=False)
    else:
        fig, axes = plt.subplots(nrows, ncols, figsize=(ncols * 4.5, nrows * 4.5), squeeze=False)
    return fig, list(axes.flat)


def _summary_columns(n: int, most: int) -> int:
    """A summary panel's columns for ``n`` panels: ``most``, or one fewer when that leaves
    fewer empty cells in its last row (6 panels in 3 columns, never 4 + 2 and two holes)."""
    if n <= most:
        return n
    return min((most - 1, most), key=lambda c: (-(-n // c) * c - n, -c))


def summary_panel(
    df: pd.DataFrame,
    metrics: list[str],
    out_path: Path,
    title: str | None = None,
    ncols: int = 4,
    show_pvalues: bool = False,
    pvalues: pd.DataFrame | None = None,
    *,
    order: list | None = None,
    palette: dict | None = None,
    labels: dict | None = None,
    control: str | None = None,
) -> None:
    """Multi-panel figure: one bar+SEM subplot per metric.

    Generates a publication-ready composite figure with all metrics.
    P-value brackets are off by default; set show_pvalues=True to draw them.
    Stars use BH q-values, from ``pvalues`` when given (see `bar_mean_sem`).
    ``order``, ``palette`` and ``control`` as in `boxplot_by_condition`; ``labels`` names
    a metric's axis in place of its default label. Past eight conditions each panel
    lists them in rows, named once at the start of each row of panels. A measure that is
    0 for every sample draws no panel (an empty axis says nothing). Untitled, as every
    saved figure, unless a ``title`` is asked for; as few empty cells as the columns allow.
    """
    available = [m for m in metrics if m in df.columns and df[m].fillna(0).ne(0).any()]
    n = len(available)
    if n == 0:
        return

    conditions = _order(df, "condition", order, control)
    rows = _in_rows(conditions)
    ncols = _summary_columns(n, ncols)
    fig, axes = _panel_grid(n, ncols, conditions)
    colors = _colors_for(conditions, palette, control)
    x = np.arange(len(conditions))

    for idx, metric in enumerate(available):
        ax = axes[idx]
        data, means, sems = _group_stats(df, metric, conditions)

        _bars_with_points(ax, x, data, means, sems, colors, rows)

        if show_pvalues and len(conditions) > 1:
            _add_pvalue_annotations(
                ax, data, x, conditions, q_lookup=_q_lookup(pvalues, metric), rows=rows
            )

        _category_axis(ax, conditions, rows)
        if rows and idx % ncols:
            ax.tick_params(labelleft=False)  # the names stand once, at the row's start
            ax.set_ylabel("")
        _value_axis(ax, rows, (labels or {}).get(metric) or _label_for(metric))

    # Hide unused axes
    for idx in range(n, len(axes)):
        axes[idx].set_visible(False)

    _fit(fig, [] if rows else axes[:n])
    if title:
        # the title just above the panels, however tall the figure (the saved page takes it in)
        top = fig.subplotpars.top + _TITLE_GAP_IN / fig.get_figheight()
        fig.suptitle(title, y=top, va="bottom")
    save_figure(fig, {out_path: _summary_dpi(fig)}, bbox_inches="tight")


def _summary_dpi(fig) -> int:
    """`PNG_DPI`, or less when the figure at it would hold more than `_SUMMARY_MAX_PIXELS`."""
    width, height = fig.get_size_inches()
    return min(PNG_DPI, int((_SUMMARY_MAX_PIXELS / (width * height)) ** 0.5))


# ---------------------------------------------------------------------------
# Statistical helpers
# ---------------------------------------------------------------------------


def _q_lookup(pvalues: pd.DataFrame | None, metric: str) -> dict | None:
    """``{frozenset({cond_a, cond_b}): q}`` for one metric of a `compute_pvalues` table."""
    if pvalues is None or pvalues.empty:
        return None
    rows = pvalues[pvalues["metric"] == metric]
    return {
        frozenset((a, b)): q
        for a, b, q in zip(rows["condition_a"], rows["condition_b"], rows["q_value"])
    }


def _add_pvalue_annotations(
    ax, data, x, conditions, max_brackets: int = 6, q_lookup=None, rows: bool = False
):
    """Add significance brackets — only the most meaningful comparisons.

    For <= 4 conditions: show all significant pairs.
    For > 4 conditions: show only adjacent pairs (dose-response neighbors).
    Stars come from Benjamini–Hochberg q-values: looked up in ``q_lookup`` when
    given, else corrected across the pairs tested here. Limits total brackets to
    max_brackets to keep plots clean. ``rows``: the conditions are listed down the y axis.
    """

    n = len(conditions)

    # Choose which pairs to test
    if n <= 4:
        pairs = list(combinations(range(n), 2))
    else:
        # Adjacent pairs only (i, i+1) — natural for dose-response
        pairs = [(i, i + 1) for i in range(n - 1)]

    # Test the pairs, correct for multiplicity, keep the significant ones
    tested = []
    for i, j in pairs:  # mann_whitney leaves a pair under stats.MIN_N untested (NaN)
        p = stats.mann_whitney(data[i], data[j])["p"]
        if not np.isnan(p):
            tested.append((i, j, p))
    qs: list[float] | np.ndarray
    if q_lookup is not None:
        qs = [q_lookup.get(frozenset((conditions[i], conditions[j])), np.nan) for i, j, _ in tested]
    else:
        qs = stats.bh_fdr(np.array([p for _, _, p in tested])) if tested else []
    sig_pairs = [
        (i, j, stats.significance_stars(q), q)
        for (i, j, _), q in zip(tested, qs)
        if not np.isnan(q) and stats.significance_stars(q) != "ns"
    ]

    # Sort by significance (most significant first) and limit
    sig_pairs.sort(key=lambda t: t[3])
    sig_pairs = sig_pairs[:max_brackets]
    # Re-sort by position for clean stacking
    sig_pairs.sort(key=lambda t: (t[0], t[1]))

    if not sig_pairs:
        return

    limits = ax.get_xlim if rows else ax.get_ylim
    y_max = limits()[1]
    step = y_max * 0.07
    offset = y_max * 0.05

    for drawn_idx, (i, j, stars, _) in enumerate(sig_pairs):
        y = y_max + offset + drawn_idx * step
        ax.plot(
            *_put(rows, [x[i], x[i], x[j], x[j]], [y - step * 0.2, y, y, y - step * 0.2]),
            color=INK,
            linewidth=0.8,
        )
        place = {"ha": "left", "va": "center"} if rows else {"ha": "center", "va": "bottom"}
        ax.text(*_put(rows, (x[i] + x[j]) / 2, y), stars, **place)

    # Extend the value axis just enough for drawn brackets
    new_max = y_max + offset + len(sig_pairs) * step + step * 0.5
    (ax.set_xlim if rows else ax.set_ylim)(limits()[0], new_max)


# ---------------------------------------------------------------------------
# Labels
# ---------------------------------------------------------------------------


def _label_for(metric: str) -> str:
    """A value axis's title as the board writes it (`measures.axis_title`), the values as
    the table holds them (a share as its fraction, so no "%")."""
    return measures.axis_title(metric, percent=False)


# ---------------------------------------------------------------------------
# Effect-size grids and forest plots
# ---------------------------------------------------------------------------


def effect_size_heatmap(
    stats_df: pd.DataFrame,
    out_path: Path | None = None,
    *,
    row_col: str = "metric",
    col_col: str = "stratum",
    value_col: str = "cliffs_delta",
    sig_col: str | None = "sig_q05",
    cmap: str = "RdBu_r",
    vmin: float = -1.0,
    vmax: float = 1.0,
    title: str | None = None,
    figsize: tuple[float, float] | None = None,
) -> plt.Figure:
    """Heatmap of an effect-size column across (metric × stratum).

    Cells flagged by `sig_col` (boolean column, e.g. BH-FDR sig) are
    annotated with a star. Pass a long-format DataFrame produced by
    :func:`fluorostats.stats.stratified_mann_whitney` (or similar);
    if `col_col` does not exist, all rows are collapsed into a single
    "all" column.
    """
    df = stats_df.copy()
    if col_col not in df.columns:
        df[col_col] = "all"
    pivot = df.pivot_table(index=row_col, columns=col_col, values=value_col, aggfunc="first")
    sig = (
        df.pivot_table(index=row_col, columns=col_col, values=sig_col, aggfunc="first")
        .fillna(False)
        .astype(bool)
        if sig_col and sig_col in df.columns
        else None
    )

    nrows, ncols = pivot.shape
    figsize = figsize or (max(4, ncols * 1.1), max(2, nrows * 0.5))
    fig, ax = plt.subplots(figsize=figsize)
    im = ax.imshow(pivot.values, cmap=cmap, vmin=vmin, vmax=vmax, aspect="auto")
    ax.set_xticks(range(ncols))
    ax.set_xticklabels(pivot.columns, rotation=45, ha="right")
    ax.set_yticks(range(nrows))
    ax.set_yticklabels([measures.label(r) for r in pivot.index])
    for i in range(nrows):
        for j in range(ncols):
            v = pivot.values[i, j]
            if not np.isnan(v):
                txt = f"{v:.2f}"
                if sig is not None and sig.values[i, j]:
                    txt += "*"
                ax.text(
                    j,
                    i,
                    txt,
                    ha="center",
                    va="center",
                    color=PAPER if abs(v) > 0.6 else INK,
                )
    cbar = fig.colorbar(im, ax=ax, fraction=0.04, pad=0.02)
    cbar.set_label(measures.label(value_col))
    if title:
        ax.set_title(title)
    tight_layout(fig)
    if out_path is not None:
        save_figure(fig, {out_path: PNG_DPI}, bbox_inches="tight")
    return fig


def forest_plot(
    df: pd.DataFrame,
    out_path: Path | None = None,
    *,
    label_col: str = "label",
    center_col: str = "fold_change_median",
    lo_col: str = "ci_low",
    hi_col: str = "ci_high",
    reference: float = 1.0,
    log_scale: bool = True,
    color: str = PALETTE["accent"],
    title: str | None = None,
    xlabel: str | None = None,
    figsize: tuple[float, float] | None = None,
) -> plt.Figure:
    """Forest plot — one row per measurement, center ± [lo, hi]."""
    df = df.copy()
    df = df.sort_values(center_col).reset_index(drop=True)
    y = np.arange(len(df))
    err = np.array([df[center_col] - df[lo_col], df[hi_col] - df[center_col]])
    figsize = figsize or (8, max(2, 0.4 * len(df)))
    fig, ax = plt.subplots(figsize=figsize)
    ax.barh(y, df[center_col], xerr=err, color=color, alpha=0.65, edgecolor=INK, capsize=4)
    if reference is not None:
        ax.axvline(reference, color=REFERENCE_LINE, lw=0.7)
    if log_scale:
        ax.set_xscale("log")
    ax.set_yticks(y)
    ax.set_yticklabels(df[label_col].tolist())
    ax.set_xlabel(xlabel or f"{measures.label(center_col)} ({stats.CI:.0%} CI)")
    if title:
        ax.set_title(title)
    tight_layout(fig)
    if out_path is not None:
        save_figure(fig, {out_path: PNG_DPI}, bbox_inches="tight")
    return fig


def condition_strip(
    df: pd.DataFrame,
    x_col: str,
    y_col: str,
    *,
    hue_col: str | None = None,
    marker_col: str | None = None,
    ax: plt.Axes | None = None,
    palette: dict | None = None,
    markers: dict | None = None,
    show_median: bool = True,
    order: list | None = None,
    center: str = "median",
) -> plt.Axes:
    """Strip plot with optional hue and per-point marker differentiation.

    `marker_col` is handy to distinguish e.g. "original" vs "new" batches
    in the same condition strip (▲/○) without duplicating the x ticks.
    ``order`` lists the x levels drawn, left to right (default: all, in the run's order,
    `natural_order.run_order`: "2" before "10").
    Without ``hue_col``, a ``palette`` keyed by x level colours each level. The bar
    across each strip (``show_median``) is its ``center``: "median" or "mean".
    """
    if ax is None:
        fig, ax = plt.subplots(figsize=(max(4, df[x_col].nunique() * 0.8), 4))
    rng = np.random.default_rng(0)
    x_levels = list(order) if order is not None else run_order(df[x_col].dropna().unique())
    hue_levels = run_order(df[hue_col].dropna().unique()) if hue_col else [None]
    marker_levels = natural_sorted(df[marker_col].dropna().unique()) if marker_col else [None]
    palette = palette or board_colors(hue_levels)
    markers = markers or {m: ("^" if i % 2 else "o") for i, m in enumerate(marker_levels)}
    n_hue = max(1, len(hue_levels))
    for xi, xv in enumerate(x_levels):
        for hi, hv in enumerate(hue_levels):
            for mv in marker_levels:
                sel = df[x_col] == xv
                if hue_col:
                    sel &= df[hue_col] == hv
                if marker_col:
                    sel &= df[marker_col] == mv
                vals = df.loc[sel, y_col].dropna().values
                if vals.size == 0:
                    continue
                offset = (hi - (n_hue - 1) / 2) * 0.25
                x = xi + offset + _jitter(rng, vals.size)
                color = palette.get(hv if hue_col else xv, palette.get(None, INK))
                ax.scatter(
                    x,
                    vals,
                    color=color,
                    marker=markers.get(mv, "o"),
                    s=55,
                    alpha=0.8,
                    edgecolors=INK,
                    linewidths=0.4,
                )
                if show_median:
                    ax.plot(
                        [xi + offset - 0.13, xi + offset + 0.13],
                        [np.mean(vals) if center == "mean" else np.median(vals)] * 2,
                        color=color,
                        linewidth=3,
                    )
    ax.set_xticks(range(len(x_levels)))
    ax.set_xticklabels(x_levels)
    ax.set_ylabel(_label_for(y_col))
    if hue_col and len(hue_levels) > 1:
        _hue_legend(ax, hue_levels, palette)
    return ax


def _hue_legend(ax: plt.Axes, hue_levels: list, palette: dict) -> None:
    """One round marker per hue level, coloured from ``palette``."""
    from matplotlib.lines import Line2D

    handles = [
        Line2D(
            [0],
            [0],
            marker="o",
            color=PAPER,
            markerfacecolor=palette[h],
            markersize=8,
            label=str(h),
        )
        for h in hue_levels
    ]
    ax.legend(handles=handles, loc="best", frameon=False)


def modality_panel(
    df: pd.DataFrame,
    metrics: list[str],
    *,
    modality_col: str = "modality",
    group_col: str = "condition",
    out_path: Path | None = None,
    figsize: tuple[float, float] | None = None,
    title: str | None = None,
    order: list | None = None,
    palette: dict | None = None,
) -> plt.Figure:
    """Compare a set of metrics across staining modalities.

    Produces a grid with rows = modalities, cols = metrics. Each cell is
    a condition strip with median markers (``order`` and ``palette`` as in
    `condition_strip`).
    """
    modalities = natural_sorted(df[modality_col].dropna().unique())
    nrows, ncols = len(modalities), len(metrics)
    figsize = figsize or (ncols * 3.5, nrows * 3.0)
    fig, axes = plt.subplots(nrows, ncols, figsize=figsize, squeeze=False)
    for i, mod in enumerate(modalities):
        sub = df[df[modality_col] == mod]
        for j, metric in enumerate(metrics):
            ax = axes[i, j]
            if metric not in sub.columns:
                ax.set_visible(False)
                continue
            condition_strip(sub, group_col, metric, ax=ax, order=order, palette=palette)
            if j == 0:
                ax.set_ylabel(f"{mod}\n{_label_for(metric)}")
            else:
                ax.set_ylabel(_label_for(metric))
            if i < nrows - 1:
                ax.set_xticklabels([])
    if title:
        fig.suptitle(title)
    tight_layout(fig)
    if out_path is not None:
        save_figure(fig, {out_path: PNG_DPI}, bbox_inches="tight")
    return fig


def power_curve_plot(curve: pd.DataFrame, out_path: Path, target: float) -> plt.Figure:
    """Power against planned group size, one line per comparison and metric (a
    `table_power.power_curves` table: ``group_a``, ``group_b``, ``metric``, ``n``,
    ``power``), with the ``target`` power dashed; saved to ``out_path``."""
    fig, ax = plt.subplots(figsize=(6, 4))
    several = curve[["group_a", "group_b"]].drop_duplicates().shape[0] > 1
    for (a, b, m), sub in curve.groupby(["group_a", "group_b", "metric"], sort=False):
        label = f"{_label_for(m)} ({b} vs {a})" if several else _label_for(m)
        ax.plot(sub["n"], sub["power"], marker="o", label=label)
    ax.axhline(target, color=REFERENCE_LINE, lw=0.7, ls="--")
    ax.set_ylim(0, 1.02)
    ax.set_xlabel("n per group")
    ax.set_ylabel("power")
    ax.legend()
    tight_layout(fig)
    save_figure(fig, {out_path: PNG_DPI}, bbox_inches="tight")
    return fig

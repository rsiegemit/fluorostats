"""Comparison plots grouped by experimental condition, with replicate support.

Type, colours and frames come from the active `pubfig` theme (the CLI draws in
``pubfig.apply_style("house")``), so these plots share the one figure style;
nothing here sets a font size or weight of its own.
"""

from __future__ import annotations

from itertools import combinations
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import measures, stats
from .colors import board_colors, board_round
from .natural_order import run_order
from .pubfig import PALETTE, save_figure, tight_layout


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


def _jitter(rng: np.random.Generator, n: int) -> np.ndarray:
    """``n`` horizontal offsets in ±0.05, the one jitter of every strip of points."""
    return rng.uniform(-0.05, 0.05, n)


def _jittered_points(ax, x, data) -> None:
    """Each condition's values as black dots spread ±0.05 around its ``x`` (seeded, so
    a rerun draws the same figure)."""
    rng = np.random.default_rng(42)
    for xi, d in zip(x, data):
        ax.scatter(
            np.full(len(d), xi) + _jitter(rng, len(d)), d, color="k", s=20, alpha=0.7, zorder=3
        )


# Past the board's colours a condition's colour repeats; its box or bar then takes a hatch
# per round, so two conditions never look alike (the board changes the mark's shape).
_HATCHES = ("//", "..", "xx", "\\\\", "++", "--", "oo")


def _hatch(rounds: int) -> str | None:
    """The hatch of a condition whose colour came round ``rounds`` times before (None: first)."""
    return None if rounds == 0 else _HATCHES[(rounds - 1) % len(_HATCHES)]


def _bars_with_points(ax, x, data, means, sems, colors, hatches=None) -> None:
    """Mean ± SEM bars with every replicate value on top: the one bar style of
    `bar_mean_sem` and `summary_panel`."""
    bars = ax.bar(
        x,
        means,
        yerr=sems,
        width=0.6,
        color=colors,
        edgecolor="black",
        linewidth=0.8,
        capsize=4,
        error_kw={"linewidth": 1.2},
    )
    for bar, hatch in zip(bars, hatches or []):
        bar.set_hatch(hatch)
    _jittered_points(ax, x, data)


def _colors_for(conditions: list, palette: dict | None, control: str | None = None) -> list:
    """Each condition's colour: its ``palette`` entry, else the board's for its place in
    ``conditions`` (`colors.board_colors`: the ``control`` grey, the others in turn)."""
    return list(board_colors(conditions, control, palette).values())


def _hatches_for(conditions: list, control: str | None = None) -> list:
    """Each condition's hatch: none until the board's colours repeat (`_hatch`)."""
    return [_hatch(r) for r in board_round(conditions, control).values()]


def _order(df: pd.DataFrame, col: str, order: list | None, control: str | None) -> list:
    """The groups drawn, left to right: ``order``, else the run's order (`run_order`)."""
    return list(order) if order is not None else run_order(df[col].dropna().unique(), control)


def as_percent(df: pd.DataFrame, metrics: list[str]) -> tuple[pd.DataFrame, dict[str, str]]:
    """``df`` with each share among ``metrics`` (a measure the board shows in %,
    `measures.is_share`) as a percentage, and those metrics' axis labels, which say "%"."""
    shown = [m for m in metrics if measures.is_share(m) and m in df.columns]
    return df.assign(**{m: df[m] * 100 for m in shown}), {m: measures.axis_title(m) for m in shown}


# ---------------------------------------------------------------------------
# Single-metric plots
# ---------------------------------------------------------------------------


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
) -> plt.Figure:
    """Boxplot of *metric* grouped by ``group_col``, with individual data points.

    ``order`` lists the groups drawn, left to right (default: every group in the run's
    order, `natural_order.run_order`: 2 before 10, 10 nM before 1 µM, a base gel before
    its doses); ``palette`` maps groups to their colours (any other group: the board's,
    `colors.board_colors`, the ``control`` in grey). ``angled`` leans the group names, so
    long ones do not run into each other. Titled with the measure's name, as the board
    names it (`measures`). Saved to ``out_path`` when given; returns the figure.
    """
    conditions = _order(df, group_col, order, control)
    data = [df.loc[df[group_col] == c, metric].dropna().values for c in conditions]

    fig, ax = plt.subplots(figsize=figsize or (max(4, len(conditions) * 1.5), 5))

    median = {"color": PALETTE["ink"], "linewidth": 1.5}
    bp = ax.boxplot(data, patch_artist=True, widths=0.5, showfliers=False, medianprops=median)
    ax.set_xticks(range(1, len(conditions) + 1))
    # set_xticklabels avoids the deprecated boxplot(labels=) kwarg
    ax.set_xticklabels(conditions, rotation=30 if angled else 0, ha="right" if angled else "center")

    colors = _colors_for(conditions, palette, control)
    for patch, color, hatch in zip(bp["boxes"], colors, _hatches_for(conditions, control)):
        patch.set_facecolor(color)
        patch.set_alpha(0.6)
        patch.set_hatch(hatch)

    _jittered_points(ax, range(1, len(conditions) + 1), data)

    ax.set_ylabel(ylabel or _label_for(metric))
    ax.set_title(title or measures.label(metric))

    tight_layout(fig)
    if out_path is not None:
        save_figure(fig, {out_path: 150})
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

    Publication-standard format for n=3-5 replicates.
    P-value brackets are off by default; set show_pvalues=True to draw them.
    Their stars use Benjamini-Hochberg q-values: from ``pvalues`` (the table
    `compute_pvalues` returns, so the figure matches it) when given, else
    corrected across the pairs drawn in this panel. ``order``, ``palette`` and ``control``
    as in `boxplot_by_condition`.
    """
    conditions = _order(df, "condition", order, control)
    data, means, sems = _group_stats(df, metric, conditions)

    x = np.arange(len(conditions))
    colors = _colors_for(conditions, palette, control)

    fig, ax = plt.subplots(figsize=(max(4, len(conditions) * 1.8), 5))

    _bars_with_points(ax, x, data, means, sems, colors, _hatches_for(conditions, control))

    # P-value annotations
    if show_pvalues and len(conditions) > 1:
        _add_pvalue_annotations(ax, data, x, conditions, q_lookup=_q_lookup(pvalues, metric))

    ax.set_xticks(x)
    ax.set_xticklabels(conditions, rotation=20 if len(conditions) > 3 else 0)
    ax.set_ylabel(ylabel or _label_for(metric))
    ax.set_title(measures.label(metric))

    tight_layout(fig)
    save_figure(fig, {out_path: 200})


# ---------------------------------------------------------------------------
# Multi-metric summary figure
# ---------------------------------------------------------------------------


def summary_panel(
    df: pd.DataFrame,
    metrics: list[str],
    out_path: Path,
    title: str = "Quantification summary",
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
    a metric's axis in place of its default label.
    """
    available = [m for m in metrics if m in df.columns and df[m].notna().any()]
    n = len(available)
    if n == 0:
        return

    nrows = (n + ncols - 1) // ncols
    fig, axes = plt.subplots(nrows, ncols, figsize=(ncols * 4.5, nrows * 4.5))
    if n == 1:
        axes = np.array([axes])
    axes = axes.flat

    conditions = _order(df, "condition", order, control)
    colors = _colors_for(conditions, palette, control)
    hatches = _hatches_for(conditions, control)
    x = np.arange(len(conditions))

    for idx, metric in enumerate(available):
        ax = axes[idx]
        data, means, sems = _group_stats(df, metric, conditions)

        _bars_with_points(ax, x, data, means, sems, colors, hatches)

        if show_pvalues and len(conditions) > 1:
            _add_pvalue_annotations(ax, data, x, conditions, q_lookup=_q_lookup(pvalues, metric))

        ax.set_xticks(x)
        ax.set_xticklabels(conditions, rotation=20 if len(conditions) > 3 else 0)
        ax.set_ylabel((labels or {}).get(metric) or _label_for(metric))

    # Hide unused axes
    for idx in range(n, nrows * ncols):
        axes[idx].set_visible(False)

    fig.suptitle(title)
    tight_layout(fig)
    save_figure(fig, {out_path: 200}, bbox_inches="tight")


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


def _add_pvalue_annotations(ax, data, x, conditions, max_brackets: int = 6, q_lookup=None):
    """Add significance brackets — only the most meaningful comparisons.

    For <= 4 conditions: show all significant pairs.
    For > 4 conditions: show only adjacent pairs (dose-response neighbors).
    Stars come from Benjamini-Hochberg q-values: looked up in ``q_lookup`` when
    given, else corrected across the pairs tested here. Limits total brackets to
    max_brackets to keep plots clean.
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

    y_max = ax.get_ylim()[1]
    step = y_max * 0.07
    offset = y_max * 0.05

    for drawn_idx, (i, j, stars, _) in enumerate(sig_pairs):
        y = y_max + offset + drawn_idx * step
        ax.plot(
            [x[i], x[i], x[j], x[j]],
            [y - step * 0.2, y, y, y - step * 0.2],
            color="black",
            linewidth=0.8,
        )
        ax.text((x[i] + x[j]) / 2, y, stars, ha="center", va="bottom")

    # Extend y-axis just enough for drawn brackets
    new_max = y_max + offset + len(sig_pairs) * step + step * 0.5
    ax.set_ylim(ax.get_ylim()[0], new_max)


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
                    color="white" if abs(v) > 0.6 else "black",
                )
    cbar = fig.colorbar(im, ax=ax, fraction=0.04, pad=0.02)
    cbar.set_label(measures.label(value_col))
    if title:
        ax.set_title(title)
    tight_layout(fig)
    if out_path is not None:
        save_figure(fig, {out_path: 200}, bbox_inches="tight")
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
    ax.barh(y, df[center_col], xerr=err, color=color, alpha=0.65, edgecolor="black", capsize=4)
    if reference is not None:
        ax.axvline(reference, color="black", lw=0.7)
    if log_scale:
        ax.set_xscale("log")
    ax.set_yticks(y)
    ax.set_yticklabels(df[label_col].tolist())
    ax.set_xlabel(xlabel or f"{measures.label(center_col)} (95% CI)")
    if title:
        ax.set_title(title)
    tight_layout(fig)
    if out_path is not None:
        save_figure(fig, {out_path: 200}, bbox_inches="tight")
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
    ``order`` lists the x levels drawn, left to right (default: all, sorted).
    Without ``hue_col``, a ``palette`` keyed by x level colours each level. The bar
    across each strip (``show_median``) is its ``center``: "median" or "mean".
    """
    if ax is None:
        fig, ax = plt.subplots(figsize=(max(4, df[x_col].nunique() * 0.8), 4))
    rng = np.random.default_rng(0)
    x_levels = list(order) if order is not None else sorted(df[x_col].dropna().unique())
    hue_levels = sorted(df[hue_col].dropna().unique()) if hue_col else [None]
    marker_levels = sorted(df[marker_col].dropna().unique()) if marker_col else [None]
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
                color = palette.get(hv if hue_col else xv, palette.get(None, "k"))
                ax.scatter(
                    x,
                    vals,
                    color=color,
                    marker=markers.get(mv, "o"),
                    s=55,
                    alpha=0.8,
                    edgecolors="black",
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
            color="w",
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
    modalities = sorted(df[modality_col].dropna().unique())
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
        save_figure(fig, {out_path: 200}, bbox_inches="tight")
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
    ax.axhline(target, color="black", lw=0.7, ls="--")
    ax.set_ylim(0, 1.02)
    ax.set_xlabel("n per group")
    ax.set_ylabel("power")
    ax.legend()
    tight_layout(fig)
    save_figure(fig, {out_path: 200}, bbox_inches="tight")
    return fig

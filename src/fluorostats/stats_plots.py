"""The statistics figures of the ``figure`` and ``power`` commands: an effect-size heatmap,
a forest plot of intervals, a strip of each condition's values, the modality panel and
the power curve. They draw in the active `pubfig` theme with `plots`' labels and
resolution, as the run plots do.
"""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import measures, stats
from .colors import INK, PAPER, REFERENCE_LINE, board_colors
from .natural_order import natural_sorted, run_order
from .plots import PNG_DPI, jitter, label_for
from .pubfig import PALETTE, save_figure, tight_layout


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
                x = xi + offset + jitter(rng, vals.size)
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
    ax.set_ylabel(label_for(y_col))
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
                ax.set_ylabel(f"{mod}\n{label_for(metric)}")
            else:
                ax.set_ylabel(label_for(metric))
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
        label = f"{label_for(m)} ({b} vs {a})" if several else label_for(m)
        ax.plot(sub["n"], sub["power"], marker="o", label=label)
    ax.axhline(target, color=REFERENCE_LINE, lw=0.7, ls="--")
    ax.set_ylim(0, 1.02)
    ax.set_xlabel("n per group")
    ax.set_ylabel("power")
    ax.legend()
    tight_layout(fig)
    save_figure(fig, {out_path: PNG_DPI}, bbox_inches="tight")
    return fig

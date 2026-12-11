"""Figures for the depth-penetration batch driver (`depth_batch`).

Depth-vs-intensity curves (group mean ± SEM over faint individual stacks, with
the group λ overlay), per-window AUC dot/bar plots, and the multi-window
retention summary. Each writes ``<out_base>.png`` (300 dpi) and ``.pdf``.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import matplotlib.pyplot as plt
import numpy as np

from . import figure_fit, stats
from .colors import board_colors
from .depth import window_label, window_title
from .manifest import ROLE_PRIMARY
from .pubfig import PALETTE, lighten, save_figure, tight_layout

# Past the board's colours a group's colour repeats one before it, so each further round
# of a colour also takes a marker on its curve and a hatch on its bars (the board changes
# the mark's shape); a group in a colour of its own draws plain.
_MARKERS = ("o", "s", "^", "D", "v", "P", "X")
_HATCHES = ("//", "..", "xx", "\\\\", "++", "--", "oo")


def _rounds(colors: dict[str, str]) -> dict[str, int | None]:
    """Each group's round of its colour: None for the first group in it, else the index
    of its marker and hatch (how many groups before it share the colour, less one)."""
    seen: dict[str, int] = {}
    out: dict[str, int | None] = {}
    for g, c in colors.items():
        k = seen.get(c.lower(), 0)
        seen[c.lower()] = k + 1
        out[g] = None if k == 0 else (k - 1) % len(_MARKERS)
    return out


def group_colours(groups: list[dict]) -> dict[str, str]:
    """Each manifest group's plot colour as the board draws it (`colors.board_colors`):
    its own ``color`` when the manifest gives one, else the control's grey for the group
    marked ``control``, the others the board's colours in manifest order."""
    names = [g["name"] for g in groups]
    control = next((g["name"] for g in groups if g.get("control") is True), None)
    return board_colors(names, control, {g["name"]: g.get("color") for g in groups})


def plot_depth_curves(
    rows: list[dict],
    aggregates: dict[str, dict | None],
    colors: dict[str, str],
    ykey: str,
    ylabel: str,
    title: str,
    out_base: Path,
    auc_window: tuple[float, float] | None = None,
    n_surface: int = 3,
    fit_offset: bool = False,
) -> None:
    """One line per group (mean ± SEM band) + faint individual stacks.

    On the absolute curves each group's λ model is overlaid, anchored at the mean of
    its first ``n_surface`` slices; with ``fit_offset`` it is the fitted model with the
    group's mean floor (from its accepted primary fits).
    """
    fig, ax = plt.subplots(figsize=(4.6, 3.6))
    if auc_window is not None:
        # the axis spans the data's depth: a window reaching past the deepest stack is
        # shaded to that depth, with no end line, instead of stretching the axis
        deepest = max((float(np.max(r["result"]["depth_um"])) for r in rows), default=np.inf)
        end = min(auc_window[1], deepest)
        ax.axvspan(auc_window[0], end, color=PALETTE["highlight"], alpha=0.08, lw=0, zorder=0)
        if auc_window[1] <= deepest:
            ax.axvline(auc_window[1], color=PALETTE["muted"], lw=0.8, ls=":", zorder=0)
    rounds = _rounds(colors)
    for g, agg in aggregates.items():
        c = colors[g]
        # individual stacks
        for r in rows:
            if r["group"] != g:
                continue
            res = r["result"]
            faint = r["role"] != ROLE_PRIMARY
            ax.plot(
                res["depth_um"],
                res[ykey],
                color=c,
                lw=0.8,
                alpha=0.35,
                ls="--" if faint else "-",
                zorder=1,
            )
        if agg is None:
            continue
        mean = agg["sub_mean"] if ykey == "bg_subtracted" else agg["norm_mean"]
        sem = agg["sub_sem"] if ykey == "bg_subtracted" else agg["norm_sem"]
        ax.fill_between(
            agg["depth_um"],
            mean - sem,
            mean + sem,
            color=lighten(c, 0.25),
            alpha=0.35,
            lw=0,
            zorder=2,
        )
        lab = f"{g} (n={agg['n']})"
        if ykey == "bg_subtracted" and np.isfinite(agg.get("lambda_mean_um", float("nan"))):
            floor = _group_floor(rows, g) if fit_offset else 0.0
            lab += _plot_lambda_model(ax, agg, mean, c, n_surface, floor)
        k = rounds[g]
        marks: dict[str, Any] = (
            {}
            if k is None
            else {"marker": _MARKERS[k], "markevery": max(1, len(mean) // 6), "ms": 4}
        )
        ax.plot(agg["depth_um"], mean, color=c, lw=2.2, zorder=3, label=lab, **marks)
    ax.set_xlabel("Depth (µm)")
    ax.set_ylabel(ylabel)
    ax.set_title(title)
    if ax.get_legend_handles_labels()[1]:  # no legend for a plot with no named curve
        ax.legend()
    _depth_axis(ax, rows)
    _save(fig, out_base, legend_on=ax, ylabel_on=ax)


def _depth_axis(ax, rows: list[dict]) -> None:
    """The depth axis from the shallowest slice to the first tick at or past the deepest
    stack's last slice, so every curve ends inside the plot, on a labelled depth."""
    depths = [np.asarray(r["result"]["depth_um"], dtype=float) for r in rows]
    depths = [d[np.isfinite(d)] for d in depths if np.isfinite(d).any()]
    if not depths:
        return
    lo, hi = min(float(d.min()) for d in depths), max(float(d.max()) for d in depths)
    if hi <= lo:  # a single slice: no depth range to fit
        return
    ticks = ax.xaxis.get_major_locator().tick_values(lo, hi)
    ax.set_xlim(lo, float(ticks[ticks >= hi][0]))


def _group_floor(rows: list[dict], group: str) -> float:
    """Mean fitted floor of a group's accepted primary fits (the fits behind its λ)."""
    offs = [
        r["result"]["fit"].offset
        for r in rows
        if r["group"] == group and r["role"] == ROLE_PRIMARY and r["result"]["fit"].fit_ok
    ]
    return float(np.mean(offs))


def _plot_lambda_model(
    ax, agg: dict, mean: np.ndarray, c: str, n_surface: int, floor: float
) -> str:
    """Overlay the group-λ single exponential; return the legend suffix."""
    # Anchored at the near-surface group mean: floor + (surface - floor)·exp(-z/λ).
    lam = agg["lambda_mean_um"]
    surface = float(np.mean(mean[:n_surface]))
    z = agg["depth_um"]
    ax.plot(
        z,
        floor + (surface - floor) * np.exp(-z / lam),
        color=c,
        lw=1.1,
        ls=(0, (4, 2)),
        alpha=0.9,
        zorder=4,
    )
    # Show how many stacks yielded an in-range λ, so a single-stack or
    # partly-degenerate group λ is never read as a confident group value.
    lam_sem = agg.get("lambda_sem_um", float("nan"))
    r2 = agg.get("r_squared_mean", float("nan"))
    n_ok = agg.get("n_lambda_ok", 0)
    spread = "" if np.isnan(lam_sem) else f"±{lam_sem:.0f}"  # no SEM from one fit
    return f"\n  λ={lam:.0f}{spread} µm, R²={r2:.2f} ({n_ok}/{agg['n']} in range)"


def plot_auc(
    rows: list[dict],
    colors: dict[str, str],
    window: tuple,
    out_base: Path,
    use_normalized: bool = True,
) -> None:
    """Dot + mean/SEM bar of AUC per group for one window (primary stacks)."""
    metric = "normalized" if use_normalized else "absolute"
    lab = window_label(window)
    groups = list(colors.keys())
    fig, ax = plt.subplots(figsize=(3.6, 3.8))
    xpos = {g: i for i, g in enumerate(groups)}
    for g in groups:
        vals = [
            r["result"]["auc"][lab][metric]
            for r in rows
            if r["group"] == g and r["role"] == ROLE_PRIMARY
        ]
        if not vals:
            continue
        c = colors[g]
        x = xpos[g]
        d = stats.describe(vals)  # NaN AUCs (window past the stack) are dropped
        m, sem = d["mean"], d["sem"]
        ax.bar(x, m, width=0.55, color=lighten(c, 0.28), edgecolor=c, lw=1.4, zorder=1)
        if sem > 0:  # no whisker for an undefined (n < 2) or zero spread
            ax.errorbar(x, m, yerr=sem, color=c, capsize=4, lw=1.4, zorder=2)
        jitter = np.linspace(-0.12, 0.12, len(vals))
        ax.scatter(
            np.full(len(vals), x) + jitter, vals, color=c, edgecolor="white", s=42, lw=0.8, zorder=3
        )
    ax.set_xticks(list(xpos.values()))
    ax.set_xticklabels(groups)
    unit = "normalised" if use_normalized else "absolute"
    ax.set_ylabel(f"AUC {window_title(window)} ({unit})")
    # retained is the normalised AUC's reading (a share of the surface signal); the absolute AUC is the signal itself
    what = "Signal retained" if use_normalized else "Total signal"
    ax.set_title(f"{what} over {window_title(window)}")
    ax.margins(x=0.25)
    _save(fig, out_base, names_on=ax)


def plot_retention_multiwindow(
    rows: list[dict],
    colors: dict[str, str],
    windows: list[tuple],
    out_base: Path,
    title: str = "Signal retained vs depth window",
) -> None:
    """Grouped bars: mean retained fraction (AUC_norm / covered width) per window.

    Dividing normalised AUC by the depth it was integrated over gives the average
    fraction of surface signal retained across that depth window (0-1), so windows
    of different sizes sit on one comparable axis and a gap between groups that
    widens with depth is visible at a glance. The divisor is the part of the window
    the stack covers (``covered_um``): a stack shorter than the window has only that
    much area, so dividing by the full width would read as lost signal.
    """
    groups = list(colors.keys())
    labels = [window_label(w) for w in windows]
    titles = [window_title(w) for w in windows]
    nW = len(windows)
    x = np.arange(nW)
    width = 0.8 / max(len(groups), 1)
    fig, ax = plt.subplots(figsize=(1.6 + 1.3 * nW, 3.8))
    rounds = _rounds(colors)
    for gi, g in enumerate(groups):
        c = colors[g]
        means, sems, ptsx, ptsy = [], [], [], []
        for wi, lab in enumerate(labels):
            fr = [
                _retained(r["result"]["auc"][lab])
                for r in rows
                if r["group"] == g and r["role"] == ROLE_PRIMARY
            ]
            xc = x[wi] + (gi - (len(groups) - 1) / 2) * width
            d = stats.describe(fr)  # SEM NaN (no whisker) for a single stack
            means.append(d["mean"])
            sems.append(d["sem"])
            ptsx += list(np.full(len(fr), xc) + np.linspace(-0.06, 0.06, len(fr)))
            ptsy += list(fr)
        xcs = x + (gi - (len(groups) - 1) / 2) * width
        k = rounds[g]
        hatch: dict[str, Any] = {} if k is None else {"hatch": _HATCHES[k]}
        ax.bar(
            xcs,
            means,
            width=width,
            color=lighten(c, 0.28),
            edgecolor=c,
            lw=1.3,
            label=g,
            zorder=1,
            **hatch,
        )
        ax.errorbar(xcs, means, yerr=sems, fmt="none", ecolor=c, capsize=3, lw=1.2, zorder=2)
        ax.scatter(ptsx, ptsy, color=c, edgecolor="white", s=30, lw=0.7, zorder=3)
    ax.set_xticks(x)
    ax.set_xticklabels(titles)
    ax.set_ylabel("Mean retained fraction (surface = 1)")
    ax.set_title(title)
    ax.set_ylim(0, 1.05)
    if ax.get_legend_handles_labels()[1]:  # no legend for a plot with no named curve
        ax.legend()
    _save(fig, out_base, legend_on=ax)


def _retained(auc: dict) -> float:
    """Mean retained fraction over the covered part of a window; NaN when none is."""
    return auc["normalized"] / auc["covered_um"] if auc["covered_um"] > 0 else float("nan")


def _save(fig, out_base: Path, names_on=None, legend_on=None, ylabel_on=None) -> None:
    # Append, not with_suffix: a fractional window label ("0.5_100um") has a dot.
    tight_layout(fig)
    # names that run into each other are wrapped or angled, a legend that would cover the
    # plot goes beside it, a y title taller than the plot is wrapped; only then is the
    # figure laid out again (one that fits is untouched)
    names = names_on is not None and figure_fit.fit_names(fig, names_on)
    legend = legend_on is not None and figure_fit.fit_legend(fig, legend_on)
    ylabel = ylabel_on is not None and figure_fit.fit_ylabel(fig, ylabel_on)
    if names or legend or ylabel:
        tight_layout(fig)
    save_figure(
        fig,
        {
            out_base.parent / f"{out_base.name}.png": 300,
            out_base.parent / f"{out_base.name}.pdf": None,
        },
    )

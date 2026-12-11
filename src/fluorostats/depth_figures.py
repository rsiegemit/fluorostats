"""Figures for the depth-penetration batch driver (`depth_batch`).

Depth-vs-intensity curves (group mean ± SEM over faint individual stacks, with
the group's fitted λ curve), per-window AUC dot plots (every stack and its group's
mean, as the board draws them), and the multi-window retention summary. Each writes
``<out_base>.png`` (300 dpi) and ``.pdf``. Depths are in µm, or in px (slices) when no
stack's file gave a z-step (`depth_unit`).
"""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

from . import figure_fit, measures, stats
from .colors import PAPER, board_colors, manifest_colors
from .depth import window_label, window_title
from .manifest import ROLE_PRIMARY
from .pubfig import PALETTE, lighten, save_figure, tight_layout

# A whisker needs this many stacks; with fewer the spread is not worth one (as `plots`).
_SEM_MIN_N = 3
# How far a group's dots spread either side of its place, in group spacings.
_SPREAD = 0.2
# Half the width of the line marking a group's mean, in group spacings.
_MEAN_HALF = 0.28
# Headroom above the highest point of the retention figure, as a share of it.
_HEADROOM = 1.08


def group_colours(groups: list[dict]) -> dict[str, str]:
    """Each manifest group's plot colour as the board draws it (`colors.board_colors`):
    a ``color`` chosen by hand (`colors.manifest_colors`), else the control's grey for the
    group marked ``control``, the others the board's colours in manifest order."""
    names = [g["name"] for g in groups]
    control = next((g["name"] for g in groups if g.get("control") is True), None)
    return board_colors(names, control, manifest_colors(groups))


def depth_unit(rows: list[dict]) -> str:
    """The unit of the run's depths: "px" when no stack's file gave a z-step (each slice
    was taken as 1 µm, so a depth is a slice count), else "µm"."""
    sources = [str(r["result"].get("voxel_size_source", "")) for r in rows]
    if sources and all("z:default" in s.split(",") for s in sources):
        return "px"
    return "µm"


def in_unit(text: str, unit: str) -> str:
    """``text`` with its depths in ``unit`` (written in µm)."""
    return text if unit == "µm" else text.replace("µm", unit)


def plot_depth_curves(
    rows: list[dict],
    aggregates: dict[str, dict | None],
    colors: dict[str, str],
    ykey: str,
    ylabel: str,
    title: str,
    out_base: Path,
    auc_window: tuple[float, float] | None = None,
    unit: str = "µm",
) -> None:
    """One line per group (mean ± SEM band) + faint individual stacks.

    On the absolute curves each group's fitted λ curve is drawn (the mean of its
    accepted fits, I0·exp(−z/λ) + floor), and its legend entry says how many fits were
    accepted and how many λ lie beyond the stack.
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
    for g, agg in aggregates.items():
        c = colors[g]
        mine = [r for r in rows if r["group"] == g]
        for r in mine:  # individual stacks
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
        if ykey == "bg_subtracted":
            fits = [
                r["result"]["fit"]
                for r in mine
                if r["role"] == ROLE_PRIMARY and "fit" in r["result"]
            ]
            _plot_lambda_model(ax, agg, fits, c)
            lab += _lambda_note(agg, fits, unit)
        ax.plot(agg["depth_um"], mean, color=c, lw=2.2, zorder=3, label=lab)
    ax.set_xlabel(f"Depth ({unit})")
    ax.set_ylabel(ylabel)
    figure_fit.thousands(ax.yaxis)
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


def _plot_lambda_model(ax, agg: dict, fits: list, c: str) -> None:
    """Draw the group's fitted curve: the mean over its accepted fits of
    I0·exp(−z/λ) + floor (no floor when none was fitted), on the group's depths."""
    ok = [f for f in fits if f.fit_ok]
    if not ok:
        return
    z = np.asarray(agg["depth_um"], dtype=float)
    curves = [f.I0 * np.exp(-z / f.lambda_um) + (f.offset or 0.0) for f in ok]
    ax.plot(z, np.mean(curves, axis=0), color=c, lw=1.1, ls=(0, (4, 2)), alpha=0.9, zorder=4)


def _lambda_note(agg: dict, fits: list, unit: str) -> str:
    """The group's λ for its legend entry: the mean of its accepted fits and how many of
    its stacks those are, so a one-stack λ is never read as a confident group value; the
    stacks whose λ lies beyond the stack (right-censored) with the depth it exceeds."""
    n, k = agg["n"], agg.get("n_lambda_ok", 0)
    beyond = [f.bound_um for f in fits if f.censored == "above" and f.bound_um is not None]
    if k:
        lam, lam_sem = agg["lambda_mean_um"], agg.get("lambda_sem_um", float("nan"))
        spread = "" if np.isnan(lam_sem) else f"±{lam_sem:.0f}"  # no SEM from one fit
        more = f", {len(beyond)} beyond the stack" if beyond else ""
        r2 = agg.get("r_squared_mean", float("nan"))
        return f"\n  λ={lam:.0f}{spread} {unit}, R²={r2:.2f} ({k}/{n} fits accepted{more})"
    if beyond:
        return f"\n  λ > {min(beyond):.0f} {unit} ({len(beyond)}/{n} beyond the stack)"
    return f"\n  no λ fit accepted (0/{n})" if fits else ""


def _spread(values: list[float]) -> np.ndarray:
    """Offsets that spread a group's dots across ±`_SPREAD`, in the order of their values,
    so dots of near values stand apart."""
    if len(values) < 2:
        return np.zeros(len(values))
    out = np.empty(len(values))
    out[np.argsort(values, kind="stable")] = np.linspace(-_SPREAD, _SPREAD, len(values))
    return out


def _dots_and_mean(ax, at: float, vals: list[float], c: str, rows: bool, half: float) -> None:
    """A group's values as dots around ``at``, its mean as an ink line ``half`` wide either
    side, and its SEM as a whisker from `_SEM_MIN_N` values."""
    d = stats.describe(vals)  # NaN values (a window past the stack) are dropped
    kept = [v for v in vals if np.isfinite(v)]
    if not kept:
        return
    pos = at + _spread(kept) * (half / _MEAN_HALF)

    def put(a, b):
        return (b, a) if rows else (a, b)

    ax.scatter(*put(pos, kept), color=c, edgecolors=PAPER, s=36, lw=0.7, zorder=3)
    ax.plot(
        *put([at - half, at + half], [d["mean"]] * 2),
        color=PALETTE["ink"],
        lw=2,
        zorder=4,
        gid="mean",
    )
    if len(kept) >= _SEM_MIN_N:
        err = {"xerr" if rows else "yerr": d["sem"]}
        ax.errorbar(
            *put(at, d["mean"]), fmt="none", ecolor=PALETTE["ink"], capsize=3, lw=1, zorder=4, **err
        )


def _primary_values(rows: list[dict], group: str, value) -> list[float]:
    """``value(result)`` of each primary stack of ``group``."""
    return [value(r["result"]) for r in rows if r["group"] == group and r["role"] == ROLE_PRIMARY]


def plot_auc(
    rows: list[dict],
    colors: dict[str, str],
    window: tuple,
    out_base: Path,
    use_normalized: bool = True,
    unit: str = "µm",
) -> None:
    """Every primary stack's AUC over one window and its group's mean (± SEM from three
    stacks), named as the board names the measure; past eight groups, one row each."""
    metric = "normalized" if use_normalized else "absolute"
    lab = window_label(window)
    groups = list(colors.keys())
    rows_layout = len(groups) >= figure_fit.ROWS_FROM
    size = (4.6, 1.4 + 0.24 * len(groups)) if rows_layout else (3.6, 3.8)
    fig, ax = plt.subplots(figsize=size)
    for i, g in enumerate(groups):
        vals = _primary_values(rows, g, lambda res: res["auc"][lab][metric])
        _dots_and_mean(ax, i, vals, colors[g], rows_layout, _MEAN_HALF)
    measure = f"auc_{metric}"
    value_title = in_unit(measures.axis_title(measure), unit)
    if rows_layout:
        shown, said = figure_fit.short_names(groups, figure_fit.ROW_CHARS)
        ax.set_yticks(range(len(groups)), shown)
        ax.set_ylim(len(groups) - 0.5, -0.5)
        figure_fit.name_axis(ax.yaxis, said)
        ax.set_xlabel(value_title)
        figure_fit.thousands(ax.xaxis)
    else:
        ax.set_xticks(range(len(groups)), groups)
        ax.set_ylabel(value_title)
        figure_fit.thousands(ax.yaxis)
        ax.set_xlim(-0.6, len(groups) - 0.4)
    ax.set_title(in_unit(measures.label(f"{measure}_{lab}"), unit))
    _save(fig, out_base, names_on=None if rows_layout else ax, ylabel_on=ax)


def plot_retention_multiwindow(
    rows: list[dict],
    colors: dict[str, str],
    windows: list[tuple],
    out_base: Path,
    title: str = "Fraction retained (normalised AUC ÷ window)",
    ylabel: str = "Fraction retained",
    unit: str = "µm",
) -> None:
    """Each group's mean retained fraction (AUC_norm / covered width) per window, with
    every stack's.

    Dividing normalised AUC by the depth it was integrated over gives the average
    fraction of surface signal retained across that depth window (0-1), so windows
    of different sizes sit on one comparable axis and a gap between groups that
    widens with depth is visible at a glance. The divisor is the part of the window
    the stack covers (``covered_um``): a stack shorter than the window has only that
    much area, so dividing by the full width would read as lost signal. Past eight
    groups each window is a panel of its own, one row per group.
    """
    groups = list(colors.keys())
    labels = [window_label(w) for w in windows]
    if len(groups) >= figure_fit.ROWS_FROM:
        _retention_rows(rows, colors, windows, out_base, title, ylabel, unit)
        return
    x = np.arange(len(windows))
    width = 0.8 / max(len(groups), 1)
    fig, ax = plt.subplots(figsize=(1.6 + 1.3 * len(windows), 3.8))
    top = 1.0
    for gi, g in enumerate(groups):
        offset = (gi - (len(groups) - 1) / 2) * width
        for wi, lab in enumerate(labels):
            fr = _primary_values(rows, g, lambda res, lab=lab: _retained(res["auc"][lab]))
            _dots_and_mean(ax, x[wi] + offset, fr, colors[g], False, width * 0.4)
            d = stats.describe(fr)
            top = np.nanmax([top, *fr, d["mean"] + np.nan_to_num(d["sem"])])
        ax.scatter([], [], color=colors[g], edgecolors=PAPER, s=36, label=g)  # legend key
    ax.set_xticks(x, [in_unit(window_title(w), unit) for w in windows])
    ax.set_ylabel(ylabel)
    ax.set_title(title)
    ax.set_ylim(0, top * _HEADROOM)
    if ax.get_legend_handles_labels()[1]:  # no legend for a plot with no named curve
        ax.legend()
    _save(fig, out_base, legend_on=ax, ylabel_on=ax)


def _retention_rows(rows, colors, windows, out_base: Path, title: str, xlabel: str, unit: str):
    """`plot_retention_multiwindow` for many groups: a panel per window, a row per group
    (named once, at the left), the retained fraction across."""
    groups = list(colors.keys())
    fig, axes = plt.subplots(
        1,
        len(windows),
        sharey=True,
        squeeze=False,
        figsize=(1.6 + 2.0 * len(windows), 1.6 + 0.24 * len(groups)),
    )
    for ax, w in zip(axes[0], windows):
        lab = window_label(w)
        top = 1.0
        for gi, g in enumerate(groups):
            fr = _primary_values(rows, g, lambda res, lab=lab: _retained(res["auc"][lab]))
            _dots_and_mean(ax, gi, fr, colors[g], True, _MEAN_HALF)
            top = np.nanmax([top, *fr])
        ax.set_xlim(0, top * _HEADROOM)
        ax.set_title(in_unit(window_title(w), unit))
    first = axes[0][0]
    shown, said = figure_fit.short_names(groups, figure_fit.ROW_CHARS)
    first.set_yticks(range(len(groups)), shown)
    first.set_ylim(len(groups) - 0.5, -0.5)
    figure_fit.name_axis(first.yaxis, said)
    fig.supxlabel(xlabel)
    fig.suptitle(title)
    _save(fig, out_base)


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

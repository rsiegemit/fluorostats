"""Figures for the depth-penetration batch driver (`depth_batch`).

Depth-vs-intensity curves (group mean ± SEM over faint individual stacks, with
the group's fitted λ curve), per-window AUC dot plots (every stack and its group's
mean, as the board draws them), the signal left at each depth asked for, and the
multi-window retention summary. A saved figure carries no title over its plot: its file
and the Figures list name it. Each writes
``<out_base>.png`` (`pubfig.EXPORT_DPI`) and ``.pdf``, with a caption under the plot saying
what its marks are (the mean and its SEM, extra fields drawn apart). Depths are in µm, or in px (slices) when no
stack's file gave a z-step (`depth_unit`).
"""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

from . import figure_fit, measures, stats
from .colors import CONDITION_COLOURS, PAPER, board_colors, manifest_colors
from .depth import window_label, window_title
from .depth_tables import retention_column
from .manifest import ROLE_PRIMARY
from .pubfig import EXPORT_DPI, PALETTE, ROW_IN, lighten, save_figure, tight_layout

# A whisker needs this many stacks; with fewer the spread is not worth one (as `plots`).
_SEM_MIN_N = 3
# How far a group's dots spread either side of its place, in group spacings.
_SPREAD = 0.2
# Half the width of the line marking a group's mean, in group spacings.
_MEAN_HALF = 0.28
# Headroom above the highest point of the retention figure, as a share of it.
_HEADROOM = 1.08
# A dot's area in points², and its diameter in inches: dots nearer than this along the value
# axis would overlap, so only those are set apart (`_swarm`).
_DOT_S = 36
_DOT_IN = _DOT_S**0.5 / 72
# The share of a figure's height (or width, in rows) its plot takes, near enough to tell
# which dots overlap.
_PLOT_SHARE = 0.7
# The figure sizes, in inches: depth curves; a few groups' AUC; the room a figure of rows
# keeps for its frame and its width; the retention figure's frame and width per window.
_CURVES_IN = (4.6, 3.6)
_AUC_IN = (3.6, 3.8)
_ROWS_FRAME_IN, _ROWS_WIDTH_IN = 1.4, 4.6
_RETENTION_FRAME_IN, _RETENTION_WINDOW_IN, _RETENTION_ROWS_WINDOW_IN = 1.6, 1.3, 2.0
# The fewest of a group's fits that must be accepted for its model curve to stand for it.
_MODEL_SHARE = 0.5
# What the marks are, said once under each plot (the Methods says the same: mean ± SEM, no
# whisker under `_SEM_MIN_N` stacks).
_CAPTION_DOTS = f"Line: mean ± SEM (no whisker under {_SEM_MIN_N} stacks)"
# Past `CONDITION_COLOURS` groups the depth curves are a small panel per group: at most
# this many panels across, each this many inches square, in a frame this many inches wide.
_PANEL_COLS = 6
_PANEL_IN, _PANEL_FRAME_IN = 1.7, 1.2
# The room kept between a legend below the plot and the caption under it, in points.
_GAP_PX = 6
# Where each stack's faint line sits: over the SEM band (zorder 2), under the mean's line (3).
_STACK_Z = 2.5
_CAPTION_CURVES = "Line and band: mean ± SEM of the stacks; faint: each stack"
_CAPTION_EXTRA = "open circles: extra fields, not in the mean"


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
    title: str | None,
    out_base: Path,
    auc_window: tuple[float, float] | None = None,
    unit: str = "µm",
) -> None:
    """One line per group (mean ± SEM band) + faint individual stacks; ``title`` over it
    when given (a saved run figure has none: its file and the Figures list name it).

    On the absolute curves each group's fitted λ curve is drawn (the mean of its
    accepted fits, I0·exp(−z/λ) + floor), and its legend entry says how many fits were
    accepted and how many λ lie beyond the stack.
    """
    faint = any(r["role"] != ROLE_PRIMARY for r in rows)
    caption = _CAPTION_CURVES + ("; dashed: extra fields, not in the mean" if faint else "")
    if len(aggregates) > CONDITION_COLOURS:
        fig = _curves_panels(rows, aggregates, colors, ykey, ylabel, title, auc_window, unit)
        panels = [ax for ax in fig.axes if ax.axison]
        _save(fig, out_base, caption=caption, titles_on=panels)
        return
    fig, ax = plt.subplots(figsize=_CURVES_IN)
    _shade_window(ax, rows, auc_window)
    for g, agg in aggregates.items():
        _group_curves(ax, rows, g, agg, colors[g], ykey, unit, label=True)
    ax.set_xlabel(f"Depth ({unit})")
    ax.set_ylabel(ylabel)
    figure_fit.thousands(ax.yaxis)
    if title:
        ax.set_title(title)
    if ax.get_legend_handles_labels()[1]:  # no legend for a plot with no named curve
        ax.legend()
    _depth_axis(ax, rows)
    _save(fig, out_base, legend_on=ax, ylabel_on=ax, caption=caption)


def _curves_panels(rows, aggregates, colors, ykey, ylabel, title, auc_window, unit):
    """`plot_depth_curves` past `CONDITION_COLOURS` groups: a small panel per group, named
    over it, on shared axes, so no legend of thirty swatches has to tell them apart."""
    groups = list(aggregates)
    ncols = min(_PANEL_COLS, int(np.ceil(np.sqrt(len(groups)))))
    nrows = int(np.ceil(len(groups) / ncols))
    fig, axes = plt.subplots(
        nrows,
        ncols,
        sharex=True,
        sharey=True,
        squeeze=False,
        figsize=(_PANEL_FRAME_IN + _PANEL_IN * ncols, _PANEL_FRAME_IN + _PANEL_IN * nrows),
    )
    shown, said = figure_fit.short_names(groups, figure_fit.ROW_CHARS)
    for ax, g, name in zip(axes.flat, groups, shown):
        _shade_window(ax, rows, auc_window)
        n = _group_curves(ax, rows, g, aggregates[g], colors[g], ykey, unit, label=False)
        ax.set_title(f"{name} (n={n})" if n else name, fontsize="small")
        _depth_axis(ax, rows)
    for ax in axes.flat[len(groups) :]:
        ax.set_axis_off()
    figure_fit.thousands(axes[0][0].yaxis)
    fig.supxlabel(f"Depth ({unit})" + (f"; {said}" if said else ""))
    fig.supylabel(ylabel)
    if title:
        fig.suptitle(title)
    return fig


def _shade_window(ax, rows: list[dict], auc_window: tuple[float, float] | None) -> None:
    """Shade the AUC window: the axis spans the data's depth, so a window reaching past
    the deepest stack is shaded to that depth, with no end line, instead of stretching it."""
    if auc_window is None:
        return
    deepest = max((float(np.max(r["result"]["depth_um"])) for r in rows), default=np.inf)
    end = min(auc_window[1], deepest)
    ax.axvspan(auc_window[0], end, color=PALETTE["highlight"], alpha=0.08, lw=0, zorder=0)
    if auc_window[1] <= deepest:
        ax.axvline(auc_window[1], color=PALETTE["muted"], lw=0.8, ls=":", zorder=0)


def _group_curves(ax, rows, g, agg, c: str, ykey: str, unit: str, label: bool) -> int:
    """Draw group ``g``: each stack faint, its mean ± SEM band and line, and on the
    absolute curves its λ model; the line takes its legend entry when ``label``. How many
    stacks its mean is of (0 when none)."""
    mine = [r for r in rows if r["group"] == g]
    # individual stacks over the band, under the mean: with two stacks the band's edges are
    # the stacks, so drawn under it the caption's "faint: each stack" showed nothing
    for r in mine:
        res = r["result"]
        faint = r["role"] != ROLE_PRIMARY
        ax.plot(
            res["depth_um"],
            res[ykey],
            color=c,
            lw=0.8,
            alpha=0.35,
            ls="--" if faint else "-",
            zorder=_STACK_Z,
        )
    if agg is None:
        return 0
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
            r["result"]["fit"] for r in mine if r["role"] == ROLE_PRIMARY and "fit" in r["result"]
        ]
        _plot_lambda_model(ax, agg, fits, c)
        lab += _lambda_note(agg, fits, unit)
    ax.plot(agg["depth_um"], mean, color=c, lw=2.2, zorder=3, label=lab if label else None)
    return int(agg["n"])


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
    I0·exp(−z/λ) + floor (no floor when none was fitted), on the group's depths; only when
    at least half its fits were accepted (`_MODEL_SHARE`), so a curve of one stack in four
    never stands for the group (its legend entry says how many were)."""
    ok = [f for f in fits if f.fit_ok]
    if not ok or len(ok) < _MODEL_SHARE * len(fits):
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


def _swarm(values: list[float], near: float) -> np.ndarray:
    """A beeswarm: each dot's offset from its group's place, 0 unless a dot already placed
    lies within ``near`` along the value axis and beside it, then the nearest free step
    either side, within ±`_SPREAD` (values in order, so a rerun draws the same figure)."""
    step = _SPREAD / 4
    tries = [0.0] + [k * sign * step for k in range(1, 5) for sign in (1, -1)]
    out = np.zeros(len(values))
    placed: list[tuple[float, float]] = []
    for i in np.argsort(values, kind="stable"):
        v = values[i]

        def free(x: float) -> bool:
            return all(abs(v - pv) >= near or abs(x - px) >= step * 0.9 for px, pv in placed)

        x = next((t for t in tries if free(t)), tries[-1])
        out[i] = x
        placed.append((x, v))
    return out


def _near(values, length_in: float) -> float:
    """How close two values may be along a value axis ``length_in`` long before their dots
    overlap: a dot's diameter in data units, the axis spanning the values and 0."""
    finite = [v for v in values if np.isfinite(v)]
    if not finite:
        return 0.0
    span = max(max(finite), 0.0) - min(min(finite), 0.0)
    return span * _DOT_IN / (length_in * _PLOT_SHARE)


def _dots_and_mean(
    ax, at: float, vals: list[float], c: str, rows: bool, half: float, near: float, extra=()
) -> None:
    """A group's values as dots around ``at`` (set apart only where they would overlap,
    `_swarm`), its ``extra`` fields as open circles (not in the mean), its mean as an ink line
    ``half`` wide either side, and its SEM as a whisker from `_SEM_MIN_N` values."""
    d = stats.describe(vals)  # NaN values (a window past the stack) are dropped
    kept = [v for v in vals if np.isfinite(v)]
    more = [v for v in extra if np.isfinite(v)]
    if not kept and not more:
        return
    offsets = _swarm(kept + more, near) * (half / _MEAN_HALF)

    def put(a, b):
        return (b, a) if rows else (a, b)

    if more:
        pos = at + offsets[len(kept) :]
        ax.scatter(*put(pos, more), facecolors="none", edgecolors=c, s=_DOT_S, lw=1, zorder=3)
    if not kept:
        return
    pos = at + offsets[: len(kept)]
    ax.scatter(*put(pos, kept), color=c, edgecolors=PAPER, s=_DOT_S, lw=0.7, zorder=3)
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


def _primary_values(rows: list[dict], group: str, value, primary: bool = True) -> list[float]:
    """``value(result)`` of each primary stack of ``group`` (with ``primary`` False, of each
    of its extra fields)."""
    return [
        value(r["result"])
        for r in rows
        if r["group"] == group and (r["role"] == ROLE_PRIMARY) is primary
    ]


def _dots_caption(rows: list[dict]) -> str:
    """The caption of a dot figure: its mean and whisker, and its open circles if any."""
    extra = any(r["role"] != ROLE_PRIMARY for r in rows)
    return f"{_CAPTION_DOTS}; {_CAPTION_EXTRA}" if extra else _CAPTION_DOTS


def plot_auc(
    rows: list[dict],
    colors: dict[str, str],
    window: tuple,
    out_base: Path,
    use_normalized: bool = True,
    unit: str = "µm",
) -> None:
    """Every primary stack's AUC over one window and its group's mean (± SEM from three
    stacks), its extra fields as open circles, named as the board names the measure; past
    eight groups, one row each."""
    metric = "normalized" if use_normalized else "absolute"
    lab = window_label(window)
    measure = f"auc_{metric}"
    # the window in the value axis's title, not over the plot: a saved per-measure figure
    # carries no title of its own (the file and the Figures list name it). The unit follows
    # the measure and the window comes after, as the board writes it (lib/metrics.ts
    # labelWithUnit): "Normalised AUC (µm), 0–200 µm", never a window's µm then "(µm)"
    window_words = measures.label(f"{measure}_{lab}").removeprefix(measures.label(measure))
    value_title = in_unit(measures.axis_title(measure) + window_words, unit)
    _plot_dots(rows, colors, lambda res: res["auc"][lab][metric], value_title, out_base)


def plot_retention(
    rows: list[dict], colors: dict[str, str], depth_um: float, out_base: Path, unit: str = "µm"
) -> None:
    """Every primary stack's signal left at ``depth_um`` (its surface-normalised profile
    there, in % as the board shows it) and its group's mean, drawn as `plot_auc` draws an
    AUC; a stack shorter than the depth has none (r14 paper L9)."""
    value_title = in_unit(measures.axis_title(retention_column(depth_um)), unit)
    _plot_dots(rows, colors, lambda res: 100 * res["retention"][depth_um], value_title, out_base)


def _plot_dots(rows: list[dict], colors: dict[str, str], value, value_title: str, out_base: Path):
    """`plot_auc`'s figure of one measure (``value`` of a stack's result), its value axis
    titled ``value_title``."""
    groups = list(colors.keys())
    rows_layout = len(groups) >= figure_fit.ROWS_FROM
    rows_size = (_ROWS_WIDTH_IN, _ROWS_FRAME_IN + ROW_IN * len(groups))
    size = rows_size if rows_layout else _AUC_IN
    fig, ax = plt.subplots(figsize=size)
    every = [value(r["result"]) for r in rows if r["group"] in colors]
    near = _near(every, size[0] if rows_layout else size[1])
    for i, g in enumerate(groups):
        vals = _primary_values(rows, g, value)
        extra = _primary_values(rows, g, value, primary=False)
        _dots_and_mean(ax, i, vals, colors[g], rows_layout, _MEAN_HALF, near, extra)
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
    names = None if rows_layout else ax
    _save(fig, out_base, names_on=names, ylabel_on=ax, caption=_dots_caption(rows))


def plot_retention_multiwindow(
    rows: list[dict],
    colors: dict[str, str],
    windows: list[tuple],
    out_base: Path,
    title: str | None = None,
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
    size = (_RETENTION_FRAME_IN + _RETENTION_WINDOW_IN * len(windows), _AUC_IN[1])
    fig, ax = plt.subplots(figsize=size)
    near = _near([_retained(r["result"]["auc"][lab]) for r in rows for lab in labels], size[1])
    top = 1.0
    for gi, g in enumerate(groups):
        offset = (gi - (len(groups) - 1) / 2) * width
        for wi, lab in enumerate(labels):
            fr = _primary_values(rows, g, lambda res, lab=lab: _retained(res["auc"][lab]))
            extra = _primary_values(
                rows, g, lambda res, lab=lab: _retained(res["auc"][lab]), primary=False
            )
            _dots_and_mean(ax, x[wi] + offset, fr, colors[g], False, width * 0.4, near, extra)
            d = stats.describe(fr)
            top = np.nanmax([top, *fr, *extra, d["mean"] + np.nan_to_num(d["sem"])])
        ax.scatter([], [], color=colors[g], edgecolors=PAPER, s=_DOT_S, label=g)  # legend key
    ax.set_xticks(x, [in_unit(window_title(w), unit) for w in windows])
    ax.set_ylabel(ylabel)
    if title:
        ax.set_title(title)
    ax.set_ylim(0, top * _HEADROOM)
    if ax.get_legend_handles_labels()[1]:  # no legend for a plot with no named curve
        ax.legend()
    _save(fig, out_base, legend_on=ax, ylabel_on=ax, caption=_dots_caption(rows))


def _retention_rows(
    rows, colors, windows, out_base: Path, title: str | None, xlabel: str, unit: str
):
    """`plot_retention_multiwindow` for many groups: a panel per window, a row per group
    (named once, at the left), the retained fraction across."""
    groups = list(colors.keys())
    width = _RETENTION_FRAME_IN + _RETENTION_ROWS_WINDOW_IN * len(windows)
    fig, axes = plt.subplots(
        1,
        len(windows),
        sharey=True,
        squeeze=False,
        figsize=(width, _RETENTION_FRAME_IN + ROW_IN * len(groups)),
    )
    for ax, w in zip(axes[0], windows):
        lab = window_label(w)
        top = 1.0
        near = _near([_retained(r["result"]["auc"][lab]) for r in rows], _RETENTION_ROWS_WINDOW_IN)
        for gi, g in enumerate(groups):
            fr = _primary_values(rows, g, lambda res, lab=lab: _retained(res["auc"][lab]))
            extra = _primary_values(
                rows, g, lambda res, lab=lab: _retained(res["auc"][lab]), primary=False
            )
            _dots_and_mean(ax, gi, fr, colors[g], True, _MEAN_HALF, near, extra)
            top = np.nanmax([top, *fr, *extra])
        ax.set_xlim(0, top * _HEADROOM)
        ax.set_title(in_unit(window_title(w), unit))
    first = axes[0][0]
    shown, said = figure_fit.short_names(groups, figure_fit.ROW_CHARS)
    first.set_yticks(range(len(groups)), shown)
    first.set_ylim(len(groups) - 0.5, -0.5)
    figure_fit.name_axis(first.yaxis, said)
    fig.supxlabel(xlabel)
    if title:
        fig.suptitle(title)
    _save(fig, out_base, caption=_dots_caption(rows))


def _retained(auc: dict) -> float:
    """Mean retained fraction over the covered part of a window; NaN when none is."""
    return auc["normalized"] / auc["covered_um"] if auc["covered_um"] > 0 else float("nan")


def _caption(fig, text: str):
    """Write ``text`` under the plot, at the figure's foot; the text."""
    note = fig.text(
        0.01, 0.01, text, ha="left", va="bottom", fontsize="small", color=PALETTE["ink"]
    )
    note.set_wrap(True)
    return note


def _room(fig, note) -> dict:
    """The layout room the caption ``note`` keeps at the figure's foot (`tight_layout`'s
    ``rect``), at the figure's present height."""
    height = note.get_window_extent(fig.canvas.get_renderer()).height
    return {"rect": (0, height / fig.bbox.height + 0.01, 1, 1)}


def _save(
    fig,
    out_base: Path,
    *,
    caption: str,
    names_on=None,
    legend_on=None,
    ylabel_on=None,
    titles_on=(),
):
    """Lay out and save ``fig`` as ``<out_base>.png`` and ``.pdf``, ``caption`` under it."""
    # Append, not with_suffix: a fractional window label ("0.5_100um") has a dot.
    note = _caption(fig, caption)
    tight_layout(fig, **_room(fig, note))
    # names that run into each other are wrapped or angled, a legend that would cover the
    # plot goes below it, a y title taller than the plot is wrapped, a panel's title wider
    # than the panel is wrapped; only then is the figure laid out again (one that fits is
    # untouched), the caption's room measured at the figure's new size
    names = names_on is not None and figure_fit.fit_names(fig, names_on)
    legend = legend_on is not None and figure_fit.fit_legend(fig, legend_on)
    ylabel = ylabel_on is not None and figure_fit.fit_ylabel(fig, ylabel_on)
    numbers = any([figure_fit.fit_value_ticks(fig, ax) for ax in fig.axes])
    titles = figure_fit.fit_titles(fig, titles_on)
    if names or legend or ylabel or numbers or titles:
        tight_layout(fig, **_room(fig, note))
    if legend:
        _close_gap(fig, legend_on.get_legend(), note)
    if names or legend:
        # the y title was fitted while the moved legend's room still stretched the plot, or
        # before wrapped or angled names took room under it; laid out again the plot is
        # shorter, so a title now taller than it is wrapped until it fits the plot as
        # finally laid out, or wrapping makes it no shorter (a word taller than the plot),
        # when the last wrap is kept (r14 desktop G1, r16 figure sweep)
        while ylabel_on is not None:
            label, said = ylabel_on.yaxis.label, ylabel_on.get_ylabel()
            tall = label.get_window_extent(fig.canvas.get_renderer()).height
            if not figure_fit.fit_ylabel(fig, ylabel_on):
                break
            if label.get_window_extent(fig.canvas.get_renderer()).height >= tall:
                label.set_text(said)
                break
            tight_layout(fig, **_room(fig, note))
            if legend:
                _close_gap(fig, legend_on.get_legend(), note)
    save_figure(
        fig,
        {
            out_base.parent / f"{out_base.name}.png": EXPORT_DPI,
            out_base.parent / f"{out_base.name}.pdf": None,
        },
    )


def _close_gap(fig, legend, note) -> None:
    """Take out the empty band a legend moved below the plot leaves under itself, above
    the caption, so the figure is no taller than its marks."""
    renderer = fig.canvas.get_renderer()
    floor = note.get_window_extent(renderer).y1
    gap = legend.get_window_extent(renderer).y0 - floor - _GAP_PX * fig.dpi / 72
    if gap > 0:
        fig.set_figheight(fig.get_figheight() - gap / fig.dpi)
        tight_layout(fig, **_room(fig, note))

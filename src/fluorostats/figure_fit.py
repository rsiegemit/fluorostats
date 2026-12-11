"""Fitting a figure's text to its room, only when it does not fit: condition names under
the bars that would run into each other are wrapped or angled (`fit_names`), a legend
that would cover the plot is moved beside it (`fit_legend`), and a y-axis title taller
than the plot is wrapped (`fit_ylabel`). A figure whose text already
fits is left exactly as it is, so its files do not change.
"""

from __future__ import annotations

import textwrap

import numpy as np
from matplotlib.collections import PathCollection

from . import figure_text, pubfig

# Room kept between neighbouring condition names, in px at the figure's dpi.
_NAME_GAP_PX = 4.0
# The most lines a wrapped name takes before the names are angled instead.
_NAME_LINES = 3
# How far angled names lean, in degrees.
_NAME_ANGLE = 40
# The longest an angled name runs before it is cut with an ellipsis.
_NAME_CHARS = 28
# Angled names sit this many of their line heights apart, measured across the lean.
_NAME_LEADING = 1.3


def fit_names(fig, ax) -> bool:
    """Make the condition names under ``ax`` stop running into each other: wrapped
    between words to their column, or angled when a wrapped name would still not
    fit or would take more than three lines. Names that already fit are left exactly
    as they are; whether any was changed."""
    texts = [t.get_text() for t in ax.get_xticklabels()]
    ticks = list(ax.get_xticks())
    if len(ticks) < 2:
        return False
    renderer = fig.canvas.get_renderer()
    xs = ax.transData.transform([(x, 0) for x in ticks])[:, 0]
    room = float(np.min(np.diff(np.sort(xs)))) - _NAME_GAP_PX

    def fits() -> bool:
        return all(t.get_window_extent(renderer).width <= room for t in ax.get_xticklabels())

    if fits():
        return False
    per_char = max(
        t.get_window_extent(renderer).width / max(1, len(t.get_text()))
        for t in ax.get_xticklabels()
    )
    chars = max(1, int(room / per_char))
    wrapped = [textwrap.fill(t, chars, break_long_words=False) for t in texts]
    if max(w.count("\n") + 1 for w in wrapped) <= _NAME_LINES:
        ax.set_xticks(ticks, wrapped)
        if fits():
            return True
    _angle_names(fig, ax, ticks, texts)
    return True


def _angle_names(fig, ax, ticks: list, texts: list[str]) -> None:
    """Angle the names under ``ax``, each cut to `_NAME_CHARS`, and widen the figure
    until neighbouring names stand a line and a bit apart across their lean."""
    cut = [t if len(t) <= _NAME_CHARS else t[: _NAME_CHARS - 1].rstrip() + "…" for t in texts]
    ax.set_xticks(ticks, cut, rotation=_NAME_ANGLE, ha="right", rotation_mode="anchor")
    line = max(t.get_fontsize() for t in ax.get_xticklabels()) * fig.dpi / 72
    xs = ax.transData.transform([(x, 0) for x in ticks])[:, 0]
    step = float(np.min(np.diff(np.sort(xs))))
    need = _NAME_LEADING * line / np.sin(np.radians(_NAME_ANGLE))
    if step < need:
        lo, hi = ax.get_xlim()
        fig.set_figwidth(fig.get_figwidth() + (need - step) * (hi - lo) / fig.dpi)


# The longest a legend entry's first line runs beside the plot before it is cut.
_LEGEND_CHARS = 40
# The share of the figure's height a legend beside the plot may take.
_LEGEND_HEIGHT = 0.8
# The room between the plot and a legend beside it, in axes widths.
_LEGEND_PAD = 0.03


def _cut_entry(label: str) -> str:
    """A legend entry with its first line (the condition's name) cut to `_LEGEND_CHARS`."""
    first, *rest = label.split("\n")
    if len(first) > _LEGEND_CHARS:
        first = first[: _LEGEND_CHARS - 1].rstrip() + "…"
    return "\n".join([first, *rest])


def _covers_data(legend, ax, renderer) -> bool:
    """Whether the legend's box holds any point of a line or of scattered points drawn on
    ``ax``, or overlaps any of its bars."""
    box = legend.get_window_extent(renderer)
    points = [line.get_xydata() for line in ax.get_lines()]
    # scattered points only: a line or band collection's offsets are no data
    points += [c.get_offsets() for c in ax.collections if isinstance(c, PathCollection)]
    for pts in points:
        xy = ax.transData.transform(np.asarray(pts, dtype=float).reshape(-1, 2))
        xy = xy[np.isfinite(xy).all(axis=1)]
        inside = (
            (xy[:, 0] >= box.x0)
            & (xy[:, 0] <= box.x1)
            & (xy[:, 1] >= box.y0)
            & (xy[:, 1] <= box.y1)
        )
        if inside.any():
            return True
    return any(box.overlaps(bar.get_window_extent(renderer)) for bar in ax.patches)


def fit_legend(fig, ax) -> bool:
    """Move the legend of ``ax`` beside the plot, its long names cut, and widen the
    figure by its width, when the legend covers any of the plotted lines; a legend
    clear of the data is left where it is. Whether it moved."""
    legend = ax.get_legend()
    if legend is None:
        return False
    renderer = fig.canvas.get_renderer()
    if not _covers_data(legend, ax, renderer):
        return False
    handles, labels = ax.get_legend_handles_labels()
    legend.remove()
    pubfig.tight_layout(fig)  # the plot takes back the room the legend it held squeezed it into
    entries = [_cut_entry(label) for label in labels]
    room = _LEGEND_HEIGHT * fig.get_figheight() * fig.dpi
    for ncols in range(1, len(entries) + 1):
        # as few columns as keep the legend within the figure's height
        beside = ax.legend(
            handles,
            entries,
            loc="upper left",
            bbox_to_anchor=(1 + _LEGEND_PAD, 1),
            borderaxespad=0,
            ncols=ncols,
        )
        figure_text.make_drawable(fig)  # measured in the fonts it is drawn in
        if beside.get_window_extent(renderer).height <= room or ncols == len(entries):
            break
        beside.remove()
    fig.set_figwidth(fig.get_figwidth() + beside.get_window_extent(renderer).width / fig.dpi)
    return True


def fit_ylabel(fig, ax) -> bool:
    """Wrap the y-axis title of ``ax`` between words into as few lines as keep it within
    the plot's height, when it runs past it (a long dye name, "(a.u., blank-subtracted)");
    a title that fits, or is one word, is left as it is. Whether it was wrapped."""
    label = ax.yaxis.get_label()
    text = label.get_text()
    renderer = fig.canvas.get_renderer()
    room = ax.get_window_extent(renderer).height
    if " " not in text or label.get_window_extent(renderer).height <= room:
        return False
    for lines in range(2, text.count(" ") + 2):
        label.set_text(_balanced(text, lines))
        if label.get_window_extent(renderer).height <= room:
            break
    return True


def _balanced(text: str, lines: int) -> str:
    """``text`` wrapped between words (never inside one, "blank-subtracted" stays whole)
    into at most ``lines`` lines, as even as that allows."""
    widths = range(-(-len(text) // lines), len(text) + 1)
    wraps = (textwrap.wrap(text, w, break_long_words=False, break_on_hyphens=False) for w in widths)
    return "\n".join(next(w for w in wraps if len(w) <= lines))


__all__ = ["fit_legend", "fit_names", "fit_ylabel"]

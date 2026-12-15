"""Fitting a figure's text to its room, only when it does not fit: condition names under
the bars that would run into each other are wrapped or angled (`fit_names`), a legend
that would cover the plot is moved below it (`fit_legend`), a y-axis title taller
than the plot is wrapped (`fit_ylabel`), and a title wider than its room is wrapped
(`fit_width`, `fit_titles`). A figure whose text already
fits is left exactly as it is, so its files do not change. A caption under the plot
(`caption`, its room `caption_room`) says what its marks are.
"""

from __future__ import annotations

import re
import textwrap

import numpy as np
from matplotlib import ticker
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
    if not ticks:
        return False
    renderer = fig.canvas.get_renderer()
    xs = ax.transData.transform([(x, 0) for x in ticks])[:, 0]
    if len(ticks) > 1:
        room = float(np.min(np.diff(np.sort(xs)))) - _NAME_GAP_PX
    else:  # a lone name, centred under its place, may take the figure's width there
        room = 2 * min(xs[0] - fig.bbox.x0, fig.bbox.x1 - xs[0])

    def fits() -> bool:
        return all(t.get_window_extent(renderer).width <= room for t in ax.get_xticklabels())

    if fits():
        return False
    shown, said = short_names(texts, _NAME_CHARS)
    if said:  # the words every name starts with go to the axis title, once
        name_axis(ax.xaxis, said)
        ax.set_xticks(ticks, shown)
        texts = shown
        if fits():
            return True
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
    """Angle the names under ``ax``, each cut to `_NAME_CHARS` so they stay apart
    (`short_names`), and widen the figure until neighbouring names stand a line and a bit
    apart across their lean."""
    cut, said = short_names(texts, _NAME_CHARS)
    name_axis(ax.xaxis, said)
    ax.set_xticks(ticks, cut, rotation=_NAME_ANGLE, ha="right", rotation_mode="anchor")
    if len(ticks) < 2:  # a lone name has no neighbour to stand apart from
        return
    line = max(t.get_fontsize() for t in ax.get_xticklabels()) * fig.dpi / pubfig.PT_PER_INCH
    xs = ax.transData.transform([(x, 0) for x in ticks])[:, 0]
    step = float(np.min(np.diff(np.sort(xs))))
    need = _NAME_LEADING * line / np.sin(np.radians(_NAME_ANGLE))
    if step < need:
        lo, hi = ax.get_xlim()
        fig.set_figwidth(fig.get_figwidth() + (need - step) * (hi - lo) / fig.dpi)


# The longest a legend entry's first line runs beside the plot before it is cut.
_LEGEND_CHARS = 40
# The share of the figure's width a legend below the plot may take.
_LEGEND_WIDTH = 0.95
# The room between the x-axis title and a legend below it, in axes heights.
_LEGEND_PAD = 0.03


# A legend name's sample count ("Gel (n=3)"), kept whole when the name before it is cut.
_COUNT = re.compile(r" \(n=[^()]*\)$")


def _counted(name: str) -> tuple[str, str]:
    """``name`` without its sample count, and the count ("" when it has none)."""
    m = _COUNT.search(name)
    return (name[: m.start()], m.group()) if m else (name, "")


def _cut_entries(labels: list[str]) -> list[str]:
    """Legend entries with their first lines (the conditions' names) cut to `_LEGEND_CHARS`
    so they stay apart (`distinct_names`); a name's "(n=…)" is kept after its cut name."""
    split = [label.split("\n") for label in labels]
    parts = [_counted(s[0]) for s in split]
    firsts = distinct_names([name for name, _ in parts], _LEGEND_CHARS)
    return [
        "\n".join([first + count, *s[1:]]) for first, (_, count), s in zip(firsts, parts, split)
    ]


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
    """Move the legend of ``ax`` below the plot (under its x-axis title), its long names
    cut, in as many columns as the figure's width holds, and make the figure taller by
    its height, when the legend covers any of the plotted data; a legend clear of the
    data is left where it is. Beside the plot it took up to half the figure's width.
    Whether it moved."""
    legend = ax.get_legend()
    if legend is None:
        return False
    renderer = fig.canvas.get_renderer()
    if not _covers_data(legend, ax, renderer):
        return False
    handles, labels = ax.get_legend_handles_labels()
    legend.remove()
    pubfig.tight_layout(fig)  # the plot takes back the room the legend it held squeezed it into
    entries = _cut_entries(labels)
    box = ax.get_window_extent(renderer)
    under = (ax.xaxis.get_tightbbox(renderer).y0 - box.y0) / box.height - _LEGEND_PAD
    room = _LEGEND_WIDTH * fig.bbox.width
    for ncols in range(len(entries), 0, -1):
        # as many columns as keep the legend within the figure's width
        below = ax.legend(
            handles,
            entries,
            loc="upper center",
            bbox_to_anchor=(0.5, under),
            borderaxespad=0,
            ncols=ncols,
        )
        figure_text.make_drawable(fig)  # measured in the fonts it is drawn in
        if below.get_window_extent(renderer).width <= room or ncols == 1:
            break
        below.remove()
    fig.set_figheight(fig.get_figheight() + below.get_window_extent(renderer).height / fig.dpi)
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


# Each step of making a title smaller to fit goes this much under its room.
_SHRINK_MARGIN = 0.97
# The most steps it takes.
_SHRINK_STEPS = 8


def fit_width(text, room: float) -> bool:
    """Wrap ``text`` (a title) between words into as few lines as keep it within ``room``
    px, when it is wider (a long condition name); when even a word a line is wider, make
    its type smaller until it fits. A title that fits is left as it is. Whether it changed."""
    renderer = text.figure.canvas.get_renderer()
    said = text.get_text()
    if text.get_window_extent(renderer).width <= room:
        return False
    for lines in range(2, said.count(" ") + 2):
        text.set_text(_balanced(said, lines))
        if text.get_window_extent(renderer).width <= room:
            return True
    # type does not scale quite in step with its size (hinting): a little under, until it
    # fits, in at most `_SHRINK_STEPS` steps (no room at all is never reached)
    for _ in range(_SHRINK_STEPS):
        width = text.get_window_extent(renderer).width
        if width <= room:
            break
        text.set_fontsize(text.get_fontsize() * _SHRINK_MARGIN * max(room, 0.0) / width)
    return True


def fit_titles(fig, axes) -> bool:
    """Fit the title over each of ``axes`` (a panel's name) to the panel's width
    (`fit_width`); titles that fit are left as they are. Whether any changed."""
    renderer = fig.canvas.get_renderer()
    return any([fit_width(ax.title, ax.get_window_extent(renderer).width) for ax in axes])


# ---------------------------------------------------------------------------
# Names cut so they stay apart (the board's rule, gui/src/lib/distinctNames.ts)
# ---------------------------------------------------------------------------

# Past this many conditions a figure lists them in rows, one name per row, as the board does
# (gui/src/features/results/board/labelLayout.ts MOST_COLUMNS).
ROWS_FROM = 9
# The longest a name runs at the start of its row before it is cut.
ROW_CHARS = 32
# A text added to an axis title (a shared start, a key) is wrapped to the plot's length at
# about this many ems a character (the board's CHAR_EM), never to fewer than so many characters.
_CHAR_EM = 0.58
_SAID_MIN_CHARS = 20


def _shared(names: list[str], i: int, head: str, tail: str) -> bool:
    """Whether ``head…tail`` matches a name of ``names`` other than the one at ``i``."""
    return any(j != i and n.startswith(head) and n.endswith(tail) for j, n in enumerate(names))


def _word_head(name: str, p: int) -> str:
    """The first ``p`` characters of ``name``, cut back to its last whole word if it has one."""
    head = name[:p]
    if p >= len(name) or name[p] == " ":
        return head.rstrip()
    space = head.rfind(" ")
    return head[:space].rstrip() if space > 0 else head


def _distinct(names: list[str], i: int, most: int) -> str:
    """Name ``i`` cut to ``most`` characters with an ellipsis, keeping the shortest tail
    that tells it from the others (from the start of its word when that still does)."""
    name = names[i]

    def word_from(k: int) -> int:
        return len(name) - 1 - name.rfind(" ", 0, len(name) - k)

    for s in range(most - 1):
        if _shared(names, i, name[: most - 1 - s], name[-s:] if s else ""):
            continue

        def fits(k: int) -> bool:
            return s < k <= most - 4 and not _shared(names, i, name[: most - 1 - k], name[-k:])

        word = word_from(s) if s else 0
        longer = word_from(word + 1) if word and word <= 2 else word
        t = longer if fits(longer) else word if fits(word) else s
        tail = name[-t:].lstrip() if t else ""
        whole = _word_head(name, most - 1 - t)
        head = name[: most - 1 - t] if _shared(names, i, whole, tail) else whole
        return f"{head}…{tail}"
    return f"{_word_head(name, most - 1)}…"


def distinct_names(names: list[str], most: int) -> list[str]:
    """Each of ``names`` within ``most`` characters: whole when it fits, else with a middle
    ellipsis, no two alike unless the names are."""
    return [n if len(n) <= most else _distinct(names, i, most) for i, n in enumerate(names)]


def _shared_start(names: list[str]) -> str:
    """The whole words every name of ``names`` starts with, leaving each some words of its
    own; "" when there are none."""
    words = [n.split(" ") for n in names]
    k = 0
    while all(len(w) > k + 1 for w in words) and len({w[k] for w in words}) == 1:
        k += 1
    return " ".join(words[0][:k])


def short_names(names: list[str], most: int) -> tuple[list[str], str]:
    """``names`` within ``most`` characters, still telling the conditions apart, and what
    the axis title must then add (`name_axis`): names that fit are left as they are; else
    the whole words they all start with move to the title ("<start> …"), and the rest are
    cut in the middle (`distinct_names`). Names no cut tells apart become "1", "2", … and the
    title gives the key."""
    if all(len(n) <= most for n in names) or len(names) < 2:
        return list(names), ""
    start = _shared_start(names)
    rest = [n[len(start) :].lstrip() for n in names] if start else list(names)
    shown = distinct_names(rest, most)
    if len(set(shown)) < len(set(names)):
        return [str(i) for i in range(1, len(names) + 1)], "; ".join(
            f"{i} = {n}" for i, n in enumerate(names, 1)
        )
    return shown, f"{start} …" if start else ""


def name_axis(axis, said: str) -> None:
    """Add ``said`` (`short_names`) to the title of the axis holding the names, wrapped to
    the length of the plot along that axis."""
    if not said:
        return
    label = axis.get_label_text()
    ax = axis.axes
    box = ax.get_position()
    across = axis is ax.xaxis
    length_in = (
        (box.width * ax.figure.get_figwidth())
        if across
        else (box.height * ax.figure.get_figheight())
    )
    size = axis.label.get_fontsize()
    chars = max(_SAID_MIN_CHARS, int(length_in * pubfig.PT_PER_INCH / (size * _CHAR_EM)))
    text = f"{label}: {said}" if label else said
    # the "…" that ends the shared start stays with its last word, never alone on a line
    wrapped = textwrap.fill(text.replace(" …", " …"), chars)
    axis.set_label_text(wrapped.replace(" …", " …"))


# ---------------------------------------------------------------------------
# Numbers on a value axis
# ---------------------------------------------------------------------------


class _Grouped(ticker.ScalarFormatter):
    """Tick values from 1,000 up with thousands separators and the decimals the ticks
    need, as the board writes them; smaller values as matplotlib writes them. Grouped
    ticks are whole values: no "1e6" multiplier is drawn over the axis beside them."""

    # the ticks as last set, kept here: matplotlib 3.11 makes the formatter's own private
    _ticks: list = []

    def set_locs(self, locs):
        self._ticks = list(locs)
        # grouped ticks get no "1e6" multiplier (public API; the order of magnitude itself
        # became private in matplotlib 3.11)
        self.set_scientific(not self._grouped())
        super().set_locs(locs)

    def _grouped(self) -> bool:
        return bool(self._ticks) and max(abs(v) for v in self._ticks) >= 1000

    def __call__(self, x, pos=None):
        if not self._grouped():
            return super().__call__(x, pos)
        places = next(
            (d for d in range(7) if all(abs(round(v, d) - v) < 1e-9 for v in self._ticks)), 6
        )
        return f"{x:,.{places}f}".replace("-", "−")


def thousands(axis) -> None:
    """Write the tick values of ``axis`` (an x or y axis) with thousands separators."""
    axis.set_major_formatter(_Grouped(useOffset=False))


def fit_value_ticks(fig, ax) -> bool:
    """Thin the numbers along the x axis of ``ax`` when they run into each other (long
    values, "17,500 20,000 22,500"): fewer ticks, at the round steps matplotlib picks, until
    they stand apart. Numbers that fit, or names (not numbers) under the plot, are left as
    they are; whether any tick was dropped."""
    axis = ax.xaxis
    if not isinstance(axis.get_major_formatter(), ticker.ScalarFormatter):
        return False
    renderer = fig.canvas.get_renderer()

    def touching() -> bool:
        boxes = sorted(
            (t.get_window_extent(renderer) for t in axis.get_ticklabels() if t.get_text()),
            key=lambda b: b.x0,
        )
        return any(b.x0 - a.x1 < _NAME_GAP_PX for a, b in zip(boxes, boxes[1:]))

    if not touching():
        return False
    for bins in range(len(axis.get_majorticklocs()) - 1, 1, -1):
        axis.set_major_locator(ticker.MaxNLocator(nbins=bins))
        fig.canvas.draw()
        if not touching():
            break
    return True


def caption(fig, text: str):
    """Write ``text`` under the plot, at the figure's foot; the text."""
    note = fig.text(
        0.01, 0.01, text, ha="left", va="bottom", fontsize="small", color=pubfig.PALETTE["ink"]
    )
    note.set_wrap(True)
    return note


def caption_room(fig, note) -> dict:
    """The layout room the caption ``note`` keeps at the figure's foot (`tight_layout`'s
    ``rect``), at the figure's present height."""
    height = note.get_window_extent(fig.canvas.get_renderer()).height
    return {"rect": (0, height / fig.bbox.height + 0.01, 1, 1)}


__all__ = [
    "ROWS_FROM",
    "ROW_CHARS",
    "caption",
    "caption_room",
    "distinct_names",
    "fit_legend",
    "fit_names",
    "fit_titles",
    "fit_value_ticks",
    "fit_width",
    "fit_ylabel",
    "name_axis",
    "short_names",
    "thousands",
]

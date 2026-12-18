"""Colours: the Okabe-Ito and house palettes and per-group colour choice.

Split from :mod:`fluorostats.pubfig`, which re-exports every name here.
"""

from __future__ import annotations

import json
from pathlib import Path

from .natural_order import ordered_series

# No matplotlib at import: the QC overlays take their colour from here, in worker processes
# that must load matplotlib only once its backend is set (`parallel.init_worker`).

# ---- Okabe-Ito palette (colourblind-safe) ----
OKABE = {
    "black": "#000000",
    "orange": "#E69F00",
    "sky": "#56B4E9",
    "green": "#009E73",
    "yellow": "#F0E442",
    "blue": "#0072B2",
    "vermillion": "#D55E00",
    "purple": "#CC79A7",
    "grey": "#999999",
    "lgrey": "#C4C9D0",
}

# The house palette (the "house" theme and the CLI / depth / render figures).
PALETTE = {
    "primary": "#3F6AB3",  # cool slate blue
    "accent": "#E25C5C",  # warm coral red
    "highlight": "#E8A946",  # soft amber
    "muted": "#9AA4B0",  # cool grey
    "ink": "#1F2937",  # deep blue-grey for text
    "paper": "#FCFCFA",  # off-white background
    "grid": "#E5E7EB",  # very light grey gridlines
    "background": "#FCFCFA",
    "panel": "#FFFFFF",
}

# The board's condition colours, by slot, from condition_colors.json, which the interface
# reads too (gui/src/lib/conditionTokens.ts sets them as --c-1 to --c-6, --c-ctrl, --c-7 to
# --c-10): what a figure of a run draws its conditions in when none was given a colour, the
# same colours the board shows (figures follow the screen). Slot CONTROL_SLOT, the grey, is
# only ever the control's.
_PALETTE = json.loads(Path(__file__).with_name("condition_colors.json").read_text(encoding="utf-8"))
FIGURE_SERIES = tuple(_PALETTE["series"])
CONTROL_SLOT = _PALETTE["control_slot"]
# How many colours a condition other than the control can have. A run with more such
# conditions draws every one of them in the first colour (`board_colors`, as the board:
# gui/src/lib/color.ts `conditionColors`): their names tell them apart, never colours that
# repeat, near-identical neighbours or hatches.
CONDITION_COLOURS = len(FIGURE_SERIES) - 1

# An ordered series of conditions (a dose or time series, `natural_order.ordered_series`): a
# sequential ramp through these stops (condition_colors.json, the board's --ramp-1 to
# --ramp-4), gold through green and teal to blue, so the order reads from the colours as
# well as from the names.
FIGURE_RAMP = tuple(_PALETTE["ramp"])
# The palettes earlier runs wrote into their manifests (the darker paper one, then the
# lighter screen one): a colour no one chose (`manifest_colors`), never drawn.
_LEGACY = [(tuple(p["series"]), tuple(p["ramp"])) for p in _PALETTE["legacy"]]

# Every condition colour Experiment has written into a manifest by default, the current
# figure palette and every earlier screen and paper palette (lowercase): a value old run
# files hold, not drawn. Such a colour says which slot a condition had, not that the user
# chose it, so the figures colour those conditions as the board does (`manifest_colors`).
WRITTEN_BY_DEFAULT = frozenset(
    {
        *FIGURE_SERIES,
        *(h for series, _ in _LEGACY for h in series),
        *(
            "#0072b2 #009c34 #03747b #075e1e #1b4995 #24662a #3584c9 #3ad8d8 #3d9bd1 #3f8fd6 "
            "#4d97fd #5a52d5 #5e5a54 #61b569 #673699 #7872fa #790531 #7c776f #804073 #809c5e "
            "#8b7532 #925ba1 #92e099 #937a37 #99914c #9c9900 #a39e95 #a870e0 #b072ca #b2091a "
            "#b9e280 #bc4f00 #c2ae00 #c9c4bb #cc299b #cc79a7 #d15eba #d55e00 #d58cb8 #dea138 "
            "#e3743c #e69f00 #e8dc5a #eaa53a #f04859 #f0e442 #f34b43 #f54c43 #f63075 #f7635e "
            "#f7bae5 #b98f00 #d96d36 #5d8000 #c63b4b #805c20 #04592d #187279 #590019"
        ).split(),
    }
)

# The figures' neutral inks and greys, by what they draw: every colour a figure uses that is
# not a condition's comes from here or `PALETTE` (tests/test_literals.py keeps hex out of
# every other module).
CHROME = {
    "panel_letter": "#222222",  # a panel's letter and title
    "annotation": "#333333",  # value labels, compact axes
    "limit": "#888888",  # dashed limits of agreement
    "image_frame": "#999999",  # the thin frame of an image panel
    "placeholder": "#f0f0f0",  # a grid cell with no stack
    "grid_3d": "#cccccc",  # the 3D render's panes
    "mask_3d": "#d62728",  # a 3D render's surface
}
# The plain inks of a figure: black lines and edges (bars, brackets, dot rims, a mean's mark),
# the white page (a dot's rim on a coloured ground, text on a dark heatmap cell), and a
# reference line (zero, a reference ratio, a target power).
INK = "#000000"
PAPER = "#ffffff"
REFERENCE_LINE = "#000000"
# The house theme's colour cycle past `PALETTE`'s four: a sage and a plum.
HOUSE_CYCLE_MORE = ("#6BAA75", "#9A6FB0")

# What an analysis found: the overlay ink of the GUI previews, the QC overlays and the domains
# figures (`--found` in gui/src/styles/tokens.css, held equal by a test), as hex and 0-255 RGB.
FOUND_COLOR = "#e048b8"
FOUND_RGB = tuple(int(FOUND_COLOR[i : i + 2], 16) for i in (1, 3, 5))
# The second class of a two-class finding: `--found-2`, a pale mint.
FOUND_2_COLOR = "#b0f8b8"
FOUND_2_RGB = tuple(int(FOUND_2_COLOR[i : i + 2], 16) for i in (1, 3, 5))
# Live and dead as the GUI draws them: live in the mint, dead in the magenta, as the live and
# dead dyes glow (calcein green, EthD/PI red) and as the saved projections draw them
# (`projections.layer_split_mip`). A pixel in both masks counts in both coverages, so the GUI
# draws it in both inks, alternating pixel by pixel.
LIVE_RGB = FOUND_2_RGB
DEAD_RGB = FOUND_RGB
# The objects an analysis counted, each in one of these inks, touching objects never in the
# same one (`label_colours.distinct_colours`): `--object-1` to `--object-5` in tokens.css,
# held equal by a test. Paul Tol's light blue, rose, olive and pink and Okabe-Ito's yellow:
# light enough to read on a dark image, every two 14 or more CIEDE2000 ΔE (20 CIE76) apart as
# seen and under simulated deuteranopia, protanopia and tritanopia (gui/src/styles/found.test.ts).
OBJECT_COLORS = ("#77aadd", "#cc6677", "#999933", "#ffaabb", "#f0e442")
OBJECT_RGB = tuple(tuple(int(c[i : i + 2], 16) for i in (1, 3, 5)) for c in OBJECT_COLORS)
# How strongly the previews tint the inside of what was found and of each counted object
# (0-255), under a solid outline: enough to tell the ink (an object's more, as it has its
# own), little enough to see the signal through it.
FOUND_FILL_ALPHA = 56
OBJECT_FILL_ALPHA = 72

# Dark render palette (presentation slides)
DARK_PALETTE = {
    "background": "#000000",
    "mesh": "#F5C518",  # rich yellow
    "grid": "#3A3A3A",
    "ink": "#FFFFFF",
    "scalebar": "#FFFFFF",
}


def group_colors(
    names, overrides: dict | None = None, control: str | None = None
) -> dict[str, str]:
    """One colour per group name, by its place in ``names``, whatever it is named: the
    board's (`board_colors`), so a script's figure matches the run's."""
    return board_colors(names, control, overrides)


def ordered_ramp(n: int) -> list[str]:
    """``n`` colours along `FIGURE_RAMP`, first stop to last, evenly in sRGB (the board's
    `rampHex`, gui/src/lib/color.ts, draws the same steps); the first stop alone for one."""
    return ramp_steps(FIGURE_RAMP, n)


def ramp_steps(hexes, n: int) -> list[str]:
    """``n`` colours along the stops ``hexes``, first to last, evenly in sRGB (`rampHex`)."""
    stops = [[int(h[i : i + 2], 16) for i in (1, 3, 5)] for h in hexes]
    out = []
    for i in range(n):
        at = i / (n - 1) * (len(stops) - 1) if n > 1 else 0.0
        k = min(int(at), len(stops) - 2)
        f = at - k
        rgb = (int(a * (1 - f) + b * f + 0.5) for a, b in zip(stops[k], stops[k + 1]))
        out.append("#" + "".join(f"{c:02x}" for c in rgb))
    return out


# A manifest group's ``color_chosen``: true when the user chose its ``color`` (a palette
# colour too), so the figures draw it as the board does; a group without it is read by the
# older rule (`manifest_colors`). Every driver's group keys accept both (`GROUP_COLOR_FIELDS`).
COLOR_CHOSEN = "color_chosen"
GROUP_COLOR_FIELDS = ("color", COLOR_CHOSEN)


def manifest_colors(groups) -> dict[str, str]:
    """The colours a manifest's ``groups`` were given by hand: each group's ``color``
    marked `COLOR_CHOSEN`; in a group without the mark (a manifest written before it),
    its ``color`` unless it is one Experiment writes by default (`WRITTEN_BY_DEFAULT`), so a
    condition keeps the board's colour (and a run past ten conditions, or an ordered
    series, the board's rule) unless someone chose one. The board's own colour for a group
    (an ordered series' ramp step, which Experiment writes too) is no choice either."""
    named = [g for g in groups if isinstance(g, dict) and isinstance(g.get("name"), str)]
    control = next((g["name"] for g in named if g.get("control") is True), None)
    names = [g["name"] for g in named]
    board = board_colors(names, control)
    # an ordered series' step on a ramp earlier runs wrote
    before = [_drawn(names, control, series, ramp) for series, ramp in _LEGACY]
    return {
        g["name"]: g["color"]
        for g in named
        if isinstance(g.get("color"), str)
        and g.get(COLOR_CHOSEN) is not False
        and (g.get(COLOR_CHOSEN) is True or g["color"].strip().lower() not in WRITTEN_BY_DEFAULT)
        and (
            g.get(COLOR_CHOSEN) is True
            or g["color"].strip().lower()
            not in (board[g["name"]].lower(), *(b[g["name"]] for b in before))
        )
    }


def color_problems(groups) -> list[str]:
    """Problems with the groups' optional ``color`` (any matplotlib colour), for a
    manifest's or --conditions' check before any image loads."""
    from matplotlib.colors import is_color_like  # matplotlib only when a check runs

    dicts = [g for g in groups if isinstance(g, dict)]
    return [
        f"group {g.get('name')!r}: color {g['color']!r} is not a matplotlib colour"
        for g in dicts
        if g.get("color") is not None and not is_color_like(g["color"])
    ] + [
        f"group {g.get('name')!r}: {COLOR_CHOSEN} must be true or false, got {g[COLOR_CHOSEN]!r}"
        for g in dicts
        if COLOR_CHOSEN in g and not isinstance(g[COLOR_CHOSEN], bool)
    ]


def board_colors(names, control: str | None = None, overrides: dict | None = None) -> dict:
    """Each condition's colour as the board draws it, ``names`` in the run's order: the
    control (when named) in the grey; when the others form an ordered series (a dose or a
    time course, `natural_order.ordered_series`), each its step of `ordered_ramp` in the
    series' order; else the others in turn from the first `FIGURE_SERIES` colour, never the
    grey, and past `CONDITION_COLOURS` such conditions every one the first colour, their
    names telling them apart (the board's `conditionColors`). A non-empty
    ``overrides[name]`` wins."""
    overrides, names = overrides or {}, list(names)
    drawn = _drawn(names, control, FIGURE_SERIES, FIGURE_RAMP)
    return {name: overrides.get(name) or drawn[name] for name in names}


def _drawn(names: list, control: str | None, slots: tuple, ramp: tuple) -> dict:
    """`board_colors` from the palette ``slots`` (the grey at `CONTROL_SLOT`) and ``ramp``."""
    series = ordered_series(names, control)
    others = [n for n in series or names if n != control]
    categorical = slots[:CONTROL_SLOT] + slots[CONTROL_SLOT + 1 :]
    if series is not None:
        steps = ramp_steps(ramp, len(others))
    elif len(others) > CONDITION_COLOURS:
        steps = [categorical[0]] * len(others)
    else:
        steps = list(categorical[: len(others)])
    drawn = dict(zip(others, steps))
    return {name: slots[CONTROL_SLOT] if name == control else drawn[name] for name in names}


def darken(color: str, amount: float = 0.2) -> str:
    """Return a slightly darker version of a hex color."""
    import matplotlib.colors as mcolors

    r, g, b = mcolors.to_rgb(color)
    return mcolors.to_hex((max(0, r - amount), max(0, g - amount), max(0, b - amount)))


def lighten(color: str, amount: float = 0.2) -> str:
    """Return a slightly lighter version of a hex color."""
    import matplotlib.colors as mcolors

    r, g, b = mcolors.to_rgb(color)
    return mcolors.to_hex((min(1, r + amount), min(1, g + amount), min(1, b + amount)))

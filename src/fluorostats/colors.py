"""Colours: the Okabe-Ito and house palettes and per-group colour choice.

Split from :mod:`fluorostats.pubfig`, which re-exports every name here.
"""

from __future__ import annotations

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

# The board's condition colours on paper, by slot (gui/src/styles/tokens.css --fig-c-1 to
# --fig-c-6, --fig-c-ctrl, --fig-c-7 to --fig-c-12; a test keeps the two equal): what a
# figure of a run draws its conditions in when none was given a colour, so it matches the
# board. Slot CONTROL_SLOT, the grey, is only ever the control's.
FIGURE_SERIES = (
    "#3584c9",
    "#009e73",
    "#cc79a7",
    "#bc4f00",
    "#9c9900",
    "#809c5e",
    "#5e5a54",
    "#f54c43",
    "#937a37",
    "#075e1e",
    "#03747b",
    "#1b4995",
    "#790531",
)
CONTROL_SLOT = 6
# How many colours a condition other than the control can have. A run with more such
# conditions draws every one of them in the first colour (their names tell them apart, as
# on the board: gui/src/lib/color.ts), never in colours that repeat or in hatches.
CONDITION_COLOURS = len(FIGURE_SERIES) - 1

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
# The house theme's colour cycle past `PALETTE`'s four: a sage and a plum.
HOUSE_CYCLE_MORE = ("#6BAA75", "#9A6FB0")

# What an analysis found: the overlay ink of the GUI previews, the QC overlays and the domains
# figures (`--found` in gui/src/styles/tokens.css, held equal by a test), as hex and 0-255 RGB.
FOUND_COLOR = "#ff4fc4"
FOUND_RGB = tuple(int(FOUND_COLOR[i : i + 2], 16) for i in (1, 3, 5))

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


def board_colors(names, control: str | None = None, overrides: dict | None = None) -> dict:
    """Each condition's colour as the board draws it, ``names`` in the run's order: the
    control (when named) in the grey, the others in turn from the first `FIGURE_SERIES`
    colour, never the grey; past `CONDITION_COLOURS` such conditions every one takes the
    first colour. A non-empty ``overrides[name]`` wins."""
    overrides, names = overrides or {}, list(names)
    many = sum(1 for n in names if n != control) > CONDITION_COLOURS
    out, rank = {}, 0
    for name in names:
        if name == control:
            slot = CONTROL_SLOT
        else:
            slot, rank = (0 if many else rank), rank + 1
            slot += slot >= CONTROL_SLOT
        out[name] = overrides.get(name) or FIGURE_SERIES[slot]
    return out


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

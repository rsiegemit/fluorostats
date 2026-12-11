"""Colours: the Okabe-Ito and house palettes and per-group colour choice.

Split from :mod:`fluorostats.pubfig`, which re-exports every name here.
"""

from __future__ import annotations

import matplotlib.colors as mcolors
import matplotlib.pyplot as plt
import numpy as np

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

# Colours kept for these exact condition names (existing figures rely on them).
MATERIAL_COLORS = {
    "GelMA": PALETTE["primary"],
    "Hybrid": PALETTE["accent"],
    "Control": PALETTE["muted"],
}

# Colours for every other group, in order: the house colours, then Okabe-Ito
# (colourblind-safe). Past the end, evenly spaced hues.
GROUP_CYCLE = (
    PALETTE["primary"],
    PALETTE["accent"],
    PALETTE["highlight"],
    "#009E73",
    "#56B4E9",
    "#CC79A7",
    "#D55E00",
    "#0072B2",
    "#F0E442",
    "#000000",
)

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
# How many colours a condition other than the control can have; past them they repeat.
CONDITION_COLOURS = len(FIGURE_SERIES) - 1

# Dark render palette (presentation slides)
DARK_PALETTE = {
    "background": "#000000",
    "mesh": "#F5C518",  # rich yellow
    "grid": "#3A3A3A",
    "ink": "#FFFFFF",
    "scalebar": "#FFFFFF",
}


def material_color(name: str, fallback: str | None = None) -> str:
    """The ``MATERIAL_COLORS`` colour of exactly this name, else ``fallback`` (or grey).

    For a set of groups use :func:`group_colors`, which keeps them distinct.
    """
    return MATERIAL_COLORS.get(name, fallback or PALETTE["muted"])


def group_colors(names, overrides: dict | None = None) -> dict[str, str]:
    """One distinct colour per group name, in order.

    A non-empty ``overrides[name]`` wins; an exact ``MATERIAL_COLORS`` name keeps its
    colour; every other group takes the next ``GROUP_CYCLE`` colour no group uses
    yet, and evenly spaced hues once the cycle is used up.
    """
    overrides = overrides or {}
    fixed = {n: overrides.get(n) or MATERIAL_COLORS.get(n) for n in names}
    used = {mcolors.to_hex(c) for c in fixed.values() if c}
    spare = [c for c in GROUP_CYCLE if mcolors.to_hex(c) not in used]
    need = sum(1 for c in fixed.values() if not c)
    if need > len(spare):
        hues = plt.get_cmap("hsv")(np.linspace(0, 1, need - len(spare), endpoint=False))
        spare += [mcolors.to_hex(h) for h in hues]
    it = iter(spare)
    return {n: c or next(it) for n, c in fixed.items()}


def board_colors(names, control: str | None = None, overrides: dict | None = None) -> dict:
    """Each condition's colour as the board draws it, ``names`` in the run's order: the
    control (when named) in the grey, the others in turn from the first `FIGURE_SERIES`
    colour, never the grey, repeating past `CONDITION_COLOURS`; a non-empty
    ``overrides[name]`` wins."""
    overrides = overrides or {}
    out, rank = {}, 0
    for name in names:
        if name == control:
            slot = CONTROL_SLOT
        else:
            slot, rank = rank % CONDITION_COLOURS, rank + 1
            slot += slot >= CONTROL_SLOT
        out[name] = overrides.get(name) or FIGURE_SERIES[slot]
    return out


def board_round(names, control: str | None = None) -> dict:
    """How many times each condition's board colour has come round before it (0 within the
    colours): past them a figure tells the repeats apart by a hatch or a marker."""
    others = [n for n in names if n != control]
    return {n: (others.index(n) // CONDITION_COLOURS if n in others else 0) for n in names}


def darken(color: str, amount: float = 0.2) -> str:
    """Return a slightly darker version of a hex color."""
    r, g, b = mcolors.to_rgb(color)
    return mcolors.to_hex((max(0, r - amount), max(0, g - amount), max(0, b - amount)))


def lighten(color: str, amount: float = 0.2) -> str:
    """Return a slightly lighter version of a hex color."""
    r, g, b = mcolors.to_rgb(color)
    return mcolors.to_hex((min(1, r + amount), min(1, g + amount), min(1, b + amount)))

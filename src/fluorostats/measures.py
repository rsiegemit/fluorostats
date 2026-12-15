"""Measures in words: the label, unit and format of every output column, for figures.

One dictionary with the interface (`measures.json`, read by its metrics.ts too), so a
figure the command line writes names a measure exactly as the board does: "Live
coverage (%)", never the column's own "live_cov_frac". A column no entry knows is
spelt out from its parts ("nucleus_vol_um3_median" → "Nucleus volume median (µm³)").
"""

from __future__ import annotations

import json
import re
from pathlib import Path

__all__ = [
    "axis_title",
    "circular_period",
    "depends_on_pixel_size",
    "humanise",
    "is_share",
    "label",
    "with_unit",
]

_TABLE = json.loads(Path(__file__).with_name("measures.json").read_text(encoding="utf-8"))
_MEASURES: dict[str, dict] = _TABLE["measures"]
_UNITS: dict[str, str] = _TABLE["units"]
_WORDS: dict[str, str] = _TABLE["words"]
# The units of a length, area or volume: the parts of a column name that make it one (or a
# density per one), whose value for a file with no pixel size is in pixels (`units` less px, pct).
_PIXEL_SIZED = _UNITS.keys() - {"px", "pct"}

# A depth window's label as a run writes it into a column name: "0_100um", "full", "240um".
_WINDOW = re.compile(r"^(-?[\d.]+(?:e[+-]?\d+)?)_(-?[\d.]+(?:e[+-]?\d+)?)um$")
_DEPTH = re.compile(r"^(\d+)(?:p(\d+))?um$")
_SHELL = re.compile(r"^radial_fraction_shell_(\d+)$")
# A label that ends in a depth window ("Normalised AUC, 0–200 µm", "Signal left at 240 µm").
_WINDOWED = re.compile(
    r"^(.+?)(, | at )(\d[\d.]*–\d[\d.]* (?:µm|px)|\d[\d.]* (?:µm|px)|full depth)$"
)


def circular_period(column: str) -> float | None:
    """The period in degrees of a column that is an angle (180 for an axis, 360 for a
    direction: ``circular`` in `measures.json`), None for any other column."""
    period = _MEASURES.get(column, {}).get("circular")
    return float(period) if period else None


def depends_on_pixel_size(column: str) -> bool:
    """Whether the column is in µm, µm², µm³, mm² or mm³ (or per one): a size a file with no
    pixel size gives in pixels. A fraction, a ratio or a count does not depend on it."""
    return not _PIXEL_SIZED.isdisjoint(p.removeprefix("per") for p in column.lower().split("_"))


def _window_title(window: str) -> str:
    """A window label in words: "full" → "full depth", "0_100um" → "0–100 µm"."""
    if window == "full":
        return "full depth"
    m = _WINDOW.match(window)
    if m:
        return f"{float(m[1]):g}–{float(m[2]):g} µm"
    d = _DEPTH.match(window)
    return f"{d[1]}{'.' + d[2] if d[2] else ''} µm" if d else window


def _joined_names(word: str) -> str:
    """A word of a script's own column that joins names with a capital ("allXY",
    "meanIntensity") spaced where the capitals start: "all XY", "mean Intensity". A
    word that starts with a capital ("AlphaXY") or has fewer than three lowercase letters
    first ("mRNA", "pH") is kept."""
    return re.sub(r"^([a-z]{3,})(?=[A-Z])", r"\1 ", word)


def humanise(key: str) -> str:
    """The words of a column no entry knows: "mean_cluster_area_px" → "Mean cluster area
    (px)", "nn_dist" → "NN distance", "density_per_mm3" → "Density per mm³"."""
    parts = [p for p in str(key).split("_") if p]
    at = next(
        (
            i
            for i, w in enumerate(parts)
            if w.lower() in _UNITS and (i == 0 or parts[i - 1].lower() != "per")
        ),
        -1,
    )
    unit = _UNITS[parts[at].lower()] if at >= 0 else None
    words = " ".join(
        _WORDS.get(w.lower(), _UNITS.get(w.lower(), _joined_names(w)))
        for i, w in enumerate(parts)
        if i != at
    )
    text = words[:1].upper() + words[1:]
    if unit:
        return f"{text} ({unit})" if text else unit
    return text


def _info(column: str, analysis: str | None) -> dict:
    """The entry of ``column``: the analysis's own first, then the shared one, then a
    per-window measure with its window, a ring's share, else its words."""
    known = (analysis and _MEASURES.get(f"{analysis}:{column}")) or _MEASURES.get(column)
    if known:
        return known
    for base, entry in _MEASURES.items():
        if entry.get("perWindow") and column.startswith(f"{base}_"):
            window = _window_title(column[len(base) + 1 :])
            return {**entry, "label": f"{entry['label']}{entry.get('windowJoin', ', ')}{window}"}
    shell = _SHELL.match(column)
    if shell:
        return {"label": f"Objects in ring {shell[1]}", "format": "percent"}
    return {"label": humanise(column), "format": "number"}


def label(column: str, analysis: str | None = None) -> str:
    """The measure's name: "Live coverage", "Object elongation"."""
    return _info(column, analysis)["label"]


def is_share(column: str, analysis: str | None = None) -> bool:
    """Whether the measure is a share the board shows in % (the column holds a fraction)."""
    return _info(column, analysis)["format"] == "percent"


def with_unit(text: str, unit: str | None) -> str:
    """A label and its unit in brackets, "Network length (µm)"; a label already in brackets
    takes the unit inside them ("Viability (by area, %)"); a depth window's after its measure."""
    if not unit:
        return text
    windowed = _WINDOWED.match(text)
    if windowed:
        return f"{with_unit(windowed[1], unit)}{windowed[2]}{windowed[3]}"
    if unit in text:
        return text
    return f"{text[:-1]}, {unit})" if text.endswith(")") else f"{text} ({unit})"


def axis_title(column: str, analysis: str | None = None, *, percent: bool = True) -> str:
    """A value axis's title as the board writes it: the measure and its unit, "Live
    coverage (%)", "Network length (µm)", "Brightness inside vs around (×)". ``percent``
    False: a share drawn as its fraction, so no "%"."""
    entry = _info(column, analysis)
    fmt = entry["format"]
    if fmt == "percent":
        unit = "%" if percent else None
    else:
        unit = "×" if fmt == "fold" else entry.get("unit")
    return with_unit(entry["label"], unit)

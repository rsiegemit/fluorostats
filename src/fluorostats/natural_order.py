"""The default order of condition names in figures, when no order is given.

Names are compared as people read them, not character by character: numbers by
value ("2" before "10", "-20 °C" before "4 °C", "1e-3" before "1e-2"), the rest
of the name ignoring case. When every name is one quantity in one unit family
(a concentration, a time), the quantities are compared in a common unit, so
"10 nM" comes before "1 µM" and "30 min" before "1 h". Anything else (names of
different families, names without a number) keeps the plain reading order.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from pathlib import Path

__all__ = ["natural_key", "natural_sorted", "ordered_series", "run_order"]

# A number: its sign only where it cannot be a hyphen inside a word ("KO-1" is not -1),
# an exponent only where no letter follows ("1e-3", not the "e" of "1exp").
_NUMBER = re.compile(
    r"(?<![^\s=(_:;,])[-−]?\d+(?:\.\d+)?(?:[eE][-+]?\d+(?![A-Za-z]))?|\d+(?:\.\d+)?"
)

# Units by kind, each as its size in the kind's base unit, and whether its spellings keep
# their case ("M", molar, is not "m"): one table with the interface's quantities.ts, so
# the command line and the interface order a series alike.
_TABLE = json.loads(Path(__file__).with_name("units.json").read_text(encoding="utf-8"))
_KINDS = {k: entry for k, entry in _TABLE.items() if isinstance(entry, dict) and "units" in entry}
_UNITS: dict[str, dict[str, float]] = {
    kind: entry["units"] if entry["case"] else {k.casefold(): v for k, v in entry["units"].items()}
    for kind, entry in _KINDS.items()
}
_KEEPS_CASE = {kind for kind, entry in _KINDS.items() if entry["case"]}
# One quantity: a number and its unit, the whole name around them free text.
_QUANTITY = re.compile(
    r"^(?P<pre>.*?)(?P<num>" + _NUMBER.pattern + r")\s*(?P<unit>°C|%|[A-Za-zµμ]+)(?!\w)"
)
# A time word before a number, apart from it ("Day 3", "week_2"; not the label "Day3").
_LEADING_TIME = re.compile(
    r"(?<![^\W\d_])(?P<word>" + "|".join(_KINDS["time"]["leading"]) + r")[\s_=:-]+"
    r"(?P<num>\d+(?:\.\d+)?)(?![\w.])",
    re.IGNORECASE,
)


def _number(text: str) -> float:
    return float(text.replace("−", "-"))


# Greek letters spelled out, in the alphabet's order: "Alpha, Beta, Gamma, Delta" is a
# series, read as its letters (α < β < γ < δ), not as English words. A short name written
# all in capitals is an abbreviation ("PI", propidium iodide; "PSI"), left as it is.
_GREEK = (
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi "
    "rho sigma tau upsilon phi chi psi omega"
).split()
_GREEK_WORD = re.compile(r"(?<![^\W\d_])(" + "|".join(_GREEK) + r")(?![^\W\d_])", re.IGNORECASE)


def _greek(text: str) -> str:
    """``text`` with each Greek letter's name as the letter ("Gamma 2" -> "γ 2")."""

    def letter(m: re.Match[str]) -> str:
        word = m.group(1)
        if len(word) <= 3 and word.isupper():
            return word
        return _LETTERS[_GREEK.index(word.casefold())]

    return _GREEK_WORD.sub(letter, text)


_LETTERS = "αβγδεζηθικλμνξοπρστυφχψω"


def natural_key(name: object) -> tuple:
    """The reading-order key of one name: its text runs (ignoring case; a Greek letter's
    name as the letter, `_greek`) and numbers (by value) in turn."""
    text = _greek(str(name))
    key: list[tuple[int, object]] = []
    at = 0
    for m in _NUMBER.finditer(text):
        if m.start() > at:
            key.append((1, text[at : m.start()].casefold()))
        key.append((0, _number(m.group())))
        at = m.end()
    if at < len(text):
        key.append((1, text[at:].casefold()))
    return tuple(key)


def _quantity(name: str) -> tuple[str, float] | None:
    """(family, value in the family's base unit) of a name that is one quantity; the
    family "" for a bare zero."""
    m = _QUANTITY.match(name)
    leading = _LEADING_TIME.search(name)
    if m is None and leading is not None:
        word = leading.group("word").casefold()
        return "time", _number(leading.group("num")) * _UNITS["time"][word]
    if m is None:
        # a bare zero ("t=0", "0") starts any family's series
        numbers = _NUMBER.findall(name)
        return ("", 0.0) if len(numbers) == 1 and _number(numbers[0]) == 0 else None
    unit = m.group("unit")
    # "M" (molar) and "m" (metre, minute) differ only by case: molar units keep theirs
    for family, units in _UNITS.items():
        size = units.get(unit if family in _KEEPS_CASE else unit.casefold())
        if size is not None:
            return family, _number(m.group("num")) * size
    return None


def natural_sorted(names: Iterable[object]) -> list:
    """``names`` in reading order (`natural_key`); by quantity when every name is one
    quantity of the same unit family, its reading order breaking ties."""
    items = list(names)
    quantities = [_quantity(str(n)) for n in items]
    families = {q[0] for q in quantities if q is not None} - {""}
    if items and None not in quantities and len(families) == 1:
        return sorted(items, key=lambda n: (_quantity(str(n))[1], natural_key(n)))  # type: ignore[index]
    return sorted(items, key=natural_key)


# The fewest conditions a dose or time series has (two are a comparison, not a series).
_SERIES_MIN = 3
# A number written with decimals, standing alone ("ALMA 0.5", "ALMA 1,0"): an amount, as
# no label is numbered 0.5 (the interface's quantities.ts reads it so too).
_DECIMAL = re.compile(r"(?<![\w.,])\d+[.,]\d+(?![\w.,])")


def _series_quantity(name: str) -> tuple[str, float] | None:
    """(family, value) of a name in a series: its quantity with a unit (`_quantity`), else
    its one number with decimals as a plain amount."""
    found = _quantity(name)
    if found is not None:
        return found
    decimals = _DECIMAL.findall(name)
    return ("plain", _number(decimals[0].replace(",", "."))) if len(decimals) == 1 else None


def ordered_series(names: Iterable[object], control: object = None) -> list | None:
    """``names`` in series order when they form a dose or time series with one base (three
    or more names, all but at most one a quantity of one unit family, no two the same):
    the ``control`` first, then the name without a number (a base gel, at zero), then by
    quantity. None when they do not (the interface's `orderedSeries` rule)."""
    ordered = natural_sorted(names)
    quantities = [_series_quantity(str(n)) for n in ordered]
    numbered = [q for q in quantities if q is not None]
    values = [q[1] for q in numbered]
    families = {q[0] for q in numbered} - {""}
    if (
        len(ordered) < _SERIES_MIN
        or len(ordered) - len(numbered) > 1
        or len(numbered) < _SERIES_MIN - 1
        or len(set(values)) < len(values)
        or len(families) > 1
    ):
        return None

    def rank(i: int) -> tuple[int, float]:
        q = quantities[i]
        return (0, 0.0) if ordered[i] == control else (1, 0.0) if q is None else (2, q[1])

    return [ordered[i] for i in sorted(range(len(ordered)), key=lambda i: (rank(i), i))]


def run_order(names: Iterable[object], control: object = None) -> list:
    """``names`` in the order the interface draws a run's conditions when none is given:
    reading order (`natural_sorted`), except that a dose or time series with one base
    (`ordered_series`) starts with the ``control``, then the name without a number (a base
    gel, at zero), then by quantity."""
    names = list(names)
    series = ordered_series(names, control)
    return series if series is not None else natural_sorted(names)

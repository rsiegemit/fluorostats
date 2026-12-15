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
import unicodedata
from collections.abc import Iterable
from pathlib import Path

from .stats_trend import MIN_GROUPS

__all__ = ["natural_key", "natural_sorted", "ordered_series", "run_order"]

# A number: its sign only where it cannot be a hyphen inside a word ("KO-1" is not -1),
# an exponent only where no letter follows ("1e-3", not the "e" of "1exp"); a decimal
# comma as a decimal point ("0,5 µM" is 0.5 µM).
_NUMBER = re.compile(
    r"(?<![^\s=(_:;,])[-−]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+(?![A-Za-z]))?|\d+(?:[.,]\d+)?"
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
    r"^(?P<pre>.*?)(?P<num>"
    + _NUMBER.pattern
    + r")\s*(?P<unit>°C|%|×|[A-Za-zµμ]+/[A-Za-zµμ]+|[A-Za-zµμ]+)(?!\w)"
)
# A time word before a number, apart from it ("Day 3", "week_2"; not the label "Day3").
_LEADING_TIME = re.compile(
    r"(?<![^\W\d_])(?P<word>" + "|".join(_KINDS["time"]["leading"]) + r")[\s_=:-]+"
    r"(?P<num>\d+(?:\.\d+)?)(?![\w.])",
    re.IGNORECASE,
)
# Words that rank a condition ("Low" < "Medium" < "High"), each to its rank.
_ORDINAL = {w: rank for rank, words in enumerate(_TABLE["ordinal"]["ranks"]) for w in words}
_ORDINAL_WORD = re.compile(r"(?<![^\W\d_])(" + "|".join(_ORDINAL) + r")(?![^\W\d_])", re.IGNORECASE)


def _number(text: str) -> float:
    return float(text.replace("−", "-").replace(",", "."))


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
    """The reading-order key of one name: its text runs (ignoring case, an underscore as
    a space; a Greek letter's name as the letter, `_greek`) and numbers (by value) in turn."""
    text = _greek(str(name))
    key: list[tuple[int, object]] = []
    at = 0
    for m in _NUMBER.finditer(text):
        if m.start() > at:
            key.append((1, text[at : m.start()].casefold().replace("_", " ")))
        key.append((0, _number(m.group())))
        at = m.end()
    if at < len(text):
        key.append((1, text[at:].casefold().replace("_", " ")))
    return tuple(key)


def _quantity(name: str) -> tuple[str, float] | None:
    """(family, value in the family's base unit) of a name that is one quantity; the
    family "" for a bare zero."""
    m = _QUANTITY.match(name)
    leading = _LEADING_TIME.search(name)
    if m is None and leading is not None:
        word = leading.group("word").casefold()
        return "time", _number(leading.group("num")) * _UNITS["time"][word]
    if m is None and not _NUMBER.search(name) and len(ranks := _ORDINAL_WORD.findall(name)) == 1:
        return "ordinal", float(_ORDINAL[ranks[0].casefold()])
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


# The fewest conditions a dose or time series has (two are a comparison, not a series):
# the trend test's own minimum, so a figure's series and the trend agree (r14 hc R2).
_SERIES_MIN = MIN_GROUPS


# Every quantity in a name, as the interface's quantities.ts reads them (`quantities_in`):
# a sign only where it cannot be a separator, an exponent, then a unit that ends the word.
_ANY_QUANTITY = re.compile(
    r"([+\-−]?)(\d+(?:[.,]\d+)?(?:e[+\-−]?\d+)?)"
    r"(\s*(?:°C|%|×|[A-Za-zµμ]+/[A-Za-zµμ]+|[µμ]M|[A-Za-z]+))?(?![^\W_])"
)
_WORD_BEFORE = re.compile(r"([^\W\d_]+)([\s_=:-]*)$")
_WORDS = _TABLE["words"]
WORDS = _WORDS  # also read by sample_names (a folder or file name that says when)
_TIME_WORDS = {w.lower(): _KINDS["time"]["units"][w] for w in _KINDS["time"]["leading"]}
# a kind that keeps case ("M", molar, is no "m") is looked up as written, any other lower-cased
_CASED_UNITS = {
    s: (kind, size)
    for kind, entry in _KINDS.items()
    if entry["case"]
    for s, size in entry["units"].items()
}
_FOLDED_UNITS = {
    s.lower(): (kind, size)
    for kind, entry in _KINDS.items()
    if not entry["case"]
    for s, size in entry["units"].items()
}


def _ascii_digits(name: str) -> str:
    """``name`` with every decimal digit of any script as its ASCII digit ("１０ nM" -> "10 nM")."""
    return "".join(
        str(unicodedata.decimal(c)) if unicodedata.decimal(c, None) is not None else c for c in name
    )


def _unit_of(unit: str) -> tuple[str, float] | None:
    """A unit's kind and its size in the kind's base unit; None for none or one not known."""
    return _CASED_UNITS.get(unit) or _FOLDED_UNITS.get(unit.lower())


def quantities_in(raw: str) -> list[tuple[str, float]]:
    """The quantities in a name, in order, each ``(kind, value in the kind's base unit)``,
    as the interface's quantities.ts reads them: a number glued to a word of two or more
    letters ("KO1") or after a label word ("batch 3") is a label; a zero-padded number
    ("P001") an identifier; a bare whole number after a word an index ("Cond 3") unless the
    word names a quantity ("pH 7", "t=24"); one with decimals an amount ("Agar 0.5"). A
    ranking word ("Low", "High": units.json ordinal) is a quantity of its own kind."""
    name = _ascii_digits(raw)
    out: list[tuple[int, tuple[str, float]]] = [
        (m.start(), ("ordinal", float(_ORDINAL[m.group(1).casefold()])))
        for m in _ORDINAL_WORD.finditer(name)
    ]
    for m in _ANY_QUANTITY.finditer(name):
        at, sign, digits, raw_unit = m.start(), m.group(1), m.group(2), m.group(3) or ""
        before = _WORD_BEFORE.search(name[: at + len(sign)])
        word, gap = (before.group(1), before.group(2)) if before else ("", "")
        if word and ((not gap and len(word) > 1) or word.lower() in _WORDS["label"]):
            continue
        if re.match(r"0\d", digits):
            continue
        signed = sign if sign and not re.search(r"[^\W_]$", name[:at]) else ""
        number = float(f"{signed}{digits}".replace("−", "-").replace(",", ".", 1))
        unit = _unit_of(raw_unit.strip())
        time_word = _TIME_WORDS.get(word.lower())
        kind, factor = unit or (("time", time_word) if time_word and gap else ("plain", 1.0))
        if kind == "plain" and word and gap and word.lower() not in _WORDS["quantity"]:
            if not re.search(r"[.,]", digits):
                continue
        out.append((at, (kind, number * factor)))
    return [q for _, q in sorted(out)]


def _series_quantities(names: list[str]) -> list[tuple[str, float] | None]:
    """Each name's quantity in the series: at the first place in their names where the
    quantities differ ("Gel B 1.5%" -> 1.5 %; "Run024", "Run024_c25" -> none, 25); none for
    a name without one there (a base material)."""
    every = [quantities_in(n) for n in names]
    longest = max((len(q) for q in every), default=0)

    def at(i: int) -> list[tuple[str, float] | None]:
        return [q[i] if i < len(q) else None for q in every]

    place = next((i for i in range(longest) if len(set(at(i))) > 1), 0)
    return at(place)


def ordered_series(names: Iterable[object], control: object = None) -> list | None:
    """``names`` in series order when they form a dose or time series with one base (three
    or more names, all but at most one with a quantity where their names differ, of one
    kind, no two the same; a bare 0 is zero of any kind): the ``control`` first, then the
    name without a number (a base gel, at zero), then by quantity. None when they do not.
    The interface's `orderedSeries` rule, held alike by tests/ordered_series_cases.json."""
    given = list(names)
    quantities = _series_quantities([str(n) for n in given])
    numbered = [q for q in quantities if q is not None]
    values = [q[1] for q in numbered]
    kinds = {q[0] for q in numbered if not (q[0] == "plain" and q[1] == 0)}
    if (
        len(given) < _SERIES_MIN
        or len(given) - len(numbered) > 1
        or len(numbered) < _SERIES_MIN - 1
        or len(set(values)) < len(values)
        or len(kinds) > 1
    ):
        return None

    def rank(i: int) -> tuple[int, float]:
        q = quantities[i]
        return (0, 0.0) if given[i] == control else (1, 0.0) if q is None else (2, q[1])

    return [given[i] for i in sorted(range(len(given)), key=lambda i: (rank(i), i))]


def run_order(names: Iterable[object], control: object = None) -> list:
    """``names`` in the order the interface draws a run's conditions when none is given:
    reading order (`natural_sorted`), except that a dose or time series with one base
    (`ordered_series`) starts with the ``control``, then the name without a number (a base
    gel, at zero), then by quantity."""
    names = list(names)
    series = ordered_series(names, control)
    return series if series is not None else natural_sorted(names)

"""The default order of condition names in figures, when no order is given.

Names are compared as people read them, not character by character: numbers by
value ("2" before "10", "-20 °C" before "4 °C", "1e-3" before "1e-2"), the rest
of the name ignoring case. When every name is one quantity in one unit family
(a concentration, a time), the quantities are compared in a common unit, so
"10 nM" comes before "1 µM" and "30 min" before "1 h". Anything else (names of
different families, names without a number) keeps the plain reading order.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

__all__ = ["natural_key", "natural_sorted"]

# A number: its sign only where it cannot be a hyphen inside a word ("KO-1" is not -1),
# an exponent only where no letter follows ("1e-3", not the "e" of "1exp").
_NUMBER = re.compile(
    r"(?<![^\s=(_:;,])[-−]?\d+(?:\.\d+)?(?:[eE][-+]?\d+(?![A-Za-z]))?|\d+(?:\.\d+)?"
)

# Units by family, each as its size in the family's base unit.
_UNITS: dict[str, dict[str, float]] = {
    "molar": {"pm": 1e-12, "nm": 1e-9, "µm": 1e-6, "μm": 1e-6, "um": 1e-6, "mm": 1e-3, "m": 1.0},
    "time": {
        "ms": 1e-3,
        "s": 1.0,
        "sec": 1.0,
        "min": 60.0,
        "h": 3600.0,
        "hr": 3600.0,
        "hrs": 3600.0,
        "hour": 3600.0,
        "hours": 3600.0,
        "d": 86400.0,
        "day": 86400.0,
        "days": 86400.0,
        "wk": 604800.0,
        "week": 604800.0,
        "weeks": 604800.0,
    },
}
# One quantity: a number and its unit, the whole name around them free text.
_QUANTITY = re.compile(r"^(?P<pre>.*?)(?P<num>" + _NUMBER.pattern + r")\s*(?P<unit>[A-Za-zµμ]+)\b")


def _number(text: str) -> float:
    return float(text.replace("−", "-"))


def natural_key(name: object) -> tuple:
    """The reading-order key of one name: its text runs (ignoring case) and numbers
    (by value) in turn."""
    text = str(name)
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
    if m is None:
        # a bare zero ("t=0", "0") starts any family's series
        numbers = _NUMBER.findall(name)
        return ("", 0.0) if len(numbers) == 1 and _number(numbers[0]) == 0 else None
    unit = m.group("unit")
    # "M" (molar) and "m" (metre, minute) differ only by case: molar units keep theirs
    for family, units in _UNITS.items():
        size = units.get(unit.casefold() if family == "time" else unit.replace("M", "m"))
        if size is not None and (family == "time" or unit.endswith("M")):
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

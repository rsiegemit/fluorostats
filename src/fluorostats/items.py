"""The one encoding of a list-valued command-line option ("A, B, C"): the conditions of
``--order`` and ``--plot-order``, the ``GROUP=#RRGGBB`` items of ``--colors``.

Items are separated by commas. An item in double quotes is taken as written, so it may
hold a comma, an equals sign or leading spaces ("\\"4 h, early\\", 12 h"); a quote inside
it is doubled, as in a CSV file. An unquoted item is the text between commas, stripped.
The interface writes these lists with the same rule (gui/src/lib/listItems.ts).
"""

from __future__ import annotations

from collections.abc import Iterable

_QUOTE = '"'


def _quoted(text: str, start: int) -> tuple[str, int]:
    """The quoted item opening at ``text[start]`` and the index just past its close."""
    out, i = [], start + 1
    while i < len(text):
        if text[i] == _QUOTE:
            if text[i + 1 : i + 2] == _QUOTE:
                out.append(_QUOTE)
                i += 2
                continue
            return "".join(out), i + 1
        out.append(text[i])
        i += 1
    return "".join(out), i


def _split(given: str | None) -> list[tuple[str, str]]:
    """Each item as (its quoted part, as written, or "" when it opens unquoted; the rest,
    stripped), in order, empty ones left out."""
    text = " ".join((given or "").splitlines())  # one line, as a shell may wrap it
    items, i = [], 0
    while i <= len(text):
        start = len(text) - len(text[i:].lstrip(" "))
        if text[start : start + 1] == _QUOTE:
            head, after = _quoted(text, start)
            end = text.find(",", after)
            end = len(text) if end < 0 else end
            rest = text[after:end].rstrip()
        else:
            end = text.find(",", i)
            end = len(text) if end < 0 else end
            head, rest = "", text[i:end].strip()
        if head or rest:
            items.append((head, rest))
        i = end + 1
    return items


def split_items(given: str | None) -> list[str]:
    """A list option's items, in order, empty ones left out (module docstring)."""
    return [head + rest for head, rest in _split(given)]


def split_pairs(given: str | None) -> list[tuple[str, str]]:
    """A list option's ``NAME=VALUE`` items (``--colors``) as (name, value) pairs, in order.

    The value follows the last ``=``. A quoted name is kept as written, edge spaces and
    all (``"  A"=#112233``); an unquoted one is stripped (``A = #112233``). The value is
    stripped; an item with no ``=`` has the value "".
    """
    pairs = []
    for head, rest in _split(given):
        if head and "=" in rest:  # a quoted name: kept as written
            before, _, value = rest.rpartition("=")
            pairs.append((head + before.rstrip(), value.strip()))
        else:
            name, _, value = (head + rest).rpartition("=")
            pairs.append((name.strip(), value.strip()))
    return pairs


def list_item(name: str) -> str:
    """``name`` as one item of a list option: quoted when it holds a comma or a quote,
    or starts or ends with a space."""
    if any(c in name for c in ',"') or name != name.strip():
        return _QUOTE + name.replace(_QUOTE, 2 * _QUOTE) + _QUOTE
    return name


def join_items(names: Iterable[str]) -> str:
    """``names`` as a list option's value, which `split_items` reads back as ``names``."""
    return ", ".join(list_item(n) for n in names)

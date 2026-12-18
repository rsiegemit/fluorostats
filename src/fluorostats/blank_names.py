"""Whether a file's name says it holds no dye ("blank 2", "unstained", "no fluo", "空白 1").

The words are the package's blank_words.json, the one list a lab adds its own word to, read
as the interface reads them (gui lib/names.ts ``isBlankName``): each a whole word, never
joined by a hyphen to the next. A run never takes a file for a blank by its name (a
manifest's ``background`` or ``--leave-out`` says it); it says when it measures such a file
as a sample (`cli_paths.leave_out`) and keeps it out of the names that make conditions
(`cli_conditions.name_conditions`).
"""

from __future__ import annotations

import functools
import json
import re
from pathlib import Path

from .sample_names import stem_of

__all__ = ["names_a_blank", "names_maybe_blank"]

_LETTER = r"[^\W\d_]"


def _either(words: list[str]) -> str:
    """The words (JavaScript regular expressions: ``\\p{L}`` a letter) as one alternation."""
    return "(?:" + "|".join(w.replace(r"\p{L}", _LETTER) for w in words) + ")"


@functools.cache
def _rules() -> tuple[re.Pattern[str], re.Pattern[str], re.Pattern[str]]:
    """The whole words that say no dye, the unspaced scripts' words (空白, 无荧光), and the
    whole words that may say it ("blanco", "NC")."""
    words = json.loads(Path(__file__).with_name("blank_words.json").read_text(encoding="utf-8"))
    without = f"{_either(words['without'])}[\\s_-]?{_either(words['without_dye'])}"
    says = _either([*words["blank"], without])
    whole = re.compile(rf"(?<![^\W_]){says}(?!{_LETTER})(?![-'’]{_LETTER})", re.IGNORECASE)
    maybe = re.compile(rf"(?<![^\W_]){_either(words['maybe'])}(?!{_LETTER})", re.IGNORECASE)
    return whole, re.compile("|".join(words["blank_unspaced"])), maybe


def names_a_blank(path: str | Path) -> bool:
    """Whether the file ``path``'s name (without its format) says it holds no dye."""
    whole, unspaced, _ = _rules()
    stem = stem_of(path)
    return bool(whole.search(stem) or unspaced.search(stem))


def names_maybe_blank(path: str | Path) -> bool:
    """Whether the file ``path``'s name has a word that may say it holds no dye but names
    other things too (the list's ``maybe``: "blanco", "leer", "NC")."""
    return bool(_rules()[2].search(stem_of(path)))

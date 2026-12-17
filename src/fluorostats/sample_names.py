"""Conditions read from the file names of one folder: which files are replicates of one
condition ("4h_1", "4h_2"; "12 h (1)"; "WT-01"), the rule ``--condition-from filename``
groups by. The interface's lib/sampleNames.ts reads names by the same rule, both held to
tests/sample_names_cases.json.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Sequence
from pathlib import Path

from .natural_order import WORDS, natural_key

__all__ = [
    "dates_of",
    "group_of_stem",
    "names_a_level",
    "names_a_session",
    "names_sessions",
    "sample_groups",
    "split_by_name",
    "stem_of",
]

# A replicate word and its number at the end of a name ("Sample_A_rep1", "WT r2", "KO n3").
_REPLICATE_WORDS = "|".join(
    WORDS["replicate"]
)  # units.json words.replicate, which the interface reads too
_REPLICATE = re.compile(rf"[\s_-]+(?:{_REPLICATE_WORDS})[\s_-]?\d+$", re.IGNORECASE)
# One replicate number in brackets at the end of a name ("12 h (2)").
_BRACKETED = re.compile(r"\s*\(\d+\)\s*$")
# A word after a name's replicate number ("1_3 deep2"): the name before it ("1_3").
_AFTER_NUMBER = re.compile(r"^(.*\d)[\s_-]+[^\W\d_]+\d*$")
# A word that says when: a date (units.json words.date, which the interface reads too).
_DATE = "|".join(WORDS["date"]).replace(r"\p{Nd}", r"\d")
# A word that says when, or which replicate or sample, never what was done: a date, a replicate
# token, a bare number, a sample's letter and number ("s1", as "s 1": units.json words.sample).
_NOT_CONDITION = re.compile(
    rf"^(?:{_DATE}|(?:{_REPLICATE_WORDS})?\d+|(?:{'|'.join(WORDS['sample'])})\d+)$", re.IGNORECASE
)


# A folder name that says when or which batch, never what was done: a date, a bare number, a
# label word with its number ("batch 2", "Rep_3", "n1", "plate 4": units.json words.label), or
# a level word with a letter ("Plate A"), or with a number and a letter ("Plate 1A", "Well 3 C";
# not the one-letter words: "N2a" is a cell line): units.json words.level.
_SESSION = re.compile(
    rf"^(?:{_DATE}|(?:{'|'.join(WORDS['label'] + WORDS['level'])})[\s_-]*\d+"
    rf"|(?:{'|'.join(WORDS['level'])})[\s_-]*[^\W\d_]"
    rf"|(?:{'|'.join(w for w in WORDS['level'] if len(w) > 1)})[\s_-]*\d+[\s_-]*[^\W\d_]|\d+)$",
    re.IGNORECASE,
)


# A folder level's name that says which replicate, batch or day, never what was done ("replicate 2",
# "run 3", "n1", "2024-01-15", "7"): units.json words.level, the rule the interface's guess of the
# level that names the conditions reads.
_LEVEL = re.compile(rf"^(?:{_DATE}|(?:{'|'.join(WORDS['level'])})[\s_-]*\d+|\d+)$", re.IGNORECASE)


def names_a_level(folder: str) -> bool:
    """Whether a folder level's name says which replicate, batch or day ("run 3", "n1",
    "2024-01-15"), never what was done: "mouse 1" may be (a label word, not a level word)."""
    return bool(_LEVEL.match(folder.strip()))


def names_a_session(folder: str) -> bool:
    """Whether a folder's name says when or which batch it is ("2026-03-01", "batch 2", "7"),
    never what was done to the sample: its files are not that condition's."""
    return bool(_SESSION.match(folder.strip()))


_SIBLING = re.compile(r"^([^\W\d_]+)[\s_-]*(\d+)$")


def names_sessions(folders: Sequence[str]) -> bool:
    """Whether sibling folders say when or which batch they are, never what was done: each by its
    own name (`names_a_session`), or every one a word of units.json words.session_sibling with
    a number of its own ("S1", "S2", "S3"; "S1" alone is a stack's name)."""
    names = [f.strip() for f in folders]
    if len(names) < 2:
        return False
    if all(names_a_session(n) for n in names):
        return True
    found = [m for m in map(_SIBLING.match, names) if m]
    return (
        len(found) == len(names)
        and len({m[1].lower() for m in found}) == 1
        and found[0][1].lower() in WORDS["session_sibling"]
        and len({int(m[2]) for m in found}) == len(names)
    )


def stem_of(path: str | Path) -> str:
    """A file's name without its format (".ome.tif" whole)."""
    return re.sub(r"(\.ome)?\.[A-Za-z0-9]+$", "", Path(path).name)


def group_of_stem(stem: str) -> str:
    """The words of a name that name its condition, without its replicate number ("12 h (2)"
    -> "12 h", "4h_3" -> "4h", "Sample_A_rep1" -> "Sample_A", "WT-01" -> "WT")."""
    rest = re.sub(r"\s+", " ", _BRACKETED.sub("", stem)).strip()
    if _BRACKETED.search(stem):
        return rest
    return re.sub(r"[\s_.-]*\d+$", "", _REPLICATE.sub("", rest)).strip()


def dates_of(path: str | Path) -> list[str]:
    """The dates among the words of a file's name ("20240105_Ctrl_1": ["20240105"])."""
    return [w for w in _words_of(str(path)) if re.fullmatch(_DATE, w)]


def _word_bag(name: str) -> str:
    """Names that hold the same words in any order are one group."""
    return " ".join(sorted(name.lower().split()))


def sample_groups(samples: Sequence[str]) -> dict[str, str]:
    """Each sample's condition words (`group_of_stem`). A word after the replicate number
    ("1_3 deep2" beside "1_1", "1_2") notes how that one was imaged: such a sample joins the
    group of the name before the word when other samples make that group."""
    own = {p: group_of_stem(stem_of(p)) for p in samples}
    bags = {_word_bag(g) for g in own.values()}
    out = {}
    for p in samples:
        before = _AFTER_NUMBER.match(stem_of(p))
        joined = group_of_stem(before.group(1)) if before else ""
        out[p] = joined if joined and _word_bag(joined) in bags else own[p]
    return out


def _groups_by(
    samples: Sequence[str],
    key: Callable[[str], str],
    name: Callable[[str], str],
    each: int = 2,
    strays: bool = False,
) -> list[tuple[str, list[str]]] | None:
    """``samples`` grouped by ``key``, each named by the spelling most of its members use
    (the first member's when none is commoner), when that makes two or more named groups of
    at least ``each`` files each; else None. With ``strays`` a smaller group (one file of its
    name beside groups of two) stays a group of its own, not blocking the split."""
    members: dict[str, list[str]] = {}
    for p in sorted(samples, key=lambda p: natural_key(stem_of(p))):
        members.setdefault(key(p), []).append(p)
    # Counter keeps first-seen order, so a tie is named by the first file in sort order
    groups = [(Counter(name(p) for p in ps).most_common(1)[0][0], ps) for ps in members.values()]
    named = [g for g in groups if g[0]]
    big = sum(len(ps) >= each for _, ps in named)
    if len(named) != len(groups) or big < 2 or (big < len(named) and not strays):
        return None
    return sorted(named, key=lambda g: natural_key(g[0]))


def _words_of(path: str) -> list[str]:
    return re.split(r"[\s_]+", stem_of(path).strip())


_WORD_NUMBER = re.compile(r"^([^\W\d_]+)(\d+)$")
# A plate well: a capital row letter and its column (A1, H12, P24). Never a sample number, and
# never pooled by its row: each well is a condition of its own (`split_by_name`).
_WELL = re.compile(r"^[A-P]\d{1,2}$")


def is_well(name: str) -> bool:
    """Whether ``name`` is a plate well (`_WELL`: A1, B12)."""
    return bool(_WELL.match(name))


def _numbered(words: Sequence[str]) -> bool:
    """Whether ``words`` are one word, each with a number of its own ("sample1", "sample2";
    "a1", "a2"): samples numbered under one name, not conditions (r40 N-1). A number
    two names share ("Day1 a", "Day1 b") may be a condition's, and so may a plate well
    (A1, A2: `_WELL`), which is never read as a sample number."""
    found = [_WORD_NUMBER.match(w) for w in words]
    unique = len({w.lower() for w in words}) == len(words)
    wells = all(is_well(w) for w in words)
    one = len({m.group(1).lower() for m in found if m}) == 1
    return unique and all(found) and one and not wells


def _by_word_place(
    samples: Sequence[str], each: int = 2, strays: bool = False
) -> list[tuple[str, list[str]]] | None:
    """The samples grouped by the first word place whose words name conditions, unless
    every name has a date or number there ("2024-03-01_WT_rep1": WT)."""
    for i in range(max((len(_words_of(p)) for p in samples), default=0)):

        def word(p: str, i: int = i) -> str:
            words = _words_of(p)
            return words[i] if i < len(words) else ""

        if all(_NOT_CONDITION.match(word(p)) for p in samples) or _numbered(
            [word(p) for p in samples]
        ):
            continue
        split = _groups_by(samples, lambda p: word(p).lower(), word, each, strays)
        if split:
            return split
    return None


def split_by_name(samples: Sequence[str], each: int = 2) -> list[tuple[str, list[str]]] | None:
    """One folder's samples split into conditions by name, the words in any order
    (`sample_groups`); failing that, by the words at one place of the names. Only when that
    makes two or more conditions of at least ``each`` files each, else None; when no such
    split exists, one that leaves a name of fewer files (a stray) a condition of its own beside
    them (r35 real-data N5: a name held by one stack no longer makes the folder one condition). The folders
    of dates or batches (`names_a_session`) read each with ``each=1``: a stack of each name
    in every folder is one condition across them. Plate wells (A1, B12: `is_well`) are each
    a condition of their own, never pooled by their row letter."""
    stems = [stem_of(p) for p in samples]
    wells = bool(stems) and all(is_well(s) for s in stems)
    groups = {p: s for p, s in zip(samples, stems)} if wells else sample_groups(samples)
    for strays in (False, True):  # a stray never makes a split that none of the names read as
        by_name = _groups_by(
            samples, lambda p: _word_bag(groups[p]), groups.__getitem__, each, strays
        )
        if split := by_name or _by_word_place(samples, each, strays):
            return split
    return None

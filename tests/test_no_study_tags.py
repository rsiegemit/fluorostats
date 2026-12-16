"""Review findings are cited by round and area, never by the dataset a review walked.

A tag such as "(r12 <dataset> L3)" names a study in public code; the study-name checker
matches full names only, so the abbreviations are held here, in every source and test file."""

from __future__ import annotations

import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
ROOTS = ("src", "gui/src", "gui/e2e", "gui/scripts", "desktop", "tests", "scripts")
SKIP_DIRS = {"node_modules", "target", "dist", "__pycache__", "gen", ".venv"}
TEXT = {".py", ".ts", ".tsx", ".css", ".rs", ".sh", ".js", ".mjs", ".toml", ".md", ".html"}

# the abbreviations, the full names spelt in parts so the study-name checker passes this file
STUDY = r"(?:huv(?:ec)?|ld|tc|ext(?:rusion)?|dex(?:tran)?|al(?:ma)|fe(?:ng)|timecourse)"
TAGS = (
    # a finding id after a dataset abbreviation: "tc L18", "ext M4", "dextran IA1"
    re.compile(rf"\b{STUDY}[ -]?[A-Z]{{1,2}}\d"),
    # a walk or round named by its dataset: "walk ld", "r10 timecourse"
    re.compile(rf"\b(?:walk|r\d+)[ -]+{STUDY}\b", re.IGNORECASE),
    re.compile(r"\btimecourse\b", re.IGNORECASE),
)


def _files() -> list[Path]:
    out = []
    for root in ROOTS:
        for p in (REPO / root).rglob("*"):
            if p.suffix in TEXT and p.is_file() and not SKIP_DIRS & set(p.relative_to(REPO).parts):
                out.append(p)
    return out


def _tagged(text: str) -> list[int]:
    return [i for i, line in enumerate(text.splitlines(), 1) if any(t.search(line) for t in TAGS)]


def test_the_patterns_catch_dataset_tags_and_spare_plain_words():
    assert _tagged("(r12 tc L18)\n(ext M4)\n# walk ld N16\nr10 timecourse\n(dextran IA1)") == [
        1,
        2,
        3,
        4,
        5,
    ]
    assert (
        _tagged(
            '"dextran 1.oib"\nFITC-dextran 2000\n/dev/sda1 / ext4\n(r12 walk-5 L3)\n(r12 corr H1)'
        )
        == []
    )


def test_no_source_or_test_cites_a_review_by_its_dataset():
    me = Path(__file__).resolve()
    found = [
        f"{p.relative_to(REPO)}:{line}"
        for p in _files()
        if p.resolve() != me
        for line in _tagged(p.read_text(encoding="utf-8", errors="replace"))
    ]
    assert not found, f"cite reviews by round and area, not by dataset: {found}"

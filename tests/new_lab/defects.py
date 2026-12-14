"""The known defects of the grid, each the cases that break one invariant today.

A case that breaks an invariant is marked ``xfail(strict=True)`` naming the defect (TST-4
exception, see the package's docstring): fixing the defect makes the case pass, which strict
turns into a failure, and the fix removes the entry here. A case that breaks an invariant and is
in no entry fails as a new defect.

Each entry says which cases it covers from the case's spec alone (what a dataset is made of
decides whether it breaks), so the entry is the defect's description and its reach in one place.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import pytest

from .generate import Spec


@dataclass(frozen=True)
class Defect:
    id: str
    invariant: str  # "cli:<name>" (invariants.py) or "gui:<name>" (gui_invariants.py)
    where: Callable[[str, Spec], bool]
    reason: str


def _several_planes(spec: Spec) -> bool:
    return spec.fmt == "planes_multi"


def _lacks_the_words(spec: Spec) -> bool:
    """Blanks named in German, French or Spanish: words blank_words.json does not list."""
    return spec.naming in ("de", "fr", "es")


DEFECTS: tuple[Defect, ...] = (
    Defect(
        "BLANK-WORDS-MISSING", "gui:blanks",
        lambda a, s: _lacks_the_words(s) and not _several_planes(s),
        "blank_words.json lacks the words for no dye in German (ohne), French (sans) and Spanish "
        "(sin): a stack so named is neither taken for a blank nor asked about",
    ),
    Defect(
        "FILL-PLANE-FILES-AS-STACKS", "gui:counts", lambda a, s: _several_planes(s),
        "the listing offers every plane file as a stack when a folder holds the planes of several "
        "stacks (114 stacks for 9), so the fill counts and groups them wrongly",
    ),
    Defect(
        "FILL-CONTAINER-UNCOUNTED", "gui:images", lambda a, s: s.fmt == "ome_multi",
        "the header check gives no count of a container's images, so the fill shows a "
        "multi-series file as one sample before the run and the run measures several",
    ),
)  # fmt: skip


def marks(invariant: str, analysis: str, spec: Spec | str) -> list[pytest.MarkDecorator]:
    """The strict xfail mark of the defects ``invariant`` has on this case, none when it has none
    (``spec`` is the case's spec, or its kind for a case that has none)."""
    hit = [d for d in DEFECTS if d.invariant == invariant and d.where(analysis, spec)]  # type: ignore[arg-type]
    if not hit:
        return []
    reason = "; ".join(f"{d.id}: {d.reason}" for d in hit)
    return [pytest.mark.xfail(strict=True, reason=reason, raises=AssertionError)]

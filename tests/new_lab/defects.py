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


# every defect the grid found is fixed: a new one is added here, with the cases it covers
DEFECTS: tuple[Defect, ...] = ()


def marks(invariant: str, analysis: str, spec: Spec | str) -> list[pytest.MarkDecorator]:
    """The strict xfail mark of the defects ``invariant`` has on this case, none when it has none
    (``spec`` is the case's spec, or its kind for a case that has none)."""
    hit = [d for d in DEFECTS if d.invariant == invariant and d.where(analysis, spec)]  # type: ignore[arg-type]
    if not hit:
        return []
    reason = "; ".join(f"{d.id}: {d.reason}" for d in hit)
    return [pytest.mark.xfail(strict=True, reason=reason, raises=AssertionError)]

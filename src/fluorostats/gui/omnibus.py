"""The Kruskal–Wallis omnibus test of the values a board shows (`stats_omnibus`): with
three or more conditions, whether any differs, beside the pairwise tests. The board
sends the samples it draws, so the test reads exactly what is on screen."""

from __future__ import annotations

import math

from fastapi import APIRouter
from pydantic import BaseModel, Field

from .. import stats
from ..stats_omnibus import kruskal_wallis

router = APIRouter(prefix="/api", tags=["stats"])

# The most a request may send: conditions per measure, and measures.
MAX_CONDITIONS = 1000
MAX_MEASURES = 500


class MeasureIn(BaseModel):
    measure: str
    # each condition's values, in the board's order; None for a sample with no value
    groups: list[list[float | None]] = Field(max_length=MAX_CONDITIONS)


class OmnibusIn(BaseModel):
    measures: list[MeasureIn] = Field(max_length=MAX_MEASURES)


class Omnibus(BaseModel):
    measure: str
    h: float | None
    df: int
    p: float | None
    q: float | None
    # p (and the q from it) only an upper bound: no random arrangement reached H
    p_bound: bool = False
    p_method: str
    n: int
    n_groups: int
    reason: str


def _num(v: float) -> float | None:
    return float(v) if math.isfinite(v) else None


@router.post("/stats/omnibus", response_model=list[Omnibus])
def post_omnibus(body: OmnibusIn) -> list[Omnibus]:
    """Each measure's Kruskal–Wallis test across its conditions, the p corrected across
    the measures sent (Benjamini–Hochberg)."""
    tests = []
    for m in body.measures:
        groups = [[math.nan if v is None else v for v in g] for g in m.groups]
        tests.append((m.measure, kruskal_wallis(groups)))
    qs = list(stats.bh_fdr([r["p"] for _, r in tests])) if tests else []
    return [
        Omnibus(
            measure=name,
            h=_num(r["H"]),
            df=r["df"],
            p=_num(r["p"]),
            q=_num(q),
            p_method=r["p_method"],
            p_bound=r["p_bound"],
            n=r["n"],
            n_groups=r["n_groups"],
            reason=r["reason"],
        )
        for (name, r), q in zip(tests, qs)
    ]

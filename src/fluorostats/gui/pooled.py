"""Conditions an experiment would pool from same-named folders of different parents.

"day 1" holding the stacks of Ctrl/day 1 and Drug A/day 1 is one condition compared as one:
the CLI says so in a note (`cli_conditions.pooled_folders`), Experiment asks before it runs.
"""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ..cli_conditions import pooled_folders
from .duplicates import MAX_PATHS
from .security import confine

router = APIRouter(prefix="/api", tags=["files"])


class PooledCondition(BaseModel):
    name: str
    paths: list[str] = Field(max_length=MAX_PATHS)


class PooledIn(BaseModel):
    conditions: list[PooledCondition] = Field(max_length=MAX_PATHS)


class PooledFolder(BaseModel):
    """One folder of a pooled condition: named from the folders' common parent
    ("Ctrl/day 1"), with the condition's stacks in it, as given."""

    name: str
    paths: list[str]


class Pooled(BaseModel):
    condition: str
    folders: list[PooledFolder]


@router.post("/conditions/pooled", response_model=list[Pooled])
def find_pooled(request: Request, body: PooledIn) -> list[Pooled]:
    readable = request.app.state.settings.readable
    placed = [[(p, confine(p, readable)) for p in c.paths] for c in body.conditions]
    everything = [f for stacks in placed for _, f in stacks]
    if not everything:
        return []
    root = Path(os.path.commonpath([f.parent for f in everything]))
    found = []
    for condition, stacks in zip(body.conditions, placed):
        if not pooled_folders([f for _, f in stacks]):
            continue
        by_folder: dict[Path, list[str]] = {}
        for given, f in stacks:
            by_folder.setdefault(f.parent, []).append(given)
        folders = [
            PooledFolder(name=d.relative_to(root).as_posix(), paths=paths)
            for d, paths in sorted(by_folder.items())
        ]
        found.append(Pooled(condition=condition.name, folders=folders))
    return found

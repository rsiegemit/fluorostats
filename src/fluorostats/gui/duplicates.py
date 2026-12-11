"""Files an experiment would count twice: links to one file, and byte-identical copies.

A folder may hold the same stack under two names (a symbolic link to it, a copied
folder), which a run would measure as two samples. Experiment asks before it runs.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from .security import confine

router = APIRouter(prefix="/api", tags=["files"])

MAX_PATHS = 5000
_CHUNK = 2**20
# a file's digest by (path, size, mtime): asked again as the experiment changes
_DIGESTS: dict[tuple[str, int, int], str] = {}


class DuplicatesIn(BaseModel):
    paths: list[str] = Field(max_length=MAX_PATHS)


class Duplicate(BaseModel):
    """Files that are one stack: ``link`` when they resolve to one file, ``copy`` when
    distinct files hold the same bytes. In the order asked. ``real``: of a ``link`` group,
    the one path given that is the file itself, reached through fewer links than every
    other; none when no one path is (two links to a file not asked about, or copies)."""

    paths: list[str]
    how: Literal["link", "copy"]
    real: str | None = None


def _links(path: str) -> int:
    """How many of the folders and file along ``path`` are symbolic links."""
    p = Path(path)
    return sum(q.is_symlink() for q in (p, *p.parents))


def _real(paths: list[str]) -> str | None:
    """The one path of ``paths`` through the fewest links, or none on a tie."""
    counts = [_links(p) for p in paths]
    fewest = min(counts)
    return paths[counts.index(fewest)] if counts.count(fewest) == 1 else None


def _digest(p: Path) -> str:
    st = p.stat()
    key = (str(p), st.st_size, st.st_mtime_ns)
    if key not in _DIGESTS:
        h = hashlib.sha256()
        with p.open("rb") as f:
            while chunk := f.read(_CHUNK):
                h.update(chunk)
        _DIGESTS[key] = h.hexdigest()
    return _DIGESTS[key]


def duplicates(paths: list[str], files: list[Path]) -> list[Duplicate]:
    """The groups of ``paths`` (as given; ``files`` the same, confined) that are one file
    through links, or hold the same bytes; only files of equal size are read."""
    by_real: dict[Path, list[str]] = defaultdict(list)
    for given, f in zip(paths, files):
        if f.is_file():
            by_real[f.resolve()].append(given)
    found = [Duplicate(paths=v, how="link", real=_real(v)) for v in by_real.values() if len(v) > 1]
    by_size: dict[int, list[Path]] = defaultdict(list)
    for real in by_real:
        by_size[real.stat().st_size].append(real)
    for same in (s for s in by_size.values() if len(s) > 1):
        by_digest: dict[str, list[Path]] = defaultdict(list)
        for real in same:
            by_digest[_digest(real)].append(real)
        found += [
            Duplicate(paths=[g for real in reals for g in by_real[real]], how="copy")
            for reals in by_digest.values()
            if len(reals) > 1
        ]
    return found


@router.post("/files/duplicates", response_model=list[Duplicate])
def find_duplicates(request: Request, body: DuplicatesIn) -> list[Duplicate]:
    readable = request.app.state.settings.readable
    return duplicates(body.paths, [confine(p, readable) for p in body.paths])

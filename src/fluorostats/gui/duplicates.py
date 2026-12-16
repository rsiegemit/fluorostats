"""Files an experiment would count twice: links to one file, and byte-identical copies.

A folder may hold the same stack under two names (a symbolic link to it, a copied
folder), which a run would measure as two samples. Experiment asks before it runs.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from .. import plane_sequence
from .security import confine

router = APIRouter(prefix="/api", tags=["files"])

MAX_PATHS = 5000
_CHUNK = 2**20
# the bytes read of every file of a shared size (its header among them): only files whose
# beginnings match are read whole, as stacks of one acquisition often share a size
HEAD_BYTES = 2**20
# a file's digest by (path, size, mtime, bytes read; None: all): asked again as the experiment changes
_DIGESTS: dict[tuple[str, int, int, int | None], str] = {}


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


def _digest(p: Path, limit: int | None = None) -> str:
    """The SHA-256 of ``p``'s first ``limit`` bytes (None: of all of it)."""
    st = p.stat()
    key = (str(p), st.st_size, st.st_mtime_ns, limit)
    if key not in _DIGESTS:
        h = hashlib.sha256()
        with p.open("rb") as f:
            if limit is not None:
                h.update(f.read(limit))
            else:
                while chunk := f.read(_CHUNK):
                    h.update(chunk)
        _DIGESTS[key] = h.hexdigest()
    return _DIGESTS[key]


def _head(p: Path) -> str:
    return _digest(p, HEAD_BYTES)


def _alike(files: Iterable[Path], key: Callable[[Path], object]) -> list[list[Path]]:
    """The groups of two or more of ``files`` with one ``key``, in the order given."""
    groups: dict[object, list[Path]] = defaultdict(list)
    for f in files:
        groups[key(f)].append(f)
    return [g for g in groups.values() if len(g) > 1]


def duplicates(paths: list[str], files: list[Path]) -> list[Duplicate]:
    """The groups of ``paths`` (as given; ``files`` the same, confined) that are one file
    through links, or hold the same bytes; only files of equal size are read, and only
    those whose first `HEAD_BYTES` match are read whole."""
    by_real: dict[Path, list[str]] = defaultdict(list)
    for given, f in zip(paths, files):
        if f.is_file():
            by_real[f.resolve()].append(given)
    found = [Duplicate(paths=v, how="link", real=_real(v)) for v in by_real.values() if len(v) > 1]
    for same_size in _alike(by_real, lambda f: f.stat().st_size):
        for same_head in _alike(same_size, _head):
            found += [
                Duplicate(paths=[g for real in reals for g in by_real[real]], how="copy")
                for reals in _alike(same_head, _digest)
            ]
    return found


@router.post("/files/duplicates", response_model=list[Duplicate])
def find_duplicates(request: Request, body: DuplicatesIn) -> list[Duplicate]:
    readable = request.app.state.settings.readable
    return duplicates(body.paths, [confine(p, readable) for p in body.paths])


class ChannelFiles(BaseModel):
    """One field saved one file per channel: its files as given, in channel order."""

    paths: list[str]


@router.post("/files/channels", response_model=list[ChannelFiles])
def find_channel_files(request: Request, body: DuplicatesIn) -> list[ChannelFiles]:
    """The fields among ``body.paths`` a run refuses as one file per channel
    (`plane_sequence.channel_files`, as `cli_paths.refuse_channel_files` applies it), asked
    before the run so Experiment says so beside the condition."""
    readable = request.app.state.settings.readable
    given = {confine(p, readable): p for p in body.paths}
    return [
        ChannelFiles(paths=[given[f] for f in fs])
        for fs in plane_sequence.channel_files(given).values()
    ]

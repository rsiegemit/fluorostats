"""The interface's remembered state (recent stacks, the open stack, chosen settings),
kept as text values in the workdir's ``prefs.json`` so it outlives the server.

The desktop app keeps its state here rather than in the page's storage: the page is
served from 127.0.0.1 on a new port each launch, and a browser keeps storage per port.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

PREFS_FILE = "prefs.json"
MAX_BYTES = 4_000_000  # the interface keeps a few hundred KB (thumbnails are the most)

router = APIRouter(prefix="/api", tags=["prefs"])
LOCK = threading.Lock()  # held while prefs.json is read and rewritten


def prefs_path(request: Request) -> Path:
    return request.app.state.settings.workdir / PREFS_FILE


def read_prefs(path: Path) -> dict[str, str]:
    """The saved values; none when the file is missing or unreadable."""
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(value, dict):
        return {}
    return {k: v for k, v in value.items() if isinstance(v, str)}


def apply_changes(prefs: dict[str, str], changes: dict[str, str | None]) -> dict[str, str]:
    """``prefs`` with each change applied: a value sets its key, ``None`` removes it."""
    kept = {k: v for k, v in prefs.items() if k not in changes}
    return {**kept, **{k: v for k, v in changes.items() if v is not None}}


def write_prefs(path: Path, prefs: dict[str, str]) -> None:
    """Write ``prefs`` whole (a crash never leaves half); the caller holds `LOCK`."""
    text = json.dumps(prefs)
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise HTTPException(413, "too much remembered state")
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


@router.get("/prefs")
def get_prefs(request: Request) -> dict[str, str]:
    return read_prefs(prefs_path(request))


@router.post("/prefs")
def set_prefs(request: Request, changes: dict[str, str | None]) -> dict[str, str]:
    """Merge ``changes`` into the saved values (written whole, so a crash never leaves half)."""
    path = prefs_path(request)
    with LOCK:
        prefs = apply_changes(read_prefs(path), changes)
        write_prefs(path, prefs)
    return prefs


__all__ = [
    "LOCK",
    "MAX_BYTES",
    "PREFS_FILE",
    "apply_changes",
    "read_prefs",
    "router",
    "write_prefs",
]

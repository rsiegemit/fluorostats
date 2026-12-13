"""Experiment files (manifests): checked as the batch driver reads them, every stack and
blank confined to the readable folders, saved and loaded; and whether a folder a run or
an experiment file would be kept in is the user's data (`dataguard`)."""

from __future__ import annotations

import importlib
import json
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from ..manifest import resolve_paths
from .catalog import catalog
from .dataguard import (
    SAVE_REMEDY,
    data_holder,
    guard,
    inside,
    manifest_paths,
    real,
    stack_folders,
)
from .jobs import (
    MANIFEST_KINDS,
    Kind,
)
from .refusals import RefusalRoute
from .security import confine

router = APIRouter(prefix="/api", tags=["analyses"], route_class=RefusalRoute)


def _driver(kind: str) -> Any:
    """The batch driver module that reads ``kind`` manifests."""
    if kind not in MANIFEST_KINDS:
        raise HTTPException(400, f"{kind} takes a folder, not a manifest")
    return importlib.import_module(f"..{kind}_batch", __package__)


def check_manifest(kind: str, manifest: dict[str, Any]) -> tuple[dict | None, list[str]]:
    """The manifest as the batch driver reads it (defaults filled, paths resolved) and
    every problem the driver finds in it (None and the problems when it would not run). A
    manifest sent here has no folder of its own to resolve a relative path against (the check
    and the run would each use another), so every stack and blank is named by its whole path."""
    mod = _driver(kind)
    relative = [p for p in manifest_paths(manifest) if not Path(p).expanduser().is_absolute()]
    if relative:
        return None, [
            f"“{p}” is not a whole path: name each stack and blank by its full path"
            for p in relative
        ]
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "manifest.json"
        p.write_text(json.dumps(manifest), encoding="utf-8")
        try:
            return mod.load_manifest(p), []
        except ValueError as e:
            lines = str(e).split("\n  - ")
            return None, (lines[1:] if len(lines) > 1 else lines)


def blank_problems(kind: str, loaded: dict) -> list[str]:
    """Every blank of a driver-read depth manifest that the run would refuse
    (`depth_batch.load_blanks`, which reads them), so the run is refused before it
    starts with each problem pinned to its condition; empty for kinds the catalog
    does not check against blanks (`blank_check`)."""
    if not any(a.id == kind and a.blank_check for a in catalog()):
        return []
    try:
        _driver(kind).load_blanks(loaded["groups"], loaded)
    except ValueError as e:
        return str(e).split("\n  - ")[1:]
    return []


def confine_manifest(loaded: dict, allowed: tuple[Path, ...]) -> None:
    """HTTP 403 naming the first stack or blank of a driver-read manifest that lies
    outside ``allowed`` (a job must read only what the GUI may)."""
    for group in loaded["groups"]:
        background = group.get("background") or []
        blanks = [background] if isinstance(background, str) else list(background)
        for path in [*(st["path"] for st in group["stacks"]), *blanks]:
            try:
                confine(path, allowed)
            except HTTPException as e:
                raise HTTPException(
                    e.status_code, f"group {group['name']!r}: {path}: {e.detail}"
                ) from e


class ManifestIn(BaseModel):
    kind: Kind
    manifest: dict[str, Any]


class Problems(BaseModel):
    ok: bool
    problems: list[str]


@router.post("/manifests/validate", response_model=Problems)
def validate_manifest(request: Request, body: ManifestIn) -> Problems:
    """Every problem for which `submit_job` would refuse the run, so it shows before Run."""
    loaded, problems = check_manifest(body.kind, body.manifest)
    if loaded is not None:
        try:
            confine_manifest(loaded, request.app.state.settings.readable)
            problems = blank_problems(body.kind, loaded)
        except HTTPException as e:
            problems = [str(e.detail)]
    return Problems(ok=not problems, problems=problems)


class SaveIn(ManifestIn):
    path: str
    # the folder the user agreed, in a dialog that named it, to save into although the
    # experiment reads its stacks from there (`dataguard`)
    confirm_output: str | None = None


class DataFolder(BaseModel):
    folder: str | None  # the folder that is data: the one asked about, or the one it lies in
    holds: str | None  # what makes it data, in words ("the conditions “Ctrl” and “Drug”")


@router.get("/data-folder", response_model=DataFolder)
def get_data_folder(request: Request, path: str) -> DataFolder:
    """Whether a run kept in the folder at ``path`` would ask first (`dataguard`), and why: the
    folder chooser says so before the user picks it."""
    s = request.app.state.settings
    folder = real(confine(path, s.readable))
    if inside(folder, real(s.workdir)):
        return DataFolder(folder=None, holds=None)
    found = data_holder(folder / "run", s.readable)
    return DataFolder(folder=str(found[0]) if found else None, holds=found[1] if found else None)


@router.post("/manifests/save")
def save_manifest(request: Request, body: SaveIn) -> dict[str, str]:
    s = request.app.state.settings
    p = confine(body.path, s.readable)
    if p.suffix.lower() != ".json":
        raise HTTPException(400, "a manifest is saved as a .json file")
    data = stack_folders(manifest_paths(body.manifest))
    guard(p.parent, data, s.workdir, body.confirm_output, SAVE_REMEDY, s.readable)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(body.manifest, indent=2), encoding="utf-8")
    return {"path": str(p)}


@router.get("/manifests/load")
def load_manifest(request: Request, path: str) -> dict[str, Any]:
    p = confine(path, request.app.state.settings.readable)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("groups"), list):
            data = resolve_paths(data, p)  # relative paths name files beside the manifest
    except (OSError, ValueError) as e:
        raise HTTPException(422, f"cannot read {p.name}: {e}") from e
    return {"path": str(p), "manifest": data}


__all__ = ["blank_problems", "check_manifest", "confine_manifest", "router"]

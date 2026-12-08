"""Folder browsing: list a folder's entries, each classified for the UI, and the
readable file formats."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel

from .. import io as fio
from ..cli_paths import is_companion_folder
from ..io_vendors import install_hint
from .security import confine

Kind = Literal["folder", "volume", "image", "manifest", "run", "other"]
router = APIRouter(prefix="/api", tags=["files"])


class Entry(BaseModel):
    name: str
    path: str
    kind: Kind
    size: int | None = None
    modified: float
    format: str | None = None
    reader_missing: str | None = None


class Listing(BaseModel):
    path: str
    parent: str | None
    entries: list[Entry]


class Roots(BaseModel):
    roots: list[str]
    workdir: str


class FileFormat(BaseModel):
    name: str  # `io.Format.description`, as `Entry.format` names it
    extensions: list[str]  # lower-case, with the dot
    reader: str | None = None  # the optional reader package it needs
    extra: str | None = None  # the fluorostats extra that installs that reader
    install: str | None = None  # the command that installs it (`io_vendors.install_hint`)
    reader_missing: bool = False  # the reader is not installed here


def classify(p: Path) -> tuple[Kind, str | None, str | None]:
    """``(kind, format description, missing reader package)`` of one path."""
    if p.is_dir():
        if (p / "run_config.json").is_file():
            return "run", None, None
        for fmt in fio.DIRECTORY_FORMATS:
            if fmt.probe(p):
                return "volume", fmt.description, None
        return "folder", None, None
    ext = p.suffix.lower()
    if ext == ".json":
        return ("manifest" if _is_manifest(p) else "other"), None, None
    spec = fio.FORMATS.get(ext)
    if spec is None:
        return "other", None, None
    kind: Kind = "volume" if ext in fio.VOLUME_SUFFIXES else "image"
    return kind, spec.description, _missing_reader(spec)


def _missing_reader(spec: fio.Format) -> str | None:
    """The optional reader package a format needs and this environment lacks, if any."""
    return spec.package if spec.package and not importlib.util.find_spec(spec.package) else None


def _is_manifest(p: Path) -> bool:
    """A JSON object with a ``groups`` list (depth / viability / domains manifests)."""
    try:
        if p.stat().st_size > 2_000_000:
            return False
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(data, dict) and isinstance(data.get("groups"), list)


def list_folder(folder: Path, roots: tuple[Path, ...]) -> Listing:
    """The visible entries of ``folder`` (no dotfiles, no OIF companion folders),
    folders first then by name; ``parent`` is None at a root."""
    entries = []
    for p in folder.iterdir():
        if p.name.startswith(".") or (p.is_dir() and is_companion_folder(p)):
            continue
        try:
            st = p.stat()
        except OSError:
            continue
        kind, fmt, missing = classify(p)
        entries.append(
            Entry(
                name=p.name,
                path=str(p),
                kind=kind,
                size=None if p.is_dir() else st.st_size,
                modified=st.st_mtime,
                format=fmt,
                reader_missing=missing,
            )
        )
    entries.sort(key=lambda e: (e.kind not in ("folder", "run"), e.name.lower()))
    parent = None if folder in roots else str(folder.parent)
    return Listing(path=str(folder), parent=parent, entries=entries)


@router.get("/roots", response_model=Roots)
def get_roots(request: Request) -> Roots:
    s = request.app.state.settings
    return Roots(roots=[str(r) for r in s.roots], workdir=str(s.workdir))


@router.get("/formats", response_model=list[FileFormat])
def get_formats() -> list[FileFormat]:
    """Every readable file format (`io.FORMATS`), suffixes read alike listed together."""
    specs = {f.description: f for f in fio.FORMATS.values()}
    return [
        FileFormat(
            name=name,
            extensions=[ext for ext, f in fio.FORMATS.items() if f.description == name],
            reader=spec.package,
            extra=spec.extra,
            install=install_hint(spec.package) if spec.package else None,
            reader_missing=_missing_reader(spec) is not None,
        )
        for name, spec in specs.items()
    ]


@router.get("/files", response_model=Listing)
def get_files(request: Request, path: str) -> Listing:
    s = request.app.state.settings
    folder = confine(path, s.readable)
    if not folder.is_dir():
        from fastapi import HTTPException

        raise HTTPException(404, f"{folder} is not a folder")
    return list_folder(folder, s.readable)


__all__ = ["Entry", "FileFormat", "Listing", "Roots", "classify", "list_folder", "router"]

"""Folder browsing: list a folder's entries, each classified for the UI, and the
readable file formats.

A listing never reads inside a network volume mounted in the folder (an NFS or SMB
share in the home folder, say): it is listed by name only, so browsing the home folder
neither waits on the network nor makes macOS ask for network-volume access. Its
contents are listed only once the user opens it.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import subprocess
import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import io as fio
from .. import plane_sequence
from ..cli_paths import (
    LOSSY_SUFFIXES,
    is_companion_folder,
    preview_of,
    raw_stacks,
    same_picture,
)
from ..ground_truth import is_label_image, label_partners
from ..io_vendors import install_hint
from ..report import RUN_RECORD  # what makes a folder a run
from . import prefs
from .prefs import PREFS_FILE, read_prefs, write_prefs
from .refusals import RefusalRoute
from .security import confine, within
from .settings import GuiSettings

Kind = Literal["folder", "volume", "image", "manifest", "run", "other"]
# a folder since moved is listed as gone, an answer, never a failed request (`refusals`)
router = APIRouter(prefix="/api", tags=["files"], route_class=RefusalRoute)

RUN_DEPTH = 3  # folder levels below a run whose tables still belong to it
# File systems served over the network (the mount table's names on Linux and macOS;
# "remote" for a Windows drive mapped to a network share, `windows_drives`)
NETWORK_FS = frozenset(
    {"nfs", "nfs4", "smbfs", "smb3", "cifs", "afpfs", "webdav", "davfs", "fuse.sshfs", "9p"}
    | {"remote"}
)
DRIVE_REMOTE = 4  # Windows GetDriveTypeW: a drive mapped to a network share
PROC_MOUNTS = Path("/proc/self/mounts")
BSD_MOUNT = "/sbin/mount"  # macOS: prints the mount table without touching any volume
MOUNT_TIMEOUT = 2.0  # seconds
# The documents folder: this name in the home folder on macOS and Windows, in every locale;
# on Linux the desktop's own (localised) folder, as xdg-user-dirs records it.
DOCUMENTS = "Documents"
USER_DIRS = "user-dirs.dirs"
XDG_DOCUMENTS = re.compile(r'^XDG_DOCUMENTS_DIR="([^"]*)"', re.MULTILINE)


class Entry(BaseModel):
    name: str
    path: str
    kind: Kind
    size: int | None = None
    modified: float
    format: str | None = None
    reader_missing: str | None = None
    # an image named after a raw stack beside it: a preview, which no analysis reads, or
    # a picture saved again under its name in a lossier format (`cli_paths.find_inputs`)
    derived: bool = False
    # the file beside it that it was taken from, by name, when ``derived``
    derived_from: str | None = None
    # a lossily compressed picture (JPEG): its pixels are not the ones imaged
    lossy: bool = False
    # named like a label image or mask (`ground_truth.is_label_image`): ground truth, so a
    # run asks before measuring it as a sample
    labels: bool = False
    # the image beside it that it labels (`ground_truth.label_partners`): a quant run leaves
    # it out of its samples by default (``--label-images beside``)
    label_of: str | None = None
    # the stack, by name, whose plane this file is, saved plane by plane beside other images
    # (`plane_sequence.planes_among`): a run refuses such a plane, never measures it as a sample
    plane_of: str | None = None
    # the stacks a folder export holds (`io.series_names`): a folder of the planes of several is a
    # folder of stacks, as a condition folder is, not a stack
    stacks: int = 1
    # a network volume mounted here, listed by name only: opened only when the user opens it
    network: bool = False


class Listing(BaseModel):
    path: str
    parent: str | None
    entries: list[Entry]
    in_run: bool = False  # the folder is a run's, or inside one: its tables are the run's
    # what the folder itself is, as its own folder would list it: a folder, a run's or a
    # stack held as a folder; how a chosen folder is opened when its parent may not be read
    kind: Kind = "folder"


class Roots(BaseModel):
    roots: list[str]
    workdir: str
    start: str  # where browsing starts when nothing was opened before
    # the folders among ``roots`` the user chose in the desktop app: each a dataset (or a
    # stack's folder), so a stack in one belongs to it, unlike a library root's stacks
    granted: list[str] = []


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
        if (p / RUN_RECORD).is_file():
            return "run", None, None
        for fmt in fio.DIRECTORY_FORMATS:
            if fmt.probe(p):
                return "volume", fmt.description, None
        return "folder", None, None
    ext = p.suffix.lower()
    if ext == ".json":
        # a run's own record (any tool's, a statistics run's too) opens its results, never as an experiment
        if p.name == RUN_RECORD or _is_run_record(p):
            return "run", None, None
        return ("manifest" if _is_manifest(p) else "other"), None, None
    spec = fio.FORMATS.get(ext)
    if spec is None:
        return "other", None, None
    kind: Kind = "volume" if ext in fio.VOLUME_SUFFIXES else "image"
    return kind, spec.description, _missing_reader(spec)


def _missing_reader(spec: fio.Format) -> str | None:
    """The optional reader package a format needs and this environment lacks, if any."""
    return spec.package if spec.package and not importlib.util.find_spec(spec.package) else None


def _json_object(p: Path) -> dict | None:
    """A small JSON file's object; None for anything else or a file that cannot be read."""
    try:
        if p.stat().st_size > 2_000_000:
            return None
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _is_run_record(p: Path) -> bool:
    """A run's record: a JSON object naming the ``tool`` that wrote it, beside that run's files."""
    data = _json_object(p)
    return (
        data is not None and isinstance(data.get("tool"), str) and (p.parent / RUN_RECORD).is_file()
    )


def _is_manifest(p: Path) -> bool:
    """A JSON object with a ``groups`` list (depth / viability / domains manifests)."""
    data = _json_object(p)
    return data is not None and isinstance(data.get("groups"), list)


def parse_proc_mounts(text: str) -> list[tuple[str, str]]:
    """``(mount point, file system)`` of each line of Linux's /proc/self/mounts."""
    rows = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 3:
            # spaces and tabs in a mount point are written as octal escapes
            rows.append((parts[1].encode().decode("unicode_escape"), parts[2]))
    return rows


def parse_bsd_mount(text: str) -> list[tuple[str, str]]:
    """``(mount point, file system)`` of each line of macOS's ``mount``:
    ``server:/share on /Users/me/share (nfs, nodev, …)``."""
    rows = []
    for line in text.splitlines():
        head, sep, tail = line.rpartition(" (")
        _, on, point = head.partition(" on ")
        if sep and on:
            rows.append((point, tail.split(",")[0].strip(" )")))
    return rows


def mount_table(platform: str = sys.platform) -> list[tuple[str, str]]:
    """The system's mounts, read from the kernel's table (no volume is touched);
    none where it cannot be read."""
    if PROC_MOUNTS.is_file():
        return parse_proc_mounts(PROC_MOUNTS.read_text(encoding="utf-8", errors="replace"))
    if platform == "darwin":
        try:
            out = subprocess.run(
                [BSD_MOUNT], capture_output=True, text=True, timeout=MOUNT_TIMEOUT, check=True
            ).stdout
        except (OSError, subprocess.SubprocessError):
            return []
        return parse_bsd_mount(out)
    if platform == "win32":
        return _windows_mounts()
    return []


def windows_drives(letters: int, drive_type: Callable[[str], int]) -> list[tuple[str, str]]:
    """Each drive of the ``letters`` bit mask (A first) as its root, "remote" when it is
    mapped to a network share, else "local"."""
    roots = [f"{chr(ord('A') + i)}:\\" for i in range(26) if letters >> i & 1]
    return [(r, "remote" if drive_type(r) == DRIVE_REMOTE else "local") for r in roots]


def _windows_mounts() -> list[tuple[str, str]]:  # pragma: no cover — Windows only
    import ctypes

    kernel = ctypes.windll.kernel32  # type: ignore[attr-defined]
    return windows_drives(kernel.GetLogicalDrives(), kernel.GetDriveTypeW)


def network_mounts() -> frozenset[str]:
    """The mount points of network volumes."""
    return frozenset(point for point, fs in mount_table() if fs in NETWORK_FS)


def in_run(folder: Path, roots: tuple[Path, ...]) -> bool:
    """Whether ``folder`` is a run's folder or lies within one (up to `RUN_DEPTH` levels),
    looking no higher than the allowed folder it is in."""
    for p in [folder, *folder.parents][: RUN_DEPTH + 1]:
        if (p / RUN_RECORD).is_file():
            return True
        if p in roots:
            break
    return False


def documents_folder(
    home: Path, platform: str = sys.platform, env: Mapping[str, str] = os.environ
) -> Path:
    """The user's documents folder: on Linux the one ``user-dirs.dirs`` names (a localised
    "Dokumente", say), else ``home / DOCUMENTS``."""
    if platform.startswith("linux"):
        config = Path(env.get("XDG_CONFIG_HOME") or home / ".config")
        try:
            found = XDG_DOCUMENTS.search((config / USER_DIRS).read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError):
            found = None
        if found:
            return Path(found.group(1).replace("$HOME", str(home)))
    return home / DOCUMENTS


def start_folder(
    roots: tuple[Path, ...],
    home: Path | None = None,
    platform: str = sys.platform,
    env: Mapping[str, str] = os.environ,
) -> Path:
    """Where browsing starts: the documents folder when the one allowed folder is the
    home folder (not the whole home, with its downloads and settings), else the first
    allowed folder."""
    home = (home if home is not None else Path.home()).resolve()
    documents = documents_folder(home, platform, env)
    return documents if roots == (home,) and documents.is_dir() else roots[0]


# Folders a tool or a system leaves beside data, never data: a Python cache, an unzipped
# archive's resource forks, Windows' recycle bin and volume records.
SYSTEM_FOLDERS = frozenset({"__pycache__", "__MACOSX", "$RECYCLE.BIN", "System Volume Information"})
# Folders macOS shows as one item, an application or a plug-in: never data.
PACKAGE_SUFFIXES = frozenset({".app", ".bundle"})


def _planes_beside_images(folder: Path, files: list[Path]) -> dict[Path, str]:
    """The plane files among ``files`` of the stacks saved plane by plane beside other images in
    ``folder``, each with its stack's name. A folder of nothing but planes is itself the input
    (`classify`: a stack, or several), so its planes are not flagged."""
    if plane_sequence.is_plane_folder(folder):
        return {}
    return {
        f: plane_sequence.plane_index(f)[0]  # type: ignore[index]
        for fs in plane_sequence.planes_among(files).values()
        for f in fs
    }


def list_folder(folder: Path, roots: tuple[Path, ...]) -> Listing:
    """The visible entries of ``folder`` (no dotfiles, no system folders or applications, no
    OIF companion folders),
    folders first then by name; ``parent`` is None at a root. A network volume is
    listed by name, without reading it."""
    entries = []
    remote = network_mounts()
    stacks = raw_stacks(folder)
    copies = same_picture(p for p in folder.iterdir() if p.suffix.lower() in fio.IMAGE_SUFFIXES)
    for p in folder.iterdir():
        if p.name.startswith("."):
            continue
        if str(p) in remote:
            entries.append(
                Entry(name=p.name, path=str(p), kind="folder", modified=0.0, network=True)
            )
            continue
        if p.is_dir() and (
            p.name in SYSTEM_FOLDERS
            or p.suffix.lower() in PACKAGE_SUFFIXES
            or is_companion_folder(p)
        ):
            continue
        try:
            st = p.stat()
        except OSError:
            continue
        kind, fmt, missing = classify(p)
        source = preview_of(p, stacks) or copies.get(p)
        entries.append(
            Entry(
                name=p.name,
                path=str(p),
                kind=kind,
                size=None if p.is_dir() else st.st_size,
                modified=st.st_mtime,
                format=fmt,
                stacks=len(fio.series_names(p)) if kind == "volume" and p.is_dir() else 1,
                reader_missing=missing,
                derived=source is not None,
                derived_from=None if source is None else source.name,
                lossy=p.suffix.lower() in LOSSY_SUFFIXES,
                labels=kind in ("volume", "image") and p.is_file() and is_label_image(p),
            )
        )
    files = [Path(e.path) for e in entries if e.kind in ("volume", "image")]
    partners = label_partners(files) if any(e.labels for e in entries) else {}
    entries = [
        e.model_copy(update={"label_of": str(partners[Path(e.path)])})
        if Path(e.path) in partners
        else e
        for e in entries
    ]
    planes = _planes_beside_images(folder, files)
    entries = [
        e.model_copy(update={"plane_of": planes[Path(e.path)]}) if Path(e.path) in planes else e
        for e in entries
    ]
    entries.sort(key=lambda e: (e.kind not in ("folder", "run"), e.name.lower()))
    parent = None if folder in roots else str(folder.parent)
    return Listing(
        path=str(folder),
        parent=parent,
        entries=entries,
        in_run=in_run(folder, roots),
        kind=classify(folder)[0],
    )


def roots_of(s: GuiSettings) -> Roots:
    """The readable roots, those still there: a root moved or deleted since it was chosen is
    not offered (r14 walk-2 L-i); the work folder always."""
    return Roots(
        roots=[str(r) for r in s.browsable if r == s.workdir or r.is_dir()],
        workdir=str(s.workdir),
        start=str(start_folder(s.roots)),
        granted=[str(g) for g in s.granted if g.is_dir()],
    )


@router.get("/roots", response_model=Roots)
def get_roots(request: Request) -> Roots:
    return roots_of(request.app.state.settings)


# The prefs key keeping the folders chosen in the desktop app, so the next launch reads them too.
GRANTED_KEY = "engine.grantedRoots"


def load_granted(settings: GuiSettings) -> None:
    """The desktop app's folders chosen at earlier launches, those still there, readable again."""
    if not settings.desktop:
        return
    try:
        saved = json.loads(read_prefs(settings.workdir / PREFS_FILE).get(GRANTED_KEY, "[]"))
    except ValueError:
        saved = []
    for p in saved if isinstance(saved, list) else []:
        try:  # what the app's grant refuses (a whole disk) is refused here too
            folder = chosen_folder(p) if isinstance(p, str) and Path(p).is_dir() else None
        except HTTPException:
            folder = None
        if folder is not None and folder not in settings.granted:
            settings.granted.append(folder)


def chosen_folder(path: str) -> Path:
    """The folder a chosen path grants: itself, or a file's folder; HTTP 400 for a whole
    disk (that is no choice of a dataset), 404 when it is not there."""
    try:
        p = Path(os.path.realpath(Path(path).expanduser()))
    except (OSError, ValueError) as e:  # a NUL byte in the path
        raise HTTPException(400, f"invalid path: {e}") from e
    if not p.exists():
        raise HTTPException(404, f"{p} does not exist")
    folder = p if p.is_dir() else p.parent
    if folder.parent == folder:
        raise HTTPException(400, f"{folder} is a whole disk: choose the folder of a dataset in it")
    return folder


class Grant(BaseModel):
    paths: list[str]


@router.post("/roots/grant", response_model=Roots)
def grant_roots(request: Request, body: Grant) -> Roots:
    """Make the folders the user chose in the desktop app (its Open dialog, files or folders
    dropped on its window) readable, and remember them. Only the app grants: it calls this
    with what its system dialog or drop handed over, never a path typed into a page; the
    browser build keeps to its roots."""
    s: GuiSettings = request.app.state.settings
    if not s.desktop:
        raise HTTPException(
            403,
            "Only the desktop app can open folders outside the ones this server was started with.",
        )
    folders = [chosen_folder(p) for p in body.paths]
    for folder in folders:
        if not within(folder, s.browsable):
            s.granted.append(folder)
    with prefs.LOCK:
        path = s.workdir / PREFS_FILE
        write_prefs(
            path, {**read_prefs(path), GRANTED_KEY: json.dumps([str(g) for g in s.granted])}
        )
    return roots_of(s)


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
        raise HTTPException(
            404, f"{folder} {'is not a folder' if folder.exists() else 'does not exist'}"
        )
    try:
        return list_folder(folder, s.readable)
    except PermissionError as e:
        # the system refused (macOS privacy settings, or the folder's own permissions): a
        # reason of its own, so the interface says what to allow rather than "not a folder"
        raise HTTPException(
            403, {"reason": "permission", "message": f"{folder} could not be read: {e.strerror}"}
        ) from e


__all__ = [
    "GRANTED_KEY",
    "Entry",
    "FileFormat",
    "Listing",
    "Roots",
    "chosen_folder",
    "classify",
    "in_run",
    "list_folder",
    "load_granted",
    "mount_table",
    "network_mounts",
    "parse_bsd_mount",
    "parse_proc_mounts",
    "router",
    "start_folder",
]

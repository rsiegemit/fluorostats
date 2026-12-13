"""Which folder is a stack's dataset, by one rule the whole interface follows.

The dataset is the nearest folder whose sub-folders are alike: its conditions (each holding
stacks directly), or batches and replicates of the same conditions (the same sub-folder
names, stacks at the same depth). Climbing stops at a folder beside unlike ones (a library
of datasets), at a root, at a folder the user opened as a dataset, and below a home folder
or a system place directly in it (Downloads), which hold datasets rather than being one; any
other folder directly in the home folder is a dataset kept there.
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from fastapi import APIRouter, Request
from pydantic import BaseModel

from .. import io as fio
from ..cli_paths import is_companion_folder
from .files import SYSTEM_FOLDERS, classify
from .security import confine

router = APIRouter(prefix="/api")

# How deep below a condition folder stacks are looked for, how many levels a dataset spans
# above a stack's folder, and the most sub-folders a folder of conditions has (more is a library).
DEPTH = 3
LEVELS = 3
MAX_FOLDERS = 64
# the share of a folder's sub-folders that must be alike (each holding stacks) for it to be a dataset
ALIKE_SHARE = 0.75
# A table beside stacks is a sample sheet: its folder is a dataset by itself.
TABLE_SUFFIXES = frozenset({".csv", ".tsv", ".xlsx", ".xls"})
# Files a microscope writes that the app cannot read (Imaris, LSM, slide scanners): a folder of
# them is someone's data all the same, and
# a folder of conditions held in them is a dataset (r15 ood N10).
MICROSCOPE_SUFFIXES = frozenset(
    {".ims", ".lsm", ".vsi", ".oir", ".zvi", ".lei", ".stk", ".dv", ".sld", ".ndpi", ".svs", ".scn"}
)
# The places the system (or a sync app) makes in a home folder, in the languages it names them
# in: each holds datasets, never is one (lower case, normalised: `is_home_or_system_place`).
# The interface's list (gui/src/features/experiment/openDataset.ts SYSTEM_PLACES) is held equal
# by tests/test_gui_datasets.py.
SYSTEM_PLACES = frozenset(
    unicodedata.normalize("NFC", name)
    for name in (
        *("desktop", "documents", "downloads", "pictures", "movies", "music", "videos"),
        *("public", "library", "onedrive", "dropbox", "google drive", "icloud drive"),
        *("escritorio", "documentos", "descargas", "imágenes", "bureau", "téléchargements"),
        *("images", "schreibtisch", "dokumente", "bilder", "scrivania", "documenti"),
        *("scaricati", "immagini", "área de trabalho", "transferências", "imagens"),
    )
)


def _entries(folder: Path) -> list[Path]:
    """What ``folder`` holds but dotfiles; nothing if it cannot be read."""
    try:
        return [p for p in folder.iterdir() if not p.name.startswith(".")]
    except OSError:
        return []


def _kind(p: Path) -> str | None:
    """``classify``'s kind of ``p``; None if it cannot be read."""
    try:
        return classify(p)[0]
    except OSError:
        return None


def sub_folders(folder: Path) -> list[Path]:
    """The sub-folders of ``folder`` that may hold data: no system folder, OIF companion or stack."""
    subs = (p for p in _entries(folder) if p.is_dir() and p.name not in SYSTEM_FOLDERS)
    return sorted(p for p in subs if not is_companion_folder(p) and _kind(p) == "folder")


def _holds_stacks(folder: Path) -> bool:
    return any(
        (p.is_file() and p.suffix.lower() in fio.FORMATS.keys() | MICROSCOPE_SUFFIXES)
        or (p.is_dir() and _kind(p) == "volume")
        for p in _entries(folder)
    )


def _holds_table(folder: Path) -> bool:
    return any(p.is_file() and p.suffix.lower() in TABLE_SUFFIXES for p in _entries(folder))


def shape(folder: Path, depth: int = DEPTH) -> frozenset[int]:
    """The depths below ``folder`` (0: in it) at which it holds stacks, to ``depth``."""
    here = {0} if _holds_stacks(folder) else set()
    if depth == 0:
        return frozenset(here)
    below = (shape(sub, depth - 1) for sub in sub_folders(folder)[:MAX_FOLDERS])
    return frozenset(here | {d + 1 for s in below for d in s})


def _stem(name: str) -> str:
    """``name`` without its numbers and a last one-letter word: "batch A", "replicate 2", "day 7" and
    "2024-01-15" give "batch", "replicate", "day" and ""."""
    words = re.sub(r"\d+", " ", name).split()
    if words and len(words[-1]) == 1 and words[-1].isalpha() and len(words) > 1:
        words = words[:-1]
    return " ".join(w for w in words if any(c.isalnum() for c in w)).casefold()


def _series(names: list[str]) -> bool:
    """Whether ``names`` number one series (batches, replicates, days, dates), not name different things:
    one stem for all, and a stem at all unless every name is a number or a date. "A", "B" name things."""
    stems = {_stem(n) for n in names}
    return len(stems) == 1 and (
        stems != {""} or all(not any(c.isalpha() for c in n) for n in names)
    )


def _alike(up: Path, here: Path) -> bool:
    """Whether ``here`` is one of ``up``'s alike sub-folders, among those that hold stacks (folders of
    tables and runs aside): conditions, holding stacks directly as at least three in four of them do
    (a dataset keeps a stray folder of extra images), ``here`` keeping no sample sheet of its own (a
    table beside its stacks: a dataset by itself); or all holding stacks at the same depths, in the
    same sub-folders, where they or their sub-folders number one series (batches or replicates of the
    same conditions; conditions each imaged on the same days)."""
    subs = sub_folders(up)
    if len(subs) > MAX_FOLDERS:
        return False
    kids = {sub: s for sub in subs if (s := shape(sub))}
    if here not in kids:
        return False
    same = sum(s == kids[here] for s in kids.values())
    if 0 in kids[here]:
        # a lone folder of stacks, beside other folders (runs, notes) or alone in its parent, is a
        # dataset kept there: one folder is never a condition of its parent (r13 walk-3 R13-8)
        return len(kids) > 1 and same >= ALIKE_SHARE * len(kids) and not _holds_table(here)
    if same != len(kids) or len(kids) < 2:
        return False
    inner = {tuple(p.name for p in sub_folders(sub) if shape(p)) for sub in kids}
    if len(inner) != 1:
        return False
    return _series([k.name for k in kids]) or _series(list(next(iter(inner))))


def is_home_or_system_place(folder: Path, home: Path) -> bool:
    """Whether ``folder`` is the home folder, one above it, or a system place directly in it
    (`SYSTEM_PLACES`): a place that holds datasets, never one. Any other folder directly in the
    home folder ("Gel study") is a dataset kept at home."""
    if folder in (home, *home.parents):
        return True
    name = unicodedata.normalize("NFC", folder.name).lower()
    return folder.parent == home and name in SYSTEM_PLACES


def dataset_folder(
    stack: Path, roots: tuple[Path, ...], granted: tuple[Path, ...] = (), home: Path | None = None
) -> Path:
    """The dataset folder holding ``stack`` (see the module's rule), never above ``roots``."""
    home = home if home is not None else Path.home()
    folder = stack.parent
    for _ in range(LEVELS):
        if folder in granted or folder in roots:
            break
        up = folder.parent
        readable = any(up == r or r in up.parents for r in roots)
        if (
            up == folder
            or not readable
            or is_home_or_system_place(up, home)
            or not _alike(up, folder)
        ):
            break
        folder = up
    return folder


class Dataset(BaseModel):
    path: str


@router.get("/dataset", response_model=Dataset)
def get_dataset(request: Request, path: str) -> Dataset:
    """The dataset folder of the stack at ``path`` (`dataset_folder`)."""
    s = request.app.state.settings
    stack = confine(path, s.browsable)
    return Dataset(path=str(dataset_folder(stack, s.browsable, tuple(s.granted))))

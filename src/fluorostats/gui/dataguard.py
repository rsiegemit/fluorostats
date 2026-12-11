"""Never write into a folder the user opened as data, unasked.

A run, a side run or a saved experiment writes where it is told. The server refuses a
folder that is, or lies inside, a folder the request reads its data from: a stack's folder
and the folder holding every stack of an experiment, a folder analysed, the folder of a
table, stack or run a command reads and the folder that one sits in (an opened results
folder's own folder), and the data of the run that wrote that table (its run record's
stacks, blanks and folder analysed, and the folder holding them). Two ways through: the app's own work folder (its runs), and a folder
the user agreed to in a dialog that named it (``confirmed``: that very folder, sent back).
"""

from __future__ import annotations

import json
import os
from collections.abc import Iterable
from pathlib import Path, PurePath
from typing import Any

from fastapi import HTTPException

from .. import io as fio
from ..gui_defaults import APP_NAME
from ..report import RUN_RECORD
from .datasets import TABLE_SUFFIXES, dataset_folder

# The refusal's reason, for the interface to ask the user rather than only say no.
DATA_FOLDER = "data_folder"


def inside(path: PurePath, folder: PurePath) -> bool:
    """Whether ``path`` is ``folder`` or lies within it (by whole names: "exp2" is not in
    "exp"; Windows paths compare as Windows does, in any case)."""
    return path == folder or folder in path.parents


def real(path: str | os.PathLike[str]) -> Path:
    """``path`` with ``~`` expanded and every link resolved (realpath never raises on a loop)."""
    return Path(os.path.realpath(Path(path).expanduser()))


def _broad(folder: Path) -> bool:
    """A folder too wide to call data: a drive, the home folder or one above it (every folder
    in it would ask)."""
    return folder == Path(folder.anchor) or inside(real(Path.home()), folder)


def stack_folders(paths: Iterable[str | os.PathLike[str]]) -> list[Path]:
    """The data folders of an experiment's stacks and blanks: each one's folder, and the folder
    holding them all (the dataset, when its conditions are folders of their own)."""
    folders = list(dict.fromkeys(real(p).parent for p in paths))
    if len(folders) > 1:
        folders.append(Path(os.path.commonpath(folders)))
    return [f for f in dict.fromkeys(folders) if not _broad(f)]


def dataset_roots(
    folders: Iterable[Path], roots: tuple[Path, ...], granted: tuple[Path, ...] = ()
) -> list[Path]:
    """The dataset each data folder lies in, as the interface names it (`dataset_folder`): the
    folder above a one-condition experiment's condition folder, which holds no stack itself."""
    found = (dataset_folder(real(f) / "_", roots, granted) for f in folders)
    return [f for f in dict.fromkeys(found) if not _broad(f)]


def input_folders(paths: Iterable[str | os.PathLike[str]]) -> list[Path]:
    """The data folders around what a command reads (a table, a stack, a run's folder): the
    folder it is (a folder) or is in, and the folder holding that one."""
    out = []
    for p in paths:
        r = real(p)
        base = r if r.is_dir() else r.parent
        out += [base, base.parent]
    return [f for f in dict.fromkeys(out) if not _broad(f)]


def _record(base: Path) -> dict[str, Any]:
    """The run record (``run_config.json``) in ``base`` or the folder holding it, if one
    is there and reads as a record; else empty."""
    for folder in (base, base.parent):
        try:
            record = json.loads((folder / RUN_RECORD).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        return record if isinstance(record, dict) else {}
    return {}


def run_data_folders(paths: Iterable[str | os.PathLike[str]]) -> list[Path]:
    """The data folders of the runs that wrote what a command reads (a run's table, or its
    folder): every stack, blank and file each run read, as `stack_folders`, and the folder it
    analysed; through a table made from another run's table, that run's too."""
    read: list[str] = []
    dirs: list[Path] = []
    todo, seen = [real(p) for p in paths], set()
    while todo:
        r = todo.pop(0)
        base = r if r.is_dir() else r.parent
        if base in seen:
            continue
        seen.add(base)
        record = _record(base)
        resolved = record.get("resolved")
        read += manifest_paths(resolved) if isinstance(resolved, dict) else []
        files = record.get("files_read")
        files = files if isinstance(files, dict) else {}
        for key in ("stacks", "backgrounds", "files"):
            value = files.get(key)
            read += [v for v in value if isinstance(v, str)] if isinstance(value, list) else []
        if isinstance(files.get("table"), str):  # a table of a table: its run's data
            todo.append(real(files["table"]))
        if isinstance(record.get("input_dir"), str):
            dirs.append(real(record["input_dir"]))
    folders = stack_folders(read) + [d for d in dirs if not _broad(d)]
    return list(dict.fromkeys(folders))


def manifest_paths(manifest: dict[str, Any]) -> list[str]:
    """Every stack and blank path an experiment names, however incomplete it is."""
    paths: list[str] = []
    groups = manifest.get("groups")
    for g in groups if isinstance(groups, list) else []:
        if not isinstance(g, dict):
            continue
        stacks = g.get("stacks")
        for st in stacks if isinstance(stacks, list) else []:
            if isinstance(st, dict) and isinstance(st.get("path"), str):
                paths.append(st["path"])
        background = g.get("background")
        blanks = [background] if isinstance(background, str) else background
        paths += [b for b in blanks if isinstance(b, str)] if isinstance(blanks, list) else []
    return paths


def _count(n: int, thing: str) -> str:
    return f"{n} {thing}{'' if n == 1 else 's'}"


def holdings(folder: Path) -> str | None:
    """What makes ``folder`` data whoever reads it, in words ("12 image stacks and 1 table"):
    the image stacks and tables directly in it; a run's tables (beside its run record) are
    its results, not data. None when it holds neither, or cannot be listed."""
    try:
        files = [p.suffix.lower() for p in folder.iterdir() if p.is_file()]
    except OSError:
        return None
    stacks = sum(s in fio.VOLUME_SUFFIXES for s in files)
    run = (folder / RUN_RECORD).is_file()
    tables = 0 if run else sum(s in TABLE_SUFFIXES for s in files)
    held = [_count(n, t) for n, t in ((stacks, "image stack"), (tables, "table")) if n]
    return " and ".join(held) or None


def data_holder(out: Path, roots: Iterable[Path]) -> tuple[Path, str] | None:
    """The nearest folder that is ``out`` or holds it, within the ``roots`` (a root included,
    unless it is too wide), that `holdings` calls data, with what it holds; else None. A
    folder right in the home folder (Downloads, Desktop) is a catch-all, not a dataset: a
    stray table there would make every folder under it ask."""
    tops, home = [real(r) for r in roots], real(Path.home())
    near = (
        f
        for f in (out, *out.parents)
        if any(inside(f, t) for t in tops) and not _broad(f) and f.parent != home
    )
    return next(((f, held) for f in near if (held := holdings(f))), None)


def data_folder_of(out: PurePath, data: Iterable[PurePath], workdir: PurePath) -> PurePath | None:
    """The data folder ``out`` is or lies in, unless ``out`` lies in the app's ``workdir``."""
    if inside(out, workdir):
        return None
    return next((f for f in data if inside(out, f)), None)


# Who reads the folder, and what to do instead: for a run's output folder, and for a
# saved experiment's file. A run's is asked from Experiment ("Save in") and from a command's
# dialog ("Output folder"), so its remedy names the answer the question offers, whichever asked
# ("Keep in “<app> runs”", `gui/src/lib/copy.ts` RUNS_FOLDER), not the field.
RUN_REMEDY = (
    "this run",
    f"Keep the files in ‘{APP_NAME} runs’, choose a folder outside your data, or confirm "
    "that you want them there.",
)
SAVE_REMEDY = (
    "this experiment",
    "Choose another place for the file, or confirm that you want it there.",
)


def refusal(
    out: PurePath, folder: PurePath, remedy: tuple[str, str] = RUN_REMEDY, held: str | None = None
) -> str:
    """Why ``out`` is not written, and what to do instead, in plain words (names, not paths):
    ``folder`` is one the request reads, or one that ``held`` (`holdings`) makes data."""
    name, other = out.name or str(out), folder.name or str(folder)
    reader, instead = remedy
    if held:
        why = (
            f"‘{name}’ holds {held},"
            if out == folder
            else f"‘{name}’ is inside ‘{other}’, which holds {held},"
        )
    else:
        where = f"‘{name}’ is" if out == folder else f"‘{name}’ is inside ‘{other}’,"
        why = f"{where} a folder {reader} reads its data from,"
    return f"{why} and {APP_NAME} never writes into your data without asking. {instead}"


def guard(
    out: Path | None,
    data: Iterable[Path],
    workdir: Path,
    confirmed: str | None = None,
    remedy: tuple[str, str] = RUN_REMEDY,
    roots: Iterable[Path] = (),
) -> None:
    """HTTP 409 (reason `DATA_FOLDER`) when ``out`` is, or lies in, one of the ``data``
    folders, or a folder within the ``roots`` that holds stacks or tables (`data_holder`:
    another dataset is data too), unless it is in ``workdir`` or is the folder the user
    ``confirmed``. The refusal names the folder that is data, and why."""
    if out is None:
        return
    target, work = real(out), real(workdir)
    if inside(target, work) or (confirmed and real(confirmed) == target):
        return
    read = data_folder_of(target, [real(f) for f in data], work)
    found = (read, None) if read else data_holder(target, roots)
    if found is None:
        return
    folder, held = found
    message = refusal(target, folder, remedy, held)
    raise HTTPException(409, {"reason": DATA_FOLDER, "message": message, "folder": str(folder)})


__all__ = [
    "DATA_FOLDER",
    "RUN_REMEDY",
    "SAVE_REMEDY",
    "data_folder_of",
    "data_holder",
    "dataset_roots",
    "guard",
    "holdings",
    "input_folders",
    "inside",
    "manifest_paths",
    "real",
    "refusal",
    "run_data_folders",
    "stack_folders",
]

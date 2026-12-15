"""Never write into a folder the user opened as data, unasked.

A run, a side run or a saved experiment writes where it is told. The server refuses a
folder that is, or lies inside, a folder the request reads its data from: a stack's folder
and the folder holding every stack of an experiment, a folder analysed, the folder of a
table, stack or run a command reads and the folder that one sits in (an opened results
folder's own folder), and the data of the run that wrote that table (its run record's
stacks, blanks and folder analysed, and the folder holding them). Any other dataset is data
too, whatever its layout: a folder holding stacks or tables, a dataset's root whose conditions are
folders of their own, and (for a run made in it) a library of datasets; the home folder and the
system places in it (Desktop, Downloads) hold datasets, and are data only for the stacks loose in
them. Two ways through: the app's own work folder (its runs), and a folder the user agreed to in
a dialog that named it (``confirmed``: that very folder, sent back).
"""

from __future__ import annotations

import os
from collections.abc import Iterable
from pathlib import Path, PurePath
from typing import Any

import tifffile
from fastapi import HTTPException

from .. import io as fio
from ..cli_paths import is_empty
from ..gui_defaults import APP_NAME
from ..report import RUN_RECORD, read_record
from .datasets import (
    MICROSCOPE_SUFFIXES,
    TABLE_SUFFIXES,
    dataset_folder,
    is_home_or_system_place,
    sub_folders,
)

# The refusal's reason, for the interface to ask the user rather than only say no.
DATA_FOLDER = "data_folder"
# How many levels of sub-folders below a folder are looked at for data (a dataset's conditions, a
# library's datasets and theirs, replicates of conditions imaged on days, a dataset kept a few
# folders down), and how many folders of each level: a huge tree of anything else is let be, and a
# folder of datasets is found at once, even behind hundreds of folders of something else.
DEEP = 6
LOOKED_AT = 2000
TIFF_SUFFIXES = frozenset({".tif", ".tiff"})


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
            return read_record(folder)
        except ValueError:
            continue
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


def group_paths(group: dict[str, Any], bare: bool = False) -> tuple[list[str], list[str]]:
    """The stack paths (each stack ``{path}``; with ``bare``, also a path given alone, as a
    folder run's conditions may) and the blank paths (``background``: one or a list) one
    condition of an experiment names, however incomplete it is: the one reading of a
    condition's files."""
    stacks = group.get("stacks")
    background = group.get("background")
    blanks = [background] if isinstance(background, str) else background
    listed = stacks if isinstance(stacks, list) else []
    paths = [st.get("path") if isinstance(st, dict) else st if bare else None for st in listed]
    return (
        [p for p in paths if isinstance(p, str)],
        [b for b in blanks if isinstance(b, str)] if isinstance(blanks, list) else [],
    )


def manifest_paths(manifest: dict[str, Any]) -> list[str]:
    """Every stack and blank path an experiment names, however incomplete it is."""
    groups = manifest.get("groups")
    return [
        p
        for g in (groups if isinstance(groups, list) else [])
        if isinstance(g, dict)
        for part in group_paths(g)
        for p in part
    ]


# What a folder holding another run's results (its run record) holds, in words.
OTHER_RUN = "the results of another run"


def counted(n: int, thing: str) -> str:
    """``n`` things in words: "1 stack", "3 stacks"."""
    return f"{n} {thing}{'' if n == 1 else 's'}"


def _plane(f: Path) -> bool:
    """Whether the TIFF ``f`` holds one plane, a 2D image rather than a stack, by its header;
    a file whose header cannot be read is not."""
    try:
        with tifffile.TiffFile(f) as tif:
            return len(tif.pages) == 1
    except Exception:  # noqa: BLE001 - any file that cannot be read is counted as it is named
        return False


def holdings(folder: Path, tables: bool = True, headers: bool = True) -> str | None:
    """What makes ``folder`` data whoever reads it, in words ("12 image stacks and 1 table"):
    the image stacks, images (a TIFF of one plane, and every other file the app reads: PNG, JPEG,
    BMP), microscope files it cannot read and tables directly in it (no tables, unless
    ``tables``); a run's tables and figures (beside its run record) are its results, not data,
    and an empty file (0 bytes) holds nothing (r15 ood N22). Without ``headers`` every TIFF counts
    as a stack (no file is opened: whether a folder holds data at all). None when it holds none of
    them, or cannot be listed."""
    try:
        files = [p for p in folder.iterdir() if p.is_file() and not is_empty(p)]
    except OSError:
        return None
    run = (folder / RUN_RECORD).is_file()
    suffixes = [p.suffix.lower() for p in files]
    planes = sum(headers and p.suffix.lower() in TIFF_SUFFIXES and _plane(p) for p in files)
    stacks = sum(s in fio.VOLUME_SUFFIXES for s in suffixes) - planes
    images = 0 if run else sum(s in fio.ALL_SUFFIXES - fio.VOLUME_SUFFIXES for s in suffixes)
    images += 0 if run else planes
    raw = sum(s in MICROSCOPE_SUFFIXES - fio.ALL_SUFFIXES for s in suffixes)
    held_tables = 0 if run or not tables else sum(s in TABLE_SUFFIXES for s in suffixes)
    kinds = ((stacks, "image stack"), (images, "image"), (raw, "microscope file"))
    held = [counted(n, t) for n, t in (*kinds, (held_tables, "table")) if n]
    return " and ".join(filter(None, (", ".join(held[:-1]), held[-1]))) if held else None


def _data_kids(folder: Path) -> dict[Path, Path]:
    """The sub-folders of ``folder`` that hold data (`holdings`) themselves or in their own
    sub-folders, down to `DEEP` levels, each with the nearest folder in it that does."""
    found: dict[Path, Path] = {}
    level = [(sub, sub) for sub in sub_folders(folder)[:LOOKED_AT]]
    for step in range(DEEP):
        if step:
            level = [(t, s) for t, sub in level if t not in found for s in sub_folders(sub)]
            level = level[:LOOKED_AT]
        for top, sub in level:
            if top not in found and holdings(sub, headers=False):
                found[top] = sub
    return found


# the most names a notice lists before it counts the rest
NAMES_SHOWN = 3


def _named(noun: str, names: list[str]) -> str:
    """ "the conditions “Ctrl” and “Drug”": at most `NAMES_SHOWN` names, then how many more."""
    quoted = [f"“{name}”" for name in names]
    if len(quoted) > NAMES_SHOWN:
        shown = f"{', '.join(quoted[:NAMES_SHOWN])} and {len(quoted) - NAMES_SHOWN} more"
    else:
        shown = " and ".join(filter(None, (", ".join(quoted[:-1]), quoted[-1])))
    plural = f"{noun[:-1]}ies" if noun.endswith("y") else f"{noun}s"
    return f"the {noun if len(quoted) == 1 else plural} {shown}"


def _holds_data_below(
    out: Path, folder: Path, tops: tuple[Path, ...], home: Path, read: frozenset[Path] = frozenset()
) -> str | None:
    """What ``folder`` holds in its sub-folders, in words ("the conditions “Ctrl” and “Drug”",
    "the datasets “A”, “B” and 45 more"), when that makes it data for ``out``: a dataset's root or a
    folder inside a dataset (as `dataset_folder` of a stack below it finds) is data all through; a
    library of datasets is data as the folder a run is made in (``out`` is it, or in it), not for a
    results folder of its own further down. Sub-folders the run ``read``s, two or more, are its
    conditions, whatever else they may be. None when no sub-folder holds data."""
    kids = _data_kids(folder)
    if not kids:
        return None
    if len(kids) > 1 and all(sub in read for sub in kids.values()):  # r15 depth walk L-b
        return _named("condition", [top.name for top in sorted(kids)])
    dataset = _dataset_of(next(iter(kids.items())), tops, home)
    if not inside(folder, dataset) and folder not in (out, out.parent):
        return None
    conditions = dataset == folder and all(top == _unit(top, sub) for top, sub in kids.items())
    if conditions or inside(folder, dataset):
        return _named("condition" if conditions else "folder", [top.name for top in sorted(kids)])

    # two or more sub-folders that each hold stacks directly are what a fill reads as the folder's
    # conditions, a sample sheet beside each or not (r29 walk-extrusion L-b)
    if len(kids) > 1 and all(
        top == sub and holdings(sub, tables=False, headers=False) for top, sub in kids.items()
    ):
        return _named("condition", [top.name for top in sorted(kids)])

    # a library of datasets: each sub-folder a dataset, or a library holding datasets of its own;
    # a sub-folder of tables alone (another run's results) is a folder, never a dataset (r13 walk-2 L7);
    # so is one holding nothing but a chain of single folders down to its stacks, when nothing
    # beside them tells a dataset from a condition (r15 depth walk L-b)
    def noun(top: Path, sub: Path) -> str:
        if _library(top, sub, tops, home):
            return "library"
        alone = sub != top and _unit(top, sub) == top and len(kids) == 1
        return "dataset" if holdings(sub, tables=False, headers=False) and not alone else "folder"

    nouns = {top: noun(top, sub) for top, sub in kids.items()}
    named = [
        _named(kind, [top.name for top in sorted(kids) if nouns[top] == kind])
        for kind in ("dataset", "folder", "library")
        if kind in nouns.values()
    ]
    return " and ".join(named)


def _library(top: Path, sub: Path, tops: tuple[Path, ...], home: Path) -> bool:
    """Whether ``top``, whose nearest folder holding data is ``sub``, holds datasets below it
    rather than being one (the dataset ``sub`` lies in is further down)."""
    dataset = _dataset_of((top, sub), tops, home)
    return dataset != top and inside(dataset, top)


def _unit(top: Path, sub: Path) -> Path:
    """The highest folder from ``sub`` up to ``top`` that holds ``sub``'s data alone: a folder
    holding nothing but one folder of stacks ("Cond 1/rep") is that folder (r14 walk-2 L-b)."""
    unit = sub
    while (
        unit != top
        and holdings(unit.parent, headers=False) is None
        and len(_data_kids(unit.parent)) == 1
    ):
        unit = unit.parent
    return unit


def _dataset_of(kid: tuple[Path, Path], tops: tuple[Path, ...], home: Path) -> Path:
    """The dataset folder of a sub-folder ``top`` whose nearest folder holding data is ``sub``,
    found from `_unit`: a condition kept in one folder of its own is a condition of the dataset
    above it, never a library or dataset of its own (r14 walk-2 L-b)."""
    return dataset_folder(_unit(*kid) / "_", tops, home=home)


def _held(
    out: Path, folder: Path, tops: tuple[Path, ...], home: Path, read: frozenset[Path]
) -> str | None:
    """What makes ``folder`` data for ``out``, in words, else None: the stacks and tables in it, or
    the data in its sub-folders (`_holds_data_below`). A system place directly in the home folder
    (Desktop, Downloads) holds datasets rather than being one: only stacks loose in it make it
    data, never a stray table or the datasets in its sub-folders. Another run's results folder
    (its run record) is asked about too: a run never lands among them unasked (r13 walk-2 L8)."""
    if (folder / RUN_RECORD).is_file():
        return OTHER_RUN
    if is_home_or_system_place(folder, home):
        return holdings(folder, tables=False)
    return holdings(folder) or _holds_data_below(out, folder, tops, home, read)


def data_holder(
    out: Path, roots: Iterable[Path], read: Iterable[Path] = ()
) -> tuple[Path, str] | None:
    """The nearest folder that is ``out`` or holds it, within the ``roots`` (a root included,
    unless it is too wide), that is data (`_held`: it holds stacks or tables, or is a dataset's
    root or a library of datasets), with what it holds (sub-folders the run ``read``s named as
    its conditions); else None."""
    tops, home = tuple(real(r) for r in roots), real(Path.home())
    reads = frozenset(real(f) for f in read)
    near = (f for f in (out, *out.parents) if any(inside(f, t) for t in tops) and not _broad(f))
    return next(((f, held) for f in near if (held := _held(out, f, tops, home, reads))), None)


def data_folder_of(out: PurePath, data: Iterable[PurePath], workdir: PurePath) -> PurePath | None:
    """The data folder ``out`` is or lies in, unless ``out`` lies in the app's ``workdir``."""
    if inside(out, workdir):
        return None
    return next((f for f in data if inside(out, f)), None)


# Who reads the folder, and what to do instead: for a run's output folder, and for a
# saved experiment's file. A run's is asked from Experiment's and a command dialog's "Save in",
# so its remedy names the answer the question offers ("Keep the files in “<app> runs”",
# `gui/src/lib/copy.ts` RUNS_FOLDER), not the field; names are quoted as the interface quotes them.
RUN_REMEDY = (
    "this run",
    f"Keep the files in “{APP_NAME} runs”, choose a folder outside your data, or confirm "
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
            f"“{name}” holds {held},"
            if out == folder
            else f"“{name}” is inside “{other}”, which holds {held},"
        )
    else:
        where = f"“{name}” is" if out == folder else f"“{name}” is inside “{other}”,"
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
    folders, or a folder within the ``roots`` that is data (`data_holder`: another dataset, a
    library of datasets, is data too), unless it is in ``workdir`` or is the folder the user
    ``confirmed``. The refusal names the folder that is data, and why."""
    if out is None:
        return
    target, work = real(out), real(workdir)
    if inside(target, work) or (confirmed and real(confirmed) == target):
        return
    folders = [real(f) for f in data]
    read = data_folder_of(target, folders, work)
    found = (read, None) if read else data_holder(target, roots, folders)
    if found is None:
        return
    folder, held = found
    message = refusal(target, folder, remedy, held)
    raise HTTPException(409, {"reason": DATA_FOLDER, "message": message, "folder": str(folder)})


def spec_folders(spec: dict[str, Any]) -> list[Path]:
    """The data folders a job's ``spec`` reads (`stack_folders` of its manifest's or conditions'
    stacks, the folder it analyses, the table or run a command reads and that run's data); a
    manifest given as the spec itself reads as one too."""
    manifest = spec.get("manifest")
    paths = manifest_paths(manifest if isinstance(manifest, dict) else spec)
    folders = stack_folders(paths)
    if isinstance(spec.get("input_dir"), str):
        folders.append(real(spec["input_dir"]))
    if isinstance(spec.get("input"), str):
        folders += input_folders([spec["input"]]) + run_data_folders([spec["input"]])
    return list(dict.fromkeys(f for f in folders if not _broad(f)))


def guard_new_outputs(
    outs: Iterable[Path | None],
    spec: dict[str, Any],
    settings: Any,
    confirmed: Iterable[str] = (),
    reads: Iterable[Path] = (),
) -> None:
    """`guard` for each new folder a repeat or a re-run of a run (its ``spec``; and the folders
    it ``reads`` besides) writes, beside the run's own: agreeing to that one folder never agrees to
    its new neighbours. HTTP 409 names the first that is data, and lists (``outputs``) every one
    the user must agree to, unless each is one the user ``confirmed``."""
    data = spec_folders(spec) + [real(f) for f in reads]
    data += dataset_roots(data, settings.browsable, tuple(settings.granted))
    agreed = {real(c) for c in confirmed}
    asked: list[tuple[Path, HTTPException]] = []
    for out in outs:
        if out is None or real(out) in agreed:
            continue
        try:
            guard(out, data, settings.workdir, roots=settings.readable)
        except HTTPException as e:
            asked.append((real(out), e))
    if asked:
        first: Any = asked[0][1].detail  # the dict `guard` raises
        detail = {**first, "outputs": [str(out) for out, _ in asked]}
        raise HTTPException(409, detail)


__all__ = [
    "DATA_FOLDER",
    "RUN_REMEDY",
    "SAVE_REMEDY",
    "data_folder_of",
    "data_holder",
    "dataset_roots",
    "guard",
    "guard_new_outputs",
    "holdings",
    "input_folders",
    "inside",
    "group_paths",
    "manifest_paths",
    "real",
    "refusal",
    "run_data_folders",
    "spec_folders",
    "stack_folders",
]

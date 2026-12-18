"""Each input file's condition: from its path (--condition-from), from the run's --conditions
file (`condition_groups`), or from the file names; and what the console says of conditions
pooled, files in none and dates pooled."""

from __future__ import annotations

import json
import os
from collections.abc import Callable, Iterable, Mapping
from pathlib import Path

import click

from . import cli_paths, blank_names, notes, plane_sequence, sample_names
from .colors import GROUP_COLOR_FIELDS, color_problems
from .io import frame_of, series_names, time_point_count
from .manifest import ROLE_AUX, ROLE_PRIMARY, STACK_ROLES


def file_stem(path: Path) -> str:
    """The file name without its extension, a two-part one (".ome.tif") included."""
    stem = path.stem
    return stem[: -len(".ome")] if stem.lower().endswith(".ome") else stem


# How many of the files in no condition the console names; the others are counted.
UNNAMED_LISTED = 3


# How a file's condition label is derived from its path (--condition-from), by name.
CONDITION_FROM = {
    "parent": lambda path: path.parent.name,
    "grandparent": lambda path: path.parent.parent.name,
    "filename": file_stem,
}

# A file, or one image of it (`io.Frame`), as a key: its path, time point and series.
Key = tuple[str, int | None, int | None]


def _stands_as_file(f: Path) -> Path:
    """The path whose parents name ``f``'s condition: a folder of the plane files of several
    stacks (`plane_sequence`) holds samples as a folder of files does, so its own name is the
    condition's; a folder of one stack is that stack, read from its parent like a file."""
    one_of_many = plane_sequence.is_plane_folder(f) and len(plane_sequence.stack_names(f)) > 1
    return f / "_" if one_of_many else f


def get_condition(fpath: Path, mode: str | Mapping[Key, str]) -> str:
    """Derive the experimental condition label from the file path (:data:`CONDITION_FROM`),
    or look it up in the groups of ``--conditions`` (`condition_groups`)."""
    if not isinstance(mode, Mapping):
        return CONDITION_FROM[mode](_stands_as_file(fpath))
    # a time point named in --conditions has a condition of its own; every other time
    # point of a file or series (--time-points each) takes the file's or series'
    path, _, series = _at(fpath)
    return mode.get(_at(fpath)) or mode.get((path, None, series)) or mode[(path, None, None)]


def name_conditions(files: list[Path], as_run: bool = True) -> dict[Key, str]:
    """``--condition-from filename``: each file's condition read from the names of the files
    in its folder (`sample_names.split_by_name`: "GelA_1", "GelA_2" are GelA), and each
    series' of a container (`io.Frame`) from the names of its file's series, keyed as
    `get_condition` reads them; one of names that make no two conditions of two each is a
    condition of its own, by its name (`_stem`, or its series' name), said. With ``as_run`` off (a
    hint reading the names while the run does not split by them) only the files `split_by_name`
    groups are returned, a stray not said: no name it leaves alone is a condition (r39 app-real N2)."""
    by_place: dict[str, dict[str, Key]] = {}
    out: dict[Key, str] = {}
    for f in files:
        series = getattr(f, "series", None)
        own = (
            file_stem(f)
            if series is None
            else (getattr(f, "series_name", "") or f"series {series + 1}")
        )
        place, name = (str(f.parent), str(f)) if series is None else (str(f), own)
        by_place.setdefault(place, {})[name] = _at(f)
        if as_run:
            out[_at(f)] = own
    # folders that are dates or batches hold one stack of each name as readily as many: a name's stacks
    # of every folder are one condition (`sample_names.names_sessions`)
    each = 1 if sample_names.names_sessions([Path(p).name for p in by_place]) else 2
    for names in by_place.values():
        samples = [n for n in names if not blank_names.names_a_blank(n)]  # a blank is no replicate
        for condition, members in sample_names.split_by_name(samples, each) or []:
            out.update({names[m]: condition for m in members})
            # a stray: said, not blocking the split (r35 real-data N5)
            if len(members) < each and as_run:
                notes.warn(
                    f"{Path(members[0]).name}: no other file is named {condition!r}, so it is "
                    "a condition of its own beside the names of two or more.",
                    RuntimeWarning,
                )
    return out


def pooled_folders(files: Iterable[Path], mode: str = "parent") -> dict[str, set[Path]]:
    """The conditions that ``--condition-from`` ``mode`` (parent or grandparent) names for two
    or more different folders ("day 1" under Ctrl and under Drug A), each with its folders:
    their files are one condition, compared as one, which is the lab's layout only when the
    folders are replicates. The one rule of the CLI's note and the interface's question."""
    named: dict[str, set[Path]] = {}
    for f in files:
        at = _stands_as_file(f)
        folder = at.parent.parent if mode == "grandparent" else at.parent
        named.setdefault(folder.name, set()).add(folder)
    return {name: folders for name, folders in named.items() if len(folders) > 1}


def say_pooled_conditions(files: list[Path], mode: str) -> None:
    """A note for each condition `pooled_folders` finds."""
    for name, folders in pooled_folders(files, mode).items():
        root = Path(os.path.commonpath([f.parent for f in files]))
        where = ", ".join(sorted(d.relative_to(root).as_posix() for d in folders))
        other = "parent" if mode == "grandparent" else "grandparent"
        notes.note(
            f"the condition '{name}' pools the files of {where}, so they are compared as one "
            f"condition. If they are different conditions, name each with --conditions (or "
            f"try --condition-from {other}).",
            "conditions_pooled",
            condition=name,
        )


def say_loose_files(files: list[Path], mode: str) -> None:
    """A note (``loose_file``) for each file that lies beside the condition folders, in none of
    them (the folders' common folder holds it, and other files lie deeper): ``--condition-from``
    ``mode`` (parent or grandparent) reads its condition from the data folder, so it is a
    condition of one file of its own, never tested, said with its way out."""
    sits = {f: _stands_as_file(f).parent for f in files}
    # no files, or no condition folders: nothing lies beside them
    if not sits or len({*sits.values()}) == 1:
        return
    root = Path(os.path.commonpath(list(sits.values())))
    for f, at in sits.items():
        if at == root:
            with notes.about(f):
                notes.note(
                    "it lies beside the condition folders, in none of them, so it is a condition "
                    f"of its own named {get_condition(f, mode)!r}, of one file, and cannot be "
                    "tested. Move it into a condition folder, or leave it out with --leave-out.",
                    "loose_file",
                    condition=get_condition(f, mode),
                )


def say_pooled_dates(files: list[Path], of: dict[Key, str]) -> None:
    """A note (``conditions_pooled``) for each condition of ``of`` (`name_conditions`) whose
    files have names with different dates ("20240105_Ctrl_1", "20240112_Ctrl_1"): the
    date is no part of the condition, so the days are compared as one."""
    days: dict[str, set[str]] = {}
    for f in files:
        days.setdefault(of[_at(f)], set()).update(sample_names.dates_of(file_stem(f)))
    for name, found in days.items():
        if len(found) > 1:
            notes.note(
                f"the condition '{name}' pools files whose names carry different dates "
                f"({', '.join(sorted(found))}), so the days are compared as one condition. If "
                "each day is a different condition, name each with --conditions.",
                "conditions_pooled",
                condition=name,
            )


def _at(f: Path) -> Key:
    """A file, or one image of it (`io.Frame`), as a key: a `Frame` equals its file."""
    return str(f), getattr(f, "frame", None), getattr(f, "series", None)


# A group's ``named_by``: its conditions were read from the file names, as --condition-from
# filename does (the experiment's "Split by file name"); the run's record says so.
NAMED_BY = "filename"


def condition_groups(
    source: Path, files: list[Path]
) -> tuple[list[Path], dict[Key, str], list[dict]]:
    """``--conditions``: a JSON file ``{"groups": [{"name", "stacks": [{"path", "role"?,
    "time_point"?}],
    "control"?, "color"?, "named_by"?}]}`` (a manifest's groups) naming each condition's files, a relative
    path from the file's own folder. Returns the files to measure in the groups' order, each
    file's condition, and the groups as recorded (name, control, colour, ``named_by``, absolute paths, and
    ``role: "aux"`` for an extra field, which is recorded and named on the console, never
    measured). A stack's ``time_point`` (counted from 0) measures that time point of a
    time-lapse (`io.Frame`), so one file's time points may be the conditions; its ``series``
    (counted from 0) that image of a container (`io.series_names`), and a container named
    without one is each of its images, in that group. A file named that is not one of
    ``files``, a time point or series it does not have, or one named twice, is a usage
    error; the files the groups do not name are not measured, and are named on the console.
    The conditions are keyed by file, time point and series (`get_condition`)."""

    def refuse(why: str) -> click.UsageError:
        return click.UsageError(f"--conditions {source}: {why}")

    try:
        groups = json.loads(source.read_text(encoding="utf-8"))["groups"]
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise refuse(f"not a JSON object with a list of groups ({e})") from e
    bad_colors = color_problems(groups if isinstance(groups, list) else [])
    if bad_colors:  # before any file is measured: the plots would fail only at the end
        raise refuse("; ".join(bad_colors))
    found = {f.resolve(): f for f in files}
    # each file or time point by its condition (a list: an `io.Frame` equals its file)
    of: list[tuple[Path, str]] = []
    extras: list[tuple[Path, str]] = []  # extra fields (role aux): recorded, not measured
    recorded: list[dict] = []
    for g in groups if isinstance(groups, list) else [None]:
        if not isinstance(g, dict):
            raise refuse("every group needs a name and a list of stacks")
        name, stacks = g.get("name"), g.get("stacks")
        if not isinstance(name, str) or not name.strip() or not isinstance(stacks, list):
            raise refuse("every group needs a name and a list of stacks")
        if any(r["name"] == name for r in recorded):
            raise refuse(f"two groups are named {name}")
        recorded_stacks = []
        for st in stacks:
            raw = st.get("path") if isinstance(st, dict) else None
            if not isinstance(raw, str):
                raise refuse(f"a stack of {name} has no path")
            role = st.get("role", ROLE_PRIMARY)
            if role not in STACK_ROLES:
                raise refuse(f"a stack of {name} has an unknown role {role}")
            where = (source.parent / raw).resolve()
            f = found.get(where)
            if f is None and cli_paths.is_empty(where):
                continue  # left out before (`find_samples`: nothing to read), and said there
            if f is None:
                raise refuse(f"{raw} is not one of the files found to measure")
            t, s = st.get("time_point"), st.get("series")
            n_series = len(series_names(f))

            def check(i: object, what: str, count: Callable[[], int]) -> None:
                key = what.replace(" ", "_")
                if isinstance(i, bool) or not isinstance(i, int) or i < 0:
                    raise refuse(f"{key} {i} of {raw} is not a {what} counted from 0")
                if i >= (n := count()):
                    many = what if what == "series" else f"{what}s"
                    raise refuse(f"{raw} has {n} {many}; {key} {i} is not one (counted from 0)")

            if s is not None:
                check(s, "series", lambda: n_series)
            if t is not None:
                check(t, "time point", lambda: time_point_count(frame_of(f, None, s)))
            each = [s] if s is not None or n_series == 1 else list(range(n_series))
            for one in each:
                image = frame_of(f, t, one)
                said = raw + "".join(
                    f" ({w} {i})" for w, i in (("series", one), ("time point", t)) if i is not None
                )
                taken = [c for k, c in (*of, *extras) if _at(k) == _at(image)]
                if taken:
                    raise refuse(f"{said} is in both {taken[0]} and {name}")
                (extras if role == ROLE_AUX else of).append((image, name))
                tags: dict[str, object] = {"role": ROLE_AUX} if role == ROLE_AUX else {}
                tags.update({} if t is None else {"time_point": t})
                tags.update({} if one is None else {"series": one})
                recorded_stacks.append({"path": str(image.resolve()), **tags})
        if g.get("named_by", NAMED_BY) != NAMED_BY:
            raise refuse(f"named_by {g['named_by']} of {name} is not one it knows ({NAMED_BY})")
        kept = {k: g[k] for k in ("control", "named_by", *GROUP_COLOR_FIELDS) if k in g}
        recorded.append({"name": name, **kept, "stacks": recorded_stacks})
    _say_unmeasured(files, [f for f, _ in of], [f for f, _ in extras])
    return [f for f, _ in of], {_at(f): c for f, c in of}, recorded


def _say_unmeasured(files: list[Path], measured: list[Path], extras: list[Path]) -> None:
    """Name on the console the extra fields --conditions records without measuring, and
    count (naming the first few) the ``files`` in no condition."""

    # each file by its path in the folder read, so files of one name in two folders are
    # two names, never one said twice
    def listed(paths: list[Path]) -> str:
        root = Path(os.path.commonpath([f.parent for f in files]))
        return ", ".join(f.relative_to(root).as_posix() for f in paths)

    if extras:
        click.echo(f"Extra fields, recorded and not measured: {listed(extras)}")
    named = {str(f) for f in (*measured, *extras)}
    unnamed = [f for f in files if str(f) not in named]
    if unnamed:  # a count, and the first few by name: never a wall of paths in the run's log
        n = len(unnamed)
        first = listed(unnamed[:UNNAMED_LISTED]) + (", …" if n > UNNAMED_LISTED else "")
        how_many = f"{n} file{'s' * (n != 1)} in the folder {'are' if n != 1 else 'is'}"
        click.echo(f"{how_many} in no condition, so not measured: {first}")

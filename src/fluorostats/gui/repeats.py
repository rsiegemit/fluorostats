"""Repeat a results folder that no job of this app ran (one opened from disk, run on
the command line or on another computer) at other values of one setting.

What it ran is read back from its ``run_config.json``: a manifest analysis's resolved
manifest, or a folder analysis's folder, options and conditions. Every input it read
must still be there and readable, else the repeat is refused in plain words. Its
repeats are ordinary runs (`sweeps.repeat_run`), each written in its own folder among
FluoroStats's runs, never beside the opened folder, whose neighbours may be the user's
data (`dataguard`).
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, cast

import click
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .jobs import _OWN, GROUPED_KINDS, MANIFEST_KINDS, SPEC_FILE, Job, Kind, option_args
from .security import confine
from .sweeps import (
    IS_REPEAT,
    NOT_WHOLE,
    SweepIn,
    _record,
    repeat_run,
    setting_value,
    sweep_param,
    values_problem,
    whole_folder,
)

router = APIRouter(prefix="/api", tags=["sweeps"])

# a folder analysis's recorded options that are not given again: the conditions file of
# the run's own job (its groups are given instead) and the processes it ran in (the
# repeat chooses its own)
NOT_GIVEN = (*_OWN, "conditions", "workers", "leave_out")
NOT_RECORDED = "this run did not record what it read, so it cannot be repeated"
NO_TOOL = "this run's record does not say which analysis made it, so it cannot be repeated"


class MissingInput(ValueError):
    """The folder a run read is not where its record says (moved, renamed, on another
    computer): the user can say where it is now. ``what``: what it read there, in words
    ("26 stacks and 6 blanks")."""

    def __init__(self, folder: Path, what: str | None = None) -> None:
        super().__init__(
            f"the {what} this run read in “{folder.name}” are no longer there: choose where that "
            "folder is now"
            if what
            else f"the input folder “{folder.name}” is not there: choose where the stacks are now"
        )
        self.folder = folder


class NotInChosen(ValueError):
    """What the run read is not in the folder the user chose for the one gone
    (``folder``) either: they can choose another, never a dead end (r13 walk-6 M3)."""

    def __init__(self, message: str, folder: Path) -> None:
        super().__init__(message)
        self.folder = folder


def _count(n: int, noun: str) -> str:
    return f"{n} {noun}{'s' * (n != 1)}"


def _blanks(group: dict) -> list[str]:
    background = group.get("background") or []
    return [background] if isinstance(background, str) else [str(b) for b in background]


def _stack_path(st: Any) -> str:
    return str(st.get("path") if isinstance(st, dict) else st)


def inputs(held: dict) -> tuple[list[str], list[str]]:
    """The stacks and blanks a run's ``held`` settings read (a manifest's groups, or a
    folder run's experiment groups) by path, each once (blanks shared by several groups
    are one file read)."""
    groups = [g for g in held.get("groups") or [] if isinstance(g, dict)]
    stacks = [_stack_path(st) for g in groups for st in g.get("stacks") or []]
    blanks = [b for g in groups for b in _blanks(g)]
    return list(dict.fromkeys(stacks)), list(dict.fromkeys(blanks))


def gone_folder(files: list[str], folders: list[str] = []) -> Path | None:
    """The folder that held every one of ``files`` (and ``folders``) that is gone, when
    one folder is gone (moved or renamed): the highest missing folder above them. None
    when nothing is gone, or when files went missing from a folder still there."""
    missing = [str(Path(p).parent) for p in files if p and not Path(p).exists()]
    missing += [p for p in folders if p and not Path(p).exists()]
    if not missing:
        return None
    try:
        common = Path(os.path.commonpath(missing))
    except ValueError:
        return None
    if common.exists():
        return None
    while not common.parent.exists() and common.parent != common:
        common = common.parent
    return common


def relocated(held: dict, readable: tuple[Path, ...], input_dir: str | None = None) -> dict:
    """``held`` (a manifest, or a folder run's job spec) with every stack and blank it
    read inside a folder now gone read from ``input_dir`` instead (that folder where it
    is now). `MissingInput` when such a folder is gone and ``input_dir`` is not given (the
    user says where it is), ValueError when stacks are still missing there."""
    stacks, blanks = inputs(held)
    recorded = held.get("input_dir")
    folder_read = [str(recorded)] if isinstance(recorded, str) and recorded else []
    root = gone_folder([*stacks, *blanks], folder_read)
    if root is None:
        return held
    if not input_dir:
        gone = (
            [p for p in stacks if not Path(p).exists()],
            [b for b in blanks if not Path(b).exists()],
        )
        parts = [
            _count(len(gone[0]), "stack") if gone[0] else "",
            _count(len(gone[1]), "blank") if gone[1] else "",
        ]
        raise MissingInput(root, " and ".join(p for p in parts if p) or None)
    now = confine(input_dir, readable)
    at = str(root)

    def move(path: Any) -> str:
        return moved(path, at, now)

    groups = [
        {
            **g,
            "stacks": [
                {**st, "path": move(st.get("path"))} if isinstance(st, dict) else move(st)
                for st in g.get("stacks") or []
            ],
            **({"background": [move(b) for b in _blanks(g)] if isinstance(g.get("background"), list) else move(g["background"])} if g.get("background") else {}),
        }
        for g in held.get("groups") or []
    ]  # fmt: skip
    out = {**held, **({"groups": groups} if "groups" in held else {})}
    if folder_read:
        out["input_dir"] = move(recorded)
    params = held.get("params")
    if isinstance(params, dict) and isinstance(params.get("leave_out"), list):
        # a folder run's files left out lay in the folder too (r13 walk-2 M1)
        out["params"] = {**params, "leave_out": [move(f) for f in params["leave_out"]]}
    still = [p for p in inputs(out)[0] + inputs(out)[1] if not Path(p).exists()]
    if still:
        raise NotInChosen(
            f"{_count(len(still), 'file')} this run read {'is' if len(still) == 1 else 'are'} "
            f"not in “{now.name}” either (first: {Path(still[0]).name}): choose another folder",
            root,
        )
    return out


def record_spec(
    folder: Path, readable: tuple[Path, ...], input_dir: str | None = None
) -> tuple[Kind, dict[str, Any]]:
    """The analysis the run in ``folder`` was and what it ran, from its record: a
    manifest analysis's manifest, or a folder analysis's ``{input_dir, params[,
    groups]}`` as a job keeps them, read from ``input_dir`` when given (the folder it
    read, since moved). A record from before runs named their analysis has it read from
    its tables (`routes.inferred_tool`). ValueError, in plain words, when it cannot be
    repeated: no readable record, not an analysis of conditions, itself a repeat, or an
    input that is missing (`MissingInput` for a folder run's folder) or cannot be read.
    HTTP 403 for an input outside ``readable``."""
    from .routes import inferred_tool

    record = _record(folder)
    tool = record.get("tool") or inferred_tool(folder)
    if tool is None:
        raise ValueError(NO_TOOL)
    if tool not in (*MANIFEST_KINDS, *GROUPED_KINDS):
        raise ValueError("only an analysis of conditions can be repeated")
    if record.get("sweep"):
        raise ValueError(IS_REPEAT)
    kind = cast(Kind, tool)
    if kind in MANIFEST_KINDS:
        return kind, _manifest(kind, record, readable, input_dir)
    return kind, _folder_spec(kind, record, readable, input_dir)


def _manifest(
    kind: Kind, record: dict, readable: tuple[Path, ...], input_dir: str | None = None
) -> dict[str, Any]:
    """A manifest run's manifest as it resolved it, its stacks and blanks checked, read
    from ``input_dir`` when the folder that held them is gone (`relocated`)."""
    from .routes import blank_problems, check_manifest, confine_manifest

    resolved = record.get("resolved")
    if not isinstance(resolved, dict) or not isinstance(resolved.get("groups"), list):
        raise ValueError(NOT_RECORDED)
    # what the run worked out from the manifest (a depth run's ``windows``) is not one of its fields
    fields = set(manifest_fields(kind)) - {"output_dir", "sweep"}
    manifest = relocated({k: v for k, v in resolved.items() if k in fields}, readable, input_dir)
    loaded, problems = check_manifest(kind, manifest)
    if loaded is not None:
        confine_manifest(loaded, readable)
        problems = blank_problems(kind, loaded)
    if problems:
        raise ValueError(f"what it read cannot be read now: {'; '.join(problems)}")
    return manifest


def manifest_fields(kind: str) -> tuple[str, ...]:
    """The fields a ``kind`` manifest may hold, as its driver checks them."""
    from .. import domains_batch, manifest, viability_batch

    known = {
        "depth": manifest.DEPTH_FIELDS,
        "domains": domains_batch.FIELDS,
        "viability": viability_batch.FIELDS,
    }
    return tuple(known[kind])


def _folder_spec(
    kind: Kind, record: dict, readable: tuple[Path, ...], input_dir: str | None
) -> dict[str, Any]:
    """A folder run's folder (``input_dir`` when given: where it is now), the options it
    was given (those not at the command's default, as the interface names them) and its
    experiment's conditions, if any, each stack found at its place in the folder now."""
    recorded = record.get("input_dir")
    if not isinstance(recorded, str):
        raise ValueError(NOT_RECORDED)
    folder = confine(input_dir or recorded, readable)
    if not folder.is_dir():
        raise MissingInput(folder)
    params = recorded_options(kind, record)
    groups = (record.get("resolved") or {}).get("groups") if record.get("conditions") else None
    spec: dict[str, Any] = {"input_dir": str(folder), "params": params}
    if isinstance(groups, list):
        params.pop("label_images", None)  # with conditions, the groups decide
        groups = [
            {**g, "stacks": [{**st, "path": moved(st.get("path"), recorded, folder)} for st in g.get("stacks", [])]}
            for g in groups
        ]  # fmt: skip
        for g in groups:
            for st in g["stacks"]:
                path = confine(st["path"], readable)
                if not path.is_file():
                    raise ValueError(f"{path.name}, a stack it read, is not there")
        spec["groups"] = groups
    option_args(kind, params)  # a value the command would refuse: said now
    return spec


def moved(path: Any, recorded: str, folder: Path) -> str:
    """A stack's ``path`` as recorded, at its place in ``folder`` when it lay in the
    folder the run recorded (that folder since moved); any other path as it is."""
    p = Path(str(path or ""))
    return str(folder / p.relative_to(recorded)) if p.is_relative_to(recorded) else str(p)


def recorded_options(kind: str, record: dict) -> dict[str, Any]:
    """The options a folder run's record holds that differ from the command's default,
    as the interface names them (a switch it shows inverted flipped back), and the
    files it left out (``blanks_left_out``, its --leave-out)."""
    from ..cli import cli
    from .catalog import catalog, click_defaults

    inverted = {p.name for a in catalog() if a.id == kind for p in a.params if p.invert}
    # as click resolves them: newer click holds a flag given no default as an unset marker
    defaults = click_defaults(kind)
    out: dict[str, Any] = {}
    for p in cli.commands[kind].params:
        if not isinstance(p, click.Option) or p.name in NOT_GIVEN or p.name not in record:
            continue
        v = record[p.name]
        if v is None or v == defaults[p.name]:
            continue
        out[str(p.name)] = (not v) if p.name in inverted else v
    left = record.get("blanks_left_out")
    if isinstance(left, list) and left:
        out["leave_out"] = [str(f) for f in left]
    return out


class RecordRepeat(BaseModel):
    # why the run cannot be repeated (an input gone, no record, …); None when it can
    why: str | None = None
    # the folder a folder analysis read whole, which it can be repeated beside
    folder: str | None = None
    # why a folder analysis cannot be repeated on other folders
    folder_why: str | None = None
    # the folder a folder run read, which is not there now: the user can say where it is
    missing: str | None = None


@router.get("/run/repeat", response_model=RecordRepeat)
def record_repeat(request: Request, path: str, input: str | None = None) -> RecordRepeat:
    """Whether the run in ``path`` can be repeated from its record (reading ``input``
    when given: where its folder is now), or why not; for a folder analysis, the folder
    it read whole (`sweeps.whole_folder`) or why not."""
    s = request.app.state.settings
    folder = confine(path, s.readable)
    try:
        kind, held = record_spec(folder, s.readable, input)
    except (MissingInput, NotInChosen) as e:
        return RecordRepeat(why=str(e), missing=str(e.folder))
    except ValueError as e:
        return RecordRepeat(why=str(e))
    except HTTPException as e:
        return RecordRepeat(why=str(e.detail))
    if kind not in GROUPED_KINDS:
        return RecordRepeat()
    if not whole_folder(kind, held):
        return RecordRepeat(folder_why=NOT_WHOLE)
    return RecordRepeat(folder=held["input_dir"])


class RecordSweepIn(SweepIn):
    path: str
    # where the folder the run read is now, when it moved
    input_dir: str | None = None


@router.post("/run/sweep", response_model=list[Job], status_code=201)
def record_sweep(request: Request, body: RecordSweepIn) -> list[Job]:
    """Repeat the run in ``path``, which no job of this app ran, at each of the values of
    one setting, from its record: each repeat in its own folder among FluoroStats's runs."""
    s = request.app.state.settings
    folder = confine(body.path, s.readable)
    try:
        kind, held = record_spec(folder, s.readable, body.input_dir)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    # the stacks the run left out stay out of its repeats, with why, as its record says
    why = _record(folder).get("left_out_why")
    why = {str(k): str(v) for k, v in why.items()} if isinstance(why, dict) else {}
    notes = {"left_out": list(why), "left_out_why": why}
    # the repeats are named by the run's own title, as its record gives it, never its folder's
    # name (a script's "depth_surface_registered": r13 walk-1 M-k)
    title = held.get("title")
    name = title.strip() if isinstance(title, str) and title.strip() else folder.name
    return repeat_run(request, kind, held, str(folder), name, body, beside=False, notes=notes)


class SweepCheckIn(BaseModel):
    setting: str
    values: list[float | str]
    # the run: its job's id, or (a run no job ran) its folder
    job: str | None = None
    path: str | None = None


class SweepCheck(BaseModel):
    # why the values cannot be run (a bound, the stacks' size), as Start would refuse them
    problem: str | None = None


@router.post("/sweep/check", response_model=SweepCheck)
def check_sweep(request: Request, body: SweepCheckIn) -> SweepCheck:
    """Whether the run (``job``, else the one in ``path``) can be repeated at ``values`` of
    ``setting``, asked as they are typed: the refusal Start would meet, answered, so the
    dialog never offers to start what is refused (r15 ood N11, L26). A run whose settings
    cannot be read is left to Start, which says why."""
    s = request.app.state.settings
    try:
        if body.job is not None:
            jobs = request.app.state.jobs
            job = jobs.get(body.job)
            if job is None:  # nothing to check: Start says it is gone
                return SweepCheck()
            kind = job.kind
            kept = "manifest.json" if kind in MANIFEST_KINDS else SPEC_FILE
            held = json.loads((jobs.dir(body.job) / kept).read_text(encoding="utf-8"))
        else:
            kind, held = record_spec(confine(body.path or "", s.readable), s.readable)
        param = sweep_param(kind, body.setting)
    except (OSError, ValueError, HTTPException):
        return SweepCheck()
    if param.kind == "folder":  # a folder's own refusals (none beside, gone) are Start's
        return SweepCheck()
    current = setting_value(held if kind in MANIFEST_KINDS else held.get("params", {}), param)
    values = [v for v in dict.fromkeys(body.values) if current is None or v != current]
    return SweepCheck(problem=values_problem(kind, held, param, values))


__all__ = [
    "MissingInput",
    "NotInChosen",
    "RecordRepeat",
    "moved",
    "record_spec",
    "recorded_options",
    "router",
]

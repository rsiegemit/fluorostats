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

from pathlib import Path
from typing import Any, cast

import click
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .jobs import _OWN, GROUPED_KINDS, MANIFEST_KINDS, Job, Kind, option_args
from .security import confine
from .sweeps import IS_REPEAT, NOT_WHOLE, SweepIn, _record, repeat_run, whole_folder

router = APIRouter(prefix="/api", tags=["sweeps"])

# a folder analysis's recorded options that are not given again: the conditions file of
# the run's own job (its groups are given instead) and the processes it ran in (the
# repeat chooses its own)
NOT_GIVEN = (*_OWN, "conditions", "workers", "leave_out")
NOT_RECORDED = "this run did not record what it read, so it cannot be repeated"
NO_TOOL = "this run's record does not say which analysis made it, so it cannot be repeated"


def record_spec(folder: Path, readable: tuple[Path, ...]) -> tuple[Kind, dict[str, Any]]:
    """The analysis the run in ``folder`` was and what it ran, from its record: a
    manifest analysis's manifest, or a folder analysis's ``{input_dir, params[,
    groups]}`` as a job keeps them. ValueError, in plain words, when it cannot be
    repeated: no readable record, not an analysis of conditions, itself a repeat, or an
    input that is missing or cannot be read. HTTP 403 for an input outside ``readable``."""
    record = _record(folder)
    tool = record.get("tool")
    if tool is None:
        raise ValueError(NO_TOOL)
    if tool not in (*MANIFEST_KINDS, *GROUPED_KINDS):
        raise ValueError("only an analysis of conditions can be repeated")
    if record.get("sweep"):
        raise ValueError(IS_REPEAT)
    kind = cast(Kind, tool)
    if kind in MANIFEST_KINDS:
        return kind, _manifest(kind, record, readable)
    return kind, _folder_spec(kind, record, readable)


def _manifest(kind: Kind, record: dict, readable: tuple[Path, ...]) -> dict[str, Any]:
    """A manifest run's manifest as it resolved it, its stacks and blanks checked."""
    from .routes import blank_problems, check_manifest, confine_manifest

    resolved = record.get("resolved")
    if not isinstance(resolved, dict) or not isinstance(resolved.get("groups"), list):
        raise ValueError(NOT_RECORDED)
    # what the run worked out from the manifest (a depth run's ``windows``) is not one of its fields
    fields = set(manifest_fields(kind)) - {"output_dir", "sweep"}
    manifest = {k: v for k, v in resolved.items() if k in fields}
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


def _folder_spec(kind: Kind, record: dict, readable: tuple[Path, ...]) -> dict[str, Any]:
    """A folder run's folder, the options it was given (those not at the command's
    default, as the interface names them) and its experiment's conditions, if any."""
    given = record.get("input_dir")
    if not isinstance(given, str):
        raise ValueError(NOT_RECORDED)
    folder = confine(given, readable)
    if not folder.is_dir():
        raise ValueError(f"the folder it read, {folder.name}, is not there")
    params = recorded_options(kind, record)
    groups = (record.get("resolved") or {}).get("groups") if record.get("conditions") else None
    spec: dict[str, Any] = {"input_dir": str(folder), "params": params}
    if isinstance(groups, list):
        params.pop("label_images", None)  # with conditions, the groups decide
        for g in groups:
            for st in g.get("stacks", []):
                path = confine(str(st.get("path", "")), readable)
                if not path.is_file():
                    raise ValueError(f"{path.name}, a stack it read, is not there")
        spec["groups"] = groups
    option_args(kind, params)  # a value the command would refuse: said now
    return spec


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


@router.get("/run/repeat", response_model=RecordRepeat)
def record_repeat(request: Request, path: str) -> RecordRepeat:
    """Whether the run in ``path`` can be repeated from its record, or why not; for a
    folder analysis, the folder it read whole (`sweeps.whole_folder`) or why not."""
    s = request.app.state.settings
    folder = confine(path, s.readable)
    try:
        kind, held = record_spec(folder, s.readable)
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


@router.post("/run/sweep", response_model=list[Job], status_code=201)
def record_sweep(request: Request, body: RecordSweepIn) -> list[Job]:
    """Repeat the run in ``path``, which no job of this app ran, at each of the values of
    one setting, from its record: each repeat in its own folder among FluoroStats's runs."""
    s = request.app.state.settings
    folder = confine(body.path, s.readable)
    try:
        kind, held = record_spec(folder, s.readable)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return repeat_run(request, kind, held, str(folder), folder.name, body, beside=False)


__all__ = ["RecordRepeat", "record_spec", "recorded_options", "router"]

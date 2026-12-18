"""What a job runs, worked out from its spec alone: the command line it is (`cli_args`,
`option_args`), a re-run's spec without some stacks (`rerun_spec`), the free folder it
writes (`unique_output_dir`), what it reads (`job_source`, `count_stacks`,
`count_workers`), its identity (`job_key`) and its environment (`job_env`). `jobs` queues
and runs them."""

from __future__ import annotations

import copy
import hashlib
import json
import os
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any, Literal

import click

from .. import parallel
from ..cli import cli, quant_inputs
from ..cli_conditions import get_condition
from ..manifest import READING_FIELDS, names_time_points
from ..validate_batch import label_files, prediction_root
from .catalog import catalog, inverted
from .commands import COMMAND_KINDS, SECOND_INPUTS, commands
from .dataguard import manifest_paths

Kind = Literal[
    "quant3d", "quant2d", "depth", "viability", "domains",
    "stats", "power", "figure", "project", "render", "agreement", "validate", "join",
]  # fmt: skip


# the analyses that read an experiment's manifest, and the folder analyses that can run on an
# experiment's conditions (their --conditions), by what the catalog says each reads
MANIFEST_KINDS = tuple(a.id for a in catalog() if a.input == "manifest")


GROUPED_KINDS = tuple(a.id for a in catalog() if a.input == "folder")


MANIFEST_FILE = "manifest.json"  # the manifest an analysis of one ran, kept beside it


def job_env(base: Mapping[str, str]) -> dict[str, str]:
    """An analysis's environment: the user's (exception CFG-3: nothing here reads it), with
    the folder holding this server's own fluorostats first on PYTHONPATH, so a job runs the
    code the server runs, never another installed copy. A frozen engine carries its own."""
    env = {**base, "PYTHONUNBUFFERED": "1", "MPLBACKEND": "Agg"}
    if not getattr(sys, "frozen", False):
        own = str(Path(__file__).resolve().parents[2])
        env["PYTHONPATH"] = os.pathsep.join(p for p in (own, base.get("PYTHONPATH")) if p)
    return env


def title_of(kind: str) -> str:
    """An analysis's or command's title, as the interface names it ("3D network and coverage")."""
    titles = {a.id: a.title for a in catalog()} | {c.id: c.title for c in commands()}
    return titles.get(kind, kind)


def job_key(kind: str, spec: dict[str, Any], output_dir: Path | None) -> str:
    """A job's identity: its kind, spec and requested output folder, settings in any order."""
    text = json.dumps([kind, spec, str(output_dir) if output_dir else None], sort_keys=True)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:32]


def cli_args(kind: Kind, job_dir: Path, output_dir: Path, spec: dict[str, Any]) -> list[str]:
    """The command-line arguments of a job (after ``fluorostats``)."""
    params = spec.get("params", {})
    if kind in MANIFEST_KINDS:  # the manifest, and the job options (--workers)
        manifest = job_dir / MANIFEST_FILE
        # the folder it writes, so the run's record names it (resolved.output_dir), and how
        # it reads its files, so the experiment file runs again as it ran (r14 ood N2)
        reading = {k: _reading_value(k, params[k]) for k in READING_FIELDS if k in params}
        if names_time_points(spec["manifest"]):  # each stack names its time point: no other reading
            reading.pop("time_points", None)
        kept = {**spec["manifest"], **reading, "output_dir": str(output_dir)}
        manifest.write_text(json.dumps(kept, indent=2), encoding="utf-8")
        return [kind, str(manifest), "--output", str(output_dir), *option_args(kind, params)]
    if kind in COMMAND_KINDS:  # [figure KIND] INPUT [SECOND INPUT]: a table, stack or labels
        args = [kind, *([spec["variant"]] if spec.get("variant") else []), str(spec["input"])]
        args += [str(params[name]) for name in SECOND_INPUTS.get(kind, ())]
        return [*args, "--output", str(output_dir), *option_args(kind, params)]
    args = [kind, "--input", str(spec["input_dir"]), "--output", str(output_dir)]
    if spec.get("groups"):  # an experiment's conditions, kept beside the job's log
        conditions = job_dir / "conditions.json"
        conditions.write_text(json.dumps({"groups": spec["groups"]}, indent=2), encoding="utf-8")
        args += ["--conditions", str(conditions)]
    return args + option_args(kind, spec.get("params", {}))


def _reading_value(name: str, value: Any) -> Any:
    """A reading setting as its manifest field holds it: a size as a number (the form
    sends text), a choice (a time-lapse's, the planes') as it is."""
    return float(value) if name.endswith("_um") else value


def rerun_spec(
    kind: str,
    spec: dict[str, Any],
    skip: list[tuple[str, str]],
    settings: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """``spec`` again without the stacks ``skip`` names, each by its (condition, file
    name) as failures.csv does, and the paths left out: dropped from a manifest's or an
    experiment's groups, or added to a folder run's --leave-out; a folder run's
    ``settings`` changed as given (e.g. saving its objects). ValueError when one names no
    stack of the run, none would be left, or settings are given for a manifest run."""
    if settings and kind in MANIFEST_KINDS:
        raise ValueError("this run's settings cannot be changed when it is run again")
    out, gone = _without(kind, spec, skip)
    if settings:
        out = {**out, "params": {**out.get("params", {}), **settings}}
    return out, gone


def _without(
    kind: str, spec: dict[str, Any], skip: list[tuple[str, str]]
) -> tuple[dict[str, Any], list[str]]:
    """`rerun_spec` without its settings: ``spec`` less the stacks ``skip`` names."""
    wanted = set(skip)
    if kind in MANIFEST_KINDS or spec.get("groups"):
        holder = copy.deepcopy(spec["manifest"] if kind in MANIFEST_KINDS else spec)
        gone = []
        for g in holder["groups"]:
            hit = [st for st in g["stacks"] if (g["name"], Path(st["path"]).name) in wanted]
            gone += [str(st["path"]) for st in hit]
            g["stacks"] = [st for st in g["stacks"] if st not in hit]
        holder["groups"] = [g for g in holder["groups"] if g["stacks"]]
        out = {**spec, "manifest": holder} if kind in MANIFEST_KINDS else holder
        groups = holder["groups"]
    else:
        params = spec.get("params", {})
        before = list(params.get("leave_out") or [])
        mode = params.get("condition_from", "parent")
        found = quant_inputs(kind, Path(spec["input_dir"]), before)
        gone = [str(f) for f in found if (get_condition(f, mode), f.name) in wanted]
        out = {**spec, "params": {**params, "leave_out": [*before, *gone]}}
        groups = [found] if len(found) > len(gone) else []
    if len(gone) < len(wanted):
        raise ValueError("a file to leave out is not one of the run's stacks")
    if not groups:
        raise ValueError("leaving these out would leave no stack to run")
    return out, gone


def unique_output_dir(requested: Path, taken: set[str]) -> Path:
    """``requested`` when it is free, else its first free sibling ``<name> 2``,
    ``<name> 3``, …; free means absent or an empty folder, and not in ``taken``."""

    def free(p: Path) -> bool:
        return str(p) not in taken and (not p.exists() or (p.is_dir() and not any(p.iterdir())))

    n, out = 2, requested
    while not free(out):
        out = requested.with_name(f"{requested.name} {n}")
        n += 1
    return out


def option_args(kind: str, params: dict[str, Any]) -> list[str]:
    """Click options for the GUI's settings of a folder, table or stack command
    (switches that the catalog shows inverted, e.g. "Save overlay images" for
    ``--no-overlays``, flip back; a list is repeated for a repeatable option and
    spread over a several-value one). ValueError for a setting the command does not
    have or a value of the wrong shape."""
    flipped = inverted(kind)
    every = cli.commands[kind].params
    unknown = sorted(set(params) - {p.name for p in every})
    if unknown:
        raise ValueError(f"{kind} has no setting(s) {', '.join(unknown)}")
    out: list[str] = []
    for p in every:  # the input, output folder and --overwrite are the GUI's own
        if p.name in params and isinstance(p, click.Option) and p.name not in OWN_OPTIONS:
            out += _option(p, params[p.name], p.name in flipped)
    return out


OWN_OPTIONS = ("input_dir", "output_dir", "overwrite")


def _option(p: click.Option, v: Any, inverted: bool) -> list[str]:
    """The arguments of one option's value (none for an unset one)."""
    if p.is_flag:
        on = (not v) if inverted else bool(v)
        if p.secondary_opts:
            return [p.opts[0] if on else p.secondary_opts[0]]
        return [p.opts[0]] if on else []
    if v is None or v == "" or v == []:
        return []
    if p.multiple and isinstance(v, list) and all(map(_single, v)):
        return [a for x in v for a in (p.opts[0], str(x))]
    if p.nargs > 1 and isinstance(v, list) and len(v) == p.nargs and all(map(_single, v)):
        return [p.opts[0], *map(str, v)]
    if p.multiple or p.nargs > 1:
        shape = "a list of values" if p.multiple else f"{p.nargs} values"
        raise ValueError(f"setting {p.name} must be {shape}, got {v!r}")
    if not _single(v):
        raise ValueError(f"setting {p.name} must be a single value")
    _check_range(p, v)
    return [p.opts[0], str(v)]


def _check_range(p: click.Option, v: Any) -> None:
    """Refuse a number outside the option's range (open ends included), or a value the
    option's own check refuses (e.g. ``--workers``, ``--tile-grid``), before a job
    starts, with click's own words; any other value is left to the command."""
    try:
        if isinstance(p.type, (click.IntRange, click.FloatRange)):
            p.type.convert(v, p, None)
        if p.callback is not None:
            p.callback(click.Context(click.Command(None)), p, str(v))
    except click.BadParameter as e:
        raise ValueError(f"setting {p.name}: {e.message}") from None


def _single(v: Any) -> bool:
    return isinstance(v, (str, int, float)) and not isinstance(v, bool)


def job_source(kind: Kind, spec: dict[str, Any]) -> str | None:
    """What a job reads, for naming it: the deepest folder holding every stack and
    blank of a manifest, a folder analysis's folder, or a command's input file."""
    if kind in COMMAND_KINDS:
        return str(spec["input"])
    if kind not in MANIFEST_KINDS:
        return str(spec["input_dir"])
    paths = [p for p in manifest_paths(spec["manifest"]) if p]
    return os.path.commonpath([os.path.dirname(p) for p in paths]) if paths else None


def count_stacks(kind: Kind, spec: dict[str, Any]) -> int | None:
    """The stacks a run analyses: a manifest's, or the files a folder analysis reads
    (`cli.quant_inputs`; an experiment's extra fields there are recorded, not measured);
    None for a command or a folder that cannot be read."""
    if kind in MANIFEST_KINDS:
        return sum(len(g.get("stacks", [])) for g in spec["manifest"].get("groups", []))
    if spec.get("groups"):
        stacks = [st for g in spec["groups"] for st in g.get("stacks", [])]
        return sum(1 for st in stacks if st.get("role") != "aux")
    if kind == "validate" and spec.get("params", {}).get("batch"):
        # the images it scores, each a line as it is scored: at most these
        return len(label_files(prediction_root(Path(spec["input"]))))
    if kind in GROUPED_KINDS:
        try:
            params = spec.get("params", {})
            gone = params.get("leave_out") or []
            mode = params.get("label_images") or "beside"
            return len(quant_inputs(kind, Path(spec["input_dir"]), gone, mode))
        except OSError:  # the run itself says what is wrong with the folder
            return None
    return None


def count_workers(kind: Kind, spec: dict[str, Any]) -> int | None:
    """The processes a manifest run analyses its stacks in, chosen as the run will
    (its ``workers`` setting, ``auto`` by default); None for other jobs."""
    if kind not in MANIFEST_KINDS:
        return None
    groups = spec["manifest"].get("groups", [])
    paths = [Path(st["path"]) for g in groups for st in g.get("stacks", []) if "path" in st]
    requested = spec.get("params", {}).get("workers", parallel.AUTO)
    try:
        return parallel.resolve_workers(requested, paths)
    except (OSError, ValueError):  # an unreadable stack or setting: the run itself says so
        return None


__all__ = [
    "GROUPED_KINDS",
    "Kind",
    "MANIFEST_FILE",
    "MANIFEST_KINDS",
    "OWN_OPTIONS",
    "cli_args",
    "count_stacks",
    "count_workers",
    "job_env",
    "job_key",
    "job_source",
    "option_args",
    "rerun_spec",
    "title_of",
    "unique_output_dir",
]

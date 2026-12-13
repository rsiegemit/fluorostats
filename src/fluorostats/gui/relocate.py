"""A run's inputs read again where they are now: a folder it read that has since moved
(renamed, on another disk) is found from where the user says it is, and the run's
stacks and blanks are read from there (`relocated`), or the repeat is refused in plain
words naming the folder gone (`MissingInput`, `NotInChosen`). Shared by the repeats of a
job (`sweeps`), of a folder opened from disk (`repeats`) and a re-run (`routes`)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from .security import confine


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


def moved(path: Any, recorded: str, folder: Path) -> str:
    """A stack's ``path`` as recorded, at its place in ``folder`` when it lay in the
    folder the run recorded (that folder since moved); any other path as it is."""
    p = Path(str(path or ""))
    return str(folder / p.relative_to(recorded)) if p.is_relative_to(recorded) else str(p)


__all__ = ["MissingInput", "NotInChosen", "gone_folder", "inputs", "moved", "relocated"]

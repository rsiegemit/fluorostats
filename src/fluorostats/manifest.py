"""Shared checks for the JSON manifests the batch drivers read.

`depth_batch` and `viability_batch` both describe their input as groups of
stacks; `check_groups` validates that shared part before any image is loaded.
`require_groups` checks a manifest's top-level shape first; `unknown_keys`,
`not_strings`, `is_int` and `is_number` are the field checks both use;
`check_depth` checks the rest of a depth manifest. `resolve_path` owns where a
manifest's relative paths point: the folder of the manifest file (`resolve_paths`
applies it to every path field when a driver loads a file). The checks take a dict
and use its paths as given, so a manifest built in Python, with no file, keeps
relative paths relative to the working directory.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import TypedDict

from . import notes
from .backend import DEVICES
from .colors import GROUP_COLOR_FIELDS
from .io import note_series_as_samples, series_names
from .io_canonical import PLANES
from .depth import FULL_WINDOW, parse_window, window_label
from .stats import REDUCERS


def is_int(v: object) -> bool:
    """An integer, not a bool (JSON true/false are ints to Python)."""
    return isinstance(v, int) and not isinstance(v, bool)


def is_number(v: object) -> bool:
    """An int or float, not a bool."""
    return isinstance(v, (int, float)) and not isinstance(v, bool)


class FieldBounds(TypedDict, total=False):
    """`Bound.field`: pydantic ``Field`` keywords."""

    ge: float
    gt: float
    le: float
    lt: float


class ParamBounds(TypedDict):
    """`Bound.param`: the GUI catalog's ``Param`` keywords."""

    lowest: float | None
    highest: float | None
    lowest_open: bool
    highest_open: bool


@dataclass(frozen=True)
class Bound:
    """The values a numeric manifest setting accepts (None: no bound; ``*_open``: strictly
    above / below). The one definition the driver's validator, the GUI catalog
    (`param`) and the live preview's request model (`field`) all read."""

    lowest: float | None = None
    highest: float | None = None
    lowest_open: bool = False
    highest_open: bool = False

    def accepts(self, v: object) -> bool:
        """``v`` is a number within the bounds (a NaN is within none)."""
        if not is_number(v):
            return False
        x = float(v)  # type: ignore[arg-type]
        lo, hi = self.lowest, self.highest
        above = lo is None or (x > lo if self.lowest_open else x >= lo)
        below = hi is None or (x < hi if self.highest_open else x <= hi)
        return above and below

    def field(self) -> FieldBounds:
        """The bounds as pydantic ``Field`` keywords (``ge``/``gt``, ``le``/``lt``)."""
        kw: FieldBounds = {}
        if self.lowest is not None:
            kw["gt" if self.lowest_open else "ge"] = self.lowest
        if self.highest is not None:
            kw["lt" if self.highest_open else "le"] = self.highest
        return kw

    def param(self) -> ParamBounds:
        """The bounds as the GUI catalog's ``Param`` keywords."""
        return ParamBounds(
            lowest=self.lowest,
            highest=self.highest,
            lowest_open=self.lowest_open,
            highest_open=self.highest_open,
        )


NON_NEGATIVE = Bound(0)
POSITIVE = Bound(0, lowest_open=True)
AT_LEAST_ONE = Bound(1)
UNIT_INTERVAL = Bound(0, 1)
# A channel index: the first channel is 0.
CHANNEL_BOUND = NON_NEGATIVE


def not_strings(m: dict, keys: Iterable[str]) -> list[str]:
    """One problem per key of ``keys`` present in ``m`` whose value is not a string
    (a number given as ``output_dir`` would otherwise fail only when the run writes)."""
    return [
        f"{k} must be a string, got {m[k]!r}" for k in keys if k in m and not isinstance(m[k], str)
    ]


def unknown_keys(where: str, d: dict, allowed: Iterable[str]) -> list[str]:
    """One problem per key of ``d`` not in ``allowed`` (a misspelt field would otherwise
    be ignored and its default used), naming ``where`` and the allowed fields."""
    allowed = tuple(allowed)
    return [
        f"{where}: unknown field {k!r} (allowed: {', '.join(allowed)})"
        for k in d
        if k not in allowed
    ]


def _repeated(values: list) -> list:
    """The values that occur more than once, each once, in first-seen order. A missing
    value (None or "") is reported as missing elsewhere, so it is skipped here; a
    numeric 0 is a value like any other."""
    present = [v for v in values if v is not None and v != ""]
    return [v for i, v in enumerate(present) if v in present[i + 1 :] and v not in present[:i]]


def resolve_path(manifest_path: str | Path | None, value: str, *, check_cwd: bool = True) -> str:
    """Where a manifest's path ``value`` points: unchanged when absolute or when there
    is no manifest file (``manifest_path`` None: a dict manifest's paths are used as
    given, relative to the working directory), else joined to the manifest's folder.

    Raises ValueError when the manifest-relative path does not exist but ``value``
    does relative to the working directory (the rule before 0.9), naming both, so
    a manifest written for the old rule fails instead of reading another file.
    ``check_cwd=False`` skips that check, for an output folder (it need not exist,
    so a same-named folder in the working directory says nothing)."""
    if manifest_path is None or Path(value).is_absolute():
        return value
    resolved = Path(manifest_path).parent / value
    here = Path(value)
    if (
        check_cwd
        and not resolved.exists()
        and here.exists()
        and resolved.resolve() != here.resolve()
    ):
        raise ValueError(
            f"path {value!r} is resolved against the manifest's folder, where "
            f"{resolved} does not exist; it exists relative to the current directory "
            f"as {here.resolve()}. Give it relative to {resolved.parent} or as an "
            "absolute path."
        )
    return str(resolved)


def names_time_points(m: object) -> bool:
    """Whether a manifest (its parsed JSON) measures time points one by one: a stack names
    the ``time_point`` it measures, each time point a sample of its own. Its reading of
    time-lapses (``time_points``) then says nothing of those stacks (r15 walk-6 R15-1)."""
    groups = m.get("groups") if isinstance(m, dict) else None
    return any(
        isinstance(st, dict) and "time_point" in st
        for grp in groups or []
        if isinstance(grp, dict)
        for st in grp.get("stacks") or []
    )


def note_repeated_samples(m: dict) -> None:
    """Say (`notes.DataNote`) which files a manifest measures at several time points
    (stacks naming a ``time_point``): within one condition they are repeated measures of
    one sample that the tests treat as independent samples (pseudo-replication); across
    conditions (time as the condition) the same sample is in each, and the comparisons
    between them do not pair it."""
    seen: dict[str, list[str]] = {}
    for grp in m.get("groups") or []:
        for st in (grp.get("stacks") or []) if isinstance(grp, dict) else []:
            if isinstance(st, dict) and isinstance(st.get("time_point"), int):
                seen.setdefault(str(st.get("path")), []).append(str(grp.get("name")))
    for path, groups in seen.items():
        if len(groups) < 2:
            continue
        name = f"{Path(path).parent.name}/{Path(path).name}"
        if len(set(groups)) == 1:
            notes.note(
                f"{name}: {len(groups)} of its time points are samples of {groups[0]}: they "
                "are repeated measures of one sample, and the tests treat them as independent "
                "samples (pseudo-replication).",
                "time_points_as_samples",
            )
        else:
            notes.note(
                f"{name}: measured at a time point in each of {len(set(groups))} conditions: "
                "the same sample is in each, and the comparisons between them do not pair it.",
                "time_points_as_conditions",
            )


def expand_series(m: dict) -> dict:
    """``m`` (its groups already checked) with each stack that names a container of several
    images (`io.series_names`) but no ``series`` as one stack per image, labelled
    ``"<label> [<image>]"``, as quant measures a container's images; said in a note
    (``series_as_samples``), so the run's notes and Methods carry it."""
    groups = []
    for grp in m["groups"]:
        stacks: list[dict] = []
        for st in grp["stacks"]:
            names = [] if "series" in st else series_names(st["path"])
            if len(names) < 2:
                stacks.append(st)
                continue
            note_series_as_samples(Path(st["path"]), len(names))
            stacks += [{**st, "series": i, "label": f"{st['label']} [{n}]"} for i, n in enumerate(names)]  # fmt: skip
        groups.append({**grp, "stacks": stacks})
    return {**m, "groups": groups}


def resolve_paths(m: dict, manifest_path: str | Path) -> dict:
    """``m`` with its path fields (``output_dir``, each group's ``background`` and
    each stack's ``path``) resolved by `resolve_path`; a field of the wrong type is
    kept as given for the checks to report. Raises ValueError listing every input
    path that exists only relative to the working directory."""
    problems: list[str] = []

    def one(v):
        if not isinstance(v, str):
            return v
        try:
            return resolve_path(manifest_path, v)
        except ValueError as e:
            problems.append(str(e))
            return v

    groups = [_resolve_group(grp, one) if isinstance(grp, dict) else grp for grp in m["groups"]]
    out = {**m, "groups": groups}
    if isinstance(m.get("output_dir"), str):  # an output: no working-directory check
        out["output_dir"] = resolve_path(manifest_path, m["output_dir"], check_cwd=False)
    if problems:
        raise ValueError("manifest paths:\n  - " + "\n  - ".join(problems))
    return out


def _resolve_group(grp: dict, one) -> dict:
    """A group with its background(s) and stack paths passed through ``one``."""
    out = dict(grp)
    bg = grp.get("background")
    if bg is not None:
        out["background"] = [one(b) for b in bg] if isinstance(bg, list) else one(bg)
    stacks = grp.get("stacks")
    if isinstance(stacks, list):
        out["stacks"] = [
            {**st, "path": one(st["path"])} if isinstance(st, dict) and "path" in st else st
            for st in stacks
        ]
    return out


def require_groups(m: object) -> None:
    """Raise ValueError unless ``m`` (a parsed manifest) is a JSON object with a
    non-empty ``groups`` list; the batch loaders call it before reading any field."""
    if not isinstance(m, dict):
        raise ValueError(
            f"a manifest must be a JSON object with a 'groups' list, got a {type(m).__name__}"
        )
    groups = m.get("groups")
    if not isinstance(groups, list) or not groups:
        raise ValueError(
            "manifest needs a non-empty 'groups' list (at least one group with stacks), "
            f"got {groups!r}"
        )


def check_groups(
    groups: list[dict],
    roles: tuple[str, ...] | None = None,
    group_keys: Iterable[str] | None = None,
    stack_keys: Iterable[str] | None = None,
) -> list[str]:
    """Problems with a manifest's groups: each an object, names (non-empty strings,
    unique), stacks (a non-empty list of objects; labels unique within the group,
    paths present), background paths, the optional ``control`` flag (true or false,
    on at most one group: the reference condition, recorded for whoever reads the
    run), and (when given) each stack's role and unknown group / stack fields.
    Empty when all is well. Paths are checked as given
    (relative ones against the working directory); the batch loaders resolve a
    manifest file's paths first (`resolve_paths`)."""
    objects = [grp for grp in groups if isinstance(grp, dict)]
    problems = [
        f"group name {name!r} is used by more than one group; names must be unique"
        for name in _repeated([grp.get("name") for grp in objects])
    ]
    problems += _control_problems(objects)
    for gi, grp in enumerate(groups):
        if not isinstance(grp, dict):
            problems.append(f"group {gi} must be an object with 'name' and 'stacks', got {grp!r}")
            continue
        problems += _group_problems(gi, grp, roles, group_keys, stack_keys)
    return problems


def _control_problems(groups: list[dict]) -> list[str]:
    """Problems with the groups' ``control`` flags: each true or false, at most one true."""
    problems = [
        f"group {grp.get('name')!r}: control must be true or false, got {grp['control']!r}"
        for grp in groups
        if "control" in grp and not isinstance(grp["control"], bool)
    ]
    controls = [grp.get("name") for grp in groups if grp.get("control") is True]
    if len(controls) > 1:
        problems.append(f"only one group can be the control, got {controls!r}")
    return problems


def _group_problems(gi: int, grp: dict, roles, group_keys, stack_keys) -> list[str]:
    """Problems with group number ``gi``, an object."""
    name = grp.get("name")
    problems = []
    if not name:
        problems.append(f"group {gi} has no 'name'")
    elif not isinstance(name, str):
        problems.append(f"group {gi}: name must be a non-empty string, got {name!r}")
    if group_keys is not None:
        problems += unknown_keys(f"group {name!r}", grp, group_keys)
    stacks = grp.get("stacks")
    if not stacks:
        problems.append(f"group {name or gi!r} has no stacks")
    elif not isinstance(stacks, list):
        problems.append(f"group {name!r}: stacks must be a list of stack objects, got {stacks!r}")
        stacks = []
    problems += _background_problems(name, grp.get("background"))
    objects = [st for st in stacks or [] if isinstance(st, dict)]
    problems += [
        f"group {name!r}: stack label {label!r} is used by more than one stack; "
        "labels must be unique within a group"
        for label in _repeated([st.get("label") for st in objects])
    ]
    for st in stacks or []:
        problems += _stack_problems(name, st, roles, stack_keys)
    return problems


def _background_problems(group: str | None, bg) -> list[str]:
    """Problems with a group's ``background``: absent, a path, or a list of paths."""
    paths = [bg] if isinstance(bg, str) else bg if isinstance(bg, list) else None
    if bg is not None and (paths is None or not all(isinstance(bp, str) for bp in paths)):
        return [f"group {group!r}: background must be a path or a list of paths, got {bg!r}"]
    return [
        f"group {group!r}: background {bp} does not exist"
        for bp in paths or []
        if not Path(bp).exists()
    ]


def _stack_problems(group: str | None, st, roles, stack_keys) -> list[str]:
    """Problems with one stack entry of group ``group``."""
    if not isinstance(st, dict):
        return [
            f"group {group!r}: every stack must be an object with 'path' and 'label', got {st!r}"
        ]
    if "path" not in st or "label" not in st:
        return [f"group {group!r}: every stack needs 'path' and 'label': {st}"]
    if not isinstance(st["path"], str):
        return [f"group {group!r}: stack path must be a string, got {st['path']!r}"]
    if not (isinstance(st["label"], str) or is_number(st["label"])):
        return [f"group {group!r}: stack label must be a string or a number, got {st['label']!r}"]
    problems = []
    if stack_keys is not None:
        problems += unknown_keys(f"group {group!r}: stack {st['label']!r}", st, stack_keys)
    if not Path(st["path"]).exists():
        problems.append(f"group {group!r}: stack {st['path']} does not exist")
    # one time point of a time-lapse, one image (series) of a container, counted from 0
    # (`io.Frame`)
    for key in ("time_point", "series"):
        i = st.get(key)
        if i is not None and (isinstance(i, bool) or not isinstance(i, int) or i < 0):
            problems.append(
                f"group {group!r}: stack {st['label']!r} {key} must be a whole number "
                f"from 0, got {i!r}"
            )
    if roles is not None and st.get("role", ROLE_PRIMARY) not in roles:
        problems.append(
            f"group {group!r}: stack {st['label']!r} role must be one of "
            f"{roles}, got {st['role']!r}"
        )
    return problems


# A stack's role in a manifest group: a sample the tests count (the default), or an
# extra field measured and drawn beside them but left out of the comparisons.
ROLE_PRIMARY = "primary"
ROLE_AUX = "aux"
STACK_ROLES = (ROLE_PRIMARY, ROLE_AUX)

# How a run reads its files (`cli_measure.reading_options`), which a manifest may keep so
# the experiment it saves runs again to the same numbers (r14 ood N2); a command-line
# option given overrides it. "each" is no manifest's: a stack names its time_point.
READING_FIELDS = ("time_points", "pixel_size_um", "z_step_um", "planes")
# The device a run computes on (`backend.DEVICES`), which a manifest may keep; --device,
# when given, overrides it. With the reading fields: the run's fields every driver takes.
DEVICE_FIELD = "device"
RUN_FIELDS = (*READING_FIELDS, DEVICE_FIELD)
READ_TIME_POINTS = ("first", "max")


def reading_problems(m: dict) -> list[str]:
    """Problems with a manifest's reading fields and device (`RUN_FIELDS`)."""
    problems = []
    if DEVICE_FIELD in m and m[DEVICE_FIELD] not in DEVICES:
        problems.append(f"device must be one of {DEVICES}, got {m[DEVICE_FIELD]!r}")
    if "time_points" in m and m["time_points"] not in READ_TIME_POINTS:
        problems.append(f"time_points must be one of {READ_TIME_POINTS}, got {m['time_points']!r}")
    if "planes" in m and m["planes"] not in PLANES:
        problems.append(f"planes must be one of {PLANES}, got {m['planes']!r}")
    for k in ("pixel_size_um", "z_step_um"):
        if k in m and not (is_number(m[k]) and m[k] > 0):
            problems.append(f"{k} must be a positive number (µm), got {m[k]!r}")
    return problems


def reading_of(m: object) -> dict:
    """The reading fields and device of a manifest (its parsed JSON) that are valid, by
    name; the others are left to its driver's check, which names them."""
    if not isinstance(m, dict):
        return {}
    return {k: m[k] for k in RUN_FIELDS if k in m and not reading_problems({k: m[k]})}


def reading_of_file(path: str | Path) -> dict:
    """`reading_of` a manifest file; none when it cannot be read as JSON, which its driver
    then reports."""
    try:
        with open(path, encoding="utf-8") as fh:
            return reading_of(json.load(fh))
    except (OSError, ValueError):
        return {}


# Depth manifests (`depth_batch`): every field a manifest, group and stack may have
# (anything else is refused).
DEPTH_FIELDS = (
    "title",
    "data_folder",
    "signal_label",
    "channel",
    "reducer",
    "n_surface",
    "surface",
    "fit_offset",
    "fit_r2_threshold",
    "parametric",
    "auc_windows_um",
    "retention_depths_um",
    "output_dir",
    "groups",
    "sweep",
    *RUN_FIELDS,
)
SURFACE_MODES = ("first_slice", "detect")
DEPTH_GROUP_FIELDS = ("name", *GROUP_COLOR_FIELDS, "background", "control", "stacks")
_DEPTH_STACK_FIELDS = ("label", "path", "role", "time_point", "series")
# The values each numeric depth field accepts.
DEPTH_BOUNDS = {
    "channel": CHANNEL_BOUND,
    "n_surface": AT_LEAST_ONE,
    "fit_r2_threshold": UNIT_INTERVAL,
}


# A run repeated at another value of one setting records it (`sweep_problems`).
SWEEP_FIELDS = ("setting", "value", "parent")


def sweep_problems(m: dict) -> list[str]:
    """Problems with a manifest's optional ``sweep`` record: a run repeated at another
    value of one setting says which setting, the value, and the run it repeats (its
    output folder), ``{"setting": "enrich", "value": 1.3, "parent": "/runs/a"}``; the
    value of a choice setting is its choice (``"li"``). It changes nothing the run
    computes; `report.write_run_config` records it."""
    if "sweep" not in m:
        return []
    sw = m["sweep"]
    if not isinstance(sw, dict):
        return [f"sweep must be an object with {', '.join(SWEEP_FIELDS)}, got {sw!r}"]
    problems = unknown_keys("sweep", sw, SWEEP_FIELDS)
    problems += [f"sweep.{k} is missing" for k in SWEEP_FIELDS if k not in sw]
    problems += not_strings(sw, ("setting", "parent"))
    if "value" in sw and not (is_number(sw["value"]) or isinstance(sw["value"], str)):
        problems.append(f"sweep.value must be a number or a choice, got {sw['value']!r}")
    return problems


def channel_problems(channel) -> list[str]:
    """Problems with a depth or domains manifest's tracer ``channel`` (an index, or null
    for the run to find it by its name)."""
    if channel is None or (is_int(channel) and CHANNEL_BOUND.accepts(channel)):
        return []
    return [f"channel must be a non-negative integer or null, got {channel!r}"]


def surface_problems(surface) -> list[str]:
    """Problems with a depth or domains manifest's ``surface`` (one of `SURFACE_MODES`)."""
    if surface in SURFACE_MODES:
        return []
    return [f"surface must be one of {SURFACE_MODES}, got {surface!r}"]


def depth_reducer_problems(surface: str, reducer: str) -> list[str]:
    """Surface detection registers each block's profile by its mean, so it works
    with the mean slice average only."""
    if surface == "detect" and reducer != "mean":
        return ["surface 'detect' supports only reducer 'mean'"]
    return []


def check_depth(m: dict) -> list[str]:
    """Problems with a depth manifest (`depth_batch`; defaults already filled), apart
    from group colours, which `depth_batch` checks with matplotlib."""
    # the removed singular window key is named with its replacement, not as unknown
    known = {k: v for k, v in m.items() if k != "auc_window_um"}
    problems = unknown_keys("manifest", known, DEPTH_FIELDS)
    if "auc_window_um" in m:
        problems.append("'auc_window_um' was removed; use 'auc_windows_um': [[z0, z1]]")
    problems += channel_problems(m["channel"]) + sweep_problems(m) + reading_problems(m)
    reducers = tuple(REDUCERS)
    if m["reducer"] not in reducers:
        problems.append(f"reducer must be one of {reducers}, got {m['reducer']!r}")
    if not is_int(m["n_surface"]) or not DEPTH_BOUNDS["n_surface"].accepts(m["n_surface"]):
        problems.append(f"n_surface must be a positive integer, got {m['n_surface']!r}")
    problems += surface_problems(m["surface"])
    problems += depth_reducer_problems(m["surface"], m["reducer"])
    problems += [
        f"{k} must be true or false, got {m[k]!r}"
        for k in ("fit_offset", "parametric")
        if not isinstance(m[k], bool)
    ]
    problems += not_strings(m, ("title", "signal_label", "output_dir", "data_folder"))
    r2 = m["fit_r2_threshold"]
    if not DEPTH_BOUNDS["fit_r2_threshold"].accepts(r2):
        problems.append(f"fit_r2_threshold must be a number in [0, 1], got {r2!r}")
    problems += window_problems(m["auc_windows_um"])
    problems += retention_problems(m.get("retention_depths_um", []))
    return problems + check_groups(
        m["groups"],
        roles=STACK_ROLES,
        group_keys=DEPTH_GROUP_FIELDS,
        stack_keys=_DEPTH_STACK_FIELDS,
    )


def retention_depths(value) -> list[float] | None:
    """``retention_depths_um`` as a list of depths (µm): a list of numbers, or text of
    numbers separated by commas (as the GUI's setting sends it; "" is none). None when it
    is neither."""
    if isinstance(value, str):
        try:
            return [float(t) for t in value.split(",") if t.strip()]
        except ValueError:
            return None
    if isinstance(value, list) and all(is_number(v) for v in value):
        return list(value)
    return None


def retention_problems(value) -> list[str]:
    """Problems with ``retention_depths_um``: distinct depths of 0 µm or more."""
    depths = retention_depths(value)
    if depths is None or any(d < 0 for d in depths) or len(set(depths)) != len(depths):
        return [
            "retention_depths_um must be distinct depths of 0 µm or more, e.g. [96, 240], "
            f"got {value!r}"
        ]
    return []


def window_problems(windows) -> list[str]:
    """Problems with ``auc_windows_um``: a list of distinct [z0, z1] pairs (µm) and/or
    "full" (windows with one label, e.g. [0, 100] and [0, 100.0], are the same)."""
    form = "a list of [z0, z1] pairs (µm) and/or 'full', e.g. [[0, 100], 'full']"
    if not isinstance(windows, list) or not windows:
        return [f"auc_windows_um must be {form}; got {windows!r}"]
    if all(is_number(w) for w in windows):
        return [f"auc_windows_um must be {form}; a single window is [{windows!r}], not {windows!r}"]
    problems = []
    for w in windows:
        if isinstance(w, str) and w.lower() == FULL_WINDOW:
            continue
        if not (isinstance(w, list) and len(w) == 2 and all(is_number(v) for v in w)):
            problems.append(
                f"auc_windows_um entry {w!r} must be 'full' or a [z0, z1] pair of "
                f"numbers; auc_windows_um is {form}"
            )
        elif not 0 <= w[0] < w[1]:
            problems.append(f"AUC window {w!r} must be [z0, z1] with 0 <= z0 < z1 (µm)")
    if problems:
        return problems
    return [
        f"AUC window {label} is given more than once; each window must be distinct"
        for label in _repeated([window_label(parse_window(w)) for w in windows])
    ]

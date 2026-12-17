"""A `viability_batch` manifest: its fields, defaults and bounds, read and checked
before any image loads (the schema is `viability_batch`'s module docstring)."""

from __future__ import annotations

import json
from pathlib import Path

from . import notes, segment
from . import viability as viab
from .colors import GROUP_COLOR_FIELDS, color_problems
from .manifest import (
    CHANNEL_BOUND,
    NON_NEGATIVE,
    POSITIVE,
    RUN_FIELDS,
    STACK_ROLES,
    check_groups,
    expand_series,
    is_int,
    not_strings,
    note_repeated_samples,
    reading_problems,
    require_groups,
    resolve_paths,
    sweep_problems,
    unknown_keys,
)

DEFAULT_SEG = {"method": viab.DEFAULT_SEG_METHOD, "min_diameter_um": viab.AREA_MIN_DIAMETER_UM}


# The manifest's ``count_method`` choices (`viability.live_dead_by_count` modes) and default.
COUNT_MODES = ("all", "auto", *viab.COUNT_METHODS)


DEFAULT_COUNT_METHOD = "all"


# Every field a manifest, group, stack and seg block may have (anything else is refused).
FIELDS = (
    "title", "data_folder", "live_channel", "dead_channel", "seg", "count_method", "depth_profile",
    "attenuation_correction", "figures", "shortcuts_2d", "output_dir", "groups", "sweep",
    *RUN_FIELDS,
)  # fmt: skip


# The opt-in switches (each off by default: the tables are then unchanged).
SWITCHES = ("depth_profile", "figures", "shortcuts_2d")


GROUP_FIELDS = ("name", *GROUP_COLOR_FIELDS, "control", "stacks")


_STACK_FIELDS = ("label", "path", "role", "time_point", "series")


SEG_FIELDS = (
    "method", "min_size", "min_diameter_um", "threshold_scale", "opening", "local_block_um",
    "bg_radius_um", *viab.LABEL_SWITCHES.values(),
)  # fmt: skip


# The values each numeric field accepts (``seg`` fields included).
BOUNDS = {
    "live_channel": CHANNEL_BOUND,
    "dead_channel": CHANNEL_BOUND,
    "min_size": NON_NEGATIVE,
    "min_diameter_um": NON_NEGATIVE,
    "threshold_scale": POSITIVE,
    "local_block_um": NON_NEGATIVE,
    "bg_radius_um": NON_NEGATIVE,
}


def load_manifest(path: Path) -> dict:
    """Read a viability manifest (see the module docstring), filling defaults and
    resolving its paths against the manifest's folder (`manifest.resolve_paths`)."""
    m = json.loads(Path(path).read_text(encoding="utf-8"))
    require_groups(m)
    m.setdefault("live_channel", None)  # None: resolved from channel names
    m.setdefault("dead_channel", None)
    m.setdefault("seg", dict(DEFAULT_SEG))
    if isinstance(m["seg"], dict) and "channel_is_labels" in m["seg"]:
        m["seg"] = _per_channel_labels(m["seg"])
    m.setdefault("count_method", DEFAULT_COUNT_METHOD)
    m.setdefault("output_dir", "viability_out")
    m = resolve_paths(m, path)
    note_repeated_samples(m)
    _validate(m)
    return expand_series(m)


def _per_channel_labels(seg: dict) -> dict:
    """``seg`` with the old single ``channel_is_labels`` as each channel's own switch, which is
    what it meant, and a note (the manifest's own ``live_is_labels`` / ``dead_is_labels`` win)."""
    notes.warn(
        "seg.channel_is_labels is read as both live_is_labels and dead_is_labels, as it was one "
        "switch for both channels; give each channel's own, so a label channel beside a "
        "photograph is measured as each is."
    )
    rest = {k: v for k, v in seg.items() if k != "channel_is_labels"}
    return {**dict.fromkeys(viab.LABEL_SWITCHES.values(), seg["channel_is_labels"]), **rest}


def _validate(m: dict) -> None:
    """Check a viability manifest before any image is loaded; raise listing every problem."""
    problems = unknown_keys("manifest", m, FIELDS) + not_strings(
        m, ("title", "data_folder", "output_dir")
    )
    problems += sweep_problems(m) + reading_problems(m)
    for key in ("live_channel", "dead_channel"):
        v = m[key]
        if v is not None and (not is_int(v) or not BOUNDS[key].accepts(v)):
            problems.append(f"{key} must be a non-negative integer, got {v!r}")
    if m["live_channel"] is not None and m["live_channel"] == m["dead_channel"]:
        problems.append(f"live_channel and dead_channel are both {m['live_channel']}")
    if m["count_method"] not in COUNT_MODES:
        problems.append(f"count_method must be one of {COUNT_MODES}, got {m['count_method']!r}")
    problems += _check_seg(m["seg"]) + _option_problems(m) + color_problems(m["groups"])
    problems += check_groups(
        m["groups"], roles=STACK_ROLES, group_keys=GROUP_FIELDS, stack_keys=_STACK_FIELDS
    )
    if problems:
        raise ValueError("invalid viability manifest:\n  - " + "\n  - ".join(problems))


def _option_problems(m: dict) -> list[str]:
    """Problems with the optional switches (`SWITCHES`) and ``attenuation_correction``."""
    problems = [
        f"{k} must be true or false, got {m[k]!r}"
        for k in SWITCHES
        if not isinstance(m.get(k, False), bool)
    ]
    ac = m.get("attenuation_correction")
    if ac is not None and ac not in viab.ATTENUATION_REFERENCES:
        problems.append(
            f"attenuation_correction must be null or one of {viab.ATTENUATION_REFERENCES}, "
            f"got {ac!r}"
        )
    return problems


def _check_seg(seg) -> list[str]:
    """Problems with the manifest's ``seg`` block (keyword arguments of `segment.binarize`)."""
    if not isinstance(seg, dict):
        return [f"seg must be an object of segmentation settings, got {seg!r}"]
    problems = unknown_keys("seg", seg, SEG_FIELDS)
    if "method" in seg and seg["method"] not in segment.METHODS:
        problems.append(f"seg.method must be one of {segment.METHODS}, got {seg['method']!r}")
    ms = seg.get("min_size", 0)
    if not is_int(ms) or not BOUNDS["min_size"].accepts(ms):
        problems.append(f"seg.min_size must be a non-negative integer, got {ms!r}")
    d = seg.get("min_diameter_um", 0)
    if not BOUNDS["min_diameter_um"].accepts(d):
        problems.append(f"seg.min_diameter_um must be a non-negative number, got {d!r}")
    for key in ("local_block_um", "bg_radius_um"):
        if not BOUNDS[key].accepts(b := seg.get(key, 0)):
            problems.append(f"seg.{key} must be a non-negative number, got {b!r}")
    if "min_size" in seg and "min_diameter_um" in seg:
        problems.append("give seg.min_size or seg.min_diameter_um, not both")
    if seg.get("opening", "ball") not in segment.OPENINGS:
        problems.append(
            f"seg.opening must be one of {tuple(segment.OPENINGS)}, got {seg['opening']!r}"
        )
    ts = seg.get("threshold_scale", 1.0)
    if not BOUNDS["threshold_scale"].accepts(ts):
        problems.append(f"seg.threshold_scale must be a positive number, got {ts!r}")
    for key in viab.LABEL_SWITCHES.values():
        if not isinstance(seg.get(key, False), bool):
            problems.append(f"seg.{key} must be true or false, got {seg[key]!r}")
    return problems

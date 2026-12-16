"""A `depth_batch` manifest: its defaults, read, checked before any image loads, and its
windows parsed (the schema is `depth_batch`'s module docstring)."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

from . import depth
from .colors import color_problems
from .manifest import check_depth, expand_series, note_repeated_samples, require_groups
from .manifest import resolve_paths, retention_depths

# The value of every optional manifest field a manifest leaves out (``output_dir``,
# "depth_output", apart: it is filled before paths are resolved).
DEFAULTS: dict[str, Any] = {
    "title": "Depth-penetration analysis",
    "signal_label": "Signal",
    "channel": None,
    "reducer": "mean",
    "n_surface": 3,
    "surface": "first_slice",
    "fit_offset": False,
    "fit_r2_threshold": depth.FIT_R2_THRESHOLD,
    "parametric": False,
    # default [0, 100] µm: no benchmark chose it (REU-5, open)
    "auc_windows_um": [[0.0, 100.0]],
    "retention_depths_um": [],
}


def load_manifest(path: Path) -> dict:
    """Read a depth manifest (see the module docstring), filling defaults, resolving
    its paths against the manifest's folder (`manifest.resolve_paths`) and parsing windows."""
    with open(path, encoding="utf-8") as fh:
        m = json.load(fh)
    require_groups(m)
    m.setdefault("output_dir", "depth_output")
    m = resolve_paths(m, path)
    note_repeated_samples(m)
    for k, v in DEFAULTS.items():
        m.setdefault(k, copy.deepcopy(v))
    _validate(m)
    m = expand_series(m)
    m["windows"] = [depth.parse_window(w) for w in m["auc_windows_um"]]
    m["retention_depths_um"] = retention_depths(m["retention_depths_um"])
    return m


def _validate(m: dict) -> None:
    """Check a depth manifest before any image is loaded; raise listing every problem."""
    problems = check_depth(m) + color_problems(m["groups"])
    if problems:
        raise ValueError("invalid depth manifest:\n  - " + "\n  - ".join(problems))

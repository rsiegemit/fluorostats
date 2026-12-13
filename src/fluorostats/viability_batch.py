"""Batch Live/Dead viability analysis for two-channel confocal stacks — manifest driven.

Turns a set of Live/Dead z-stacks (grouped by condition, e.g. culture day) into
the quantitative viability readouts the library exposes, from one JSON config:

  - **area / coverage** (``viability.live_dead_fractions`` on the intensity MIP:
    each channel is max-projected over z, then segmented): live and dead area
    fraction and area-based viability;
  - **counts** (``viability.live_dead_by_count``, ``method="all"`` by default):
    connected-component / watershed / maxima cell counts, their consensus viability
    and spread (disagreement flags a crowded regime the counting choice matters in).
    Every ``count_method`` writes the same columns (NaN / empty for what it did not
    compute; the spread is NaN when only one method ran);
  - **regime** (``viability.choose_count_method``): SNR + crowding + the method
    the heuristic would auto-pick and its reason for this stack (``regime_reason``),
    so the choice is transparent;
  - **2D-vs-3D bias** (``viability.viability_2d_vs_3d``): how much a MIP overstates
    coverage relative to the full volume. Its MIP is the projection of the 3D
    MASK (the stack is segmented in 3D, then max-projected), so ``live_frac_mip``
    is not ``live_cov_frac``, which segments the intensity MIP. Both are kept;
    `MIP_COLUMNS` (also written to run_config.json) states which column is which.
    A single-plane image has none of these (`THREE_D_COLUMNS` are NaN for it).

Coverage is a fraction in [0, 1] (``live_cov_frac``, ``dead_cov_frac``).

Everything is scale-aware: cells are counted on the surface maximum-intensity
projection (surface culture is a quasi-monolayer), and a per-FOV cell density is
reported in cells/mm^2 using the stack's own pixel calibration, so 800^2 and
1024^2 acquisitions of the same physical field are directly comparable.

Usage::

    fluorostats viability manifest.json [--output DIR] [--workers N]
    # or
    from fluorostats import viability_batch
    viability_batch.run(Path("manifest.json"))

Manifest schema (all fields except groups/stacks optional)::

    {
      "title": "...",
      "live_channel": 0,          # channel index of the live (e.g. Calcein/AF488) signal
      "dead_channel": 1,          # channel index of the dead (e.g. PI) signal; when
                                  # omitted, each is found from the file's channel
                                  # names (viability.live_dead_channels), else 0 / 1
                                  # with a warning. The names used are written to
                                  # live_channel_name / dead_channel_name.
      "seg": {"method": "otsu", "min_size": 32},   # segment.binarize kwargs: method,
                                  # min_size, threshold_scale, opening (see
                                  # "Segmentation").
      "count_method": "all",      # live_dead_by_count method: all | cc | watershed | maxima | auto
      "depth_profile": false,     # true: also write the per-depth viability tables (below)
      "attenuation_correction": null,  # "max" | "first" | "mean": scale every z slice of
                                  # both channels to that reference slice's mean
                                  # (viability.attenuation_correct) before ANY readout
                                  # is measured (CHANGES RESULTS); null = off
      "shortcuts_2d": false,      # true: also write live_frac_midplane and
                                  # live_frac_brightest (viability.shortcut_fractions),
                                  # and viability_3d/_mip/_midplane/_brightest/
                                  # _mean_slices (viability.shortcut_viability)
      "figures": false,           # true: figures/<group>_<label>_livedead.png per stack
                                  # (projections.live_dead_mip) and <measure>_box.png
                                  # per FIGURE_METRICS measure (plots.boxplot_by_condition)
      "output_dir": "viability_out",
      "groups": [
        {"name": "Day 1", "control": true,  # optional; the reference condition (recorded only)
         "color": "#5E5A54",               # optional; its box plots' colour, else the board's
         "stacks": [{"label": "Day1 #1", "path": "/abs/f.oib"}, ...]},
        {"name": "Day 5", "color": "#E25C5C",  # optional; its colour in the box plots
         "stacks": [...]}
      ]
    }

Validation is strict, as for depth manifests: any field not shown above (a stack's
``role`` apart: "primary", the default, or "aux") is refused, a group ``background``
included (viability runs subtract none), and stack labels must be unique within a group.
An ``aux`` stack is measured and written to the per-stack table but left out of the
group summary, the contrasts and the box plots.

Channels: a stack whose channel names show no live or dead dye (`viability.channel_note`,
e.g. a DAPI and far-red stack among Live/Dead stacks) has its channels taken by
position, so it may measure the wrong stains. Its ``channel_note`` column says why,
the run prints it under "Channels to check" and records it under ``channel_flags`` in
run_config.json. It stays in the statistics unless its role is ``aux``. A stack whose
live or dead channel only a laser line or colour names ("488 nm", "Red") has it by that
guess (`viability.imaged_as_only`), recorded under ``channel_guesses``; a stack with only
a nuclear stain or transmitted light left for a role is refused, asking for the channel.

A stack that cannot be read or measured (a damaged file, or one refused for its channels
as above) is skipped, not the run: the others are analysed and written as usual,
``failures.csv`` (``file``, ``condition``, ``stack``, ``error``) names each skipped stack
and why, as ``run_config.json`` does under ``failures`` (its status then "incomplete"),
and the run ends with an error naming them, as `depth_batch` does. An ``aux`` stack
(never in the statistics) that cannot be measured is only noted, under
``extra_fields_not_measured`` with the same fields: the run stays complete. A run where every
stack fails, or where none does, is unchanged: the first error, or no ``failures.csv``.
``n_slices`` records the fewest and most z slices of the stacks (1: single planes).

Outputs: ``viability_per_stack.csv`` (``group``, ``stack``, ``role``, then the
readouts), ``viability_group_summary.csv`` (mean and SEM of the primary stacks
per group), ``contrasts.csv`` (the printed statistics of every pair of groups, in
the columns of `depth_batch`'s contrasts.csv; BH-FDR across the metrics, or with
more than two groups across the metric × pair grid) and, written last,
``run_config.json`` (the manifest with its paths resolved, plus ``files_read``: the absolute paths of every stack read
and of the output folder). With ``"depth_profile": true`` two more tables are
written (`viability.viability_depth_profile`: each z slice of the 3D live and dead
masks, thresholded as the 2D-vs-3D bias is, ``seg`` settings):

  - ``viability_depth_per_stack.csv``: one row per stack and z slice — ``group``,
    ``stack``, ``z_index``, ``depth_um`` (z_index × the z-step, from slice 0),
    ``live_by_z`` and ``dead_by_z`` (area fraction of the slice, in [0, 1]) and
    ``viability_by_z`` (live / (live + dead) area; NaN on a slice with neither);
  - ``viability_depth_group.csv``: per group and depth — ``group``, ``n_stacks``,
    ``depth_um``, and ``<column>_mean`` / ``<column>_sem`` of the three columns
    above over the group's stacks (`stats.describe`; NaN ignored; SEM NaN below two
    values), each stack interpolated onto the grid `depth_tables.common_grid`
    gives (the median z-step, down to the shallowest stack's depth).

Both options are recorded in ``run_config.json``'s resolved manifest when given;
absent, a run is the same as before they existed. The output folder is created only once every stack has
been analysed, with an "incomplete" ``run_config.json`` marker that the full record
replaces. Text files are UTF-8. A run
first removes those files left by an earlier viability run in the output folder; it
refuses a folder whose run_config.json names another tool, or that holds those
names with no run_config.json, unless ``overwrite`` is set.

Relative paths (stack ``path``, ``output_dir`` and its default) resolve against the folder that
holds the manifest file, as in `depth_batch` (`manifest.resolve_path`);
``--output`` / ``output_override`` stays relative to the working directory.

Segmentation: ``seg.method`` thresholds everything, the cell counts included
(``count_seg_method`` in run_config.json). ``min_size`` differs by readout:

  - area / coverage and the 2D-vs-3D bias use ``seg.min_size``, or
    `viability.AREA_MIN_SIZE` when the ``seg`` block gives none;
  - the counts use ``seg.min_size`` when given (so the default ``seg`` block's 32
    applies to them too), else `viability.COUNT_MIN_SIZE`; the ``cc`` count then
    also drops labelled objects below `viability.COUNT_MIN_SIZE`;
  - the regime estimate (``regime_*`` columns, and ``auto``'s choice) always uses
    `viability.COUNT_MIN_SIZE`, whatever ``seg.min_size`` is.

``seg.opening`` (default ``"ball"``) is the salt-noise opening of every mask. Only
the 3D mask of the 2D-vs-3D bias depends on it beyond 2D (``"ball"`` and ``"disk"``
are the same on the projections): ``"ball"`` erases cells thinner than 3 z-slices,
so for a monolayer at a coarse z-step set ``"disk"``.
"""

from __future__ import annotations

import csv
import json
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

from .io import READ_ERRORS, frame_of, load_volume
from . import stats, stats_omnibus
from .depth_contrasts import by_group, metric_contrasts, write_contrasts_csv
from .colors import manifest_colors
from .table_stats import OMNIBUS_FILE
from .depth_tables import common_grid
from .manifest import (
    CHANNEL_BOUND,
    READING_FIELDS,
    ROLE_PRIMARY,
    STACK_ROLES,
    NON_NEGATIVE,
    POSITIVE,
    check_groups,
    is_int,
    not_strings,
    note_repeated_samples,
    reading_problems,
    require_groups,
    resolve_paths,
    sweep_problems,
    unknown_keys,
)
from . import parallel, report
from .report import safe_name
from . import segment
from . import viability as viab

DEFAULT_SEG = {"method": viab.DEFAULT_SEG_METHOD, "min_size": viab.AREA_MIN_SIZE}
# The manifest's ``count_method`` choices (`viability.live_dead_by_count` modes) and default.
COUNT_MODES = ("all", "auto", *viab.COUNT_METHODS)
DEFAULT_COUNT_METHOD = "all"
# The two maximum-intensity-projection definitions in the per-stack table.
MIP_COLUMNS = {
    "live_cov_frac": "fraction of the intensity MIP segmented live: each channel is "
    "max-projected over z, then thresholded (likewise dead_cov_frac, "
    "viability_area and the cell counts)",
    "live_frac_mip": "fraction of the MIP of the 3D live mask: the stack is "
    "thresholded in 3D, then the mask is max-projected "
    "(viability.viability_2d_vs_3d; overestimate_mip = live_frac_mip "
    "/ live_frac_3d)",
}
# Readouts that compare a stack's 3D segmentation with its 2D shortcuts (a projection, the
# middle or brightest slice): a single plane has no 3D reading to flatten, so its are NaN
# (not applicable), never a copy of its one plane (a projection "overstating" by 1.00x).
THREE_D_COLUMNS = frozenset(
    {
        "live_frac_mip",
        "live_frac_3d",
        "overestimate_mip",
        "live_frac_midplane",
        "live_frac_brightest",
        "viability_3d",
        "viability_mip",
        "viability_midplane",
        "viability_brightest",
        "viability_mean_slices",
    }
)
# Every field a manifest, group, stack and seg block may have (anything else is refused).
FIELDS = (
    "title", "live_channel", "dead_channel", "seg", "count_method", "depth_profile",
    "attenuation_correction", "figures", "shortcuts_2d", "output_dir", "groups", "sweep",
    *READING_FIELDS,
)  # fmt: skip
# The opt-in switches (each off by default: the tables are then unchanged).
SWITCHES = ("depth_profile", "figures", "shortcuts_2d")
FIGURES_DIR = "figures"
GROUP_FIELDS = ("name", "color", "control", "stacks")
_STACK_FIELDS = ("label", "path", "role", "time_point")
SEG_FIELDS = ("method", "min_size", "threshold_scale", "opening")
# The values each numeric field accepts (``seg`` fields included).
BOUNDS = {
    "live_channel": CHANNEL_BOUND,
    "dead_channel": CHANNEL_BOUND,
    "min_size": NON_NEGATIVE,
    "threshold_scale": POSITIVE,
}
# The metrics of the two-group contrast (console and contrasts.csv).
CONTRAST_METRICS = ("live_cov_frac", "live_density_permm2", "viability_area")
# The dead coverage, on the board beside those: tested in a family of its own
# (`depth_contrasts.metric_contrasts` ``secondary``), the main family's q unchanged.
SECONDARY_METRICS = ("dead_cov_frac",)
# The measures `figures` draws a box plot of, by condition: each one the run compares.
FIGURE_METRICS = (*CONTRAST_METRICS, *SECONDARY_METRICS)
# Every table a run writes, by what it holds (the GUI reads them by role).
OUTPUT_FILES = {
    "per_sample": "viability_per_stack.csv",
    "group_summary": "viability_group_summary.csv",
    "comparisons": "contrasts.csv",
    # written only with three or more groups (`stats_omnibus.write_omnibus_csv`)
    "omnibus": OMNIBUS_FILE,
    "stack_depth_profiles": "viability_depth_per_stack.csv",
    "depth_profiles": "viability_depth_group.csv",
    # written only when a stack was skipped (module docstring)
    "failures": report.FAILURES_FILE,
}
# Every file a run writes; an earlier run's copies are removed when a run starts.
_OUTPUTS = (*OUTPUT_FILES.values(), report.RUN_RECORD)
# The run record's key for the extra (aux) stacks it could not measure (module docstring).
AUX_NOT_MEASURED = "extra_fields_not_measured"
# The per-depth columns of `viability.viability_depth_profile` (depth_profile tables).
DEPTH_COLUMNS = ("live_by_z", "dead_by_z", "viability_by_z")
# The key of `analyse_stack`'s result holding the per-depth profile (depth_profile).
DEPTH_PROFILE = "depth_profile"
# The key of `analyse_stack`'s result holding the roles taken by a laser line or colour
# alone (`viability.imaged_as_only`): recorded with the run, never a table column.
IMAGED_AS_ONLY = "imaged_as_only"
# `analyse_stack`'s keys that are no per-stack table column.
_NOT_COLUMNS = (DEPTH_PROFILE, IMAGED_AS_ONLY)


def load_manifest(path: Path) -> dict:
    """Read a viability manifest (see the module docstring), filling defaults and
    resolving its paths against the manifest's folder (`manifest.resolve_paths`)."""
    m = json.loads(Path(path).read_text(encoding="utf-8"))
    require_groups(m)
    m.setdefault("live_channel", None)  # None: resolved from channel names
    m.setdefault("dead_channel", None)
    m.setdefault("seg", dict(DEFAULT_SEG))
    m.setdefault("count_method", DEFAULT_COUNT_METHOD)
    m.setdefault("output_dir", "viability_out")
    m = resolve_paths(m, path)
    note_repeated_samples(m)
    _validate(m)
    return m


def _validate(m: dict) -> None:
    """Check a viability manifest before any image is loaded; raise listing every problem."""
    problems = unknown_keys("manifest", m, FIELDS) + not_strings(m, ("title", "output_dir"))
    problems += sweep_problems(m) + reading_problems(m)
    for key in ("live_channel", "dead_channel"):
        v = m[key]
        if v is not None and (not is_int(v) or not BOUNDS[key].accepts(v)):
            problems.append(f"{key} must be a non-negative integer, got {v!r}")
    if m["live_channel"] is not None and m["live_channel"] == m["dead_channel"]:
        problems.append(f"live_channel and dead_channel are both {m['live_channel']}")
    if m["count_method"] not in COUNT_MODES:
        problems.append(f"count_method must be one of {COUNT_MODES}, got {m['count_method']!r}")
    problems += _check_seg(m["seg"]) + _option_problems(m) + _color_problems(m["groups"])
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


def _color_problems(groups) -> list[str]:
    """Problems with the groups' optional ``color`` (any matplotlib colour)."""
    from matplotlib.colors import is_color_like

    return [
        f"group {g.get('name')!r}: color {g['color']!r} is not a matplotlib colour"
        for g in groups
        if isinstance(g, dict) and g.get("color") is not None and not is_color_like(g["color"])
    ]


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
    if seg.get("opening", "ball") not in segment.OPENINGS:
        problems.append(
            f"seg.opening must be one of {tuple(segment.OPENINGS)}, got {seg['opening']!r}"
        )
    ts = seg.get("threshold_scale", 1.0)
    if not BOUNDS["threshold_scale"].accepts(ts):
        problems.append(f"seg.threshold_scale must be a positive number, got {ts!r}")
    return problems


# `live_dead_by_count` keys written under another column name; every other key is
# written as is, except ``viability`` (equals ``consensus``, not repeated).
_COUNT_COLUMNS = {
    "consensus": "viability_count_consensus",
    "spread": "viability_count_spread",
    "method_live": "count_method_live",
    "method_dead": "count_method_dead",
    "reason_live": "count_reason_live",
    "reason_dead": "count_reason_dead",
}


def _channel(plane: np.ndarray, reference: str | None) -> np.ndarray:
    """One (Z, Y, X) channel as float32, attenuation-corrected to ``reference`` when given."""
    ch = plane.astype(np.float32)
    return ch if reference is None else viab.attenuation_correct(ch, reference=reference)


def analyse_stack(path: Path, cfg: dict) -> dict:
    """All viability readouts for one two-channel stack; with ``cfg["depth_profile"]``
    also its per-depth profile under `DEPTH_PROFILE` (``depth_um`` and the
    `DEPTH_COLUMNS` arrays), and with ``cfg["attenuation_correction"]`` (a
    `viability.ATTENUATION_REFERENCES` name) both channels attenuation-corrected first."""
    vol, meta = load_volume(path)  # (C, Z, Y, X); a Frame keeps its time point
    if vol.ndim != 4:  # pragma: no cover — load_volume always canonicalises to (C,Z,Y,X)
        raise ValueError(f"{path.name}: expected 4D (C,Z,Y,X), got shape {vol.shape}")
    names = meta["channel_names"]
    li, di = viab.live_dead_channels(names, cfg["live_channel"], cfg["dead_channel"])
    live, dead = (_channel(vol[i], cfg.get("attenuation_correction")) for i in (li, di))
    seg = cfg["seg"]

    # surface culture -> analyse the maximum-intensity projection (quasi-monolayer)
    live_mip, dead_mip = live.max(0), dead.max(0)
    nz, ny, nx = live.shape
    py, px = (float(v) for v in meta.get("voxel_size_um", (1.0, 1.0, 1.0))[-2:])  # µm/pixel
    fov_mm2 = (px * nx) * (py * ny) / 1e6

    # live_dead_by_count's `method` is the COUNT mode; the threshold goes as `threshold`
    seg_count = {k: v for k, v in seg.items() if k != "method"}
    area = viab.live_dead_fractions(live_mip, dead_mip, **seg)  # area / coverage
    counts = viab.live_dead_by_count(
        live_mip,
        dead_mip,
        method=cfg["count_method"],
        threshold=seg.get("method", viab.DEFAULT_SEG_METHOD),
        **seg_count,
    )
    regime = viab.choose_count_method(live_mip, **seg)  # transparent regime
    bias = viab.viability_2d_vs_3d(live, **seg)  # MIP vs full 3D
    shortcuts = viab.shortcut_fractions(live, **seg) if cfg.get("shortcuts_2d") else None
    viabilities = viab.shortcut_viability(live, dead, **seg) if shortcuts else {}
    three_d = {
        # 2D vs full-3D coverage bias; this MIP projects the 3D mask (MIP_COLUMNS)
        "live_frac_mip": bias["live_fraction_mip"],
        "live_frac_3d": bias["live_fraction_3d"],
        "overestimate_mip": bias["overestimate_mip"],
        **(
            {
                "live_frac_midplane": shortcuts["live_fraction_midplane"],
                "live_frac_brightest": shortcuts["live_fraction_brightest"],
                **viabilities,
            }
            if shortcuts
            else {}
        ),
    }
    if nz == 1:  # one plane: not applicable (THREE_D_COLUMNS)
        three_d = dict.fromkeys(three_d, float("nan"))
    if cfg.get("figure"):  # the projections, drawn once every stack's are known
        calibrated = "x:default" not in str(meta.get("voxel_size_source", ""))
        np.savez(cfg["figure"], live=live_mip, dead=dead_mip, px=px if calibrated else np.nan)

    row = {
        "live_channel_name": names[li],
        "dead_channel_name": names[di],
        "channel_note": viab.channel_note(names, cfg["live_channel"], cfg["dead_channel"]),
        IMAGED_AS_ONLY: viab.imaged_as_only(names, cfg["live_channel"], cfg["dead_channel"]),
        "px_um": px,
        "voxel_size_source": meta.get("voxel_size_source", ""),
        "n_z": nz,
        "n_xy": nx,
        "fov_mm2": fov_mm2,
        # area / coverage on the intensity MIP (segment the projection; MIP_COLUMNS)
        "live_cov_frac": area["live_fraction"],
        "dead_cov_frac": area["dead_fraction"],
        "viability_area": area["viability"],
        **three_d,
        # regime detection (live channel)
        "regime_snr": regime["snr"],
        "regime_crowding": regime["crowding"],
        "regime_method": regime["method"],
        "regime_reason": regime["reason"],  # this stack's own reason for that method
    }
    row.update({_COUNT_COLUMNS.get(k, k): v for k, v in counts.items() if k != "viability"})
    # density from the single count, or (method "all": no single count) the CC count
    n_live_ref = counts["n_live"] if counts["n_live"] == counts["n_live"] else counts["n_live_cc"]
    row["live_density_permm2"] = n_live_ref / fov_mm2 if fov_mm2 > 0 else float("nan")
    if cfg.get("depth_profile"):
        vz = float(meta.get("voxel_size_um", (1.0, 1.0, 1.0))[0])
        prof = viab.viability_depth_profile(live, dead, **seg)
        row[DEPTH_PROFILE] = {"depth_um": np.arange(nz) * vz, **prof}
    return row


def _figure_stem(group: str, stack: dict, alone: bool = False) -> str:
    """A stack's live/dead figure file name without extension: ``<label>_livedead`` when
    the run's labels tell its stacks apart (``alone``: the figures are named as the run
    names its samples), else ``<group>_<label>_livedead``, the group left out when the
    label already starts with it ("Day 1 (1)" in "Day 1"); µ written u so a dose keeps
    its unit ("1_uM", not "1_M")."""
    label = str(stack["label"])
    named = label if alone or label.lower().startswith(group.lower()) else f"{group} {label}"
    return f"{safe_name(named.replace('µ', 'u').replace('μ', 'u'))}_livedead"


def _figure_stems(jobs: list[tuple[str, dict]]) -> list[str]:
    """Each job's `_figure_stem`, a stem that came before taking "_2", "_3", …: names in a
    script a file name cannot hold ("処理群 1", "対照组 1" both "1") never overwrite each other."""
    labels = [str(stack["label"]) for _, stack in jobs]
    alone = len(set(labels)) == len(labels)  # every label its own sample's (r15 Live/Dead A-a)
    seen: dict[str, int] = {}
    stems = []
    for group, stack in jobs:
        stem = _figure_stem(group, stack, alone)
        seen[stem] = seen.get(stem, 0) + 1
        stems.append(stem if seen[stem] == 1 else f"{stem}_{seen[stem]}")
    return stems


# A scale bar's label is this share of the image's width tall (in points), its line this
# share thick: the same look on a 800- or a 1024-pixel image.
_BAR_LABEL_SHARE = 0.03
_BAR_LINE_SHARE = 0.01
# A scale bar is about this share of the image's width, rounded down to 1, 2 or 5 × 10ⁿ µm.
_BAR_SHARE = 0.2


def _bar_um(width_um: float) -> float:
    """A scale bar's length for an image ``width_um`` wide: the longest 1, 2 or 5 × 10ⁿ µm
    within `_BAR_SHARE` of the width."""
    target = width_um * _BAR_SHARE
    power = 10.0 ** np.floor(np.log10(target))
    return max(k * power for k in (1, 2, 5) if k * power <= target)


def _livedead_figures(drawn: list[tuple[str, str]]) -> None:
    """Each ``(projections, path)`` pair's live/dead figure (`_livedead_figure`), the
    projections an `analyse_stack` ``.npz``: every figure of the run over one display range
    per channel (`projections.pooled_range`), each pixel in its stronger channel's colour."""
    from .projections import pooled_range

    def channel(name: str):
        for mips, _ in drawn:
            with np.load(mips) as f:
                yield f[name]

    levels = (pooled_range(channel("live"), len(drawn)), pooled_range(channel("dead"), len(drawn)))
    for mips, path in drawn:
        with np.load(mips) as f:
            px = float(f["px"])
            _livedead_figure(
                f["live"][None], f["dead"][None], path, None if np.isnan(px) else px, levels
            )


def _livedead_figure(
    live: np.ndarray,
    dead: np.ndarray,
    path: str,
    px_um: float | None,
    levels: tuple[tuple[float, float], tuple[float, float]] | None = None,
) -> None:
    """The stack's live/dead projection (`projections.live_dead_mip`, over ``levels`` when
    given, each pixel its stronger channel's colour) saved at ``path``: the image alone at
    its own pixels (at `pubfig.EXPORT_DPI`, the box plots' resolution), no title (the
    figures list names it) and no frame, with a scale bar sized to the image's width when
    the file gives the pixel size (``px_um``, µm per pixel)."""
    import matplotlib.pyplot as plt

    from .projections import live_dead_mip
    from .pubfig import EXPORT_DPI, apply_style, save_figure, scalebar

    dpi = EXPORT_DPI  # the run's one figure resolution, the box plots' too

    apply_style("house")
    ny, nx = live.shape[-2:]
    # made at the dpi it is saved at, so its size is whole pixels of the image
    fig = plt.figure(figsize=(nx / dpi, ny / dpi), dpi=dpi)
    ax = fig.add_axes((0.0, 0.0, 1.0, 1.0))
    live_dead_mip(live, dead, ax=ax, border=None, levels=levels, mix="max")
    ax.set_axis_off()
    if px_um:
        bar = _bar_um(nx * px_um)
        width_pt = nx / dpi * 72
        scalebar(
            ax,
            bar / px_um,
            f"{bar:g} µm",
            fontsize=_BAR_LABEL_SHARE * width_pt,
            lw=_BAR_LINE_SHARE * width_pt,
        )
    with plt.rc_context({"savefig.bbox": "standard"}):  # the image to its edges, no margin
        save_figure(fig, {Path(path): dpi})


def _box_figures(
    out: Path,
    rows: list[dict],
    groups: list[str],
    palette: dict[str, str] | None = None,
    control: str | None = None,
) -> list[Path]:
    """A box plot of each `FIGURE_METRICS` measure by condition (`plots.boxplot_by_condition`),
    each condition in its ``palette`` colour (the groups' ``color``), else the board's (the
    ``control`` grey); a share in %, as the board shows it."""
    import matplotlib.pyplot as plt

    from . import plots, pubfig

    pubfig.apply_style("house")
    df, labels = plots.as_percent(pd.DataFrame(rows), list(FIGURE_METRICS))
    paths = []
    for metric in FIGURE_METRICS:
        path = out / FIGURES_DIR / f"{metric}_box.png"
        fig = plots.boxplot_by_condition(
            df, metric, path, labels.get(metric), group_col="group", order=groups,
            palette=palette, control=control, dpi=pubfig.EXPORT_DPI,
        )  # fmt: skip
        plt.close(fig)
        paths.append(path)
    return paths


def run(
    manifest_path: Path,
    output_override: str | None = None,
    overwrite: bool = False,
    workers: int | str = 1,
) -> Path:
    """Analyse every stack in a manifest; write per-stack, group-summary and contrast
    CSVs, then ``run_config.json`` (last, replacing the "incomplete" marker).
    ``workers`` stacks are analysed at once (`parallel.resolve_workers`: a count or
    ``"auto"``); the tables are the same whatever it is.

    The output folder must be empty of its outputs or hold an earlier viability
    run's (`report.claim_output_dir`); ``overwrite`` replaces another run's files
    anyway."""
    m = load_manifest(Path(manifest_path))
    out = Path(output_override or m["output_dir"])
    # removing the earlier outputs first keeps a failed run from leaving an
    # earlier run's tables next to its "incomplete" marker; a completed run
    # writes every name again, so none is ever stale (no report.stale_notices)
    owned = [out / n for n in _OUTPUTS] + list((out / FIGURES_DIR).glob("*.png"))
    report.claim_output_dir(out, "viability", owned, overwrite)
    cfg = {k: m[k] for k in ("live_channel", "dead_channel", "seg", "count_method")}
    cfg["depth_profile"] = m.get("depth_profile", False)
    cfg["shortcuts_2d"] = m.get("shortcuts_2d", False)
    cfg["attenuation_correction"] = m.get("attenuation_correction")

    jobs = [(grp["name"], st) for grp in m["groups"] for st in grp["stacks"]]
    n_workers = parallel.resolve_workers(workers, [st["path"] for _, st in jobs])
    stems = _figure_stems(jobs)
    figures = [str(out / FIGURES_DIR / f"{s}.png") if m.get("figures") else None for s in stems]
    results = _measure(jobs, cfg, figures, n_workers)
    missed = _failures(jobs, results)
    if len(missed) == len(jobs):
        # nothing to write: the run fails as it always has, on the first stack's own error
        raise results[0]["exception"]
    # an extra field it cannot measure is only noted: it was never among the statistics
    failures = [f for f, (_, st) in missed if st.get("role", ROLE_PRIMARY) == ROLE_PRIMARY]
    aux_skipped = [f for f, (_, st) in missed if st.get("role", ROLE_PRIMARY) != ROLE_PRIMARY]
    # the stacks measured, and only theirs: a skipped stack has no row, figure or guess
    kept = [i for i, r in enumerate(results) if "error" not in r]
    jobs, results = [jobs[i] for i in kept], [results[i] for i in kept]
    stems, figures = [stems[i] for i in kept], [figures[i] for i in kept]
    rows = [
        {
            "group": g,
            "stack": st["label"],
            "role": st.get("role", ROLE_PRIMARY),
            **{k: v for k, v in r.items() if k not in _NOT_COLUMNS},
        }
        for (g, st), r in zip(jobs, results)
    ]
    primary = [r for r in rows if r["role"] == ROLE_PRIMARY]
    report.mark_output_dir(out, "viability")  # only now: a failed run leaves no new folder
    if failures:
        _write_failures(out / OUTPUT_FILES["failures"], failures)

    # per-stack CSV (load_manifest guarantees every group has stacks)
    fields = list(rows[0].keys())
    with open(out / "viability_per_stack.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)

    groups = [g["name"] for g in m["groups"]]
    report.write_group_mean_sem_csv(
        out / "viability_group_summary.csv", primary, groups, ("group", "stack", "role")
    )
    tests = contrasts(primary, groups)
    write_contrasts_csv(out / "contrasts.csv", tests)
    # with three or more groups, whether any differs at all (the board's omnibus line)
    stats_omnibus.write_omnibus_csv(
        out / OUTPUT_FILES["omnibus"], primary, CONTRAST_METRICS, secondary=SECONDARY_METRICS
    )
    if cfg["depth_profile"]:
        profiles = [
            (g, st["label"], r[DEPTH_PROFILE])
            for (g, st), r in zip(jobs, results)
            if st.get("role", ROLE_PRIMARY) == ROLE_PRIMARY
        ]
        write_depth_tables(out, profiles, groups)

    drawn = [Path(f) for f in figures if f] + (
        _box_figures(
            out,
            primary,
            groups,
            manifest_colors(m["groups"]),
            next((g["name"] for g in m["groups"] if g.get("control") is True), None),
        )
        if m.get("figures")
        else []
    )

    _print_summary(primary, groups, tests)
    flags = channel_flags(rows)
    _print_channel_flags(flags)
    count_seg = m["seg"].get("method", viab.DEFAULT_SEG_METHOD)  # counts use seg.method too
    # the stacks at once it ran with, and whether the run chose them (r15 walk-6 L20)
    auto = workers == parallel.AUTO
    params = {"manifest": Path(manifest_path), "count_seg_method": count_seg, "workers": n_workers}
    params = {**params, "workers_auto": auto}
    nested: dict = {"resolved": m, "mip_columns": MIP_COLUMNS, "files_read": _files_read(m, out)}
    if drawn:  # only a run asked for figures records them, so other records are unchanged
        nested["figures"] = [str(p.relative_to(out)) for p in drawn]
        # figures/<stem>.png per stack: the stack label each stem was made from
        nested["figure_labels"] = {s: st["label"] for s, (_, st) in zip(stems, jobs)}
    if flags:  # only a run with such stacks records them
        nested["channel_flags"] = flags
    guesses = channel_guesses(jobs, results)
    if guesses:  # only a run with such stacks records them
        nested["channel_guesses"] = guesses
    # how many z slices the stacks had: one is a single plane, measured as it is (Methods)
    slices = [int(r["n_z"]) for r in rows]
    nested["n_slices"] = {"min": min(slices), "max": max(slices)}
    if failures:  # the stacks it could not measure (failures.csv): read, never among the results
        nested["failures"] = failures
    if aux_skipped:  # extra fields it could not measure: the run is complete without them
        nested[AUX_NOT_MEASURED] = aux_skipped
        for s in aux_skipped:
            print(
                f"  NOTE {s['condition']} / {s['stack']} (extra field) not measured: {s['error']}"
            )
    report.write_run_config(
        out,
        params,
        nested=nested,
        tool="viability",
    )
    print(f"\nOutputs written to {out}/")
    if failures:
        listed = "".join(f"\n  {f['condition']}/{f['file']}: {f['error']}" for f in failures)
        raise ValueError(
            f"{len(failures)} of {len(missed) + len(rows)} file(s) could not be measured "
            f"({OUTPUT_FILES['failures']}):{listed}"
        )
    return out


def _measure(
    jobs: list[tuple[str, dict]], cfg: dict, figures: list[str | None], n_workers: int
) -> list[dict]:
    """`analyse_or_failure` of every job, ``n_workers`` at once; then each measured stack's
    figure at its ``figures`` path (`_livedead_figures`), its projections kept meanwhile in
    a scratch folder that goes when they are drawn."""
    with tempfile.TemporaryDirectory(prefix="fluorostats-") as scratch:
        mips = [str(Path(scratch) / f"{i}.npz") if f else None for i, f in enumerate(figures)]
        results = parallel.map_stacks(
            analyse_or_failure,
            [
                (frame_of(st["path"], st.get("time_point")), {**cfg, "figure": mip})
                for (_, st), mip in zip(jobs, mips)
            ],
            n_workers,
            lambda i: report.print_stack_line(jobs[i][0], jobs[i][1]["label"]),
        )
        drawn = [(a, f) for a, f, r in zip(mips, figures, results) if a and f and "error" not in r]
        if drawn:
            _livedead_figures(drawn)
    return results


def analyse_or_failure(path: Path, cfg: dict) -> dict:
    """`analyse_stack`, or ``{"error": why, "exception": e}`` for a stack that cannot be
    read or measured, so one such stack never stops the others (module docstring)."""
    try:
        return analyse_stack(path, cfg)
    except READ_ERRORS as e:
        return {"error": str(e).removeprefix(f"{Path(path).name}: "), "exception": e}


def _failures(
    jobs: list[tuple[str, dict]], results: list[dict]
) -> list[tuple[dict, tuple[str, dict]]]:
    """Each skipped stack's ``file`` (name), ``condition``, ``stack`` (label) and
    ``error``, with its job."""
    return [
        (
            {
                "file": Path(st["path"]).name,
                "condition": g,
                "stack": st["label"],
                "error": r["error"],
            },
            (g, st),
        )
        for (g, st), r in zip(jobs, results)
        if "error" in r
    ]


def _write_failures(path: Path, failures: list[dict]) -> None:
    """``failures.csv``: each skipped stack's file, condition, label and why."""
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["file", "condition", "stack", "error"])
        w.writeheader()
        w.writerows(failures)


def write_depth_tables(out: Path, profiles: list[tuple[str, str, dict]], groups: list[str]) -> None:
    """``viability_depth_per_stack.csv`` and ``viability_depth_group.csv`` (module
    docstring) from ``(group, stack, profile)`` triples, ``profile`` being
    `analyse_stack`'s `DEPTH_PROFILE` value."""
    with open(out / "viability_depth_per_stack.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["group", "stack", "z_index", "depth_um", *DEPTH_COLUMNS])
        for g, label, p in profiles:
            for i, z in enumerate(p["depth_um"]):
                w.writerow([g, label, i, f"{z:.4g}", *(f"{p[c][i]:.6g}" for c in DEPTH_COLUMNS)])
    stat_cols = [f"{c}_{s}" for c in DEPTH_COLUMNS for s in ("mean", "sem")]
    with open(out / "viability_depth_group.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["group", "n_stacks", "depth_um", *stat_cols])
        for g in groups:
            mine = [p for pg, _, p in profiles if pg == g]
            if not mine:  # every stack of the group is aux
                continue
            grid = common_grid([{**p, "max_depth_um": float(p["depth_um"][-1])} for p in mine])
            d = {
                c: stats.describe([np.interp(grid, p["depth_um"], p[c]) for p in mine], axis=0)
                for c in DEPTH_COLUMNS
            }
            for i, z in enumerate(grid):
                vals = [f"{d[c][s][i]:.6g}" for c in DEPTH_COLUMNS for s in ("mean", "sem")]
                w.writerow([g, len(mine), f"{z:.4g}", *vals])


def _files_read(m: dict, out: Path) -> dict:
    """The absolute paths a run read and wrote (manifest paths already resolved
    against the manifest's folder), as `depth_batch` records them in ``run_config.json``."""
    return {
        "stacks": [str(Path(st["path"]).resolve()) for g in m["groups"] for st in g["stacks"]],
        "output_dir": str(out.resolve()),
    }


def channel_flags(rows: list[dict]) -> list[dict]:
    """The stacks of a run whose live or dead channel no channel name identifies
    (`viability.channel_note` non-empty): ``group``, ``stack``, ``role`` and ``note``
    each. A primary one is in the means and tests; an aux one is not."""
    return [
        {"group": r["group"], "stack": r["stack"], "role": r["role"], "note": r["channel_note"]}
        for r in rows
        if r["channel_note"]
    ]


def channel_guesses(jobs: list[tuple[str, dict]], results: list[dict]) -> list[dict]:
    """The stacks of a run whose live or dead channel only a laser line or colour named
    (`viability.imaged_as_only`): ``group``, ``stack``, ``role`` and ``guessed`` (each
    such role and its channel's name) each. Not `channel_flags`: a name did show it."""
    return [
        {
            "group": g,
            "stack": st["label"],
            "role": st.get("role", ROLE_PRIMARY),
            "guessed": r[IMAGED_AS_ONLY],
        }
        for (g, st), r in zip(jobs, results)
        if r[IMAGED_AS_ONLY]
    ]


def _print_channel_flags(flags: list[dict]) -> None:
    """Say which stacks' channels may be wrong, and whether they entered the statistics."""
    if not flags:
        return
    print("\n=== Channels to check ===")
    for f in flags:
        kept = "in the means and tests" if f["role"] == ROLE_PRIMARY else "left out (aux)"
        print(f"  WARNING {f['group']} / {f['stack']}: {f['note']} ({kept})")


def _describe(rows: list[dict], group: str, metrics: list[str]) -> dict:
    """`stats.describe` of each metric over one group's stacks (arrays over ``metrics``)."""
    vals = np.array([[r[mk] for mk in metrics] for r in rows if r["group"] == group], float)
    return stats.describe(vals, axis=0)


def contrasts(rows: list[dict], groups: list[str]) -> list[dict]:
    """The group statistics of a run, as `depth_contrasts.mann_whitney_contrasts`
    rows (the contrasts.csv columns; ``window`` empty): two-sided Mann–Whitney with
    Cliff's delta on each of `CONTRAST_METRICS` for every pair of groups (NaN stacks
    dropped; a pair with an empty group is skipped), BH-FDR across the metric × pair
    grid (two groups: across the metrics). None with fewer than two groups
    (`depth_contrasts.metric_contrasts`). Then the `SECONDARY_METRICS` in their own
    family, each row naming its ``family``."""
    return metric_contrasts(rows, groups, CONTRAST_METRICS, SECONDARY_METRICS)


def _print_summary(rows: list[dict], groups: list[str], tests: list[dict]) -> None:
    print("\n=== Group means (mean +/- SEM) ===")
    key_metrics = [
        "live_cov_frac",
        "dead_cov_frac",
        "viability_area",
        "viability_count_consensus",
        "live_density_permm2",
        "overestimate_mip",
    ]
    measured = {r["group"] for r in rows}  # a group of aux stacks only has no mean
    by_group = {g: _describe(rows, g, key_metrics) for g in groups if g in measured}
    for i, mk in enumerate(key_metrics):
        if not any(d["n"][i] for d in by_group.values()):  # a 3D readout of single planes only
            continue
        parts = [
            f"{g}: {d['mean'][i]:.3g}±{d['sem'][i]:.2g} (n={int(d['n'][i])})"
            for g, d in by_group.items()
        ]
        print(f"  {mk:<26} " + "   ".join(parts))
    _print_contrast(rows, groups, tests)


def _print_contrast(rows: list[dict], groups: list[str], tests: list[dict]) -> None:
    """Print the `contrasts` rows (the same rows contrasts.csv holds)."""
    if len(groups) < 2:
        print(f"\n(group contrast skipped: {len(groups)} group(s); it needs at least two)")
        return
    title = "Two-group contrast" if len(groups) == 2 else "Contrasts of every pair of groups"
    main = [c for c in tests if c.get("family") != "secondary"]
    print(
        f"\n=== {title} (Mann–Whitney U, two-sided; Cliff's delta; BH-FDR q across these tests) ==="
    )
    _print_contrast_rows(rows, main)
    if len(main) < len(tests):
        # the analysis's own secondary measure, as the CSV and the GUI name it, never "switched on"
        apart = "measures" if len({c["metric"] for c in tests[len(main) :]}) > 1 else "measure"
        print(
            f"\n=== Secondary {apart}, tested separately; correction: {tests[-1]['correction']} ==="
        )
        _print_contrast_rows(rows, tests[len(main) :])


def _print_contrast_rows(rows: list[dict], tests: list[dict]) -> None:
    """One line per `contrasts` row: the test, its q and effect, the fold change."""
    for c in tests:
        a, b = by_group(rows, [c["group_a"], c["group_b"]], c["metric"]).values()
        fold = float(np.mean(b) / np.mean(a)) if np.mean(a) else float("nan")
        print(
            f"  {c['metric']:<26} {c['group_a']} vs {c['group_b']}: U={c['U']:.0f}, "
            f"p={stats.stat_text(c['p'], 4, 'g')}, q={stats.stat_text(c['q'], 4, 'g')}, delta={c['cliffs_delta']:+.2f}, "
            f"fold={fold:.2f}x (n={c['n_a']},{c['n_b']})"
        )

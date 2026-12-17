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
    the heuristic would auto-pick and why (``regime_reason``);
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
      "seg": {"method": "otsu", "min_diameter_um": 6.8},  # segment.binarize kwargs:
                                  # method, min_diameter_um (µm) or min_size
                                  # (pixels), threshold_scale, opening (see
                                  # "Segmentation"), local_block_um (µm, 0 = off: a
                                  # local threshold too, `segment.binarize`'s
                                  # local_block at the stack's voxel size),
                                  # bg_radius_um (µm, 0 = off: a white top-hat of
                                  # about that radius before thresholding),
                                  # live_is_labels and dead_is_labels
                                  # (true: that channel is a label or class image, every
                                  # value above 0 is a cell and each id is one cell
                                  # counted; the old single channel_is_labels is read as
                                  # both, with a note).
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
(``count_seg_method`` in run_config.json). ``seg.min_diameter_um`` (the default
``seg`` block's `viability.AREA_MIN_DIAMETER_UM`), in place of ``min_size``, is a size
in the sample: each stack turns it into ``min_size``, the pixels
of a disk of that diameter at the stack's pixel size (`resolved_seg`; an uncalibrated
stack takes `viability.AREA_MIN_SIZE`), so the same cells are kept at any magnification;
the 3D masks drop objects of fewer voxels than that too. Every stack records the pixels
used as ``min_size_px``, and a note (``size_limit``) says when they removed most of a
channel's signal on the projection. ``min_size`` then differs by readout:

  - area / coverage and the 2D-vs-3D bias use ``seg.min_size``, or
    `viability.AREA_MIN_SIZE` when the ``seg`` block gives none;
  - the counts use ``seg.min_size`` when given (so the default ``seg`` block's size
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
import math
import tempfile
from typing import Any
from pathlib import Path

import numpy as np

from .io import axis_sources, frame_of, load_volume_or_image
from . import stats_omnibus
from .depth_contrasts import metric_contrasts, write_contrasts_csv
from .colors import manifest_colors
from .manifest import ROLE_PRIMARY, STACK_ROLES  # noqa: F401  (STACK_ROLES: read from here)
from . import notes, parallel, report
from . import viability as viab
from . import preprocess, segment
from .cli_measure import note_um_in_pixels
from .segment import SIZE_LIMIT_KEPT
from .viability_manifest import (  # re-exported: the GUI and tests read them from here
    BOUNDS,  # noqa: F401
    COUNT_MODES,  # noqa: F401
    DEFAULT_COUNT_METHOD,  # noqa: F401
    DEFAULT_SEG,  # noqa: F401
    FIELDS,  # noqa: F401
    GROUP_FIELDS,  # noqa: F401
    SEG_FIELDS,  # noqa: F401
    SWITCHES,  # noqa: F401
    load_manifest,
)
from .viability_report import (  # re-exported: the run's side tables and console summary
    DEPTH_COLUMNS,  # noqa: F401
    IMAGED_AS_ONLY,
    channel_flags,
    channel_guesses,
    print_channel_flags,
    print_summary,
    write_depth_tables,
)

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
FIGURES_DIR = "figures"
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
    "omnibus": report.OMNIBUS_FILE,
    "stack_depth_profiles": "viability_depth_per_stack.csv",
    "depth_profiles": "viability_depth_group.csv",
    # written only when a stack was skipped (module docstring)
    "failures": report.FAILURES_FILE,
}
# Every file a run writes; an earlier run's copies are removed when a run starts.
_OUTPUTS = (*OUTPUT_FILES.values(), report.RUN_RECORD)
# The run record's key for the extra (aux) stacks it could not measure (module docstring).
AUX_NOT_MEASURED = "extra_fields_not_measured"
# The key of `analyse_stack`'s result holding the per-depth profile (depth_profile).
DEPTH_PROFILE = "depth_profile"
# `analyse_stack`'s keys that are no per-stack table column.
_NOT_COLUMNS = (DEPTH_PROFILE, IMAGED_AS_ONLY)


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
    `viability.ATTENUATION_REFERENCES` name) both channels attenuation-corrected first.
    Its notes on the data name the file (and its time point), so a run counts files."""
    with notes.about(path):
        return _analyse_stack(path, cfg)


def _analyse_stack(path: Path, cfg: dict) -> dict:
    vol, meta = load_volume_or_image(path)  # (C, Z, Y, X); a Frame keeps its time point
    if vol.ndim != 4:  # pragma: no cover — load_volume always canonicalises to (C,Z,Y,X)
        raise ValueError(f"{path.name}: expected 4D (C,Z,Y,X), got shape {vol.shape}")
    names = meta["channel_names"]
    li, di = viab.live_dead_channels(names, cfg["live_channel"], cfg["dead_channel"])
    live, dead = (_channel(vol[i], cfg.get("attenuation_correction")) for i in (li, di))
    note_um_in_pixels(meta, cfg["seg"], "seg", viab.AREA_MIN_SIZE)
    seg = resolved_seg(cfg["seg"], meta)

    # surface culture -> analyse the maximum-intensity projection (quasi-monolayer)
    live_mip, dead_mip = live.max(0), dead.max(0)
    nz, ny, nx = live.shape
    py, px = (float(v) for v in meta["voxel_size_um"][-2:])  # µm/pixel
    fov_mm2 = (px * nx) * (py * ny) / 1e6

    # live_dead_by_count's `method` is the COUNT mode; the threshold goes as `threshold`
    seg_count = {k: v for k, v in seg.items() if k != "method"}
    area = viab.live_dead_fractions(live_mip, dead_mip, **seg)  # area / coverage
    _note_size_limit(live_mip, dead_mip, seg, area, py * px, meta)
    counts = viab.live_dead_by_count(
        live_mip,
        dead_mip,
        method=cfg["count_method"],
        threshold=seg.get("method", viab.DEFAULT_SEG_METHOD),
        sampling=(py, px),
        **seg_count,
    )
    regime = viab.choose_count_method(
        live_mip, (py, px), **viab.channel_seg(seg, "live")
    )  # transparent regime
    three_d = _three_d_readouts(live, dead, seg, cfg.get("shortcuts_2d", False))
    if cfg.get("figure"):  # the projections, drawn once every stack's are known
        calibrated = axis_sources(meta).get("x") != "default"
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
        "min_size_px": seg.get("min_size", viab.AREA_MIN_SIZE),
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
        vz = float(meta["voxel_size_um"][0])
        prof = viab.viability_depth_profile(live, dead, **seg)
        row[DEPTH_PROFILE] = {"depth_um": np.arange(nz) * vz, **prof}
    return row


def _note_size_limit(
    live_mip, dead_mip, seg: dict, area: dict, px_area_um2: float, meta: dict
) -> None:
    """Note (``size_limit``) when the size limit removed most of the live or dead signal of
    the projections: at a low magnification a whole cell is fewer pixels than the limit.
    On a stack whose ``meta`` gives its pixel size, its size in the sample is recorded too
    (``across_um``)."""
    whole = viab.live_dead_fractions(live_mip, dead_mip, **{**seg, "min_size": 0})
    kept = SIZE_LIMIT_KEPT
    lost = [c for c in ("live", "dead") if area[f"{c}_fraction"] < kept * whole[f"{c}_fraction"]]
    if not lost:
        return
    n = seg.get("min_size", viab.AREA_MIN_SIZE)
    across = 2 * math.sqrt(n * px_area_um2 / math.pi)
    in_sample: dict[str, Any] = {}
    if axis_sources(meta).get("x") != "default":
        in_sample["across_um"] = round(across, 1)
    notes.note(
        f"objects under {n} px ({across:.1f} µm across at this pixel size) were dropped, and "
        f"that removed most of the {' and '.join(lost)} signal; if the cells are that small "
        "here (a low magnification), set seg.min_diameter_um to a size in the sample or a "
        "smaller min_size.",
        "size_limit",
        min_size_px=n,
        channels=lost,
        **in_sample,
    )


def resolved_seg(seg: dict, meta: dict) -> dict:
    """``seg`` with ``local_block_um`` turned into `segment.binarize`'s ``local_block``
    (voxels per (z, y, x) axis at the stack's voxel size, `segment.local_block`),
    ``bg_radius_um`` into `viability`'s ``bg_radius`` (pixels on y and x,
    `preprocess.background_radii`; both dropped at 0) and ``min_diameter_um`` into
    ``min_size``: the pixels of a disk of
    that diameter at the stack's y/x pixel size (``meta``), so a cell is kept or dropped
    by its size in the sample whatever the magnification. An uncalibrated stack takes
    `viability.AREA_MIN_SIZE` pixels; a ``seg`` without ``min_diameter_um`` is returned as is."""
    for key, resolve, name in (
        ("local_block_um", segment.local_block, "local_block"),
        ("bg_radius_um", preprocess.background_radii, "bg_radius"),
    ):
        if key in seg:
            size = seg[key]
            seg = {k: v for k, v in seg.items() if k != key}
            vs = tuple(float(v) for v in meta["voxel_size_um"]) if size > 0 else ()
            seg = {**seg, name: resolve(size, vs)} if size > 0 else seg
    if "min_diameter_um" not in seg:
        return seg
    rest = {k: v for k, v in seg.items() if k != "min_diameter_um"}
    if axis_sources(meta).get("x") == "default":
        return {**rest, "min_size": viab.AREA_MIN_SIZE}
    py, px = (float(v) for v in meta["voxel_size_um"][-2:])
    return {**rest, "min_size": round(math.pi * (seg["min_diameter_um"] / 2) ** 2 / (py * px))}


def _three_d_readouts(live: np.ndarray, dead: np.ndarray, seg: dict, shortcuts_2d: bool) -> dict:
    """How the 2D projection (and with ``shortcuts_2d`` the middle and brightest slice)
    compares with the full 3D segmentation; NaN (not applicable) for a single plane
    (`THREE_D_COLUMNS`)."""
    bias = viab.viability_2d_vs_3d(live, **seg)  # MIP vs full 3D
    shortcuts = viab.shortcut_fractions(live, **seg) if shortcuts_2d else None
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
    if live.shape[0] == 1:  # one plane: not applicable (THREE_D_COLUMNS)
        return dict.fromkeys(three_d, float("nan"))
    return three_d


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
    cfg.update({k: m.get(k, False) for k in ("depth_profile", "shortcuts_2d")})
    cfg["attenuation_correction"] = m.get("attenuation_correction")
    jobs = [(grp["name"], st) for grp in m["groups"] for st in grp["stacks"]]
    n_workers = parallel.resolve_workers(workers, [st["path"] for _, st in jobs])
    stems = report.figure_stems([(g, st["label"]) for g, st in jobs], "_livedead")
    figures = [str(out / FIGURES_DIR / f"{s}.png") if m.get("figures") else None for s in stems]
    results = _measure(jobs, cfg, figures, n_workers)
    missed = _failures(jobs, results)
    if len(missed) == len(jobs):
        # nothing to write: the run fails on the first stack's own error, with the way out
        raise report.all_failed(results[0]["exception"], [f for f, _ in missed])
    # an extra field it cannot measure is only noted: it was never among the statistics
    failures = [f for f, (_, st) in missed if st.get("role", ROLE_PRIMARY) == ROLE_PRIMARY]
    aux_skipped = [f for f, (_, st) in missed if st.get("role", ROLE_PRIMARY) != ROLE_PRIMARY]
    # the stacks measured, and only theirs: a skipped stack has no row, figure or guess
    kept = [i for i, r in enumerate(results) if "error" not in r]
    jobs, results = [jobs[i] for i in kept], [results[i] for i in kept]
    stems, figures = [stems[i] for i in kept], [figures[i] for i in kept]
    rows = [
        {"group": g, "stack": st["label"], "role": st.get("role", ROLE_PRIMARY),
         **{k: v for k, v in r.items() if k not in _NOT_COLUMNS}}
        for (g, st), r in zip(jobs, results)
    ]  # fmt: skip
    primary = [r for r in rows if r["role"] == ROLE_PRIMARY]
    # the summary, tests and box plots read the stacks as a run that mixes units leaves them
    primary = report.without_unit_measures(
        primary, [report.missing_axes(r["voxel_size_source"]) for r in primary]
    )
    report.mark_output_dir(out, "viability")  # only now: a failed run leaves no new folder
    if failures:
        report.write_failures(out / OUTPUT_FILES["failures"], failures)
    groups = [g["name"] for g in m["groups"]]
    tests = _write_tables(out, groups, rows, primary, jobs, results, cfg["depth_profile"])
    drawn = [Path(f) for f in figures if f] + (
        _box_figures(m, out, primary) if m.get("figures") else []
    )
    print_summary(primary, groups, tests)
    flags = channel_flags(rows)
    print_channel_flags(flags)
    count_seg = m["seg"].get("method", viab.DEFAULT_SEG_METHOD)  # counts use seg.method too
    params = {"manifest": Path(manifest_path), "count_seg_method": count_seg, "workers": n_workers}
    params["workers_auto"] = workers == parallel.AUTO  # whether the run chose that count
    nested = _record(m, out, rows, (jobs, results, stems), drawn, flags)
    if failures:  # the stacks it could not measure (failures.csv): read, never among the results
        nested["failures"] = failures
    if aux_skipped:  # extra fields it could not measure: the run is complete without them
        nested[AUX_NOT_MEASURED] = aux_skipped
        for s in aux_skipped:
            print(
                f"  NOTE {s['condition']} / {s['stack']} (extra field) not measured: {s['error']}"
            )
    report.write_run_config(out, params, nested=nested, tool="viability")
    print(f"\nOutputs written to {out}/")
    if failures:
        raise ValueError(report.failures_error(failures, len(missed) + len(rows)))
    return out


def _write_tables(
    out: Path,
    groups: list[str],
    rows: list[dict],
    primary: list[dict],
    jobs: list[tuple[str, dict]],
    results: list[dict],
    depth_profile: bool,
) -> list[dict]:
    """The per-stack table of the measured stacks ``rows``, the group-summary, contrast and
    omnibus tables of their ``primary`` ones (and with ``depth_profile`` the depth tables);
    returns the contrasts."""
    # load_manifest guarantees every group has stacks
    with open(out / OUTPUT_FILES["per_sample"], "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    report.write_group_mean_sem_csv(
        out / OUTPUT_FILES["group_summary"],
        primary,
        groups,
        ("group", "stack", "role", "min_size_px"),  # a setting, not a measure
    )
    tests = contrasts(primary, groups)
    write_contrasts_csv(out / OUTPUT_FILES["comparisons"], tests)
    # with three or more groups, whether any differs at all (the board's omnibus line)
    stats_omnibus.write_omnibus_csv(
        out / OUTPUT_FILES["omnibus"], primary, CONTRAST_METRICS, secondary=SECONDARY_METRICS
    )
    if depth_profile:
        profiles = [
            (g, st["label"], r[DEPTH_PROFILE])
            for (g, st), r in zip(jobs, results)
            if st.get("role", ROLE_PRIMARY) == ROLE_PRIMARY
        ]
        write_depth_tables(out, profiles, groups)
    return tests


def _box_figures(m: dict, out: Path, primary: list[dict]) -> list[Path]:
    """The run's box plots (`viability_figures.box_figures`) of the `FIGURE_METRICS`, in
    the groups' colours and order, the control named."""
    from .viability_figures import box_figures  # matplotlib only when asked

    groups = [g["name"] for g in m["groups"]]
    control = next((g["name"] for g in m["groups"] if g.get("control") is True), None)
    colors = manifest_colors(m["groups"])
    return box_figures(out / FIGURES_DIR, primary, groups, FIGURE_METRICS, colors, control)


def _record(m: dict, out: Path, rows: list[dict], measured: tuple, drawn, flags) -> dict:
    """The run record's facts beyond its settings: what it read, the rows its contrasts
    tested, its figures and their labels, the channel flags and guesses, the slices; each
    optional fact only when the run has it, so other records are unchanged. ``measured``
    is the measured stacks' ``(jobs, results, figure stems)``."""
    jobs, results, stems = measured
    nested: dict = {"resolved": m, "mip_columns": MIP_COLUMNS, "files_read": _files_read(m, out)}
    nested.update(report.contrast_rows(OUTPUT_FILES["per_sample"], [report.PRIMARY_ROWS]))
    if drawn:
        nested["figures"] = [str(p.relative_to(out)) for p in drawn]
        # figures/<stem>.png per stack: the stack label each stem was made from
        nested["figure_labels"] = {s: st["label"] for s, (_, st) in zip(stems, jobs)}
    if flags:
        nested["channel_flags"] = flags
    guesses = channel_guesses(jobs, results)
    if guesses:
        nested["channel_guesses"] = guesses
    # how many z slices the stacks had: one is a single plane, measured as it is (Methods)
    slices = [int(r["n_z"]) for r in rows]
    nested["n_slices"] = {"min": min(slices), "max": max(slices)}
    return nested


def _measure(
    jobs: list[tuple[str, dict]], cfg: dict, figures: list[str | None], n_workers: int
) -> list[dict]:
    """`report.measure_or_failure` of `analyse_stack` for every job, ``n_workers`` at
    once; then each measured stack's figure at its ``figures`` path
    (`viability_figures.livedead_figures`), its projections kept meanwhile in a scratch
    folder that goes when they are drawn."""
    with tempfile.TemporaryDirectory(prefix="fluorostats-") as scratch:
        mips = [str(Path(scratch) / f"{i}.npz") if f else None for i, f in enumerate(figures)]
        results = parallel.map_stacks(
            report.measure_or_failure,
            [
                (
                    analyse_stack,
                    frame_of(st["path"], st.get("time_point"), st.get("series")),
                    {**cfg, "figure": mip},
                )
                for (_, st), mip in zip(jobs, mips)
            ],
            n_workers,
            lambda i: report.print_stack_line(jobs[i][0], jobs[i][1]["label"]),
        )
        drawn = [(a, f) for a, f, r in zip(mips, figures, results) if a and f and "error" not in r]
        if drawn:
            from .viability_figures import livedead_figures  # matplotlib only when asked

            livedead_figures(drawn)
    return results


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


def _files_read(m: dict, out: Path) -> dict:
    """The absolute paths a run read and wrote (manifest paths already resolved
    against the manifest's folder), as `depth_batch` records them in ``run_config.json``."""
    return {
        "stacks": [str(Path(st["path"]).resolve()) for g in m["groups"] for st in g["stacks"]],
        "output_dir": str(out.resolve()),
    }


def contrasts(rows: list[dict], groups: list[str]) -> list[dict]:
    """The group statistics of a run, as `depth_contrasts.mann_whitney_contrasts`
    rows (the contrasts.csv columns; ``window`` empty): two-sided Mann–Whitney with
    Cliff's delta on each of `CONTRAST_METRICS` for every pair of groups (NaN stacks
    dropped; a pair with an empty group is skipped), BH-FDR across the metric × pair
    grid (two groups: across the metrics). None with fewer than two groups
    (`depth_contrasts.metric_contrasts`). Then the `SECONDARY_METRICS` in their own
    family, each row naming its ``family``."""
    return metric_contrasts(rows, groups, CONTRAST_METRICS, SECONDARY_METRICS)

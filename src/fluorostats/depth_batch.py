"""Batch depth-penetration analysis for confocal z-stacks — manifest driven.

Turns a set of z-stacks (grouped by condition) into the quantitative
outputs needed to compare how far a fluorescent probe penetrates a
material: background-subtracted mean intensity vs depth, surface-
normalised intensity vs depth, and area-under-curve over one or more
physical depth windows. Writes tidy CSVs (ready for Prism/replotting) and
publication figures.

This is the batch orchestration layer over :mod:`fluorostats.depth` (the
pure per-stack functions). Nothing here is specific to any one experiment:
all inputs — file paths, grouping, channel, background blanks,
normalisation slices, AUC windows — come from a JSON manifest, so the same
tool serves any probe-penetration / permeability study. With two or more
groups, the Mann–Whitney contrasts of every pair of groups (normalised AUC per
window, BH-corrected across windows — with more than two groups across the
window × pair grid — and λ) are printed and written to ``contrasts.csv``
(:mod:`fluorostats.depth_contrasts`).

Run it from the command line::

    fluorostats depth <manifest.json> [--output DIR] [--workers N]

or from Python::

    from fluorostats.depth_batch import run
    run("manifest.json")

Manifest schema (all fields except groups/stacks are optional)::

    {
      "title": "FITC-dextran 2000 kDa penetration",
      "signal_label": "FITC-dextran",  # probe/signal name on figure axes/titles (default "Signal")
      "channel": null,             # the dye's channel; null: by its name (dyes.json)
      "reducer": "mean",           # "mean" | "median" (per-slice spatial stat)
      "n_surface": 3,              # slices averaged for surface normalisation
      "surface": "first_slice",    # "first_slice" | "detect" (see below)
      "fit_offset": false,         # true → 3-parameter exp fit with additive floor
      "fit_r2_threshold": 0.85,    # minimum R² for fit_ok (default depth.FIT_R2_THRESHOLD)
      "parametric": false,         # true → also print Welch t-tests (Mann–Whitney always)
      "auc_windows_um": [[0, 100], [0, 200], "full"],  # one or more windows
      "retention_depths_um": [],   # opt-in: [240] adds retention_240um, the normalised
                                   # profile at 240 µm (NaN past the stack); text "96, 240" too
      "output_dir": "results/permeability",
      "groups": [
        {
          "name": "Control",
          "color": "#3F6AB3",              # optional; else the board's (control grey)
          "background": "/path/blank.oib",  # optional no-fluo control
          "control": true,                  # optional; the reference condition (grey on the figures)
          "stacks": [
            {"label": "Control 1", "path": "/path/a.oib"},
            {"label": "Control 2", "path": "/path/b.oib"},
            {"label": "Control short", "path": "/path/c.oib", "role": "aux"}
          ]
        }
      ]
    }

``surface`` says where depth 0 is. ``"first_slice"`` (default) takes slice 0
as the sample surface. ``"detect"`` finds the surface per (y, x) block
(`surface.surface_map`, on the stack minus the blank's mean level) and
re-indexes every voxel by its depth below the local surface
(`surface.surface_registered_profile`; depth 0 is the first slice fully below
the half-maximum surface slice), for stacks that start above the sample or
image a tilted surface; the blank's mean level is then subtracted
as a scalar, and only ``reducer: "mean"`` is supported. Either way
``auc_per_stack.csv`` records ``surface_mode``, the median detected surface
depth ``surface_offset_um`` and ``surface_censored_fraction`` (columns
whose surface is at or above slice 0) — blank in ``"first_slice"`` mode.

``auc_windows_um`` accepts ``[z0, z1]`` pairs and/or the string ``"full"``
(each stack's entire acquired range); the singular ``auc_window_um`` was removed
and is refused. ``role`` defaults to ``"primary"``; ``aux``
stacks are exported and drawn faintly but excluded from the group mean/SEM
curves and AUC statistics, so short or differently-acquired stacks can ride
along without biasing the matched comparison.

Relative paths (stack ``path``, ``background``, ``output_dir``, whose default is
``depth_output``) resolve against the folder that holds the manifest file, not the
working directory (`manifest.resolve_path`); a relative path found only relative to
the working directory is refused, naming both places. ``--output`` / ``output_override``
is not a manifest value and stays relative to the working directory.

A stack that cannot be read or analysed (a damaged file, a profile with no
signal at its surface) is skipped, not the run: the others are analysed and
written as usual, ``failures.csv`` (``file``, ``condition``, ``stack``,
``error``) names each skipped stack and why, as ``run_config.json`` does under
``failures`` (its ``files_read`` lists every file read, these too), and the run then
ends with an error naming them (exit status 1, as quant3d's). A run where every stack fails, or
where none does, is unchanged: the first error, or no ``failures.csv``.
"""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import numpy as np

from . import depth, depth_blanks, depth_figures, fit_defaults, notes, parallel, preprocess
from . import plane_sequence, stats, surface
from .io import axis_sources, frame_of, length_unit, load_volume
from .manifest import ROLE_PRIMARY
from . import depth_run_figures, pubfig, report
from .depth_manifest import DEFAULTS, load_manifest  # re-exported: the GUI reads them here
from .depth_contrasts import contrasts, print_auc_summary, print_lambda_summary, write_contrasts_csv
from .depth_contrasts import write_omnibus_csv
from .depth_tables import (
    aggregate_group,
    write_auc_csv,
    write_group_summary_csv,
    write_profiles_csv,
)

__all__ = [
    "load_manifest",
    "load_blank",
    "load_blanks",
    "analyse_stack",
    "analyse_volume",
    "aggregate_group",
    "run",
    "write_profiles_csv",
    "write_auc_csv",
    "write_group_summary_csv",
    "DEFAULTS",
]

# Every table a run writes, by what it holds (the GUI reads them by role).
OUTPUT_FILES = {
    "stack_profiles": "depth_profiles_long.csv",
    "per_sample": "auc_per_stack.csv",
    "profiles": "group_depth_summary.csv",
    "comparisons": "contrasts.csv",
    # written only with three or more groups (`depth_contrasts.write_omnibus_csv`)
    "omnibus": report.OMNIBUS_FILE,
    # written only when a stack was skipped (module docstring)
    "failures": report.FAILURES_FILE,
}


# ---------------------------------------------------------------------------
# Core per-stack computation
# ---------------------------------------------------------------------------


def _calibration(vol: np.ndarray, meta: dict, cfg: dict, name: str) -> tuple[float, str, int]:
    """The z-step (µm), where the calibration came from and the dye channel: ``cfg``'s,
    checked to exist, or, left to the run (None), the one its names show
    (`preprocess.green_channel_index`, which says a choice by position)."""
    ch = cfg["channel"]
    if ch is None:
        ch = preprocess.green_channel_index(list(meta.get("channel_names") or []), vol.shape[0])
    elif ch >= vol.shape[0]:
        raise ValueError(
            f"{name}: channel {ch} is out of range; the stack has {vol.shape[0]} channel(s)"
        )
    return float(meta["voxel_size_um"][0]), meta.get("voxel_size_source", ""), ch


def _non_negative(vol: np.ndarray, name: str) -> np.ndarray:
    """``vol`` with values below zero (signed data, e.g. already background-subtracted)
    set to 0, said in the run's notes: a depth profile is an intensity, and a surface
    below zero cannot be normalised to. Unsigned data are returned as they are."""
    if vol.dtype.kind == "u" or not (vol < 0).any():
        return vol
    share = np.count_nonzero(vol < 0) / vol.size
    notes.note(
        f"{name}: {share:.1%} of the voxels are below zero (signed data); they were set to 0 "
        "for the depth profile.",
        "negative",
    )
    return np.clip(vol, 0, None)


def _load_profile(path: Path, cfg: dict) -> tuple[depth.DepthProfile, float, str]:
    """Load a stack: raw depth profile, z-step (µm) and where the calibration came from."""
    with notes.about(Path(path)):
        vol, meta = load_volume(path)
        vol = _non_negative(vol, Path(path).name)
    vz, source, ch = _calibration(vol, meta, cfg, Path(path).name)
    prof = depth.intensity_depth_profile(vol, vz, channel=ch, reducer=cfg["reducer"])
    return prof, vz, source


def _registered_profile(
    vol: np.ndarray, vz: float, name: str, blank: depth.DepthProfile | None, ch: int
):
    """Surface-registered raw profile (``surface: "detect"``) of channel ``ch``, the
    scalar blank level to subtract from it and the surface QC values."""
    plane = vol[ch].astype(np.float32)
    level = float(np.mean(blank.mean)) if blank is not None else 0.0
    try:
        smap = surface.surface_map(plane - level)
        raw = surface.surface_registered_profile(
            plane, smap.z_index, vz, exclude=smap.no_sample, skip_surface_slice=True
        )
    except ValueError as e:
        raise ValueError(f"{name}: {e}") from e
    qc = {
        "surface_offset_um": float(np.median(smap.z_index[~smap.no_sample]) * vz),
        "surface_censored_fraction": smap.censored_fraction,
    }
    return raw, level, qc


def analyse_stack(path: Path, blank: depth.DepthProfile | None, cfg: dict) -> dict:
    """Load one stack and compute raw/subtracted/normalised profiles + AUC + penetration (λ) fit."""
    with notes.about(path):  # its notes on the data name the file (and its time point)
        vol, meta = load_volume(path)
        return analyse_volume(vol, meta, blank, cfg, Path(path).name)


def _window_aucs(
    depth_um: np.ndarray,
    absolute: np.ndarray,
    normalized: np.ndarray,
    windows: list,
    name: str,
    n_reference: int = 1,
    unit: str = "µm",
) -> dict:
    """Absolute and normalised AUC per depth window, with the depth each window
    actually covers; a window reaching past the stack is warned about, its depths in
    ``unit`` (`io.length_unit`: px or slices for a stack with no z-step). A window ending
    within the first ``n_reference`` slices (those the profile is normalised to) has
    no normalised AUC: it would measure the reference itself, the same for every stack."""
    max_depth = float(depth_um[-1])
    reference_end = float(depth_um[min(n_reference, depth_um.size) - 1])
    auc = {}
    for w in windows:
        z0, z1 = depth.window_bounds(w, max_depth)
        covered = max(min(z1, max_depth) - z0, 0.0)
        inside_reference = z1 <= reference_end
        if inside_reference:
            notes.warn(
                f"{name}: AUC window {depth.window_title(w)} ends within the first "
                f"{n_reference} slices ({reference_end:g} µm), which every profile is "
                "normalised to: its normalised AUC would be the window's width for every "
                "stack, so it is left empty (choose a window ending deeper).",
                RuntimeWarning,
                stacklevel=3,
            )
        if z1 > max_depth:
            notes.warn(
                depth_figures.in_unit(
                    f"{name}: AUC window {depth.window_title(w)} reaches past the "
                    f"stack's {max_depth:g} µm; only {covered:g} µm of it is covered, so "
                    "its area is not comparable with deeper stacks (the per-stack table "
                    "records the depth each stack covers).",
                    unit,
                ),
                RuntimeWarning,
                stacklevel=3,
            )
        auc[depth.window_label(w)] = {
            "absolute": depth.auc_depth(depth_um, absolute, z_min=z0, z_max=z1),
            "normalized": float("nan")
            if inside_reference
            else depth.auc_depth(depth_um, normalized, z_min=z0, z_max=z1),
            "covered_um": float(covered),
            "width_um": float(z1 - z0),
            # the slices that left its normalised AUC empty, for the contrasts' reason (0: it has one)
            "inside_reference_slices": n_reference if inside_reference else 0,
        }
    return auc


def analyse_volume(
    vol: np.ndarray, meta: dict, blank: depth.DepthProfile | None, cfg: dict, name: str
) -> dict:
    """`analyse_stack` on an already loaded (C, Z, Y, X) volume and its metadata
    (``name`` labels errors and warnings); ``vol`` is not modified (values below zero
    are taken as 0, `_non_negative`). A volume of one z-slice (a 2D image, or planes
    read as channels) is a ValueError, said as quant3d says it."""
    plane_sequence.refuse_single_plane(vol, name, "dye penetration")
    vol = _non_negative(vol, name)
    vz, vz_source, ch = _calibration(vol, meta, cfg, name)
    blank_yx = depth_blanks.blank_size(blank, vol)
    mode = cfg.get("surface", "first_slice")
    if mode == "detect":
        raw, blank, qc = _registered_profile(vol, vz, name, blank, ch)
    else:
        raw = depth.intensity_depth_profile(vol, vz, channel=ch, reducer=cfg["reducer"])
        qc = {
            "surface_offset_um": None,
            "surface_censored_fraction": None,
            "starts_above_surface": depth.starts_above_surface(raw.mean),
        }
    need = 3 if cfg["fit_offset"] else 2
    if raw.depth_um.size < need:
        raise ValueError(
            f"{name}: has {raw.depth_um.size} z-slice(s); the λ fit "
            f"needs at least {need} (3 with fit_offset)"
        )
    blank_depth = depth_blanks.blank_reach_um(blank, raw, name)
    subtracted = depth.subtract_background(raw, blank) if blank is not None else raw
    try:
        normalized = depth.normalize_to_surface(subtracted, n_surface=cfg["n_surface"])
    except ValueError as e:
        raise ValueError(f"{name}: {e}") from e
    norm_curve = normalized.normalized
    assert norm_curve is not None  # normalize_to_surface always sets it

    max_depth = float(raw.depth_um[-1])
    n_reference = depth.reference_slices(raw.depth_um.size, cfg["n_surface"])
    unit = length_unit([{"voxel_size_source": vz_source}], "z")
    auc = _window_aucs(
        raw.depth_um, subtracted.mean, norm_curve, cfg["windows"], name, n_reference, unit
    )

    fit = _lambda_fit(raw.depth_um, subtracted.mean, cfg)
    return {
        "depth_um": raw.depth_um,
        "raw_mean": raw.mean,
        "bg_subtracted": subtracted.mean,
        "normalized": normalized.normalized,
        "surface_reference": normalized.surface_reference,
        "voxel_z_um": vz,
        "voxel_size_source": vz_source,
        "n_slices": int(raw.depth_um.size),
        "max_depth_um": max_depth,
        "auc": auc,
        "fit": fit,
        "surface_mode": mode,
        "channel_names": list(meta.get("channel_names") or []),
        "channel": ch,
        "channel_used": preprocess.measured_channel(ch, list(meta.get("channel_names") or [])),
        "blank_depth_um": blank_depth,
        "retention": _retention(raw.depth_um, norm_curve, cfg.get("retention_depths_um", [])),
        "shape_yx": [int(vol.shape[-2]), int(vol.shape[-1])],
        "blank_yx": blank_yx,
        **qc,
    }


def _lambda_fit(depth_um: np.ndarray, subtracted: np.ndarray, cfg: dict) -> depth.PenetrationFit:
    """The penetration constant λ from a single-exponential fit of the absolute
    (background-subtracted) profile: λ is gain-independent, so it is fit on the absolute,
    not the surface-normalised, curve. Beside the AUC, not in its place; it carries
    r_squared/fit_ok, so a poor fit is never hidden."""
    return depth.fit_penetration_depth(
        depth_um, subtracted, offset=cfg["fit_offset"], r2_threshold=cfg["fit_r2_threshold"]
    )


def _retention(depth_um: np.ndarray, normalized: np.ndarray, depths: list[float]) -> dict:
    """The normalised signal left at each of ``depths`` (µm); NaN past the stack's end."""
    deepest = float(depth_um[-1])
    return {
        d: float(np.interp(d, depth_um, normalized)) if d <= deepest else float("nan")
        for d in depths
    }


# ---------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------

# The manifest fields a stack's analysis reads (`analyse_stack`'s ``cfg``).
_CFG_FIELDS = (
    "channel", "reducer", "n_surface", "surface", "windows", "fit_offset",
    "fit_r2_threshold", "retention_depths_um",
)  # fmt: skip


def run(
    manifest_path: Path,
    output_override: str | None = None,
    overwrite: bool = False,
    workers: int | str = 1,
) -> Path:
    """Analyse every stack in a manifest; write CSVs, figures and a console report.

    ``workers`` stacks are analysed at once (`parallel.resolve_workers`: a count or
    ``"auto"``); the outputs are the same whatever it is.

    The output folder must be new or hold an earlier depth run
    (`report.claim_output_dir`); ``overwrite`` replaces another run's files anyway.
    """
    m = _fitted_windows(load_manifest(manifest_path), manifest_path)
    out_dir = Path(output_override or m["output_dir"])
    previous = report.claim_output_dir(out_dir, "depth", _owned_outputs(out_dir), overwrite)
    pubfig.apply_style("house")

    cfg = {k: m[k] for k in _CFG_FIELDS}
    windows = cfg["windows"]
    rows, colors, per_group_primary, n_workers, failures = _analyse_groups(
        m["groups"], cfg, workers
    )
    # λ, the depths and the areas under the curve are all in µm of z: not comparable in pixels
    report.refuse_unit_mix(
        [
            axis_sources({"voxel_size_source": r["result"]["voxel_size_source"]}).get("z")
            == "default"
            for r in rows
            if r["role"] == ROLE_PRIMARY
        ],
        "the penetration constant, depths and areas under the curve",
    )
    aggregates = {g: aggregate_group(ps) for g, ps in per_group_primary.items()}
    report.mark_output_dir(out_dir, "depth")  # only now: a failed run leaves no new folder
    if failures:
        report.write_failures(out_dir / OUTPUT_FILES["failures"], failures)

    write_profiles_csv(out_dir / OUTPUT_FILES["stack_profiles"], rows)
    write_auc_csv(out_dir / OUTPUT_FILES["per_sample"], rows, windows, cfg["retention_depths_um"])
    write_group_summary_csv(out_dir / OUTPUT_FILES["profiles"], aggregates)
    tests = contrasts(rows, windows)
    write_contrasts_csv(out_dir / OUTPUT_FILES["comparisons"], tests)
    write_omnibus_csv(out_dir / OUTPUT_FILES["omnibus"], rows, windows)
    depth_run_figures.write_figures(
        rows, aggregates, colors, cfg, m["signal_label"], out_dir, m["groups"]
    )

    unit = depth_figures.depth_unit(rows)
    print_auc_summary(rows, windows, m["parametric"], tests, unit)
    print_lambda_summary(rows, m["parametric"], tests, unit)
    # The full record, last: it replaces the "incomplete" marker.
    nested = {
        "resolved": m,
        "files_read": _files_read(m["groups"], out_dir),
        # the first stack's channel names, so a record can name the channel it measured
        "channel_names": rows[0]["result"]["channel_names"] if rows else [],
        "blank_shorter_than_stacks": depth_blanks.short_blanks(rows),
        "blank_size_differs": depth_blanks.size_differs(rows),
        # how deep the measured stacks reach, so Methods can say how the windows met them
        **stack_depths(rows),
        # the stacks it could not measure (failures.csv): read, never among the results
        **({"failures": failures} if failures else {}),
        # the rows its contrasts tested: primary stacks, and λ only where its fit was accepted
        **report.contrast_rows(
            OUTPUT_FILES["per_sample"], [report.PRIMARY_ROWS], ["lambda_um:lambda_fit_ok=1"]
        ),
    }
    # the count it ran with, and whether the run chose it (`--workers auto`: r15 walk-6 L20)
    auto = workers == parallel.AUTO
    params = {"manifest": Path(manifest_path), "workers": n_workers, "workers_auto": auto}
    report.write_run_config(out_dir, params, nested, tool="depth")
    for line in report.stale_notices(previous):
        print(line)
    print(f"\nOutputs written to {out_dir}/")
    if failures:
        raise ValueError(report.failures_error(failures, len(failures) + len(rows)))
    return out_dir


def _fitted_windows(m: dict, manifest_path: Path) -> dict:
    """``m`` with its default AUC windows fitted to its primary stacks (`fit_defaults`), as
    the interface fits them, said so; windows the manifest names are kept as named."""
    windows = fit_defaults.WINDOWS
    if windows in fit_defaults.given_fields(manifest_path):
        return m
    paths = [
        st["path"]
        for g in m["groups"]
        for st in g["stacks"]
        if st.get("role", ROLE_PRIMARY) == ROLE_PRIMARY
    ]
    values = {windows: m[windows], "n_surface": m["n_surface"]}
    stacks = fit_defaults.read_stacks(paths)
    fit = fit_defaults.fitted(values, fit_defaults.layouts_of(stacks))[windows]
    if fit is m[windows]:
        return m
    parsed = [depth.parse_window(w) for w in fit]
    unit = length_unit((meta for _, meta in stacks), "z")
    said = ", ".join(depth_figures.in_unit(depth.window_title(w), unit) for w in parsed)
    print(f"AUC windows fitted to the shallowest stack: {said} (set auc_windows_um to choose)")
    return {**m, windows: fit, "windows": parsed}


def stack_depths(rows: list[dict]) -> dict:
    """``{"stack_depth_um": {"shallowest", "deepest"}}``: the depth (µm below the surface)
    the shallowest and the deepest primary stack reach, which the AUC windows integrate
    to; empty when no primary stack was measured."""
    reach = [r["result"]["max_depth_um"] for r in rows if r["role"] == ROLE_PRIMARY]
    if not reach:
        return {}
    return {"stack_depth_um": {"shallowest": min(reach), "deepest": max(reach)}}


def _files_read(groups: list[dict], out_dir: Path) -> dict:
    """The absolute paths a run read and wrote (``groups`` paths already resolved
    against the manifest's folder), so ``run_config.json`` names the files."""
    backgrounds = [g["background"] for g in groups if g.get("background")]
    return {
        "stacks": [str(Path(st["path"]).resolve()) for g in groups for st in g["stacks"]],
        "backgrounds": [
            str(Path(bp).resolve())
            for bg in backgrounds
            for bp in ([bg] if isinstance(bg, str) else bg)
        ],
        "output_dir": str(out_dir.resolve()),
    }


def _owned_outputs(out_dir: Path) -> list[Path]:
    """Every file a run writes, which an earlier run may have left: the CSVs, every
    figure `depth_run_figures.write_figures` can write (any window) and ``run_config.json``."""
    figs = depth_run_figures.owned_figures(out_dir)
    return [*(out_dir / t for t in OUTPUT_FILES.values()), *figs, out_dir / report.RUN_RECORD]


def _analyse_groups(groups: list[dict], cfg: dict, workers: int | str = 1):
    """Analyse every stack, group by group, in ``workers`` processes
    (`parallel.resolve_workers`). Returns rows, colours, primaries and the worker count."""
    colors = depth_figures.group_colours(groups)
    blanks = load_blanks(groups, cfg)
    jobs = [(grp, st, blank) for grp, blank in zip(groups, blanks) for st in grp["stacks"]]
    n_workers = parallel.resolve_workers(workers, [st["path"] for _, st, _ in jobs])

    def announce(i: int) -> None:
        grp, st, _ = jobs[i]
        report.print_stack_line(f"{grp['name']}/{st.get('role', 'primary')}", st["label"])

    args = [
        (analyse_stack, frame_of(st["path"], st.get("time_point"), st.get("series")), blank, cfg)
        for _, st, blank in jobs
    ]
    results = parallel.map_stacks(report.measure_or_failure, args, n_workers, announce)
    failed = [(grp, st, res) for (grp, st, _), res in zip(jobs, results) if "error" in res]
    if failed and len(failed) == len(jobs):
        # nothing to write: the run fails on the first stack's own error, with the way out
        each = [
            {"condition": g["name"], "file": Path(st["path"]).name, "error": res["error"]}
            for g, st, res in failed
        ]
        raise report.all_failed(failed[0][2]["exception"], each)
    rows: list[dict] = []
    per_group_primary: dict[str, list[dict]] = {g["name"]: [] for g in groups}
    for (grp, st, _), res in zip(jobs, results):
        if "error" in res:
            continue
        role = st.get("role", ROLE_PRIMARY)
        rows.append({"group": grp["name"], "stack": st["label"], "role": role, "result": res})
        if role == ROLE_PRIMARY:
            per_group_primary[grp["name"]].append(res)
    depth_blanks.warn_sizes(rows, groups)
    failures = [
        {"file": Path(st["path"]).name, "condition": grp["name"], "stack": st["label"], "error": res["error"]}
        for grp, st, res in failed
    ]  # fmt: skip
    return rows, colors, per_group_primary, n_workers, failures


def load_blanks(groups: list[dict], cfg: dict) -> list[depth.DepthProfile | None]:
    """Every group's blank profile (`load_blank`; None for a group without one), in
    group order. A blank that cannot be read or used is a ValueError naming every
    such group, before any stack is analysed."""
    blanks: list[depth.DepthProfile | None] = []
    problems = []
    for g in groups:
        try:
            blanks.append(load_blank(g["background"], cfg) if g.get("background") else None)
        except (ValueError, OSError) as e:
            why = str(e) if str(e).startswith("blank ") else f"blank {e}"  # a reader's error
            problems.append(
                f"group '{g['name']}': {why}; remove it to analyse the condition without a "
                "blank, or choose another"
            )
    if problems:
        raise ValueError("a blank cannot be used:\n  - " + "\n  - ".join(problems))
    return blanks


def load_blank(bg, cfg: dict) -> depth.DepthProfile:
    """Blank (no-fluorophore) profile from one path or a list of replicate paths.

    Replicates are averaged slice by slice over the first n slices, n being the
    shortest replicate, with the across-replicate SEM. Every slice whose mean is
    <= 0 (empty or truncated; trailing or mid-stack) is then dropped, so the
    background is interpolated across mid-stack gaps and held at its last value
    past the end. Both are announced with counts; a blank with no slice left is a
    ValueError naming it.
    """
    bg_paths = [bg] if isinstance(bg, str) else list(bg)
    profs = [_load_profile(Path(bp), cfg)[0] for bp in bg_paths]
    files = [Path(bp).name for bp in bg_paths]
    blank = profs[0] if len(profs) == 1 else _average_blanks(profs, files)
    valid = blank.mean > 0
    names = ", ".join(files)
    if not valid.any():
        raise ValueError(
            f"blank {names}: no slice has a mean > 0 (it is empty or all zero), so there "
            "is no background to subtract"
        )
    if not valid.all():
        n_drop = int((~valid).sum())
        trailing = int(np.argmax(valid[::-1]))
        notes.warn(
            f"blank {names}: left out {n_drop} of its {valid.size} slices whose mean is "
            f"zero or below ({n_drop - trailing} mid-stack, {trailing} at the end).",
            RuntimeWarning,
            stacklevel=2,
        )
        blank = replace(
            blank, depth_um=blank.depth_um[valid], mean=blank.mean[valid], sem=blank.sem[valid]
        )
    return blank


def _average_blanks(profs: list[depth.DepthProfile], names: list[str]) -> depth.DepthProfile:
    """Slice-by-slice mean (and SEM) of replicate blanks over the shortest one's slices
    (``names``: their file names, for the note saying so)."""
    steps = {float(np.median(np.diff(p.depth_um))) for p in profs if p.depth_um.size > 1}
    if len(steps) > 1:
        notes.warn(
            f"replicate blanks have different z-steps {sorted(steps)} µm; they are "
            "averaged slice by slice on the first blank's depth axis.",
            RuntimeWarning,
            stacklevel=3,
        )
    n = min(len(p.mean) for p in profs)
    if any(len(p.mean) > n for p in profs):
        _note_common_depth(profs, names, n)
    d = stats.describe([p.mean[:n] for p in profs], axis=0)
    return replace(profs[0], depth_um=profs[0].depth_um[:n], mean=d["mean"], sem=d["sem"])


def _note_common_depth(profs: list[depth.DepthProfile], names: list[str], n: int) -> None:
    """Say that blanks of different depths are averaged over the first ``n`` slices,
    their common depth, and which blank alone would cover the deepest."""
    reach = [float(p.depth_um[-1]) for p in profs]
    each = [f"{name} (0–{r:g} µm)" for name, r in zip(names, reach, strict=True)]
    listed = ", ".join(each[:-1]) + f" and {each[-1]}"
    deepest = int(np.argmax(reach))
    common = float(profs[0].depth_um[n - 1])
    notes.note(  # recorded with the run, so its Methods says it
        f"blanks {listed} are averaged over their common depth, "
        f"0–{common:g} µm; to cover 0–{reach[deepest]:g} µm, use "
        f"{names[deepest]} alone.",
        "blanks_common_depth",
        common_depth_um=common,
        stacklevel=3,
    )

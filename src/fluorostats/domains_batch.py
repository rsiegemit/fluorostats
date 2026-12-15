"""Batch tracer-enriched domain analysis — manifest driven.

Segments the domains (`fluorostats.domains`) of every stack in a JSON manifest,
grouped by condition, and writes tidy tables: one row per stack, one per domain,
the depth-resolved inside-vs-matrix partition and a per-group summary. Each
stack is blank-subtracted (the group's ``background`` stack, its mean as a
scalar), its surface is detected per column (`surface.surface_map`) unless
``"surface": "first_slice"``, and Y/X are pooled by ``downsample_xy`` before
segmentation (2 brings ~2.5 µm pixels close to a ~5 µm z-step; ``"auto"`` takes each
stack's own z-step / pixel ratio, `auto_downsample`, recorded per stack).

Usage::

    fluorostats domains manifest.json [--output DIR] [--workers N]
    # or
    from fluorostats import domains_batch
    domains_batch.run(Path("manifest.json"))

Manifest schema (all fields except groups/stacks optional)::

    {
      "title": "...",
      "channel": null,              # the tracer's channel; null: by its name (dyes.json)
      "surface": "detect",          # "detect" | "first_slice" (slice 0 = surface)
      "downsample_xy": 2,           # lateral pooling before segmentation, or "auto"
      "params": {                   # `domains.segment_domains` keyword arguments
        "enrich": 1.5, "n_sigma": 3.0, "min_signal_fraction": 0.25,
        "min_diameter_um": 20.0, "background_sigma_um": 150.0,
        "split_min_distance_um": 16.0, "smooth_sigma_um": [5.0, 7.5, 7.5]
      },
      "large_diameter_um": 50.0,    # also count domains at least this large
      "figures": true,              # QC slice overlays + 3D renders per stack
      "output_dir": "domains_out",
      "groups": [
        {"name": "Control", "background": "/abs/blank.oib",
         "control": true,           # optional; the reference condition (recorded only)
         "stacks": [{"label": "Control 1", "path": "/abs/a.oib"},
                    {"label": "Control 1b", "path": "/abs/b.oib", "role": "aux"}]}
      ]
    }

``aux`` stacks are analysed and written but left out of the group summary and
the contrasts. A stack that cannot be read or measured is skipped, not the run, as in
`depth_batch`: ``failures.csv`` (``file``, ``condition``, ``stack``, ``error``) and
``run_config.json`` (under ``failures``) name it, and the run ends with an error naming
it; when every stack fails, the run fails on the first one's error. Validation is strict: unknown fields are refused. Relative paths
resolve against the manifest's folder (`manifest.resolve_path`).

Outputs: ``domains_per_stack.csv``, ``domains_per_domain.csv``,
``domains_depth_partition.csv``, ``domains_group_summary.csv`` (mean and SEM of
primary stacks), ``contrasts.csv`` (two-sided Mann–Whitney on the
`CONTRAST_METRICS` for every pair of groups, BH-FDR across them, or with more than
two groups across the metric × pair grid; header only with one group),
``figures/`` (when ``figures``) and, last, ``run_config.json`` (its
``figure_labels`` maps each figure file stem, `report.figure_stems`, to its stack label). Counts and
densities are per *usable* volume (`domains.segment_domains`), which differs
between stacks.
"""

from __future__ import annotations

import copy
import csv
import inspect
import json
from pathlib import Path
from typing import Any

import numpy as np

from . import domains, fit_defaults, notes, objects, parallel, plane_sequence, preprocess, qc
from . import report
from . import stats_omnibus, surface
from .colors import GROUP_COLOR_FIELDS, color_problems
from .depth_contrasts import metric_contrasts, write_contrasts_csv
from .io import axis_sources, frame_of, length_unit, load_volume
from .manifest import (
    AT_LEAST_ONE,
    READING_FIELDS,
    ROLE_PRIMARY,
    STACK_ROLES,
    CHANNEL_BOUND,
    POSITIVE,
    channel_problems,
    check_groups,
    expand_series,
    is_int,
    not_strings,
    note_repeated_samples,
    reading_problems,
    require_groups,
    resolve_paths,
    surface_problems,
    sweep_problems,
    unknown_keys,
)

# The value of every optional manifest field a manifest leaves out (``title`` apart).
DEFAULTS: dict[str, Any] = {
    "channel": None,
    "surface": "detect",
    "downsample_xy": 2,
    "params": {},
    "large_diameter_um": 50.0,
    "channel_is_labels": False,
    "figures": True,
    "output_dir": "domains_out",
}
FIELDS = (
    "title", "data_folder", "channel", "surface", "downsample_xy", "params", "large_diameter_um",
    "channel_is_labels", "figures", "output_dir", "groups", "sweep", *READING_FIELDS,
)  # fmt: skip
GROUP_FIELDS = ("name", *GROUP_COLOR_FIELDS, "background", "control", "stacks")
_STACK_FIELDS = ("label", "path", "role", "time_point", "series")
_NUMBER_PARAMS = (
    "enrich", "n_sigma", "min_signal_fraction", "min_diameter_um",
    "background_sigma_um", "split_min_distance_um",
)  # fmt: skip
# The `segment_domains` settings a manifest's ``params`` object may hold.
PARAM_FIELDS = (*_NUMBER_PARAMS, "smooth_sigma_um")
# The roles a stack may take (`manifest.STACK_ROLES`): samples and extra fields.
ROLES = STACK_ROLES
# The values each numeric field accepts (``params`` fields included; for
# ``smooth_sigma_um``, each of its three numbers).
BOUNDS = {
    "channel": CHANNEL_BOUND,
    "downsample_xy": AT_LEAST_ONE,
    "large_diameter_um": POSITIVE,
    **{k: POSITIVE for k in PARAM_FIELDS},
}
CONTRAST_METRICS = ("volume_fraction", "density_per_mm3", "median_enrichment")
# The domains' size, on the board beside those: tested in a family of its own
# (`depth_contrasts.metric_contrasts` ``secondary``), the main family's q unchanged.
SECONDARY_METRICS = ("median_eq_diameter_um",)
# Every table a run writes, by what it holds (the GUI reads them by role).
OUTPUT_FILES = {
    "per_sample": "domains_per_stack.csv",
    "per_object": "domains_per_domain.csv",
    "partition": "domains_depth_partition.csv",
    "group_summary": "domains_group_summary.csv",
    "comparisons": "contrasts.csv",
    # written only with three or more groups (`stats_omnibus.write_omnibus_csv`)
    "omnibus": report.OMNIBUS_FILE,
    # written only when a stack could not be measured
    "failures": report.FAILURES_FILE,
}
_OUTPUTS = (*OUTPUT_FILES.values(), report.RUN_RECORD)


def load_manifest(path: Path) -> dict:
    """Read a domains manifest (module docstring), filling defaults and resolving paths."""
    m = json.loads(Path(path).read_text(encoding="utf-8"))
    require_groups(m)
    for k, v in DEFAULTS.items():
        m.setdefault(k, copy.deepcopy(v))
    m = resolve_paths(m, path)
    note_repeated_samples(m)
    _validate(m)
    return expand_series(m)


def _validate(m: dict) -> None:
    """Check a domains manifest before any image is loaded; raise listing every problem."""
    problems = unknown_keys("manifest", m, FIELDS) + not_strings(
        m, ("title", "data_folder", "output_dir")
    )
    problems += channel_problems(m["channel"]) + surface_problems(m["surface"])
    problems += sweep_problems(m) + reading_problems(m)
    f = m["downsample_xy"]
    if f != AUTO and (not is_int(f) or not BOUNDS["downsample_xy"].accepts(f)):
        problems.append(f'downsample_xy must be a positive integer or "auto", got {f!r}')
    if not BOUNDS["large_diameter_um"].accepts(m["large_diameter_um"]):
        problems.append(
            f"large_diameter_um must be a positive number, got {m['large_diameter_um']!r}"
        )
    for key in ("figures", "channel_is_labels"):
        if not isinstance(m[key], bool):
            problems.append(f"{key} must be true or false, got {m[key]!r}")
    problems += param_problems(m["params"]) + color_problems(m["groups"])
    problems += check_groups(
        m["groups"], roles=ROLES, group_keys=GROUP_FIELDS, stack_keys=_STACK_FIELDS
    )
    if problems:
        raise ValueError("invalid domains manifest:\n  - " + "\n  - ".join(problems))


def param_problems(params) -> list[str]:
    if not isinstance(params, dict):
        return [f"params must be an object of segment_domains settings, got {params!r}"]
    problems = unknown_keys("params", params, PARAM_FIELDS)
    problems += [
        f"params.{k} must be a positive number, got {params[k]!r}"
        for k in _NUMBER_PARAMS
        if k in params and not BOUNDS[k].accepts(params[k])
    ]
    s = params.get("smooth_sigma_um", [1.0, 1.0, 1.0])
    if not (
        isinstance(s, list) and len(s) == 3 and all(BOUNDS["smooth_sigma_um"].accepts(v) for v in s)
    ):
        problems.append(f"params.smooth_sigma_um must be three positive numbers, got {s!r}")
    return problems


def analyse_stack(path: Path, blank: float, cfg: dict) -> dict:
    """Segment one stack; return its summary row, domain table, partition and arrays."""
    with notes.about(path):  # its notes on the data name the file (and its time point)
        vol, meta = load_volume(path)  # a Frame keeps its time point
        return analyse_volume(vol, meta, blank, cfg, Path(path).name)


def analyse_volume(vol: np.ndarray, meta: dict, blank: float, cfg: dict, name: str) -> dict:
    """`analyse_stack` on an already loaded (C, Z, Y, X) volume and its metadata
    (``name`` labels errors); ``vol`` is not modified."""
    plane_sequence.refuse_single_plane(vol, name, "domain finding")
    names = list(meta.get("channel_names") or [])
    ch = _channel(cfg["channel"], vol.shape[0], names, name)
    if cfg.get("channel_is_labels", False) or qc.two_values(vol[ch]) is not None:
        raise ValueError(
            f"{name}: this stack is a mask or a label image, not a picture of the material: "
            "measure a mask with 3D network and coverage, or give the original image"
        )
    qc.hint_labels(vol[ch])
    plane = vol[ch].astype(np.float32)  # one float copy, blank-subtracted in place
    if vol.dtype.kind == "f" and not (finite := np.isfinite(plane)).all():
        raise ValueError(
            f"{name}: {np.count_nonzero(~finite) / finite.size:.1%} of its voxels are not a "
            "number (NaN, a masked or registered field); finding domains needs a value at "
            "every voxel: crop the masked part, or fill it, and save the stack again"
        )
    plane -= np.float32(blank)
    vz, vy, vx = (float(v) for v in meta["voxel_size_um"])
    f = auto_downsample(meta) if cfg["downsample_xy"] == AUTO else cfg["downsample_xy"]
    sub = domains.downsample_xy(plane, f)
    vs = (vz, vy * f, vx * f)
    if cfg["surface"] == "detect":
        smap = surface.surface_map(plane).downsampled(f, sub.shape[1:])
        in_sample, surf = smap.gel_mask(sub.shape[0]), smap.z_index
    else:
        in_sample, surf = np.ones(sub.shape, bool), None
    del plane  # the full-resolution copy is not needed past here: free it before segmenting
    params = dict(cfg["params"])
    if "smooth_sigma_um" in params:
        params["smooth_sigma_um"] = tuple(params["smooth_sigma_um"])
    seg = domains.segment_domains(sub, vs, in_sample, **params)
    table = domains.domain_table(seg, sub, surface_z_index=surf)
    part = domains.depth_resolved_partition(seg, sub, surface_z_index=surf)
    row = {**summarise(seg, table, sub, cfg["large_diameter_um"]), "downsample_xy": f}
    return {
        "row": {**row, "channel_used": preprocess.measured_channel(ch, names)},
        "table": table,
        "partition": part,
        "voxel_size_source": meta.get("voxel_size_source", ""),
        "seg": seg,
        "volume": sub,
        "channel_names": names,
    }


# ``downsample_xy: "auto"``: each stack pooled by its own z-step / pixel ratio, at most
# AUTO_MAX_DOWNSAMPLE (beyond it the pooled pixels lose more than the z-step gains).
AUTO = "auto"
AUTO_MAX_DOWNSAMPLE = 8


def auto_downsample(meta: dict) -> int:
    """The lateral pooling that brings a stack's pixels closest to its z-step:
    ``round(z-step / pixel)`` in [1, `AUTO_MAX_DOWNSAMPLE`]; 1 (none) when the file
    gives no z-step or pixel size, as their ratio then says nothing."""
    if {"z", "x"} & {a for a, s in axis_sources(meta).items() if s == "default"}:
        return 1
    vz, vy, vx = (float(v) for v in meta["voxel_size_um"])
    return int(min(max(round(vz / max(vy, vx)), 1), AUTO_MAX_DOWNSAMPLE))


def summarise(
    seg: domains.DomainSegmentation, table: dict, intensity: np.ndarray, large_um: float
) -> dict:
    """One stack's summary: usable volume, counts, densities, size, shape, enrichment."""
    vs = seg.voxel_size_um
    usable = int(seg.usable.sum())
    mm3 = usable * float(np.prod(vs)) / 1e9
    dom = seg.labels > 0
    keep = ~table["truncated"]
    n, n_large = len(table["label"]), int((table["eq_diameter_um"] >= large_um).sum())
    pts = np.column_stack([table["z_um"], table["y_um"], table["x_um"]])
    nn = objects.nearest_neighbor_stats(pts) if n > 1 else {}
    mean_dom = float(intensity[dom].mean()) if dom.any() else np.nan
    mean_mat = float(intensity[seg.matrix].mean()) if seg.matrix.any() else np.nan
    depth_idx = np.flatnonzero(seg.usable.any(axis=(1, 2)))

    def med(col, mask=None):
        v = table[col] if mask is None else table[col][mask]
        v = v[np.isfinite(v)]
        return float(np.median(v)) if v.size else np.nan

    def per_mm3(count):
        return count / mm3 if mm3 > 0 else np.nan

    return {
        "not_measured_why": _not_measured_why(usable, n),
        "usable_volume_mm3": mm3,
        "usable_depth_um": float(np.max(depth_idx) * vs[0]) if depth_idx.size else 0.0,
        "n_domains": n,
        "n_domains_untruncated": int(keep.sum()),
        "n_domains_large": n_large,
        "density_per_mm3": per_mm3(n),
        "density_large_per_mm3": per_mm3(n_large),
        "volume_fraction": float(dom.sum() / usable) if usable else np.nan,
        "depleted_fraction": float(seg.depleted.sum() / usable) if usable else np.nan,
        "median_eq_diameter_um": med("eq_diameter_um", keep),
        "volume_weighted_eq_diameter_um": _weighted(table, "eq_diameter_um"),
        "median_sphericity": med("sphericity", keep),
        "median_elongation": med("elongation", keep),
        "median_depth_um": med("depth_um"),
        "median_enrichment": med("enrichment"),
        "volume_weighted_enrichment": _weighted(table, "enrichment"),
        "mean_intensity_domain": mean_dom,
        "mean_intensity_matrix": mean_mat,
        "domain_matrix_ratio": mean_dom / mean_mat if mean_mat else np.nan,
        "nn_distance_um": nn.get("mean_nn_dist", np.nan),
        "clark_evans_R": nn.get("clark_evans_R", np.nan),
    }


def _not_measured_why(usable: int, n: int) -> str:
    """Why a stack's region measures are empty, once, in words: no usable volume (no sample
    below the surface, or all of it masked), or no region found; "" when it has regions."""
    if usable == 0:
        return "no usable volume: no sample was found below the surface (usable depth 0)"
    if n == 0:
        return "no bright region was found at these settings"
    return ""


def _weighted(table: dict, col: str) -> float:
    v, w = table[col], table["volume_um3"]
    ok = np.isfinite(v)
    return float(np.average(v[ok], weights=w[ok])) if ok.any() else np.nan


def run(
    manifest_path: Path,
    output_override: str | None = None,
    overwrite: bool = False,
    workers: int | str = 1,
) -> Path:
    """Analyse every stack in a manifest and write the tables (module docstring).

    ``workers`` stacks are analysed (and their figures drawn) at once
    (`parallel.resolve_workers`: a count or ``"auto"``); the tables and figures are the
    same whatever it is."""
    m = _fitted_sizes(load_manifest(Path(manifest_path)), manifest_path)
    out = Path(output_override or m["output_dir"])
    owned = [out / n for n in _OUTPUTS]
    report.claim_output_dir(out, "domains", owned, overwrite)
    jobs, stems, results, n_workers = _measure(m, out, workers)
    failures = [
        {"file": Path(st["path"]).name, "condition": grp["name"], "stack": st["label"], "error": r["error"]}
        for (grp, st, _), r in zip(jobs, results)
        if "error" in r
    ]  # fmt: skip
    if len(failures) == len(jobs):
        # nothing to write: the run fails on the first stack's own error, with the way out
        raise report.all_failed(results[0]["exception"], failures)
    # the stacks measured, and only theirs: a skipped stack has no row or figure
    kept = [i for i, r in enumerate(results) if "error" not in r]
    jobs, stems, results = (
        [jobs[i] for i in kept],
        [stems[i] for i in kept],
        [results[i] for i in kept],
    )
    report.mark_output_dir(out, "domains")
    if failures:
        report.write_failures(out / OUTPUT_FILES["failures"], failures)
    channel_names = _write_tables(out, [g["name"] for g in m["groups"]], jobs, results)
    report.write_run_config(
        out,
        # the count it ran with, and whether the run chose it
        {
            "manifest": Path(manifest_path),
            "workers": n_workers,
            "workers_auto": workers == parallel.AUTO,
        },
        nested={
            "resolved": m,
            "files_read": _files_read(m, out),
            # the first stack's channel names, so a record can name the channel it measured
            "channel_names": channel_names,
            # figures/<stem>_qc.png and _3d.png: the stack label each stem was made from
            "figure_labels": (
                {stem: st["label"] for stem, (_, st, _) in zip(stems, jobs)} if m["figures"] else {}
            ),
            # the stacks it could not measure (failures.csv): read, never among the results
            **({"failures": failures} if failures else {}),
            **report.contrast_rows(OUTPUT_FILES["per_sample"], [report.PRIMARY_ROWS]),
        },
        tool="domains",
    )
    print(f"\nOutputs written to {out}/")
    if failures:
        raise ValueError(report.failures_error(failures, len(failures) + len(jobs)))
    return out


# The structure lengths `fit_defaults` scales that `segment_domains` takes (in ``params``).
_SEGMENT_LENGTHS = {
    k: p.default
    for k, p in inspect.signature(domains.segment_domains).parameters.items()
    if k in fit_defaults.LENGTHS
}


def _fitted_sizes(m: dict, manifest_path: Path) -> dict:
    """``m`` with its default structure sizes fitted to its primary stacks' field and
    pixel (`fit_defaults`), as the interface fits them, said so; a manifest that names any
    length or the pooling keeps every size as it is."""
    if fit_defaults.given_fields(manifest_path) & {*fit_defaults.LENGTHS, fit_defaults.POOL}:
        return m
    top = ("large_diameter_um", fit_defaults.POOL)
    values = {k: list(v) if isinstance(v, tuple) else v for k, v in _SEGMENT_LENGTHS.items()}
    values |= {k: m[k] for k in top}
    paths = [
        st["path"]
        for g in m["groups"]
        for st in g["stacks"]
        if st.get("role", ROLE_PRIMARY) == ROLE_PRIMARY
    ]
    stacks = fit_defaults.read_stacks(paths)
    fit = fit_defaults.fitted(values, fit_defaults.layouts_of(stacks))
    if fit is values:
        return m
    unit = length_unit((meta for _, meta in stacks), "y")
    print(
        f"Structure sizes fitted to the stacks' field and pixel: smallest structure "
        f"{fit['min_diameter_um']:g} {unit} (set params.min_diameter_um to choose)"
    )
    params = {**m["params"], **{k: fit[k] for k in _SEGMENT_LENGTHS}}
    return {**m, "params": params, **{k: fit[k] for k in top}}


def _measure(m: dict, out: Path, workers: int | str) -> tuple[list, list[str], list[dict], int]:
    """Every stack's `report.measure_or_failure` of `_analyse_for_run`, ``workers`` at
    once: the ``(group, stack, blank)`` jobs, their figure stems, results and worker count."""
    cfg = {
        k: m[k]
        for k in (
            "channel",
            "surface",
            "downsample_xy",
            "params",
            "large_diameter_um",
            "channel_is_labels",
        )
    }
    blanks = [blank_level(grp.get("background"), cfg["channel"]) for grp in m["groups"]]
    jobs = [(grp, st, blank) for grp, blank in zip(m["groups"], blanks) for st in grp["stacks"]]
    n_workers = parallel.resolve_workers(workers, [st["path"] for _, st, _ in jobs])

    def announce(i: int) -> None:
        grp, st, _ = jobs[i]
        report.print_stack_line(f"{grp['name']}/{st.get('role', 'primary')}", st["label"])

    fig_dir = out / "figures" if m["figures"] else None  # drawn by the worker of each stack
    stems = report.figure_stems([(grp["name"], st["label"]) for grp, st, _ in jobs])
    args = [
        (_analyse_for_run, frame_of(st["path"], st.get("time_point"), st.get("series")), blank, cfg, fig_dir, stem, st["label"])
        for (_, st, blank), stem in zip(jobs, stems)
    ]  # fmt: skip
    results = parallel.map_stacks(report.measure_or_failure, args, n_workers, announce)
    return jobs, stems, results, n_workers


def _write_tables(out: Path, groups: list[str], jobs: list, results: list[dict]) -> list[str]:
    """The per-stack, per-domain, partition, summary, contrast and omnibus tables of the
    measured stacks; returns the first stack's channel names."""
    rows, tables, parts = [], [], []
    for (grp, st, _), res in zip(jobs, results):
        tag = {"group": grp["name"], "stack": st["label"], "role": st.get("role", ROLE_PRIMARY)}
        rows.append({**tag, **res["row"]})
        tables.append((tag, res["table"]))
        parts.append((tag, res["partition"]))
    _write_rows(out / OUTPUT_FILES["per_sample"], rows)
    _write_tagged(out / OUTPUT_FILES["per_object"], tables)
    _write_tagged(out / OUTPUT_FILES["partition"], parts)
    primary = [r for r in rows if r["role"] == ROLE_PRIMARY]
    in_pixels = [
        report.has_pixel_axis(res["voxel_size_source"])
        for r, res in zip(rows, results)
        if r["role"] == ROLE_PRIMARY
    ]
    primary = report.without_unit_measures(primary, in_pixels)  # files that mix units
    report.write_group_mean_sem_csv(
        out / OUTPUT_FILES["group_summary"],
        primary,
        groups,
        ("group", "stack", "role", "downsample_xy"),
    )
    write_contrasts_csv(out / OUTPUT_FILES["comparisons"], contrasts(primary, groups))
    # with three or more groups, whether any differs at all (the board's omnibus line)
    stats_omnibus.write_omnibus_csv(
        out / OUTPUT_FILES["omnibus"], primary, CONTRAST_METRICS, secondary=SECONDARY_METRICS
    )
    return results[0]["channel_names"]


def _analyse_for_run(
    path: Path, blank: float, cfg: dict, fig_dir: Path | None, stem: str, label: str
) -> dict:
    """`analyse_stack`, then (when ``fig_dir``) the stack's figures, drawn here in the
    worker that has its segmentation; only the summary tables and the figures' paths are
    returned, so the volume and segmentation are not sent back."""
    res = analyse_stack(path, blank, cfg)
    kept = {k: v for k, v in res.items() if k not in ("seg", "volume")}
    if fig_dir is None:
        return kept
    from .domains_figures import write_stack_figures  # matplotlib only when asked

    return {**kept, "figures": write_stack_figures(fig_dir, stem, label, res["volume"], res["seg"])}


def _channel(channel: int | None, n: int, names: list[str], name: str) -> int:
    """The channel to measure among ``n``: ``channel``, checked to exist, or, left to the
    run (None), the one the names show (`preprocess.green_channel_index`, which says a
    choice by position)."""
    if channel is None:
        return preprocess.green_channel_index(names, n)
    if channel >= n:
        raise ValueError(f"{name}: channel {channel} is out of range ({n})")
    return channel


def blank_level(background, channel: int | None) -> float:
    """The group blank's mean intensity (one path or replicate paths); 0 without one."""
    if not background:
        return 0.0
    paths = [background] if isinstance(background, str) else list(background)
    levels = []
    for p in paths:
        vol, meta = load_volume(Path(p))
        ch = _channel(
            channel, vol.shape[0], list(meta.get("channel_names") or []), f"blank {Path(p).name}"
        )
        levels.append(float(vol[ch].mean()))
    return float(np.mean(levels))


def _write_rows(path: Path, rows: list[dict]) -> None:
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def _write_tagged(path: Path, items: list[tuple[dict, dict]]) -> None:
    """Columnar dicts (one per stack) as one long table, each row tagged with its stack."""
    rows = [
        {**tag, **{k: v[i] for k, v in cols.items()}}
        for tag, cols in items
        for i in range(len(next(iter(cols.values()))))
    ]
    header = [*items[0][0], *items[0][1]]
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=header)
        w.writeheader()
        w.writerows(rows)


def contrasts(rows: list[dict], groups: list[str]) -> list[dict]:
    """Mann–Whitney on `CONTRAST_METRICS` (NaN dropped) for every pair of groups, BH-FDR
    across the metric × pair grid (`depth_contrasts.metric_contrasts`); then the
    `SECONDARY_METRICS` in their own family, each row naming its ``family``."""
    return metric_contrasts(rows, groups, CONTRAST_METRICS, SECONDARY_METRICS)


def _files_read(m: dict, out: Path) -> dict:
    stacks = [str(Path(st["path"]).resolve()) for g in m["groups"] for st in g["stacks"]]
    blanks = [
        str(Path(b).resolve())
        for g in m["groups"]
        if g.get("background")
        for b in ([g["background"]] if isinstance(g["background"], str) else g["background"])
    ]
    return {"stacks": stacks, "backgrounds": blanks, "output_dir": str(out.resolve())}


__all__ = [
    "CONTRAST_METRICS",
    "DEFAULTS",
    "load_manifest",
    "param_problems",
    "blank_level",
    "analyse_stack",
    "analyse_volume",
    "summarise",
    "run",
    "contrasts",
]

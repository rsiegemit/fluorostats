"""CSV report generation (per-file rows, per-condition summaries), the column lists, the
output names every run shares and the failures.csv contract. The run record and the
output-folder claim are `run_record`'s, re-exported here."""

from __future__ import annotations

import csv
import re
from collections.abc import Collection, Iterable, Sequence
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.stats as sps

from . import measures, notes, preprocess, spheroid, stats
from .io import (  # noqa: F401  (OPTIONAL_READERS: read from here)
    OPTIONAL_READERS,
    READ_ERRORS,
    axis_sources,
    uncalibrated_words,
)
from .manifest import ROLE_PRIMARY
from .run_record import (  # noqa: F401  (re-exported: every command reads them from here)
    BUILD_COMMIT_FILE,
    RUN_RECORD,
    STATUS_COMPLETE,
    STATUS_INCOMPLETE,
    claim_output_dir,
    environment,
    mark_output_dir,
    read_record,
    record_left_out_why,
    record_skipped,
    record_windows_fitted,
    remove_outputs,
    run_status,
    stale_notices,
    write_run_config,
)


# The reported metrics, in CSV column order: the one list every consumer (the
# per-file and per-condition CSVs, the CLI's plots and p-value tables) derives from.
METRICS_3D = [
    "volume_fraction",
    "n_components",
    "euler_number",
    "largest_component_fraction",
    "total_length_um",
    "n_branches",
    "n_junctions",
    "n_junction_nodes",
    "mean_branch_length_um",
    "coverage_tile_cv",
    "coverage_morans_i",
]

METRICS_2D = [
    "area_fraction",
    "n_components",
    "largest_component_fraction",
    "mean_cluster_area_px",
    "median_cluster_area_px",
    "coverage_tile_cv",
    "coverage_morans_i",
]

# Per report mode: (identifier columns that precede the metrics in the per-file
# CSV, the reported metrics, record-only columns that follow them). Record-only
# columns are written per file but not summarised, plotted or tested; the 2D ones
# were added after the others, so they come last to keep earlier columns in place.
_MODES = {
    "3d": (
        [
            "file",
            "condition",
            "replicate",
            "shape",
            "voxel_size_um",
            "voxel_size_source",
            "channel_used",
        ],
        METRICS_3D,
        [],
    ),
    "2d": (
        ["file", "condition", "replicate", "shape", "channel_used"],
        METRICS_2D,
        [
            "voxel_size_um",
            "voxel_size_source",
            "auto_crop_box",
            "mean_cluster_area_um2",
            "median_cluster_area_um2",
        ],
    ),
}


# The object-count columns of a quant run with --count-objects (`cli_measure`), per
# report mode. Only runs that count objects write them: after every other column of
# per_file.csv and per_condition.csv, so the tables of other runs are unchanged.
OBJECT_METRICS = {
    "2d": ["n_objects", "object_density_per_mm2", "median_eq_diameter_um"],
    "3d": ["n_objects", "object_density_per_mm3", "median_eq_diameter_um"],
}
# quant3d --densities' columns (`metrics_3d.normalise_skeleton_metrics`): written like
# the object counts, last and only by runs that ask for them.
DENSITY_METRICS = {
    "2d": [],
    "3d": [
        "fov_volume_mm3",
        "length_density_um_per_mm3",
        "junction_density_per_mm3",
        "branch_density_per_mm3",
    ],
}
# The row key holding a file's per-object equivalent diameters (µm), for objects.csv.
OBJECT_DIAMETERS = "eq_diameters_um"
# Every run's omnibus test table (three or more groups) and its list of the files it
# could not measure, by one name each.
OMNIBUS_FILE = "omnibus.csv"
FAILURES_FILE = "failures.csv"
# How --help marks an option: one that changes the results, and one that only adds columns.
CHANGES_RESULTS, ADDS_COLUMNS = "(changes results)", "(adds columns; others unchanged)"
# How --help and the interface's help mark a result-changing default no benchmark table or
# citation chose (REU-5): a documented choice the user's Methods should state as such.
NOT_BENCHMARKED = "(default: a documented choice, not benchmarked)"
# The folders a quant run writes beside its tables: the QC overlays, the comparison plots
# (and pvalues.csv), and the label images ``--save-labels`` keeps.
OVERLAYS_DIR = "overlays"
PLOTS_DIR = "plots"
# The tables quant3d and quant2d write, by what each holds (the GUI reads them by role).
QUANT_OUTPUTS = {
    "per_sample": "per_file.csv",
    "group_summary": "per_condition.csv",
    "comparisons": f"{PLOTS_DIR}/pvalues.csv",
    "omnibus": f"{PLOTS_DIR}/{OMNIBUS_FILE}",
    "failures": FAILURES_FILE,
    "objects": "objects.csv",
    "spheroid_profile": "spheroid_profile.csv",
}
LABELS_DIR = "labels"
# The quant runs' one-figure summary of every measure, in PLOTS_DIR.
SUMMARY_PANEL = "summary_panel.png"

# The per-file columns of the opt-in quant analyses, by option (`cli_objects`,
# `cli_field`). Only runs that ask for an analysis write its columns, after the object
# columns, so the tables of other runs are unchanged. They are summarised per
# condition and tested in pvalues.csv in a family of their own (`SWITCHED_ON_TESTED`):
# adding them to its main Benjamini–Hochberg family would move the standard metrics' q.
RADIAL_SHELLS = 8  # `objects.radial_distribution`'s default number of shells
OPTIONAL_METRICS = {
    "object_shape": [
        "median_elongation",
        "median_solidity",
        "median_major_axis_um",
        "median_minor_axis_um",
        "object_orientation_order",
        "object_mean_orientation_deg",
    ],
    "object_spacing": ["nn_mean_distance_um", "nn_median_distance_um", "clark_evans_r"],
    "object_homogeneity": ["object_centroid_gini", "object_centroid_cv"],
    "point_pattern": [
        "morisita_index",
        "quadrat_vmr",
        "lacunarity",
        "ripley_l_minus_r_um",
        "clark_evans_field",
    ],
    "radial_centre": [
        "radial_mean_norm_radius",
        "radial_r_max_um",
        *(f"radial_fraction_shell_{i}" for i in range(1, RADIAL_SHELLS + 1)),
        "angular_gini",
        "angular_resultant_length",
        "angular_dominant_deg",
    ],
    "spheroid_geometry": list(spheroid.PER_FILE),
    "associate_channel": [
        "assoc_median_distance_um",
        "assoc_mean_distance_um",
        "assoc_fraction_within_voxel",
    ],
    "texture": ["texture_coherence", "texture_orientation_deg", "mesh_size_um"],
    "intensity_morphometry": [
        "lateral_intensity_gini",
        "lateral_intensity_cv",
        "depth_span_um",
        "depth_centroid_um",
        "depth_p25_um",
        "depth_p50_um",
        "depth_p75_um",
    ],
    "ring": [
        "ring_outer_area_um2",
        "ring_lumen_area_um2",
        "ring_wall_area_um2",
        "ring_wall_coverage_fraction",
        "ring_outer_diameter_um",
        "ring_inner_diameter_um",
        "ring_wall_thickness_mean_um",
        "ring_wall_thickness_cv",
        "ring_lumen_circularity",
        "ring_concentricity",
        "ring_lumen_present",
    ],
}
_OPTIONAL = [c for columns in OPTIONAL_METRICS.values() for c in columns]
# Columns of those opt-in measures that are no measure to rank between conditions: angles
# (179° and 1° lie close, ranked far apart) and the size of the field itself.
_NOT_RANKED = {
    "object_mean_orientation_deg",
    "angular_dominant_deg",
    "texture_orientation_deg",
    "fov_volume_mm3",
}
# The opt-in columns a quant run tests in pvalues.csv and omnibus.csv as their own family
# (`stats.compute_pvalues` ``secondary``), the main family's q unchanged: the object
# counts, the densities and the opt-in analyses' measures, those that rank.
SWITCHED_ON_TESTED = [
    c
    for c in dict.fromkeys(
        [*OBJECT_METRICS["2d"], *OBJECT_METRICS["3d"], *DENSITY_METRICS["3d"], *_OPTIONAL]
    )
    if c not in _NOT_RANKED
]
# per_file.csv's last column with --conditions: each file's path under the input folder.
SOURCE_PATH = "path"
# The row key holding a file's extra per-object columns ({column: one value per
# object}, e.g. --object-shape's), for objects.csv.
OBJECT_COLUMNS = "object_columns"
# The row key holding a file's --spheroid-geometry shell and depth rows, for
# spheroid_profile.csv.
SPHEROID_PROFILE = spheroid.PROFILE


def _mode(mode: str) -> tuple[list[str], list[str], list[str]]:
    """``(identifier, metric, record-only columns)`` of a report mode; unknown modes are refused."""
    if mode not in _MODES:
        raise ValueError(f"Unknown report mode {mode!r}; expected one of {sorted(_MODES)}")
    return _MODES[mode]


# The µm² columns that repeat a px² column with a pixel size (`metrics_2d`): a run in which no
# file has a pixel size leaves them out, so no column says µm for a number of pixels.
_MICRON_TWINS = ("mean_cluster_area_um2", "median_cluster_area_um2")


def micron_columns(df: pd.DataFrame) -> list[str]:
    """The µm² twins (`_MICRON_TWINS`) a table holds with a value: a calibrated run's, the
    columns its per-condition table and its plots take beside or in place of the px² ones."""
    return [c for c in _MICRON_TWINS if c in df.columns and df[c].notna().any()]


def in_microns(df: pd.DataFrame, metrics: Sequence[str]) -> dict[str, str]:
    """``{px² column: its µm² twin}`` for the ``metrics`` that a calibrated run's table holds
    in µm² (`micron_columns`; the twin of ``x_px`` is ``x_um2``)."""
    twins = {c.removesuffix("_um2") + "_px": c for c in micron_columns(df)}
    return {px: um2 for px, um2 in twins.items() if px in metrics}


def one_pixel_size(df: pd.DataFrame, px: str, um2: str) -> bool:
    """Whether every file's ``um2`` is its ``px`` times one factor (one pixel size), so a rank
    test of the one is the other's."""
    ratio = (df[um2] / df[px]).dropna()
    return len(ratio) > 0 and bool(np.allclose(ratio, ratio.iloc[0], rtol=1e-9, atol=0))


def missing_axes(source: object) -> frozenset[str]:
    """The axes a row's ``voxel_size_source`` ("z:file,y:default,x:default") says the file gave
    no size for, so its lengths along them are pixels (slices along z; 1 µm per step assumed)."""
    sizes = axis_sources({"voxel_size_source": source or ""})
    return frozenset(a for a, how in sizes.items() if how == "default")


def unit_mix(missing: Sequence[Collection[str]]) -> tuple[int, int] | None:
    """``(files with a size, files without one)`` when a run has both (``missing``: for each
    file, the axes it gave no size for), else None: the µm of the one and the pixels of the
    other are not one unit."""
    n = sum(map(bool, missing))
    return (len(missing) - n, n) if 0 < n < len(missing) else None


def _mixed_units(mix: tuple[int, int], missing: Sequence[Collection[str]]) -> str:
    """The note's sentence, naming the size the files without one lack (`io.uncalibrated_words`:
    the pixel size, the z-step, or both) so a z-step is never called a pixel size."""
    axes = set().union(*missing)
    words = uncalibrated_words(axes)
    unit = " and ".join(u for u, _ in words)
    units = " and ".join(f"{u}s" for u, _ in words)
    what = " and ".join(w for _, w in words)
    lengths = "depths, volumes and lengths" if axes == {"z"} else "lengths, areas and densities"
    have, their = ("has", "its") if mix[0] == 1 else ("have", "their")
    do, theirs = ("does", f"its {lengths}") if mix[1] == 1 else ("do", "theirs")
    return (
        f"the files mix units: {mix[0]} {have} a {what} ({their} {lengths} are in µm) and "
        f"{mix[1]} {do} not (1 µm per {unit} is assumed, so {theirs} are in {units}), and the "
        "two cannot be compared"
    )


def _unit_fix(missing: Sequence[Collection[str]]) -> str:
    words = uncalibrated_words(set().union(*missing))
    flags = {"pixel size": "--pixel-size-um", "z-step": "--z-step-um"}
    return (
        f"Give the files without one a {' and '.join(w for _, w in words)} "
        f"({' and '.join(flags[w] for _, w in words)}, or each file's reading in the "
        "interface), or leave out the files of one kind."
    )


def unit_measures_left_out(columns: Iterable[str], missing: Sequence[Collection[str]]) -> list[str]:
    """What a run whose files mix units (`unit_mix`) leaves out of its comparisons, decided
    once for every analysis: the ``columns`` in µm (`measures.depends_on_pixel_size`), named
    in a ``mixed_units`` note with the fix. Measures with no unit (fractions, counts) are
    compared as ever. [] when the files share one unit."""
    mix = unit_mix(missing)
    if mix is None:
        return []
    left = [c for c in columns if measures.depends_on_pixel_size(c)]
    said = (
        f" The measures in µm ({', '.join(left[:3])}{', …' * (len(left) > 3)}) are left out of "
        "the summaries, plots and tests; the others are compared."
        if left
        else ""
    )
    notes.note(
        f"{_mixed_units(mix, missing)}.{said} {_unit_fix(missing)}",
        "mixed_units",
        files_in_um=mix[0],
        files_in_pixels=mix[1],
        left_out=left,
    )
    return left


def without_unit_measures(rows: list[dict], missing: Sequence[Collection[str]]) -> list[dict]:
    """``rows`` as a run's summaries and tests read them: with files that mix units, their
    measures in µm (`unit_measures_left_out`) NaN, which those leave out. The rows are not
    changed."""
    left = unit_measures_left_out(rows[0] if rows else (), missing)
    return [{**r, **dict.fromkeys(left, np.nan)} for r in rows] if left else rows


def refuse_unit_mix(missing: Sequence[Collection[str]], what: str) -> None:
    """A ValueError naming the fix when files mix units (`unit_mix`) in a run whose every
    measure (``what``) is in µm, so none could be compared."""
    mix = unit_mix(missing)
    if mix is not None:
        raise ValueError(
            f"{_mixed_units(mix, missing)}: {what} are all in µm. {_unit_fix(missing)}"
        )


def write_per_file_csv(
    rows: list[dict],
    out_path: Path,
    mode: str = "3d",
) -> pd.DataFrame:
    """Write per-file results to CSV (the `OBJECT_METRICS`, then the
    `OPTIONAL_METRICS` and `DENSITY_METRICS`, last, when the rows have them). Returns the DataFrame."""
    ids, metrics, records = _mode(mode)
    optional = OBJECT_METRICS[mode] + DENSITY_METRICS[mode] + _OPTIONAL
    counted = [c for c in optional if any(c in r for r in rows)]
    # last: the file's path, when the run tells files of one name apart by it
    source = [SOURCE_PATH] if any(SOURCE_PATH in r for r in rows) else []
    if all(missing_axes(r.get("voxel_size_source")) for r in rows):  # no file has a µm size
        records = [c for c in records if c not in _MICRON_TWINS]
    df = pd.DataFrame(rows, columns=ids + metrics + records + counted + source)

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(str(out_path), index=False)
    return df


def write_per_condition_csv(
    df: pd.DataFrame,
    out_path: Path,
    mode: str = "3d",
    order: Sequence[str] | None = None,
) -> pd.DataFrame:
    """Write per-condition summary statistics to CSV: each measure's count, mean, SD
    and median per condition, the conditions in ``order`` (sorted by name when None). An angle (`measures.circular_period`) is never averaged
    as a number (179° and 1° are close, their mean 90° is not): its mean is the
    circular mean, its SD the circular SD, in degrees, and it has no median."""
    _, metrics, _ = _mode(mode)
    optional = OBJECT_METRICS[mode] + DENSITY_METRICS[mode] + _OPTIONAL
    # a calibrated 2D run's areas in µm², as its per-file table has them beside the px² ones
    microns = micron_columns(df)
    available = [c for c in metrics + optional + microns if c in df.columns]

    by_condition = df.groupby("condition")
    summary = by_condition[available].agg(["count", "mean", "std", "median"])
    for c in available:
        if (period := measures.circular_period(c)) is not None:
            summary[(c, "mean")] = by_condition[c].agg(_circular, period, sps.circmean)
            summary[(c, "std")] = by_condition[c].agg(_circular, period, sps.circstd)
            summary[(c, "median")] = np.nan

    # Flatten multi-level column names
    summary.columns = ["_".join(col).strip() for col in summary.columns]
    summary = (summary if order is None else summary.reindex(list(order))).reset_index()

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    summary.to_csv(str(out_path), index=False)
    return summary


def _circular(values: pd.Series, period: float, statistic) -> float:
    """``statistic`` (`scipy.stats.circmean` or ``circstd``) of the angles ``values`` of
    ``period`` degrees; NaN with no angle, and an SD with fewer than two, as for a number."""
    v = values.dropna().to_numpy(dtype=float)
    if v.size == 0 or (statistic is sps.circstd and v.size < 2):
        return float("nan")
    out = float(statistic(v, high=period, low=0.0))
    if statistic is sps.circmean:  # in [0, period), never the period itself (360° is 0°)
        out %= period
        out = 0.0 if out > period - _ANGLE_EPS else out
    return out


# How close below its period an angle's mean reads as 0° (float rounding of 0°).
_ANGLE_EPS = 1e-9


def write_objects_csv(rows: list[dict], out_path: Path) -> pd.DataFrame:
    """Write ``objects.csv``: one row per counted object (file, condition,
    replicate, object number 1..n within its file, eq_diameter_um, then the
    `OBJECT_COLUMNS` the rows carry), from the `OBJECT_DIAMETERS` of each row that
    has them. Returns the DataFrame."""
    extra = list(dict.fromkeys(c for r in rows for c in r.get(OBJECT_COLUMNS, {})))
    records = [
        (r["file"], r["condition"], r["replicate"], i + 1, float(d))
        + tuple(float(r[OBJECT_COLUMNS][c][i]) for c in extra)
        for r in rows
        for i, d in enumerate(r.get(OBJECT_DIAMETERS, ()))
    ]
    df = pd.DataFrame(
        records, columns=["file", "condition", "replicate", "object", "eq_diameter_um", *extra]
    )
    df.to_csv(Path(out_path), index=False)
    return df


def write_spheroid_profile_csv(rows: list[dict], out_path: Path) -> pd.DataFrame:
    """Write ``spheroid_profile.csv``: each file's (file, condition, replicate)
    `SPHEROID_PROFILE` rows, its nuclei per shell (core to rim) and per depth band.
    Returns the DataFrame."""
    records = [
        {"file": r["file"], "condition": r["condition"], "replicate": r["replicate"], **p}
        for r in rows
        for p in r.get(SPHEROID_PROFILE, ())
    ]
    columns = ["file", "condition", "replicate", "profile", "bin", "from", "to"]
    columns += ["n_objects", "volume_um3", "density_per_mm3"]
    df = pd.DataFrame(records, columns=columns)
    df.to_csv(Path(out_path), index=False)
    return df


def write_group_mean_sem_csv(
    path: Path, rows: list[dict], groups: list[str], id_cols: tuple[str, ...]
) -> None:
    """Mean and SEM (`stats.describe`: NaN SEM for n < 2) of every numeric column of
    ``rows`` (all but ``id_cols`` and text columns, as in the first row), per group in
    ``groups`` order, as ``group, n, metric, mean, sem`` rows; a group without rows is
    left out, and so is a metric no row measured (NaN in every row: a count the run's
    counting mode does not make). The manifest drivers' ``*_group_summary.csv``."""

    def measured(k: str) -> bool:
        return any(not np.isnan(np.asarray(r[k], float)) for r in rows)

    metrics = [
        k
        for k in (rows[0] if rows else [])
        if k not in id_cols and not isinstance(rows[0][k], str) and measured(k)
    ]
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["group", "n", "metric", "mean", "sem"])
        for g in groups:
            vals = np.array([[r[k] for k in metrics] for r in rows if r["group"] == g], float)
            if not vals.size:
                continue
            d = stats.describe(vals, axis=0)
            for i, k in enumerate(metrics):
                w.writerow([g, int(d["n"][i]), k, f"{d['mean'][i]:.5g}", f"{d['sem'][i]:.5g}"])


# The line a manifest driver prints as it starts each stack, and its pattern (the GUI
# counts these lines for a job's progress).
STACK_LINE = re.compile(r"^\s{2}\[[^\]]+\]\s")


def print_stack_line(tag: str, label: str) -> None:
    """Print ``  [tag] label`` as a stack starts (``tag``: the group, or ``group/role``);
    `STACK_LINE` matches it."""
    print(f"  [{tag}] {label}", flush=True)


def safe_name(label: str) -> str:
    """A file-name stem for a stack label (anything but letters, digits, ``.-_`` → ``_``)."""
    return re.sub(r"[^A-Za-z0-9._-]+", "_", label).strip("_") or "stack"


def figure_stems(jobs: list[tuple[str, str]], suffix: str = "") -> list[str]:
    """One figure file stem per ``(group, label)`` job, ending in ``suffix``: the label
    alone when the run's labels tell its stacks apart (the figures are named as the run
    names its samples), else ``<group>_<label>``, the group left out when the label already
    starts with it ("Day 1 (1)" in "Day 1"); µ written u so a dose keeps its unit ("1_uM",
    not "1_M"). A stem that came before takes "_2", "_3", …: labels a file name cannot hold
    ("処理群 1", "対照组 1" both "1") never overwrite each other."""
    labels = [str(label) for _, label in jobs]
    alone = len(set(labels)) == len(labels)
    seen: dict[str, int] = {}
    stems = []
    for (group, _), label in zip(jobs, labels):
        named = label if alone or label.lower().startswith(group.lower()) else f"{group} {label}"
        stem = f"{safe_name(named.replace('µ', 'u').replace('μ', 'u'))}{suffix}"
        seen[stem] = seen.get(stem, 0) + 1
        stems.append(stem if seen[stem] == 1 else f"{stem}_{seen[stem]}")
    return stems


# The run record's key for the rows a run's own contrasts tested: its per-stack table's
# name and the `fluorostats stats` --where / --measure-where filters that select those rows,
# so `stats` on that table tests what the run tested (`contrast_rows`).
CONTRAST_ROWS = "contrast_rows"
# A manifest run's contrasts test its primary stacks only, never the extra (aux) ones.
PRIMARY_ROWS = f"role={ROLE_PRIMARY}"


def contrast_rows(table: str, where: list[str], measure_where: Iterable[str] = ()) -> dict:
    """The `CONTRAST_ROWS` record: the run's per-stack ``table`` and its filters."""
    return {CONTRAST_ROWS: {"table": table, "where": where, "measure_where": list(measure_where)}}


# failures.csv's columns, for every analysis: ``stack`` (the label) is empty where the run
# names files, not stacks (quant).
FAILURE_COLUMNS = ["file", "condition", "stack", "error"]


def say_progress(line: str) -> None:
    """A long step's progress (`preprocess.reporting`), as a line of the run's log."""
    print(line, flush=True)


def measure_or_failure(measure, path, *args) -> dict:
    """``measure(path, *args)``, or ``{"error": why, "exception": e}`` for a file that
    cannot be read or measured (`io.READ_ERRORS`), so one bad file never stops the others.
    A long stack says how far it has got (`say_progress`)."""
    try:
        with preprocess.reporting(say_progress):
            return measure(path, *args)
    except READ_ERRORS as e:
        return {"error": str(e).removeprefix(f"{Path(path).name}: "), "exception": e}


def write_failures(path: Path, failures: list[dict]) -> None:
    """``failures.csv``: each skipped file's name, condition, stack label and why."""
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FAILURE_COLUMNS, restval="", extrasaction="ignore")
        w.writeheader()
        w.writerows(failures)


def failures_error(failures: list[dict], total: int) -> str:
    """The message a run that skipped files exits with: how many of ``total``, and each
    one's condition, file and why."""
    listed = "".join(f"\n  {f['condition']}/{f['file']}: {f['error']}" for f in failures)
    return f"{len(failures)} of {total} file(s) could not be measured ({FAILURES_FILE}):{listed}"


def all_failed(first: Exception, failures: list[dict] | tuple[()] = ()) -> ValueError:
    """The error of a run in which no stack could be measured, so nothing is written: the
    first stack's own words (``first``), and what to do about the files that fail. When the
    ``failures`` have different causes each is listed after it, as `failures_error` lists
    them, so the first stack's words are never read as every stack's; with one cause, the
    sentence says it once for all."""
    differ = len({f["error"] for f in failures}) > 1
    listed = "".join(f"\n  {f['condition']}/{f['file']}: {f['error']}" for f in failures)
    return ValueError(
        f"{str(first).rstrip('.')}. No stack could be measured: fix the files that fail "
        f"(re-export a damaged one), or remove them from the manifest.{listed if differ else ''}"
    )

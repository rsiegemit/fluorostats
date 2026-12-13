"""CSV report generation (per-file rows, per-condition summaries) and the
run_config.json record of how an output folder was produced."""

from __future__ import annotations

import csv
import json
import os
import re
import subprocess
from collections.abc import Iterable
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.stats as sps

from . import measures, notes, stats
from .io import OPTIONAL_READERS, READ_ERRORS, reading_record
from .manifest import READING_FIELDS, ROLE_PRIMARY, names_time_points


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
# The record every run writes in its output folder: settings, environment, inputs read.
RUN_RECORD = "run_config.json"
# Every run's omnibus test table (three or more groups) and its list of the files it
# could not measure, by one name each.
OMNIBUS_FILE = "omnibus.csv"
FAILURES_FILE = "failures.csv"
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


def _mode(mode: str) -> tuple[list[str], list[str], list[str]]:
    """``(identifier, metric, record-only columns)`` of a report mode; unknown modes are refused."""
    if mode not in _MODES:
        raise ValueError(f"Unknown report mode {mode!r}; expected one of {sorted(_MODES)}")
    return _MODES[mode]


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
    df = pd.DataFrame(rows, columns=ids + metrics + records + counted + source)

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(str(out_path), index=False)
    return df


def write_per_condition_csv(
    df: pd.DataFrame,
    out_path: Path,
    mode: str = "3d",
) -> pd.DataFrame:
    """Write per-condition summary statistics to CSV: each measure's count, mean, SD
    and median per condition. An angle (`measures.circular_period`) is never averaged
    as a number (179° and 1° are close, their mean 90° is not): its mean is the
    circular mean, its SD the circular SD, in degrees, and it has no median (r14 corr
    M-B)."""
    _, metrics, _ = _mode(mode)
    optional = OBJECT_METRICS[mode] + DENSITY_METRICS[mode] + _OPTIONAL
    available = [c for c in metrics + optional if c in df.columns]

    by_condition = df.groupby("condition")
    summary = by_condition[available].agg(["count", "mean", "std", "median"])
    for c in available:
        if (period := measures.circular_period(c)) is not None:
            summary[(c, "mean")] = by_condition[c].agg(_circular, period, sps.circmean)
            summary[(c, "std")] = by_condition[c].agg(_circular, period, sps.circstd)
            summary[(c, "median")] = np.nan

    # Flatten multi-level column names
    summary.columns = ["_".join(col).strip() for col in summary.columns]
    summary = summary.reset_index()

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


def measure_or_failure(measure, path, *args) -> dict:
    """``measure(path, *args)``, or ``{"error": why, "exception": e}`` for a file that
    cannot be read or measured (`io.READ_ERRORS`), so one bad file never stops the others."""
    try:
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


# the libraries whose versions a run records (beside fluorostats' own); the desktop
# build copies each one's metadata into the frozen engine (build-sidecar.sh)
RECORDED_PACKAGES = ("numpy", "scipy", "scikit-image", "tifffile", "pandas", "matplotlib", "skan")


def environment() -> dict:
    """Package versions + optional-reader availability, for the reproducibility record.

    ``packages["fluorostats"]`` is the version of the code that ran
    (``fluorostats.__version__``, not an installed distribution's), and
    ``fluorostats_commit`` its git commit when it runs from a checkout (see
    `_git_commit`), else the commit a frozen engine was built from (`_build_commit`),
    else None. (The resolved per-file ``voxel_size_um`` is
    recorded per row in ``per_file.csv``.)
    """
    import importlib.metadata as _im
    import importlib.util as _iu
    import platform

    from . import __version__

    here = Path(__file__).parent
    pkgs: dict[str, str | None] = {"fluorostats": __version__}
    for p in RECORDED_PACKAGES:
        try:
            pkgs[p] = _im.version(p)
        except _im.PackageNotFoundError:
            pkgs[p] = None
    readers = {r: _iu.find_spec(r) is not None for r in OPTIONAL_READERS}
    return {
        "python": platform.python_version(),
        "packages": pkgs,
        "fluorostats_commit": _git_commit(here) or _build_commit(here),
        "optional_readers": readers,
    }


# the file holding the commit a frozen engine was built from, which build-sidecar.sh
# writes beside the package: the engine has no checkout to ask git in
BUILD_COMMIT_FILE = "_build_commit.txt"


def _build_commit(package_dir: Path) -> str | None:
    """The commit recorded in ``package_dir``'s `BUILD_COMMIT_FILE`; None without one."""
    try:
        return (package_dir / BUILD_COMMIT_FILE).read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def _git_commit(package_dir: Path) -> str | None:
    """Short SHA of the git checkout ``package_dir`` is tracked in, with ``-dirty``
    when tracked files under it have changes; None when it is not tracked by git
    (an installed package) or git is unavailable."""

    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=package_dir, capture_output=True, encoding="utf-8", check=True
        ).stdout.strip()

    try:
        git("ls-files", "--error-unmatch", "__init__.py")
        sha = git("rev-parse", "--short", "HEAD")
        changed = git("status", "--porcelain", "--untracked-files=no", "--", ".")
    except (OSError, subprocess.CalledProcessError):
        return None
    return f"{sha}-dirty" if changed else sha


# A finished run's status: "complete", or "incomplete" when it left a stack out that
# it was asked to measure (one it could not measure, under ``failures``, or one an
# earlier run could not, ``skipped``). The marker of a run still going (or stopped)
# says "incomplete" too, but holds nothing but its tool; readers of older runs, which
# say "complete" with their ``failures``, read those as before.
STATUS_COMPLETE, STATUS_INCOMPLETE = "complete", "incomplete"
MISSED_KEYS = ("failures", "skipped")


def run_status(nested: dict | None) -> str:
    """`STATUS_INCOMPLETE` when ``nested`` (a run record's structured values) names a
    stack the run did not measure (`MISSED_KEYS`), else `STATUS_COMPLETE`."""
    missed = any((nested or {}).get(k) for k in MISSED_KEYS)
    return STATUS_INCOMPLETE if missed else STATUS_COMPLETE


def record_skipped(output_dir: Path, skipped: list[str]) -> bool:
    """Add ``skipped`` (stacks left out because an earlier run could not measure them)
    to the finished run's record in ``output_dir`` and mark it incomplete; whether a
    record was there to change (an unreadable one is left as it is)."""
    path = Path(output_dir) / RUN_RECORD
    record = _read_record(path) if path.is_file() else None
    if record is None or not skipped:
        return False
    record = {**record, "status": STATUS_INCOMPLETE, "skipped": [*skipped]}
    path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return True


def record_windows_fitted(output_dir: Path, depth_um: float | None) -> bool:
    """Say in the finished run's record in ``output_dir`` that its AUC windows were
    fitted to its shallowest counted stack, ``depth_um`` deep (Experiment's windows when
    the user set none), under ``auc_windows_fitted_to_um``, so its Methods can say so;
    whether a record was there to change."""
    path = Path(output_dir) / RUN_RECORD
    record = _read_record(path) if path.is_file() else None
    if record is None or depth_um is None:
        return False
    record = {**record, "auc_windows_fitted_to_um": float(depth_um)}
    path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return True


def record_left_out_why(output_dir: Path, why: dict[str, str]) -> bool:
    """Say in the finished run's record in ``output_dir`` why each stack the user's
    experiment left out was left out (``{path: reason}``, e.g. "left out by you"), under
    ``left_out_why``; whether a record was there to change. A choice leaves the run
    complete: `record_skipped` says when it is not."""
    path = Path(output_dir) / RUN_RECORD
    record = _read_record(path) if path.is_file() else None
    if record is None or not why:
        return False
    record = {**record, "left_out_why": dict(why)}
    path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return True


def write_run_config(
    output_dir: Path, params: dict, nested: dict | None = None, tool: str | None = None
) -> Path:
    """Write ``run_config.json``: the run's parameters plus `environment`, so an
    output folder says how it was produced.

    ``tool`` (the command that ran, e.g. ``"depth"``) is the first key, then its
    ``"status"`` (`run_status`: "complete", or "incomplete" with ``failures``,
    replacing `mark_output_dir`'s marker); the tool is how
    `claim_output_dir` knows which tool's outputs a folder holds. The notes on its
    data the run raised (`notes.recorded`) are written under ``notes``. From ``params``
    only paths (as strings) and plain scalars are kept, then how the files were read
    when not as they say (`io.reading_record`: a time-lapse's maximum over time, a pixel
    size given). ``nested`` adds structured
    values verbatim (e.g. a batch driver's resolved manifest); anything not
    JSON-native in it is written as its string form. A resolved manifest's ``sweep``
    (`manifest.sweep_problems`) is also written at the top level, and one whose stacks
    name their time point (`manifest.names_time_points`) is read as ``time_points`` "each".
    """
    config: dict = {} if tool is None else {"tool": tool, "status": run_status(nested)}
    for k, v in params.items():
        if isinstance(v, Path):
            config[k] = str(v)
        elif isinstance(v, (str, int, float, bool, type(None))):
            config[k] = v
    config.update(reading_record())  # how its files were read, when not as they say
    if nested:
        config.update(json.loads(json.dumps(nested, default=str)))
        resolved = config.get("resolved")
        if isinstance(resolved, dict) and "sweep" in resolved:  # a repeat at another value
            config["sweep"] = resolved["sweep"]
        if names_time_points(resolved):  # each time point a sample of its own (R15-1)
            config["time_points"] = "each"
        wrote = (config.get("files_read") or {}).get("output_dir")
        if isinstance(resolved, dict) and wrote:  # the folder written, not the manifest's default
            resolved["output_dir"] = wrote
        if isinstance(resolved, dict):  # read as the run read, an option over the manifest's
            read = reading_record()
            for k in READING_FIELDS:
                resolved.pop(k, None)
            resolved.update({k: read[k] for k in READING_FIELDS if k in read})
    if noted := notes.recorded():  # what the run says of its data (`notes.DataNote`)
        config["notes"] = noted
    config["_environment"] = environment()

    config_path = output_dir / RUN_RECORD
    with open(config_path, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2)
    return config_path


def remove_outputs(paths: Iterable[Path]) -> list[Path]:
    """Delete those of ``paths`` that exist (an earlier run's outputs); return them sorted.

    A tool calls this at the start of a run with the names it writes, so no earlier
    result sits next to this run's. Only the given paths are touched: a symlink is
    removed itself, never followed.
    """
    removed = sorted(p for p in paths if os.path.lexists(p))
    for path in removed:
        path.unlink()
    return removed


def mark_output_dir(out_dir: Path, tool: str) -> None:
    """Create ``out_dir`` and write the ``run_config.json`` marker
    ``{"tool": tool, "status": "incomplete"}``.

    A run marks its folder before its first output, so a folder that an interrupted
    or failed run left is still recognised as ``tool``'s on rerun; `write_run_config`
    replaces the marker with the full record (``"status": "complete"``) at the end.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    marker = {"tool": tool, "status": "incomplete"}
    (out_dir / RUN_RECORD).write_text(json.dumps(marker, indent=2), encoding="utf-8")


def claim_output_dir(
    out_dir: Path, tool: str, owned: Iterable[Path], overwrite: bool = False
) -> list[Path]:
    """Make ``out_dir`` ready for a run of ``tool``; return the earlier outputs removed.

    ``owned`` are the paths the tool writes (``run_config.json`` among them). The
    folder's ``run_config.json`` must name ``tool``: a folder another tool, or a run
    that recorded no tool (one from before 0.9), wrote is refused, and so is one that
    holds any owned name but no record (files the user put there). Then
    `remove_outputs` deletes the owned files and, when the folder exists,
    `mark_output_dir` marks it as ``tool``'s. ``overwrite`` replaces the files
    anyway, with a warning naming those that were not this tool's. Files are named
    relative to ``out_dir``. ValueError otherwise, and for a folder at an owned name
    (``overwrite`` or not: a run deletes files only).
    """
    out_dir = Path(out_dir)
    owned = list(owned)
    folders = [p for p in owned if p.is_dir() and not p.is_symlink()]
    if folders:
        raise ValueError(
            f"output folder {out_dir}: {_names(folders, out_dir)} is a folder, where "
            f"fluorostats {tool} writes a file. Move or rename it, or choose another folder."
        )
    record = out_dir / RUN_RECORD
    present = [p for p in owned if os.path.lexists(p) and p != record]
    found = None
    if record.exists():
        recorded = _read_record(record)
        if recorded is None or recorded.get("tool") != tool:
            found = f"holds {_whose(recorded)}"
    elif present:
        found = f"holds {_names(present, out_dir)} but no run_config.json"
    if found is None:
        removed = remove_outputs(owned)
    else:
        removed = _foreign(out_dir, tool, owned, overwrite, found)
    if out_dir.is_dir():
        mark_output_dir(out_dir, tool)
    return removed


def _read_record(record: Path) -> dict | None:
    """A run_config.json's contents; None when it is unreadable or not a JSON object
    (the caller then treats the folder as not this tool's)."""
    try:
        data = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _whose(record: dict | None) -> str:
    """Who wrote a folder whose run_config.json holds ``record`` (None: unreadable)."""
    if record is not None and "tool" not in record:
        return (
            "a run from an earlier fluorostats version (its run_config.json names no "
            "tool; pass --overwrite once to rerun there)"
        )
    recorded = None if record is None else record["tool"]
    if isinstance(recorded, str):
        return f"written by fluorostats {recorded} (run_config.json)"
    return "an unrecorded run (run_config.json)"


def _foreign(out_dir: Path, tool: str, owned: list[Path], overwrite: bool, found: str):
    """Refuse a folder whose files this tool did not write, or (``overwrite``) say
    which are replaced and remove them."""
    if not overwrite:
        raise ValueError(
            f"output folder {out_dir} {found}; fluorostats {tool} would replace files it "
            "did not write. Choose another folder, or pass --overwrite (overwrite=True)."
        )
    names = _names([p for p in owned if os.path.lexists(p)], out_dir)
    notes.warn(
        f"{out_dir}: replacing {names}, not written by an earlier fluorostats {tool} run.",
        RuntimeWarning,
        stacklevel=3,
    )
    return remove_outputs(owned)


def _names(paths: list[Path], out_dir: Path) -> str:
    """``paths`` relative to ``out_dir``, sorted and comma-separated, for a message."""
    return ", ".join(sorted(p.relative_to(out_dir).as_posix() for p in paths))


def stale_notices(removed: list[Path]) -> list[str]:
    """One line per removed earlier output that this run did not write again."""
    return [f"Removed stale {p} (not produced by this run)" for p in removed if not p.exists()]

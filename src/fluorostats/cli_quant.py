"""A quant run's tail, shared by quant3d and quant2d (`cli`): its per-file and
per-condition tables, the comparison plots and pvalues.csv, failures.csv, and the run
record that replaces the "incomplete" marker."""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import click
import pandas as pd

from . import cli_conditions
from . import (
    cli_measure,
    cli_options,
    cli_paths,
    colors,
    natural_order,
    plane_sequence,
    plots,
    pubfig,
    report,
    sample_names,
    stats,
    stats_omnibus,
)
from .report import QUANT_OUTPUTS  # importable from here, where quant runs write them

_PVALUES = Path(QUANT_OUTPUTS["comparisons"])
_OMNIBUS = Path(QUANT_OUTPUTS["omnibus"])


def report_and_plot(rows, output_path, mode, metrics, no_plots, look) -> None:
    """Write per-file + per-condition CSVs, echo the summary, then plots/p-values."""
    df = report.write_per_file_csv(rows, output_path / QUANT_OUTPUTS["per_sample"], mode=mode)
    # files that mix units: the measures in µm stay in per_file.csv, out of what compares files
    missing = [report.missing_axes(r.get("voxel_size_source")) for r in rows]
    df = df.drop(columns=report.unit_measures_left_out(df.columns, missing))
    summary = report.write_per_condition_csv(
        df,
        output_path / QUANT_OUTPUTS["group_summary"],
        mode=mode,
        # as the plots draw them by default: the groups' order, else the conditions' reading order
        order=_plot_order(df, look.get("table_order"))
        or natural_order.run_order(df["condition"].unique()),
    )

    if any(report.OBJECT_DIAMETERS in r for r in rows):  # --count-objects
        report.write_objects_csv(rows, output_path / QUANT_OUTPUTS["objects"])
    if any(report.SPHEROID_PROFILE in r for r in rows):  # --spheroid-geometry
        report.write_spheroid_profile_csv(rows, output_path / QUANT_OUTPUTS["spheroid_profile"])
    click.echo(f"\nPer-file results: {output_path / QUANT_OUTPUTS['per_sample']}")
    click.echo(f"Per-condition summary: {output_path / QUANT_OUTPUTS['group_summary']}")

    click.echo("\n--- Per-condition summary ---")
    click.echo(summary.to_string(index=False))

    _write_plots_and_pvalues(df, metrics, output_path, no_plots, look)


def _write_plots_and_pvalues(df, metrics, output_path, no_plots, look):
    """Shared quant2d/quant3d tail: per-metric plots, summary panel, p-values.

    Draws only when plots are enabled and there is more than one condition.
    """
    if not no_plots and len(df["condition"].unique()) > 1:
        draw_plots_and_pvalues(df, metrics, output_path / _PVALUES.parent, look)


def grouped(files: list[Path], conditions: Path | None, condition_from: str):
    """The files to measure and how each one's condition is named: by --condition-from,
    or by the groups of --conditions (`cli_conditions.condition_groups`), then also returned.
    By file name, the conditions are read from each folder's names (`cli_conditions.name_conditions`)
    and said on the console. A container's images are each a sample (`cli_measure.each_series`;
    with --conditions, `cli_conditions.condition_groups` names them)."""
    if conditions is None:
        files = cli_measure.each_series(files)
    if conditions is None and condition_from == "filename":
        of = cli_conditions.name_conditions(files)
        cli_conditions.say_pooled_dates(files, of)
        counts = Counter(of.values())
        said = ", ".join(f"{c} ({n} file{'s' * (n != 1)})" for c, n in counts.items())
        click.echo(f"Conditions from the file names: {said}")
        if len(counts) > 1 and set(counts.values()) == {1}:
            click.echo(
                "Every condition holds one file, so none can be tested. If the numbers in the "
                "names are replicates, name the conditions with --conditions, or use "
                "--condition-from parent."
            )
        return files, of, []
    if conditions is None:
        cli_conditions.say_pooled_conditions(files, condition_from)
        cli_conditions.say_loose_files(files, condition_from)
        _hint_name_split(files, condition_from)
        return files, condition_from, []
    source = click.get_current_context().get_parameter_source("condition_from")
    if source == click.core.ParameterSource.COMMANDLINE:
        raise click.UsageError(
            "--condition-from and --conditions both name the conditions; give one"
        )
    return cli_conditions.condition_groups(conditions, files)


def samples(input_path: Path, volumes: bool, label_images: str, leave_out, conditions, condition_from):  # fmt: skip
    """The files a quant command measures under ``input_path`` (``volumes``: quant3d's), and
    what it found on the way: ``(found, labels_out, auto_out, files, blanks, condition_of,
    groups)``. Refused: planes of one stack, a channel per file, nothing to measure."""
    found, labels_out, auto_out = cli_paths.find_samples(input_path, volumes, label_mode=label_images)  # fmt: skip
    cli_paths.refuse_planes(found, input_path)
    files, blanks = cli_paths.leave_out(found, input_path, leave_out)
    files, condition_of, groups = grouped(files, conditions, condition_from)
    cli_paths.refuse_channel_files(files, input_path)
    cli_paths.note_blank_names(files)
    files = cli_measure.each_time_point(files)
    if not files:
        raise cli_paths.nothing_found(input_path, volumes, auto_out)
    return found, labels_out, auto_out, files, blanks, condition_of, groups


def _hint_name_split(files: list[Path], condition_from: str) -> None:
    """Say, as `grouped` says what --condition-from filename read, when the folders make one
    condition of ``files``, or one for each date or batch (`sample_names.names_sessions`),
    but their names make two or more of at least two files each ("Ctrl_A" .. "Drug_C" in one
    folder; "Ctrl_1" .. "Drug_2" in each day's): nothing is tested, or the days are compared,
    and the split is one option away."""
    folders = sorted({cli_conditions.get_condition(f, condition_from) for f in files})
    sessions = sample_names.names_sessions(folders)
    if len(folders) != 1 and not sessions:
        return
    # the run does not split by names here: only the groups `split_by_name` makes count, as the interface's
    # "Split by file name" does (r39 app-real N2); a stray is no condition of its own, so it is not said
    counts = Counter(cli_conditions.name_conditions(files, as_run=False).values())
    if sum(n >= 2 for n in counts.values()) >= 2:
        said = ", ".join(f"{c} ({n} files)" for c, n in counts.items() if n >= 2)
        what = (
            f"The conditions are the folders {', '.join(folders)}: when the files were taken, "
            "not what was done, so a run compares one with the other, but"
            if sessions
            else f"All {len(files)} files are one condition, so none can be tested, but"
        )
        # plate wells are each a condition, never pooled by row: a layout of one condition per
        # row or column is the user's to say (the owner's decision)
        wells = all(sample_names.is_well(cli_paths.sample_stem(f)) for f in files)
        rows = (
            " (each plate well a condition of its own; if a row or column of the plate is one "
            "condition, name the conditions with --conditions)"
            if wells
            else ""
        )
        click.echo(
            f"{what} their names read as {said}{rows}. If those are the conditions, use "
            "--condition-from filename (or name each with --conditions)."
        )


def plot_look(config: dict, groups: list[dict] | None = None) -> dict:
    """The --plot-order, --plot-colors and --plot-percent of a quant run; the groups of
    --conditions give the order and colours those options leave unset, and the control
    (drawn in the board's grey when it has no colour)."""
    look = {k: config[k] for k in ("plot_order", "plot_colors", "plot_percent")}
    if groups:
        look["table_order"] = [g["name"] for g in groups]
        look["plot_order"] = look["plot_order"] or look["table_order"]
        look["group_colors"] = colors.manifest_colors(groups)
        look["control"] = next((g["name"] for g in groups if g.get("control") is True), None)
    return look


def _plot_order(df: pd.DataFrame, given: str | list[str] | None) -> list[str] | None:
    """The conditions in --plot-order's order (or the groups' list, names as written),
    any it does not name after them in run order (`natural_order.run_order`);
    None (the plots' own reading order) when it is unset."""
    if not given:
        return None
    present = natural_order.run_order(df["condition"].unique())
    names = cli_options.split_items(given) if isinstance(given, str) else given
    named = [c for c in dict.fromkeys(names) if c in present]
    return named + [c for c in present if c not in named]


def measure_and_report(kind: str, config: dict, measure, previous: list[Path], metrics) -> None:
    """quant3d's or quant2d's (``kind``) shared sequence once its files are found and its
    folder claimed: measure ``config["files"]`` with ``measure``, mark the folder, write
    the tables and plots of the ``metrics`` (when any file was measured; else the
    marker stays), then `finish`."""
    out = config["output_path"]
    paths = Path(config["input_path"])  # where per_file.csv's `path` starts, as a manifest run's
    label = "Processing volumes" if kind == "quant3d" else "Processing images"
    rows, failures = cli_measure.quantify_files(
        config["files"], config["condition_of"], label, measure, config["workers"], paths
    )
    report.mark_output_dir(out, kind)  # before the first table
    if rows:
        look = plot_look(config, config["groups"])
        report_and_plot(rows, out, kind[-2:], metrics, config["no_plots"], look)
    finish(out, config, previous, kind, failures, len(config["files"]))


def _plane_hint(files: list[Path], failures: list[dict]) -> str:
    """What to add to a run's failure message when the files that failed as single planes
    are numbered one after another: they may be one stack saved plane by plane."""
    planes = {f["file"] for f in failures if cli_measure.SINGLE_PLANE in f["error"]}
    stacks = plane_sequence.numbered_planes(f for f in files if cli_paths.sample_name(f) in planes)
    if not stacks:
        return ""
    first = next(iter(stacks.values()))
    return (
        f"\n{len(stacks)} folder(s) hold files numbered one after another ({first[0].name} … "
        f"{first[-1].name}): if they are the z planes of one stack, put z in their names "
        "(stack_z001.tif) and each stack's planes in a folder of its own, and the 3D "
        "analysis reads that folder as one stack."
    )


def finish(output_path: Path, config: dict, previous: list[Path], tool: str, failures, n) -> None:
    """Write ``failures.csv`` (`report.write_failures`) when files of the ``n`` failed;
    unless all failed, record the run, the absolute paths it read and those --leave-out
    left out, if any (last: the record replaces the "incomplete" marker); name the earlier outputs
    it removed and did not write again; then exit 1 naming the failed files."""
    if failures:
        report.write_failures(output_path / QUANT_OUTPUTS["failures"], failures)
    if len(failures) < n:
        read = {
            "files": [str(f.resolve()) for f in config["files"]],
            "output_dir": str(output_path.resolve()),
        }
        left_out = [str(f.resolve()) for f in config["blanks"]]
        labels = [str(f.resolve()) for f in config["labels_out"]]
        nested = {
            "files_read": read,
            **({"blanks_left_out": left_out} if left_out else {}),
            **({"label_images_left_out": labels} if labels else {}),
            # the files it left out by itself: empty, a copy in another format, a preview
            **({"left_out_auto": config["auto_out"]} if config.get("auto_out") else {}),
            # the files it could not measure (failures.csv): read, never among the results
            **({"failures": failures} if failures else {}),
        }
        if config.get("groups"):  # --conditions: the conditions as the run resolved them
            nested["resolved"] = {"groups": config["groups"]}
        elif isinstance(config["condition_of"], dict):  # by file name: the grouping read
            by_name: dict[str, list[str]] = {}
            for (path, *_), condition in config["condition_of"].items():
                by_name.setdefault(condition, []).append(str(Path(path).resolve()))
            nested["conditions_by_name"] = by_name
        report.write_run_config(output_path, config, nested, tool=tool)
    for line in report.stale_notices(previous):
        click.echo(line)
    if failures:
        raise click.ClickException(
            report.failures_error(failures, n) + _plane_hint(config["files"], failures)
        )


# The plots as before the --plot-* options: sorted, the theme's colours, fractions as 0-1.
_PLAIN_LOOK = {"plot_order": None, "plot_colors": None, "plot_percent": False}


def draw_plots_and_pvalues(df, metrics, plot_dir, look=_PLAIN_LOOK) -> None:
    """Draw the per-metric plots, the summary panel and pvalues.csv into ``plot_dir``,
    in the house figure theme, in the order, colours and scale ``look`` asks for (the
    tests use the measured values)."""
    pubfig.apply_style("house")
    has_replicates = any(len(df[df["condition"] == c]) > 1 for c in df["condition"].unique())
    # unmeasured metrics (e.g. skeleton columns under --no-skeleton) are neither
    # plotted nor listed as untestable pairs in pvalues.csv
    metrics = [m for m in metrics if m in df.columns and df[m].notna().any()]
    # the measures the run switched on, measured: charted on the board, so plotted here like
    # the usual ones, and tested in a family of their own
    switched_on = [m for m in report.SWITCHED_ON_TESTED if m in df.columns and df[m].notna().any()]
    order = _plot_order(df, look["plot_order"])
    given = cli_options.parse_colors(look["plot_colors"], "--plot-colors")
    palette = {**look.get("group_colors", {}), **given} or None
    # a calibrated run's areas are drawn in µm² (the tables' choice, `report.micron_columns`),
    # in place of their px² twins, which stay the tested columns: one family, so a twin would
    # move every q
    in_um2 = report.in_microns(df, metrics)
    plotted = [*metrics, *(m for m in switched_on if m not in metrics)]
    plotted = [in_um2.get(m, m) for m in plotted]
    shown, labels = plots.as_percent(df, plotted) if look["plot_percent"] else (df, {})
    look_of = {"order": order, "palette": palette, "control": look.get("control")}
    for metric in plotted:
        label = labels.get(metric)
        if has_replicates:
            plots.bar_mean_sem(shown, metric, plot_dir / f"{metric}_bar.png", label, **look_of)
        box = plot_dir / f"{metric}_box.png"
        plots.boxplot_by_condition(shown, metric, box, label, **look_of)

    # p-values first, so the summary panel's stars use the same BH q-values as pvalues.csv;
    # none drawn on time points counted as samples, whose tests are flagged instead
    pvals = stats.compute_pvalues(df, metrics, switched_on) if has_replicates else None
    pvals = None if pvals is None else stats.flag_pseudo_replication(pvals)
    # a µm² panel takes its px² twin's stars when the files share one pixel size (same ranks)
    stars = {px: um2 for px, um2 in in_um2.items() if report.one_pixel_size(df, px, um2)}
    plots.summary_panel(
        shown,
        [in_um2.get(m, m) for m in metrics],
        plot_dir / report.SUMMARY_PANEL,
        show_pvalues=has_replicates and not stats.pseudo_replicated(),
        pvalues=None if pvals is None else pvals.assign(metric=pvals["metric"].replace(stars)),
        labels=labels,
        **look_of,
    )

    if pvals is not None:
        if len(pvals) > 0:
            pvals.to_csv(str(plot_dir / _PVALUES.name), index=False)
            click.echo(f"\nStatistical comparisons: {plot_dir / _PVALUES.name}")
        # with three or more conditions, whether any differs at all (one test per measure)
        omnibus = stats_omnibus.omnibus_table(
            df,
            metrics,
            "condition",
            secondary=switched_on,
            secondary_noun=stats_omnibus.SWITCHED_ON_NOUN,
        )
        if len(omnibus) > 0:
            omnibus.to_csv(str(plot_dir / _OMNIBUS.name), index=False)
            click.echo(f"Kruskal–Wallis across the conditions: {plot_dir / _OMNIBUS.name}")

    click.echo(f"Plots saved to {plot_dir}")

"""CLI entry point: fluorostats quant3d / quant2d / depth / viability / domains / gui / formats
(stats and power: `cli_stats`; figure / project / render: cli_figures,
cli_project and cli_render)."""

from __future__ import annotations

import functools
from collections.abc import Iterable
from pathlib import Path

import click
import matplotlib
import pandas as pd

from . import cli_field, cli_measure, cli_objects, cli_options, cli_paths, cli_stats, ground_truth
from . import io as iq_io
from . import natural_order, notes, parallel, plots, pubfig, report, segment, skeleton, stats
from . import stats_omnibus
from .cli_paths import CONDITION_FROM  # the --condition-from registry, importable from here

# REU-5: no committed benchmark table chose these result-changing defaults yet (an
# open item): quant3d --threshold-scale 0.9, quant2d --threshold li and --bg-radius 15
# (--min-branch-length is skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM, documented there).

# Every command that writes an output folder takes the same --overwrite (CFG-1); the
# options several commands share are defined once in cli_options.
_overwrite_option = cli_options.overwrite_option
# The manifest commands' --output, and the options quant2d and quant3d share.
_manifest_output_option = click.option(
    "--output",
    "output_dir",
    default=None,
    type=click.Path(),
    help="Output folder; default: the manifest's output_dir",
)
_quant_output_option = click.option(
    "--output",
    "output_dir",
    required=True,
    type=click.Path(),
    help="Output folder for results (not inside --input)",
)
_condition_option = click.option(
    "--condition-from",
    "condition_from",
    type=click.Choice(list(CONDITION_FROM)),
    default="parent",
    show_default=True,
    help="How to assign condition labels",
)
_conditions_option = click.option(
    "--conditions",
    "conditions",
    default=None,
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    help="A JSON file naming each condition's files (a manifest's groups: name, stacks "
    "[{path}], control, color) in place of --condition-from: only the files it names are "
    "measured, and the plots follow its order and colours. Recorded under resolved.groups "
    "in run_config.json",
)
_channel_option = cli_options.channel_option
_leave_out_option = click.option(
    "--leave-out",
    "leave_out",
    multiple=True,
    type=click.Path(exists=True, path_type=Path),
    help="A file under --input not to measure as a sample, e.g. a blank (no-dye control); "
    "repeatable. Recorded under blanks_left_out in run_config.json",
)

# The metrics quant3d plots and tests between conditions (pvalues.csv): every reported
# metric except n_branches, as in earlier releases. quant2d's are report.METRICS_2D.
QUANT3D_TESTED = tuple(m for m in report.METRICS_3D if m != "n_branches")
# The tables quant3d and quant2d write, by what each holds (the GUI reads them by role).
QUANT_OUTPUTS = {
    "per_sample": "per_file.csv",
    "group_summary": "per_condition.csv",
    "comparisons": "plots/pvalues.csv",
    "omnibus": "plots/omnibus.csv",
    "failures": "failures.csv",
    "objects": "objects.csv",
}
_PVALUES = Path(QUANT_OUTPUTS["comparisons"])
_OMNIBUS = Path(QUANT_OUTPUTS["omnibus"])
_label_images_option = click.option(
    "--label-images",
    "label_images",
    type=click.Choice(ground_truth.LABEL_MODES),
    default="beside",
    show_default=True,
    help="Which files named like a label image or mask (labels, mask, gt, truth) are left "
    "out of the samples: 'beside' those with the image they label beside them, 'all' every "
    "one, 'none' none (all measured). Those left out are recorded under "
    "label_images_left_out in run_config.json. With --conditions the groups decide: a label "
    "image they name is measured",
)


def quant_inputs(
    kind: str, root: Path, leave_out: Iterable[str] = (), label_mode: str = "beside"
) -> list[Path]:
    """The samples quant3d or quant2d (``kind``) measures under ``root``
    (`cli_paths.find_samples` with ``label_mode``, said nothing about), less the files
    ``leave_out`` names (``--leave-out``): the GUI counts these too."""
    gone = {Path(p).resolve() for p in leave_out}
    found, _ = cli_paths.find_samples(root, kind == "quant3d", echo=False, label_mode=label_mode)
    return [f for f in found if f.resolve() not in gone]


@click.group()
@click.pass_context
def cli(ctx):
    """FluoroStats — Universal fluorescence microscopy image quantification."""
    matplotlib.use("Agg")  # every command writes figures to files; none opens a window
    # what a run must disclose about its data, recorded in its run_config.json
    ctx.with_resource(notes.recording())


@cli.command()
def formats():
    """List all supported file formats and their availability."""
    click.echo("Supported formats:\n")
    for ext, desc in sorted(iq_io.supported_formats().items()):
        marker = "x" if "requires" not in desc else " "
        click.echo(f"  [{marker}] {ext:<8} {desc}")
    readers = " ".join(iq_io.OPTIONAL_READERS)
    click.echo(
        f'\nInstall all readers: pip install -e ".[all]" in a checkout, or pip install {readers}'
    )


# ---------------------------------------------------------------------------
# depth — probe-penetration / permeability analysis (manifest driven)
# ---------------------------------------------------------------------------


@cli.command("depth")
@click.argument("manifest", type=click.Path(exists=True))
@_manifest_output_option
@_overwrite_option
@cli_measure.reading_options
@cli_measure.workers_option
def depth_cmd(manifest, output_dir, overwrite, workers):
    """Depth-penetration analysis from a JSON manifest.

    Compares how far a fluorescent probe penetrates a material across
    conditions: blank-subtracted and surface-normalised mean-intensity-vs-
    depth profiles plus AUC over one or more depth windows. Writes tidy CSVs
    (for Prism/replotting) and publication figures. See
    ``fluorostats.depth_batch`` for the manifest schema.
    """
    from . import depth_batch  # on use: the other commands never load the batch driver

    out = _run_driver(depth_batch.run, manifest, output_dir, overwrite, workers)
    click.echo(f"Done. Outputs in {out}/")


# ---------------------------------------------------------------------------
# viability — Live/Dead viability analysis (manifest driven)
# ---------------------------------------------------------------------------


@cli.command("viability")
@click.argument("manifest", type=click.Path(exists=True))
@_manifest_output_option
@_overwrite_option
@cli_measure.reading_options
@cli_measure.workers_option
def viability_cmd(manifest, output_dir, overwrite, workers):
    """Live/Dead viability analysis from a JSON manifest.

    Quantifies two-channel Live/Dead z-stacks grouped by condition: area /
    coverage and count-based viability (cc/watershed/maxima consensus and
    spread), transparent regime detection, per-FOV cell density, and 2D-MIP-
    vs-3D coverage bias. Writes tidy CSVs. See ``fluorostats.viability_batch``
    for the manifest schema.
    """
    from . import viability_batch  # on use: the other commands never load the batch driver

    out = _run_driver(viability_batch.run, manifest, output_dir, overwrite, workers)
    click.echo(f"Done. Outputs in {out}/")


# ---------------------------------------------------------------------------
# domains — tracer-enriched domain segmentation (manifest driven)
# ---------------------------------------------------------------------------


@cli.command("domains")
@click.argument("manifest", type=click.Path(exists=True))
@_manifest_output_option
@_overwrite_option
@cli_measure.reading_options
@cli_measure.workers_option
def domains_cmd(manifest, output_dir, overwrite, workers):
    """Tracer-enriched domain analysis from a JSON manifest.

    Segments phase-separated inclusions brighter than the matrix around them
    in soaked-tracer z-stacks (e.g. FITC-dextran in a hydrogel blend), grouped
    by condition: count, density, volume fraction, size, shape, depth and
    inside-vs-matrix enrichment, with QC overlays and 3D renders. See
    ``fluorostats.domains_batch`` for the manifest schema.
    """
    from . import domains_batch  # on use: the other commands never load the batch driver

    out = _run_driver(domains_batch.run, manifest, output_dir, overwrite, workers)
    click.echo(f"Done. Outputs in {out}/")


# ---------------------------------------------------------------------------
# gui — the local web interface
# ---------------------------------------------------------------------------


@cli.command("gui")
@click.option(
    "--root",
    "roots",
    multiple=True,
    type=click.Path(exists=True, file_okay=False),
    help="A folder the interface may open files from (repeatable); default: your home folder",
)
@click.option(
    "--port", type=click.IntRange(0, 65535), default=0, help="Port; default: any free port"
)
@click.option("--no-browser", is_flag=True, help="Do not open the interface in a browser")
@click.option(
    "--workdir",
    type=click.Path(file_okay=False),
    default=None,
    help="Where jobs keep their logs and default outputs; default: ~/.fluorostats/gui",
)
def gui_cmd(roots, port, no_browser, workdir):
    """Open the FluoroStats interface in your browser (runs locally only)."""
    try:
        # exception MOD-3: the gui extra (fastapi, uvicorn) is optional, so the interface
        # is imported only when this command runs and a missing extra is reported here,
        # not raised by every command; it also points up to gui, whose catalog reads
        # this module's click options (the one source of the quant settings).
        from .gui import GuiSettings, serve
    except ImportError as e:
        raise click.ClickException(
            f"the interface needs the gui extra ({e.name} is missing): "
            'pip install "fluorostats[gui]"'
        ) from e
    settings = GuiSettings.create(list(roots) or None, workdir)
    serve(settings, port=port, open_browser=not no_browser)


def _run_driver(run, manifest: str, *args) -> Path:
    """A batch driver's ``run``. A problem with the manifest or the data it names (a
    ValueError, which JSON syntax errors and file-format errors are too) is printed as
    ``Error: <message>`` with exit status 1, not as a traceback."""
    try:
        return run(Path(manifest), *args)
    except ValueError as e:
        raise click.ClickException(str(e)) from e


# ---------------------------------------------------------------------------
# quant3d
# ---------------------------------------------------------------------------


@cli.command()
@click.option(
    "--input",
    "input_dir",
    required=True,
    type=click.Path(exists=True),
    help="Folder with .oib/.oif/.tif volumes",
)
@_quant_output_option
@_condition_option
@_conditions_option
@_leave_out_option
@_label_images_option
@cli_options.segmentation_options
@cli_options.downsample_xy_option
@click.option("--no-overlays", is_flag=True, help="Skip QC overlay PNGs")
@click.option("--no-plots", is_flag=True, help="Skip comparison plots")
@click.option(
    "--no-skeleton",
    is_flag=True,
    help="Skip skeleton analysis (faster); skeleton columns are left blank",
)
@click.option(
    "--prune/--no-prune",
    default=False,
    show_default=True,
    help="Prune short skeleton spurs before counting (field-standard branch/junction counts, "
    "matching Fiji AnalyzeSkeleton / AngioTool / REAVER); off = raw skeleton (CAN AFFECT RESULTS)",
)
@click.option(
    "--min-branch-length",
    type=click.FloatRange(min=0),
    default=skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM,
    show_default=True,
    help="Minimum branch length in µm for spur pruning when --prune is set (CAN AFFECT RESULTS)",
)
@cli_measure.object_options
@cli_measure.save_labels_option
@cli_objects.options(3)
@cli_field.options(3)
@cli_options.coverage_tiling_options
@cli_options.densities_option
@cli_options.plot_look_options
@_overwrite_option
@cli_measure.reading_options
@cli_measure.workers_option
def quant3d(
    input_dir,
    output_dir,
    condition_from,
    conditions,
    leave_out,
    label_images,
    channel,
    threshold,
    threshold_scale,
    min_size,
    sigma,
    bg_radius,
    opening,
    downsample_xy,
    no_overlays,
    no_plots,
    no_skeleton,
    prune,
    min_branch_length,
    count_objects,
    split_min_distance_um,
    save_labels,
    object_spacing,
    object_homogeneity,
    point_pattern,
    radial_centre,
    exclude_border_objects,
    associate_channel,
    texture,
    intensity_morphometry,
    tile_grid,
    tile_reducer,
    densities,
    plot_order,
    plot_colors,
    plot_percent,
    overwrite,
    workers,
):
    """Quantify 3D confocal z-stacks: volume fraction, connectivity, skeleton,
    and spatial-coverage uniformity (tile CV + Moran's I)."""
    pruning = prune or _given("min_branch_length")
    if no_skeleton and pruning:
        raise click.UsageError("--prune / --min-branch-length have no effect with --no-skeleton")
    input_path = Path(input_dir)
    output_path = cli_paths.output_outside_input(input_path, Path(output_dir))

    # Resolve channel override
    ch_override = _parse_channel(channel)

    # Find volume files
    # --conditions names every file it measures: a label image it names is measured, one it
    # does not is named as not measured (`cli_paths.condition_groups`)
    label_images = "none" if conditions else label_images
    found, labels_out = cli_paths.find_samples(input_path, True, label_mode=label_images)
    files, blanks = cli_paths.leave_out(found, input_path, leave_out)
    files, condition_of, groups = _grouped(files, conditions, condition_from)
    files = cli_measure.each_time_point(files)
    if not files:
        raise click.UsageError(f"No volume files found in {input_path}")
    workers = parallel.resolve_workers(workers, files)
    config = dict(locals())  # recorded in run_config.json once the run has succeeded
    previous = cli_paths.claim_output(
        output_path, "quant3d", overwrite, not no_overlays or save_labels
    )

    click.echo(f"Found {len(files)} volume file(s)")

    measure = functools.partial(
        cli_measure.measure_volume,
        ch_override=ch_override,
        sigma=sigma,
        bg_radius=bg_radius,
        opening=opening,
        threshold=threshold,
        threshold_scale=threshold_scale,
        min_size=min_size,
        downsample_xy=downsample_xy,
        no_skeleton=no_skeleton,
        prune=prune,
        min_branch_length=min_branch_length,
        count_objects=cli_objects.counts_objects(config),
        split_min_distance_um=split_min_distance_um,
        analyses=_analyses(config),
        tile_grid=cli_options.parse_tile_grid(tile_grid),
        tile_reducer=tile_reducer,
        densities=densities,
        overlay_dir=None if no_overlays else output_path / "overlays",
        labels_dir=output_path / cli_measure.LABELS_DIR if save_labels else None,
        input_root=input_path,
    )
    rows, failures = cli_measure.quantify_files(
        files,
        condition_of,
        "Processing volumes",
        measure,
        workers,
        _paths_from(input_path, conditions),
    )

    report.mark_output_dir(output_path, "quant3d")  # before the first table
    if rows:  # no file measured: no tables, and the marker stays (_finish)
        _report_and_plot(
            rows,
            output_path,
            "3d",
            list(QUANT3D_TESTED),
            no_plots,
            "3D quantification summary",
            _plot_look(config, groups),
        )
    _finish(output_path, config, previous, "quant3d", failures, len(files))


# ---------------------------------------------------------------------------
# quant2d
# ---------------------------------------------------------------------------


@cli.command()
@click.option(
    "--input",
    "input_dir",
    required=True,
    type=click.Path(exists=True),
    help="Folder with 2D images (.png/.tif, or single-plane .oib/.czi/.nd2/.lif; z-stacks are refused)",
)
@_quant_output_option
@_condition_option
@_conditions_option
@_leave_out_option
@_label_images_option
@_channel_option
@click.option(
    "--threshold",
    type=click.Choice(segment.METHODS),
    default="li",
    show_default=True,
    help="Threshold algorithm (CAN AFFECT RESULTS); see segment.binarize",
)
@click.option(
    "--threshold-scale",
    type=click.FloatRange(min=0, min_open=True),
    default=1.0,
    show_default=True,
    help="Scale threshold by this factor (lower=more sensitive; CAN AFFECT RESULTS)",
)
@click.option(
    "--min-size",
    type=click.IntRange(min=0),
    default=64,
    show_default=True,
    help="Remove objects smaller than this, in pixels (CAN AFFECT RESULTS)",
)
@click.option(
    "--sigma",
    type=click.FloatRange(min=0),
    default=1.0,
    show_default=True,
    help="Gaussian blur sigma in pixels (CAN AFFECT RESULTS)",
)
@click.option(
    "--bg-radius",
    type=click.IntRange(min=0),
    default=15,
    show_default=True,
    help="Background subtraction disk radius in pixels (0=off; CAN AFFECT RESULTS)",
)
@click.option(
    "--auto-crop/--no-auto-crop",
    default=True,
    show_default=True,
    help="Auto-crop microscope borders before measuring (CAN AFFECT RESULTS)",
)
@click.option("--no-overlays", is_flag=True, help="Skip QC overlay PNGs")
@click.option("--no-plots", is_flag=True, help="Skip comparison plots")
@cli_measure.object_options
@cli_measure.save_labels_option
@cli_objects.options(2)
@cli_field.options(2)
@cli_options.coverage_tiling_options
@cli_options.plot_look_options
@_overwrite_option
@cli_measure.reading_options
@cli_measure.workers_option
def quant2d(
    input_dir,
    output_dir,
    condition_from,
    conditions,
    leave_out,
    label_images,
    channel,
    threshold,
    threshold_scale,
    min_size,
    sigma,
    bg_radius,
    auto_crop,
    no_overlays,
    no_plots,
    count_objects,
    split_min_distance_um,
    save_labels,
    object_shape,
    object_spacing,
    object_homogeneity,
    point_pattern,
    radial_centre,
    exclude_border_objects,
    associate_channel,
    texture,
    ring,
    tile_grid,
    tile_reducer,
    plot_order,
    plot_colors,
    plot_percent,
    overwrite,
    workers,
):
    """Quantify 2D fluorescence images: area fraction (cell coverage) and
    spatial-coverage uniformity (tile CV + Moran's I)."""
    input_path = Path(input_dir)
    output_path = cli_paths.output_outside_input(input_path, Path(output_dir))

    ch_override = _parse_channel(channel)

    # --conditions names every file it measures: a label image it names is measured, one it
    # does not is named as not measured (`cli_paths.condition_groups`)
    label_images = "none" if conditions else label_images
    found, labels_out = cli_paths.find_samples(input_path, False, label_mode=label_images)
    files, blanks = cli_paths.leave_out(found, input_path, leave_out)
    files, condition_of, groups = _grouped(files, conditions, condition_from)
    files = cli_measure.each_time_point(files)
    if not files:
        raise click.UsageError(
            f"No image files found in {input_path} "
            f"(quant2d matches {sorted(iq_io.IMAGE_SUFFIXES)})."
        )
    workers = parallel.resolve_workers(workers, files)
    config = dict(locals())  # recorded in run_config.json once the run has succeeded
    previous = cli_paths.claim_output(
        output_path, "quant2d", overwrite, not no_overlays or save_labels
    )

    click.echo(f"Found {len(files)} image file(s)")

    measure = functools.partial(
        cli_measure.measure_image,
        ch_override=ch_override,
        sigma=sigma,
        bg_radius=bg_radius,
        threshold=threshold,
        threshold_scale=threshold_scale,
        min_size=min_size,
        auto_crop=auto_crop,
        count_objects=cli_objects.counts_objects(config),
        split_min_distance_um=split_min_distance_um,
        analyses=_analyses(config),
        tile_grid=cli_options.parse_tile_grid(tile_grid),
        tile_reducer=tile_reducer,
        overlay_dir=None if no_overlays else output_path / "overlays",
        labels_dir=output_path / cli_measure.LABELS_DIR if save_labels else None,
        input_root=input_path,
    )
    rows, failures = cli_measure.quantify_files(
        files,
        condition_of,
        "Processing images",
        measure,
        workers,
        _paths_from(input_path, conditions),
    )
    report.mark_output_dir(output_path, "quant2d")  # before the first table
    if rows:  # no file measured: no tables, and the marker stays (_finish)
        _report_and_plot(
            rows,
            output_path,
            "2d",
            list(report.METRICS_2D),
            no_plots,
            "2D coverage summary",
            _plot_look(config, groups),
        )
    _finish(output_path, config, previous, "quant2d", failures, len(files))


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _report_and_plot(rows, output_path, mode, metrics, no_plots, summary_title, look) -> None:
    """Write per-file + per-condition CSVs, echo the summary, then plots/p-values."""
    df = report.write_per_file_csv(rows, output_path / QUANT_OUTPUTS["per_sample"], mode=mode)
    summary = report.write_per_condition_csv(
        df, output_path / QUANT_OUTPUTS["group_summary"], mode=mode
    )

    if any(report.OBJECT_DIAMETERS in r for r in rows):  # --count-objects
        report.write_objects_csv(rows, output_path / QUANT_OUTPUTS["objects"])
    click.echo(f"\nPer-file results: {output_path / QUANT_OUTPUTS['per_sample']}")
    click.echo(f"Per-condition summary: {output_path / QUANT_OUTPUTS['group_summary']}")

    click.echo("\n--- Per-condition summary ---")
    click.echo(summary.to_string(index=False))

    _write_plots_and_pvalues(df, metrics, output_path, no_plots, summary_title, look)


def _write_plots_and_pvalues(df, metrics, output_path, no_plots, summary_title, look):
    """Shared quant2d/quant3d tail: per-metric plots, summary panel, p-values.

    Draws only when plots are enabled and there is more than one condition.
    """
    if not no_plots and len(df["condition"].unique()) > 1:
        _draw_plots_and_pvalues(df, metrics, output_path / _PVALUES.parent, summary_title, look)


def _paths_from(input_path: Path, conditions: Path | None) -> Path | None:
    """Where per_file.csv's ``path`` column starts: with --conditions, whose groups may hold
    files of one name from different folders, the input folder; else no such column."""
    return None if conditions is None else Path(input_path)


def _grouped(files: list[Path], conditions: Path | None, condition_from: str):
    """The files to measure and how each one's condition is named: by --condition-from,
    or by the groups of --conditions (`cli_paths.condition_groups`), then also returned."""
    if conditions is None:
        return files, condition_from, []
    if _given("condition_from"):
        raise click.UsageError(
            "--condition-from and --conditions both name the conditions; give one"
        )
    return cli_paths.condition_groups(conditions, files)


def _plot_look(config: dict, groups: list[dict] | None = None) -> dict:
    """The --plot-order, --plot-colors and --plot-percent of a quant run; the groups of
    --conditions give the order and colours those options leave unset, and the control
    (drawn in the board's grey when it has no colour)."""
    look = {k: config[k] for k in ("plot_order", "plot_colors", "plot_percent")}
    if groups:
        look["plot_order"] = look["plot_order"] or [g["name"] for g in groups]
        look["group_colors"] = {g["name"]: g["color"] for g in groups if "color" in g}
        look["control"] = next((g["name"] for g in groups if g.get("control") is True), None)
    return look


def _plot_order(df: pd.DataFrame, given: str | list[str] | None) -> list[str] | None:
    """The conditions in --plot-order's order (or the groups' list), any it does not name
    after them in reading order (`natural_order.natural_sorted`); None (the plots' own
    reading order) when it is unset."""
    if not given:
        return None
    present = natural_order.natural_sorted(df["condition"].unique())
    names = given.split(",") if isinstance(given, str) else given
    named = [c for c in dict.fromkeys(g.strip() for g in names) if c in present]
    return named + [c for c in present if c not in named]


def _finish(output_path: Path, config: dict, previous: list[Path], tool: str, failures, n) -> None:
    """Write ``failures.csv`` (file, condition, error) when files of the ``n`` failed;
    unless all failed, record the run, the absolute paths it read and those --leave-out
    left out, if any (last: the record replaces the "incomplete" marker); name the earlier outputs
    it removed and did not write again; then exit 1 naming the failed files."""
    if failures:
        pd.DataFrame(failures, columns=["file", "condition", "error"]).to_csv(
            output_path / QUANT_OUTPUTS["failures"], index=False
        )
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
            # the files it could not measure (failures.csv): read, never among the results
            **({"failures": failures} if failures else {}),
        }
        if config.get("groups"):  # --conditions: the conditions as the run resolved them
            nested["resolved"] = {"groups": config["groups"]}
        report.write_run_config(output_path, config, nested, tool=tool)
    for line in report.stale_notices(previous):
        click.echo(line)
    if failures:
        listed = "".join(f"\n  {f['condition']}/{f['file']}: {f['error']}" for f in failures)
        raise click.ClickException(
            f"{len(failures)} of {n} file(s) could not be measured (failures.csv):{listed}"
        )


# The plots as before the --plot-* options: sorted, the theme's colours, fractions as 0-1.
_PLAIN_LOOK = {"plot_order": None, "plot_colors": None, "plot_percent": False}


def _draw_plots_and_pvalues(df, metrics, plot_dir, summary_title, look=_PLAIN_LOOK) -> None:
    """Draw the per-metric plots, the summary panel and pvalues.csv into ``plot_dir``,
    in the house figure theme, in the order, colours and scale ``look`` asks for (the
    tests use the measured values)."""
    pubfig.apply_style("house")
    has_replicates = any(len(df[df["condition"] == c]) > 1 for c in df["condition"].unique())
    # unmeasured metrics (e.g. skeleton columns under --no-skeleton) are neither
    # plotted nor listed as untestable pairs in pvalues.csv
    metrics = [m for m in metrics if m in df.columns and df[m].notna().any()]
    order = _plot_order(df, look["plot_order"])
    given = cli_options.parse_colors(look["plot_colors"], "--plot-colors")
    palette = {**look.get("group_colors", {}), **given} or None
    shown, labels = plots.as_percent(df, metrics) if look["plot_percent"] else (df, {})
    look_of = {"order": order, "palette": palette, "control": look.get("control")}
    for metric in metrics:
        label = labels.get(metric)
        if has_replicates:
            plots.bar_mean_sem(shown, metric, plot_dir / f"{metric}_bar.png", label, **look_of)
        box = plot_dir / f"{metric}_box.png"
        plots.boxplot_by_condition(shown, metric, box, label, angled=order is not None, **look_of)

    # p-values first, so the summary panel's stars use the same BH q-values as pvalues.csv
    pvals = stats.compute_pvalues(df, metrics) if has_replicates else None
    plots.summary_panel(
        shown,
        metrics,
        plot_dir / "summary_panel.png",
        title=summary_title,
        show_pvalues=has_replicates,
        pvalues=pvals,
        labels=labels,
        **look_of,
    )

    if pvals is not None:
        if len(pvals) > 0:
            pvals.to_csv(str(plot_dir / _PVALUES.name), index=False)
            click.echo(f"\nStatistical comparisons: {plot_dir / _PVALUES.name}")
        # with three or more conditions, whether any differs at all (one test per measure)
        omnibus = stats_omnibus.omnibus_table(df, metrics, "condition")
        if len(omnibus) > 0:
            omnibus.to_csv(str(plot_dir / _OMNIBUS.name), index=False)
            click.echo(f"Kruskal-Wallis across the conditions: {plot_dir / _OMNIBUS.name}")

    click.echo(f"Plots saved to {plot_dir}")


def _analyses(config: dict) -> dict:
    """The opt-in per-object and whole-field analysis options of a quant run."""
    return {**cli_objects.chosen(config), **cli_field.chosen(config)}


def _given(param: str) -> bool:
    """Whether the current command's option ``param`` was typed, not defaulted."""
    source = click.get_current_context().get_parameter_source(param)
    return source == click.core.ParameterSource.COMMANDLINE


_parse_channel = cli_options.parse_channel

cli.add_command(cli_stats.stats_cmd)
cli.add_command(cli_stats.power_cmd)

# The figure commands live in their own modules (MOD-1; cli.py stays within MOD-6).
from .cli_figures import figure  # noqa: E402
from .cli_project import project  # noqa: E402
from .cli_render import render  # noqa: E402

cli.add_command(figure)
cli.add_command(project)
cli.add_command(render)

from .cli_methods import agreement_cmd, join_cmd, validate_cmd  # noqa: E402

cli.add_command(agreement_cmd)
cli.add_command(validate_cmd)
cli.add_command(join_cmd)

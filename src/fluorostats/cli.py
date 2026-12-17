"""CLI entry point: fluorostats quant3d / quant2d / depth / viability / domains / gui / formats
(stats and power: `cli_stats`; figure / project / render: cli_figures,
cli_project and cli_render)."""

from __future__ import annotations

import functools
import importlib
import os
from collections.abc import Iterable
from pathlib import Path

import click
import matplotlib

from . import cli_field, cli_measure, cli_objects, cli_options, cli_paths, cli_quant, cli_stats
from . import cli_diameter
from . import io as iq_io
from . import notes, parallel, report, segment, skeleton, stats
from .cli_paths import CONDITION_FROM  # the --condition-from registry, importable from here
from .gui_defaults import DEFAULT_MAX_JOBS, DEFAULT_PREVIEWS, WORKDIR_IN_HOME

# REU-5: no committed benchmark table chose these result-changing defaults yet (an
# open item): quant3d --threshold-scale 0.9 and quant2d --threshold li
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
    help="How to assign condition labels: the folder a file is in, the folder above it, or "
    "the file names, replicates of one name together (GelA_1, GelA_2: GelA)",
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


def quant_inputs(
    kind: str, root: Path, leave_out: Iterable[str] = (), label_mode: str = "beside"
) -> list[Path]:
    """The samples quant3d or quant2d (``kind``) measures under ``root``
    (`cli_paths.find_samples` with ``label_mode``, said nothing about), less the files
    ``leave_out`` names (``--leave-out``): the GUI counts these too."""
    gone = {Path(p).resolve() for p in leave_out}
    found, _, _ = cli_paths.find_samples(root, kind == "quant3d", echo=False, label_mode=label_mode)
    return [f for f in found if f.resolve() not in gone]


@click.group()
@click.pass_context
def cli(ctx):
    """FluoroStats: measure fluorescence microscopy images and compare conditions."""
    matplotlib.use("Agg")  # every command writes figures to files; none opens a window
    try:  # the Mann–Whitney p method of the whole run, recorded in run_config.json
        stats.use_mwu_method(os.environ.get(stats.MWU_METHOD_ENV))
    except ValueError as exc:
        raise click.UsageError(f"{stats.MWU_METHOD_ENV}: {exc}") from exc
    # what a run must disclose about its data, recorded in its run_config.json
    ctx.with_resource(notes.recording())
    ctx.with_resource(notes.plain_warnings())  # a log line says the note, not our source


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
# depth, viability, domains: the manifest-driven analyses
# ---------------------------------------------------------------------------

# Each manifest command: its name, its driver module (whose ``run`` it calls) and its help.
MANIFEST_COMMANDS = (
    (
        "depth",
        "depth_batch",
        """Depth-penetration analysis from a JSON manifest.

Compares how far a fluorescent probe penetrates a material in each condition:
mean intensity against depth (blank-subtracted, and normalised to the surface)
and the area under it in each depth window. Writes CSV tables and figures.
Manifest fields: README, Depth-penetration profiling.""",
    ),
    (
        "viability",
        "viability_batch",
        """Live/Dead viability analysis from a JSON manifest.

Measures two-channel Live/Dead z-stacks grouped by condition: live and dead
coverage, viability by area and by cell count (connected components, watershed
and maxima, with their consensus and spread), the counting regime of each stack,
cells per mm², and how far the 2D projection overstates 3D coverage. Writes CSV
tables. Manifest fields: README, Live/Dead viability quantification.""",
    ),
    (
        "domains",
        "domains_batch",
        """Bright regions in a material, from a JSON manifest.

Finds regions brighter than the material around them (tracer-enriched domains)
in tracer-soaked z-stacks, e.g. FITC-dextran in a hydrogel blend, grouped by
condition: count, density, volume fraction, size, shape, depth and enrichment
inside vs outside, with QC overlays and 3D renders. Manifest fields: README,
Tracer-enriched domains.""",
    ),
)


def _manifest_command(name: str, module: str, doc: str) -> None:
    """Register ``fluorostats <name> MANIFEST``: the ``module`` driver's ``run``, imported
    on use, so the other commands never load it. The driver says where its outputs went."""

    @cli.command(name, help=doc)
    @click.argument("manifest", type=click.Path(exists=True))
    @_manifest_output_option
    @_overwrite_option
    @cli_measure.reading_options
    @cli_measure.workers_option
    @cli_options.device_option
    def command(manifest, output_dir, overwrite, workers):
        driver = importlib.import_module(f".{module}", __package__)
        _run_driver(driver.run, manifest, output_dir, overwrite, workers)
        click.echo("Done.")


for _spec in MANIFEST_COMMANDS:
    _manifest_command(*_spec)


# ---------------------------------------------------------------------------
# gui — the local web interface
# ---------------------------------------------------------------------------


@cli.command("gui", short_help="Open the local interface in a browser")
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
    help=f"Where jobs keep their logs and default outputs; default: ~/{WORKDIR_IN_HOME}",
)
@click.option(
    "--max-jobs",
    type=click.IntRange(min=1),
    default=DEFAULT_MAX_JOBS,
    show_default=True,
    help="Analyses that run at once; the others wait in the queue",
)
@click.option(
    "--previews",
    type=click.IntRange(min=1),
    default=DEFAULT_PREVIEWS,
    show_default=True,
    help="Live previews kept in memory for their overlays and 3D views (more for a server "
    "that several browsers share)",
)
def gui_cmd(roots, port, no_browser, workdir, max_jobs, previews):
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
    settings = GuiSettings.create(
        list(roots) or None, workdir, max_jobs=max_jobs, previews=previews
    )
    serve(settings, port=port, open_browser=not no_browser)


def _run_driver(run, manifest: str, *args) -> Path:
    """A batch driver's ``run``. A problem with the manifest or the data it names (a
    ValueError, which JSON syntax errors are too, or a file that cannot be read:
    `io.READ_ERRORS`) is printed as ``Error: <message>`` with exit status 1, not as a
    traceback."""
    try:
        return run(Path(manifest), *args)
    except iq_io.READ_ERRORS as e:
        raise click.ClickException(str(e)) from e


# ---------------------------------------------------------------------------
# quant3d
# ---------------------------------------------------------------------------


@cli.command(short_help="Measure a folder of z-stacks")
@click.option(
    "--input",
    "input_dir",
    required=True,
    type=click.Path(exists=True),
    help="Folder with .oib/.oif/.tif volumes",
)
@_quant_output_option
@_condition_option
@cli_options.conditions_option
@_leave_out_option
@cli_options.label_images_option
@cli_options.preset_option("quant3d")
@cli_diameter.option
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
    f"matching Fiji AnalyzeSkeleton / AngioTool / REAVER); off = raw skeleton {report.CHANGES_RESULTS}",
)
@click.option(
    "--min-branch-length",
    type=click.FloatRange(min=0),
    default=skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM,
    show_default=True,
    help=f"Minimum branch length in µm for spur pruning when --prune is set {report.CHANGES_RESULTS}",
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
@cli_options.device_option
def quant3d(
    input_dir,
    output_dir,
    condition_from,
    conditions,
    leave_out,
    label_images,
    preset,
    nucleus_diameter_um,
    channel,
    threshold,
    threshold_scale,
    min_size,
    min_size_um3,
    sigma,
    bg_radius,
    bg_radius_um,
    opening,
    attenuation_correction,
    local_block_um,
    channel_is_labels,
    downsample_xy,
    no_overlays,
    no_plots,
    no_skeleton,
    prune,
    min_branch_length,
    count_objects,
    split_min_distance_um,
    split_seeds,
    seed_sigma_um,
    seed_h,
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
    found, labels_out, auto_out = cli_paths.find_samples(input_path, True, label_mode=label_images)
    cli_paths.refuse_planes(found, input_path)
    files, blanks = cli_paths.leave_out(found, input_path, leave_out)
    files, condition_of, groups = cli_quant.grouped(files, conditions, condition_from)
    cli_paths.refuse_channel_files(files, input_path)
    cli_paths.note_blank_names(files)
    files = cli_measure.each_time_point(files)
    if not files:
        raise cli_paths.nothing_found(input_path, True, auto_out)
    workers, workers_auto = parallel.resolve_workers(workers, files), workers == parallel.AUTO
    sized, nucleus_diameter = cli_diameter.resolve(
        "quant3d", preset, nucleus_diameter_um, files, workers,
        ch_override=ch_override, downsample_xy=downsample_xy,
    )  # fmt: skip
    bg_radius_um = sized.get("bg_radius_um", bg_radius_um)
    split_min_distance_um = sized.get("split_min_distance_um", split_min_distance_um)
    min_size_um3 = sized.get("min_size_um3", min_size_um3)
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
        bg_radius_um=bg_radius_um,
        min_size_um3=min_size_um3,
        opening=opening,
        attenuation_correction=attenuation_correction,
        local_block_um=local_block_um,
        channel_is_labels=channel_is_labels,
        threshold=threshold,
        threshold_scale=threshold_scale,
        min_size=min_size,
        downsample_xy=downsample_xy,
        no_skeleton=no_skeleton,
        prune=prune,
        min_branch_length=min_branch_length,
        count_objects=cli_objects.counts_objects(config),
        split_min_distance_um=split_min_distance_um,
        split_seeds=cli_measure.seeds_spec(split_seeds, seed_sigma_um, seed_h),
        analyses=_analyses(config),
        tile_grid=cli_options.parse_tile_grid(tile_grid),
        tile_reducer=tile_reducer,
        densities=densities,
        overlay_dir=None if no_overlays else output_path / report.OVERLAYS_DIR,
        labels_dir=output_path / report.LABELS_DIR if save_labels else None,
        input_root=input_path,
    )
    cli_quant.measure_and_report("quant3d", config, measure, previous, list(QUANT3D_TESTED))


# ---------------------------------------------------------------------------
# quant2d
# ---------------------------------------------------------------------------


@cli.command(short_help="Measure a folder of 2D images")
@click.option(
    "--input",
    "input_dir",
    required=True,
    type=click.Path(exists=True),
    help="Folder with 2D images (.png/.tif, or single-plane .oib/.czi/.nd2/.lif; z-stacks are refused)",
)
@_quant_output_option
@_condition_option
@cli_options.conditions_option
@_leave_out_option
@cli_options.label_images_option
@cli_options.preset_option("quant2d")
@cli_diameter.option
@_channel_option
@click.option(
    "--threshold",
    type=click.Choice(segment.METHODS),
    default="li",
    show_default=True,
    help=f"Threshold algorithm, see segment.binarize {report.CHANGES_RESULTS} "
    f"{report.NOT_BENCHMARKED}",
)
@click.option(
    "--threshold-scale",
    type=click.FloatRange(min=0, min_open=True),
    default=1.0,
    show_default=True,
    help=f"Scale threshold by this factor; lower = more sensitive {report.CHANGES_RESULTS}",
)
@click.option(
    "--min-size",
    type=click.IntRange(min=0),
    default=64,
    show_default=True,
    help=f"Remove objects smaller than this, in pixels {report.CHANGES_RESULTS} "
    f"{report.NOT_BENCHMARKED}",
)
@cli_options.min_size_um2_option
@click.option(
    "--sigma",
    type=click.FloatRange(min=0),
    default=1.0,
    show_default=True,
    help=f"Gaussian blur sigma in pixels {report.CHANGES_RESULTS} {report.NOT_BENCHMARKED}",
)
@click.option(
    "--bg-radius",
    type=click.IntRange(min=0),
    default=0,
    show_default=True,
    help="Background subtraction disk radius in pixels; 0 = off. Set it above the radius of "
    "the largest object, in pixels at this magnification: a smaller disk hollows objects out "
    f"{report.CHANGES_RESULTS}",
)
@cli_options.bg_radius_um_option
@cli_options.opening_2d_option
@cli_options.local_block_option
@cli_options.channel_is_labels_option
@click.option(
    "--auto-crop/--no-auto-crop",
    default=True,
    show_default=True,
    help="Crop constant padding the microscope software added at image edges; empty "
    "sample between objects is not cropped, a uniform dark margin beside dense sample "
    f"cannot be told from padding (the crop is reported) {report.CHANGES_RESULTS}",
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
@cli_measure.image_reading_options
@cli_measure.workers_option
@cli_options.device_option
def quant2d(
    input_dir,
    output_dir,
    condition_from,
    conditions,
    leave_out,
    label_images,
    preset,
    nucleus_diameter_um,
    channel,
    threshold,
    threshold_scale,
    min_size,
    min_size_um2,
    sigma,
    bg_radius,
    bg_radius_um,
    opening,
    local_block_um,
    channel_is_labels,
    auto_crop,
    no_overlays,
    no_plots,
    count_objects,
    split_min_distance_um,
    split_seeds,
    seed_sigma_um,
    seed_h,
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
    found, labels_out, auto_out = cli_paths.find_samples(input_path, False, label_mode=label_images)
    cli_paths.refuse_planes(found, input_path)
    files, blanks = cli_paths.leave_out(found, input_path, leave_out)
    files, condition_of, groups = cli_quant.grouped(files, conditions, condition_from)
    cli_paths.refuse_channel_files(files, input_path)
    cli_paths.note_blank_names(files)
    files = cli_measure.each_time_point(files)
    if not files:
        raise cli_paths.nothing_found(input_path, False, auto_out)
    workers, workers_auto = parallel.resolve_workers(workers, files), workers == parallel.AUTO
    sized, nucleus_diameter = cli_diameter.resolve(
        "quant2d", preset, nucleus_diameter_um, files, workers,
        ch_override=ch_override, auto_crop=auto_crop,
    )  # fmt: skip
    bg_radius_um = sized.get("bg_radius_um", bg_radius_um)
    split_min_distance_um = sized.get("split_min_distance_um", split_min_distance_um)
    min_size_um2 = sized.get("min_size_um2", min_size_um2)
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
        bg_radius_um=bg_radius_um,
        min_size_um2=min_size_um2,
        opening=opening,
        local_block_um=local_block_um,
        channel_is_labels=channel_is_labels,
        threshold=threshold,
        threshold_scale=threshold_scale,
        min_size=min_size,
        auto_crop=auto_crop,
        count_objects=cli_objects.counts_objects(config),
        split_min_distance_um=split_min_distance_um,
        split_seeds=cli_measure.seeds_spec(split_seeds, seed_sigma_um, seed_h),
        analyses=_analyses(config),
        tile_grid=cli_options.parse_tile_grid(tile_grid),
        tile_reducer=tile_reducer,
        overlay_dir=None if no_overlays else output_path / report.OVERLAYS_DIR,
        labels_dir=output_path / report.LABELS_DIR if save_labels else None,
        input_root=input_path,
    )
    cli_quant.measure_and_report("quant2d", config, measure, previous, list(report.METRICS_2D))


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

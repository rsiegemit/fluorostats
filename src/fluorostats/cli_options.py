"""Click options shared by several commands, defined once (SIN-2).

``--overwrite`` (every command that writes an output folder), the segmentation
options ``quant3d`` and ``render`` share (so a render shows the mask quant3d
measures), the coverage-uniformity tiling of ``quant2d`` and ``quant3d``,
``quant3d``'s ``--downsample-xy`` and ``--densities``, the ``--device`` every analysis
command takes, the look of their comparison plots, the figure theme options of
the figure commands, and the parsing of a ``--channel`` value and of ``GROUP=#RRGGBB`` colours.
"""

from __future__ import annotations

import functools
import inspect
import re
from pathlib import Path

import click

from . import backend, ground_truth, preprocess, presets, pubfig, report, segment, spatial, stats
from .items import split_items, split_pairs
from .manifest import DEVICE_FIELD, reading_of_file

# Every command that writes an output folder takes the same --overwrite (CFG-1).
overwrite_option = click.option(
    "--overwrite",
    is_flag=True,
    help="Replace files in the output folder that another tool or the user wrote "
    "(default: refuse; an earlier run of the same command is always replaced)",
)


def device_option(f):
    """--device, which quant3d, quant2d and the manifest commands (depth, domains, viability)
    take: the run (and its worker processes) computes on that device (`backend.using`).
    Unset: the manifest's ``device`` (a command with a manifest only), else the
    ``FLUOROSTATS_DEVICE`` environment variable (the interface's setting), else auto."""
    # a command that takes a manifest reads its device there before the environment
    unset = "the manifest's device, else " if "manifest" in inspect.signature(f).parameters else ""

    @functools.wraps(f)
    def run(*args, device, **kwargs):
        source = click.get_current_context().get_parameter_source("device")
        if source is not click.core.ParameterSource.COMMANDLINE and "manifest" in kwargs:
            device = reading_of_file(kwargs["manifest"]).get(DEVICE_FIELD, device)
        try:
            resolved = backend.resolve(device or backend.AUTO)
        except ValueError as e:
            raise click.UsageError(str(e)) from e
        with backend.using(resolved):
            return f(*args, **kwargs)

    return click.option(
        "--device",
        type=click.Choice(backend.DEVICES),
        default=None,
        envvar=backend.DEVICE_ENV,
        help="Where the heavy image steps run: auto (an NVIDIA GPU when one is set up, else "
        "the CPU), cpu, or gpu (refused without one). On the benchmark data the GPU's counts "
        "and masks matched the CPU's and its measurements agreed to rounding, so a GPU run "
        f"can differ in the last digits; cpu for the CPU's exactly. Unset: {unset}the "
        f"{backend.DEVICE_ENV} environment variable, else auto",
    )(run)


# A label or class image is never recognised on a guess: the user says the channel is one
# (quant2d, quant3d, render, project; the Live/Dead manifest's ``seg.channel_is_labels``).
channel_is_labels_option = click.option(
    "--channel-is-labels",
    is_flag=True,
    help="The measured channel is a label or class image (each object, or each class, "
    "numbered): every value above 0 is foreground, as given, with no smoothing, background "
    "subtraction, threshold, opening or --min-size. Without it a channel of exactly two "
    "values is a mask and anything else is thresholded, with a note when it looks like labels "
    f"{report.CHANGES_RESULTS}",
)

# The local threshold (`segment.segment_channel`'s local_block_um) of quant2d and quant3d.
local_block_option = click.option(
    "--local-block-um",
    type=click.FloatRange(min=0),
    default=0.0,
    show_default=True,
    help="Adaptive threshold for uneven signal (dense or deep tissue): a voxel is signal "
    "only if it is also brighter than the Gaussian-weighted mean of a block about this many µm "
    "across around it (pixels on an uncalibrated image); 0 = off "
    f"{report.CHANGES_RESULTS}",
)

# The noise guard (`cli_measure.segment_whole`'s noise_guard) of quant2d and quant3d.
noise_guard_option = click.option(
    "--noise-guard/--no-noise-guard",
    default=False,
    show_default=True,
    help="Guard against a threshold in the noise of a mostly empty field: when the threshold "
    f"lies within {segment.NOISE_CLOSE_SIGMA:g} pixel-noise level of the image's median (noise "
    "from neighbouring pixels' differences) and cuts the field into more pieces than objects of "
    f"the size limit could fill it with, or within {segment.NOISE_DETECT_SIGMA:g} level and "
    f"into more than {segment.NOISE_PIECES:g} times that, it is raised in half noise levels to "
    f"the first at which they could all be objects, and the run's notes say so "
    f"{report.CHANGES_RESULTS}",
)

# The background radius in µm (`segment.segment_channel`'s bg_radius_um) of quant2d and quant3d.
bg_radius_um_option = click.option(
    "--bg-radius-um",
    type=click.FloatRange(min=0),
    default=0.0,
    show_default=True,
    help="Background correction radius in µm, in place of --bg-radius in pixels: a white "
    "top-hat of about this radius on each slice, converted with the pixel size (an ellipse "
    "for pixels that are not square; pixels on an uncalibrated image); set it above the "
    f"largest object's radius; 0 = off {report.CHANGES_RESULTS}",
)

# The size limit in µm³ (`segment.size_in_voxels`) of quant3d, render and project.
min_size_um3_option = click.option(
    "--min-size-um3",
    type=click.FloatRange(min=0),
    default=0.0,
    show_default=True,
    help="Remove objects smaller than this volume in µm³, in place of --min-size in voxels "
    "(converted with the voxel size, rounded up; voxels on an uncalibrated stack); 0 = use "
    f"--min-size {report.CHANGES_RESULTS}",
)


# quant2d's size limit in µm² (`segment.size_in_voxels` of a 2D pixel size).
min_size_um2_option = click.option(
    "--min-size-um2",
    type=click.FloatRange(min=0),
    default=0.0,
    show_default=True,
    help="Remove objects smaller than this area in µm², in place of --min-size in pixels "
    "(converted with the pixel size, rounded up; pixels on an uncalibrated image); 0 = use "
    f"--min-size {report.CHANGES_RESULTS}",
)

# quant2d's salt-noise opening: a 2D image is opened with disk(1) or not at all.
opening_2d_option = click.option(
    "--opening",
    type=click.Choice(["disk", "none"]),
    default="disk",
    show_default=True,
    help=f"Salt-noise opening after thresholding: disk (radius 1 px) or none {report.CHANGES_RESULTS}",
)


def _fill_preset(command: str, ctx: click.Context, param: click.Parameter, name: str) -> str:
    """--preset's callback, run before every other option (eager): its settings become the
    command's defaults, so an option given as well still wins."""
    if name != presets.NO_PRESET:
        own = presets.PRESETS[name].settings[command]
        ctx.default_map = {**(ctx.default_map or {}), **own}
    return name


def preset_option(command: str):
    """``command``'s --preset: a named set of its settings (`presets`), which options given as
    well override; recorded in run_config.json."""
    named = presets.for_command(command)
    words = "; ".join(
        f"{n}: {p.label}, {p.evidence}"
        + (f"; here {p.derived[command]}" if command in p.derived else "")
        for n, p in named.items()
    )
    return click.option(
        "--preset",
        type=click.Choice([presets.NO_PRESET, *named]),
        default=presets.NO_PRESET,
        show_default=True,
        is_eager=True,
        callback=functools.partial(_fill_preset, command),
        help=f"Fill the settings from a named preset ({words}); any option given as well "
        f"overrides it {report.CHANGES_RESULTS}",
    )


# quant3d's segmentation, in its option order: --channel, --threshold,
# --threshold-scale, --min-size, --sigma, --bg-radius, --opening,
# --attenuation-correction, --local-block-um, --channel-is-labels.
_SEGMENTATION = (
    click.option(
        "--channel",
        default=None,
        help="Channel to measure, by index (int) or name substring (ImageJ TIFFs carry no "
        "channel names: use an index); default: the channel named as a green dye, else a "
        f"positional guess (warned) {report.CHANGES_RESULTS}",
    ),
    click.option(
        "--threshold",
        type=click.Choice(segment.METHODS),
        default="otsu",
        show_default=True,
        help=f"Threshold algorithm, see segment.binarize {report.CHANGES_RESULTS}",
    ),
    click.option(
        "--threshold-scale",
        type=click.FloatRange(min=0, min_open=True),
        default=segment.DEFAULT_THRESHOLD_SCALE,
        show_default=True,
        help="Scale threshold by this factor; lower = more sensitive "
        f"{report.CHANGES_RESULTS} {report.NOT_BENCHMARKED}",
    ),
    click.option(
        "--min-size",
        type=click.IntRange(min=0),
        default=64,
        show_default=True,
        help=f"Remove objects smaller than this, in voxels {report.CHANGES_RESULTS} "
        f"{report.NOT_BENCHMARKED}",
    ),
    min_size_um3_option,
    click.option(
        "--sigma",
        type=click.FloatRange(min=0),
        default=segment.DEFAULT_SIGMA,
        show_default=True,
        help="Gaussian blur sigma in pixels, in-plane per z-slice "
        f"{report.CHANGES_RESULTS} {report.NOT_BENCHMARKED}",
    ),
    click.option(
        "--bg-radius",
        type=click.IntRange(min=0),
        default=0,
        show_default=True,
        help="Background correction: a white top-hat's disk radius in pixels; 0 = off "
        f"{report.CHANGES_RESULTS}",
    ),
    bg_radius_um_option,
    click.option(
        "--opening",
        type=click.Choice(list(segment.OPENINGS)),
        default="ball",
        show_default=True,
        help="Salt-noise opening after thresholding: ball (3x3x3; erases structures thinner "
        f"than 3 z-slices), disk (per z-slice), none {report.CHANGES_RESULTS}",
    ),
    click.option(
        "--attenuation-correction",
        type=click.Choice(["none", *preprocess.ATTENUATION_REFERENCES]),
        default="none",
        show_default=True,
        help="Correct the signal's fading with depth before thresholding: scale every "
        "z-slice's mean to the brightest slice's (max), the first slice's (first) or the "
        f"mean of all slices (mean); none = off {report.CHANGES_RESULTS}",
    ),
    local_block_option,
    noise_guard_option,
    channel_is_labels_option,
)

# The keywords of `cli_measure.segment_with_options` among the options above.
SEGMENTATION_KEYWORDS = (
    "threshold",
    "threshold_scale",
    "min_size",
    "min_size_um3",
    "sigma",
    "bg_radius",
    "bg_radius_um",
    "opening",
    "attenuation_correction",
    "local_block_um",
    "noise_guard",
    "channel_is_labels",
)

# The figure theme of the figure commands (pubfig.apply_style).
_STYLE = (
    click.option(
        "--style",
        type=click.Choice(list(pubfig.THEMES)),
        default="house",
        show_default=True,
        help="Figure theme: house (11 pt, light grid) or compact (5-7 pt multi-panel figures)",
    ),
    click.option(
        "--font-scale",
        type=click.FloatRange(min=0, min_open=True),
        default=1.0,
        show_default=True,
        help="Multiply every font size of the theme (e.g. 1.5 for slides)",
    ),
)


def _tile_grid(ctx, param, value: str) -> str:
    """``--tile-grid``: ``ROWS,COLUMNS``, two positive integers (kept as given, so
    run_config.json records it; `parse_tile_grid` turns it into the grid)."""
    try:
        parse_tile_grid(value)
    except ValueError as e:
        raise click.BadParameter(str(e)) from e
    return value


def parse_tile_grid(value: str) -> tuple[int, int]:
    """A ``--tile-grid`` value ``"ROWS,COLUMNS"`` as ``(rows, columns)``; ValueError
    unless both are positive integers."""
    parts = [p.strip() for p in value.split(",")]
    if len(parts) != 2 or not all(p.isdigit() and int(p) >= 1 for p in parts):
        raise ValueError(f"must be ROWS,COLUMNS (two positive integers), got {value!r}")
    return int(parts[0]), int(parts[1])


# quant2d and quant3d's coverage-uniformity tiling (spatial.coverage_heterogeneity);
# the defaults are the grid and reducer of earlier releases.
_COVERAGE_TILING = (
    click.option(
        "--tile-grid",
        default=",".join(map(str, spatial.DEFAULT_GRID)),
        show_default=True,
        callback=_tile_grid,
        help="Tiles (ROWS,COLUMNS) the field is cut into for coverage uniformity "
        f"(coverage_tile_cv, coverage_morans_i) {report.CHANGES_RESULTS}",
    ),
    click.option(
        "--tile-reducer",
        type=click.Choice(list(stats.REDUCERS)),
        default="mean",
        show_default=True,
        help="Statistic of each tile's coverage map for coverage uniformity: mean (the "
        f"coverage fraction) or median {report.CHANGES_RESULTS}",
    ),
)

# quant3d's opt-in lateral pooling (cli_measure.pooled_volume), as the domains manifest's
# downsample_xy: the remedy when a stack is too large for the computer's memory.
downsample_xy_option = click.option(
    "--downsample-xy",
    type=click.IntRange(min=1),
    default=1,
    show_default=True,
    help="Average each N x N block of pixels of every z-slice before measuring, as the "
    "domains analysis's downsample_xy: about N² times less memory and time for very large "
    "stacks (e.g. a full Keyence BZ-X field); 1 = every pixel. --sigma, --bg-radius and "
    "--min-size then count pooled pixels, and the voxel size is N times larger in x and y "
    f"{report.CHANGES_RESULTS}",
)

# quant3d's zoom-safe densities (metrics_3d.normalise_skeleton_metrics).
densities_option = click.option(
    "--densities",
    is_flag=True,
    help="Add densities per mm³ of the imaged volume, which do not depend on the zoom: "
    "per_file.csv and "
    "per_condition.csv gain fov_volume_mm3, length_density_um_per_mm3, "
    "junction_density_per_mm3 and branch_density_per_mm3 (NaN with --no-skeleton)",
)


def where_option(verb: str, effect: str = ""):
    """``--where COLUMN=VALUE`` (repeatable), the one row filter of the table commands
    (`table_stats.load_table` reads it): ``verb`` says what the command does with the
    rows it keeps ("Use", "Draw"), ``effect`` adds to the "repeatable" note."""
    return click.option(
        "--where",
        multiple=True,
        metavar="COLUMN=VALUE",
        help=f"{verb} only rows whose COLUMN equals VALUE (repeatable{effect}), e.g. "
        "role=primary to leave out the extra (aux) stacks; COLUMN!=VALUE keeps the rows "
        "that differ",
    )


_HEX = re.compile(r"#[0-9a-fA-F]{6}")


def parse_colors(given: str | None, option: str = "--colors") -> dict[str, str]:
    """``GROUP=#RRGGBB, ...`` ("A=#5e5a54, B=#3584c9") as group -> colour; empty when
    unset; a usage error naming ``option`` for an item of another shape. A group whose
    name holds a comma or edge spaces is quoted and kept as written (`items.split_pairs`):
    ``"1,5 mM"=#5e5a54``; one holding an
    equals sign needs no quotes, as the colour follows the last one."""
    out = {}
    for item, (name, color) in zip(split_items(given), split_pairs(given), strict=True):
        if not name.strip() or not _HEX.fullmatch(color):
            raise click.UsageError(f"{option}: {item!r} is not GROUP=#RRGGBB")
        out[name] = color
    return out


def _plot_colors(ctx, param, value: str | None) -> str | None:
    """``--plot-colors``, checked as it is read and kept as given (run_config.json)."""
    try:
        parse_colors(value, "--plot-colors")
    except click.UsageError as e:
        raise click.BadParameter(e.message) from e
    return value


# quant2d and quant3d's comparison plots: how they look, opt-in. They change the PNGs
# under plots/ only, never a table or a test; left out, the plots are as before.
_PLOT_LOOK = (
    click.option(
        "--plot-order",
        default=None,
        metavar="CONDITIONS",
        help="Conditions in the comparison plots, comma-separated, left to right "
        "(default: sorted; conditions not named follow, sorted)",
    ),
    click.option(
        "--plot-colors",
        default=None,
        metavar="CONDITION=COLOR",
        callback=_plot_colors,
        help="Condition colours in the comparison plots, comma-separated "
        "CONDITION=#RRGGBB (default: the theme's colours)",
    ),
    click.option(
        "--plot-percent",
        is_flag=True,
        help="Draw the fractions (volume, area, largest piece) as percentages, 0-100, in "
        "the comparison plots; the tables keep fractions",
    ),
)


def _stack(options):
    """One decorator applying ``options`` so they list in the given order."""
    return lambda f: functools.reduce(lambda g, option: option(g), reversed(options), f)


segmentation_options = _stack(_SEGMENTATION)
# quant2d's --channel: the same option, without quant3d's segmentation defaults.
channel_option = _SEGMENTATION[0]
style_options = _stack(_STYLE)
coverage_tiling_options = _stack(_COVERAGE_TILING)
plot_look_options = _stack(_PLOT_LOOK)


def parse_channel(channel: str | None) -> int | str | None:
    """A ``--channel`` value: an index when it is an integer, else a name substring."""
    if channel is None:
        return None
    try:
        return int(channel)
    except ValueError:
        return channel


conditions_option = click.option(
    "--conditions",
    "conditions",
    default=None,
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    help="A JSON file naming each condition's files (a manifest's groups: name, stacks "
    "[{path}], control, color) in place of --condition-from: only the files it names are "
    "measured, and the plots follow its order and colours. Recorded under resolved.groups "
    "in run_config.json",
)

label_images_option = click.option(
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

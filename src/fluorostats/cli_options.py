"""Click options shared by several commands, defined once (SIN-2).

``--overwrite`` (every command that writes an output folder), the segmentation
options ``quant3d`` and ``render`` share (so a render shows the mask quant3d
measures), the figure theme options of the figure commands, and the parsing of a
``--channel`` value.
"""

from __future__ import annotations

import functools

import click

from . import pubfig, segment

# Every command that writes an output folder takes the same --overwrite (CFG-1).
overwrite_option = click.option(
    "--overwrite",
    is_flag=True,
    help="Replace files in the output folder that another tool or the user wrote "
    "(default: refuse; an earlier run of the same command is always replaced)",
)

# quant3d's segmentation, in its option order: --channel, --threshold,
# --threshold-scale, --min-size, --sigma, --bg-radius, --opening.
_SEGMENTATION = (
    click.option(
        "--channel",
        default=None,
        help="Channel to measure, by index (int) or name substring (ImageJ TIFFs carry no channel names: use an index); default: the channel named as a green dye, else a positional guess (warned). CAN AFFECT RESULTS",
    ),
    click.option(
        "--threshold",
        type=click.Choice(segment.METHODS),
        default="otsu",
        show_default=True,
        help="Threshold algorithm (CAN AFFECT RESULTS); see segment.binarize",
    ),
    click.option(
        "--threshold-scale",
        type=click.FloatRange(min=0, min_open=True),
        default=0.9,
        show_default=True,
        help="Scale threshold by this factor (lower=more sensitive; CAN AFFECT RESULTS)",
    ),
    click.option(
        "--min-size",
        type=click.IntRange(min=0),
        default=64,
        show_default=True,
        help="Remove objects smaller than this, in voxels (CAN AFFECT RESULTS)",
    ),
    click.option(
        "--sigma",
        type=click.FloatRange(min=0),
        default=1.0,
        show_default=True,
        help="Gaussian blur sigma in pixels, in-plane per z-slice (CAN AFFECT RESULTS)",
    ),
    click.option(
        "--bg-radius",
        type=click.IntRange(min=0),
        default=0,
        show_default=True,
        help="Background subtraction disk radius in pixels (0=off; enabling is recommended for confocal; CAN AFFECT RESULTS)",
    ),
    click.option(
        "--opening",
        type=click.Choice(list(segment.OPENINGS)),
        default="ball",
        show_default=True,
        help="Salt-noise opening after thresholding: ball (3x3x3; erases structures thinner "
        "than 3 z-slices), disk (per z-slice), none (CAN AFFECT RESULTS)",
    ),
)

# The keywords of `cli_measure.segment_with_options` among the options above.
SEGMENTATION_KEYWORDS = (
    "threshold",
    "threshold_scale",
    "min_size",
    "sigma",
    "bg_radius",
    "opening",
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


def _stack(options):
    """One decorator applying ``options`` so they list in the given order."""
    return lambda f: functools.reduce(lambda g, option: option(g), reversed(options), f)


segmentation_options = _stack(_SEGMENTATION)
# quant2d's --channel: the same option, without quant3d's segmentation defaults.
channel_option = _SEGMENTATION[0]
style_options = _stack(_STYLE)


def parse_channel(channel: str | None) -> int | str | None:
    """A ``--channel`` value: an index when it is an integer, else a name substring."""
    if channel is None:
        return None
    try:
        return int(channel)
    except ValueError:
        return channel

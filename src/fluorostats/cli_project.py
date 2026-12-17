"""``fluorostats project``: image panels of one stack without measuring it.

Each panel is a `projections` renderer chosen by name in :data:`PANELS`; this
module only picks the channels, passes the display options on, adds a scale bar
from the calibrated pixel size and writes each panel through `cli_figures`.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import click
import matplotlib.pyplot as plt
from matplotlib.figure import Figure

from . import cli_measure, cli_options, cli_paths, cli_units, projections, pubfig, report
from .cli_figures import (
    channel_index,
    figure_of,
    figure_paths,
    finish_run,
    library_default,
    load_stack,
    use_style,
    write_figure,
)

# Single-channel panels are drawn in grey: the live renderer with a white colour.
_GREY = (255, 255, 255)


def _mip(c: dict) -> Figure:
    return figure_of(projections.mip_overlay(c["vol"], c["mask"]))


def _livedead(c: dict) -> Figure:
    return figure_of(projections.live_dead_mip(c["vol"], c["dead"], **c["look"]))


def _grid(c: dict) -> Figure:
    labels = [
        c["names"][i] if i < len(c["names"]) else f"channel {i}" for i in range(len(c["arr"]))
    ]
    cells = {(c["stem"], i): {"live": ch} for i, ch in enumerate(c["arr"])}
    return projections.mip_grid(
        cells,
        rows=[c["stem"]],
        cols=list(range(len(c["arr"]))),
        col_labels=labels,
        cell_kwargs={"live_color": _GREY, **c["look"]},
    )


def _depth(c: dict) -> Figure:
    return figure_of(projections.depth_coded_mip(c["vol"], **c["look"]))


def _layers(c: dict) -> Figure:
    fig, (top, bottom) = plt.subplots(1, 2, figsize=(8, 4))
    split = c["split"]
    projections.layer_split_mip(c["vol"], top, bottom, split=split, live_color=_GREY, **c["look"])
    top.set_title(f"top {split:.0%} of z")
    bottom.set_title(f"bottom {1 - split:.0%} of z")
    return fig


# Panels by name, in the order they are drawn.
PANELS: dict[str, Callable[[dict], Figure]] = {
    "mip": _mip,
    "livedead": _livedead,
    "grid": _grid,
    "depth": _depth,
    "layers": _layers,
}


def _panels(chosen: tuple[str, ...], dead_channel: str | None) -> list[str]:
    """The panels to draw: those chosen, else all (livedead only with a dead channel)."""
    if "livedead" in chosen and dead_channel is None:
        raise click.UsageError("--panel livedead needs --dead-channel")
    if chosen:
        return [p for p in PANELS if p in chosen]
    return [p for p in PANELS if p != "livedead" or dead_channel is not None]


_BAR_SHARE = 1 / 4  # the default scale bar: at most this share of the field's width


def _scalebar(meta: dict, length_um: float | None, width_px: int) -> tuple[float, float] | None:
    """The scale bar as ``(length in µm, length in pixels)``; None when off or the pixel size
    is a placeholder (the reader warned). Without a ``length_um``, the longest round length
    within `_BAR_SHARE` of the field (`pubfig.scalebar_length`), whatever its size. A bar
    wider than the image is a usage error."""
    if length_um == 0:
        return None
    if "x:default" in meta.get("voxel_size_source", "x:default"):
        click.echo("No scale bar: the file does not give the pixel size.", err=True)
        return None
    pixel_um = meta["voxel_size_um"][-1]
    if length_um is None:
        length_um = pubfig.scalebar_length(width_px * pixel_um, _BAR_SHARE)
    length_px = length_um / pixel_um
    if length_px >= width_px:
        width_um = width_px * pixel_um
        raise click.UsageError(
            f"--scalebar {length_um:g} µm is not shorter than the image ({width_um:g} µm)"
        )
    return length_um, length_px


@click.command("project", short_help="Projection panels of one z-stack")
@click.argument("stack", type=click.Path(exists=True))
@click.option("--output", "output_dir", required=True, type=click.Path(), help="Output folder")
@click.option(
    "--panel",
    "panels",
    multiple=True,
    type=click.Choice(list(PANELS)),
    help="Panel to draw, repeatable: mip (grey MIP), livedead (two-channel MIP), grid "
    "(MIP of every channel), depth (depth-coded MIP), layers (top vs bottom of the "
    "stack); default: all (livedead only with --dead-channel)",
)
@cli_options.segmentation_options
@click.option(
    "--dead-channel",
    default=None,
    help="Second channel of the livedead panel (magenta), by index or name; the first "
    "(green) is --channel",
)
@click.option(
    "--overlay", is_flag=True, help="Outline the quant3d mask (threshold options) on the mip"
)
@click.option(
    "--clip",
    nargs=2,
    type=click.FloatRange(0, 100),
    default=None,
    metavar="LOW HIGH",
    help="Display range as intensity percentiles (livedead, grid, depth, layers; default "
    f"{library_default(projections.live_dead_mip, 'percentile_clip')})",
)
@click.option(
    "--gamma",
    type=click.FloatRange(min=0, min_open=True),
    default=None,
    help="Display gamma (livedead, grid, layers: default "
    f"{library_default(projections.live_dead_mip, 'gamma')}; depth: default "
    f"{library_default(projections.depth_coded_mip, 'gamma')})",
)
@click.option(
    "--split",
    type=click.FloatRange(0, 1, min_open=True, max_open=True),
    default=library_default(projections.layer_split_mip, "split"),
    show_default=True,
    help="Fraction of the z-slices in the top layer (layers)",
)
@click.option(
    "--scalebar",
    type=click.FloatRange(min=0),
    default=None,
    help="Scale bar length in µm (0 = none); default: the longest round length (1, 2 or 5 "
    "times a power of ten) within a quarter of the image's width; drawn only when the file "
    "gives the pixel size",
)
@cli_options.style_options
@cli_options.overwrite_option
def project(stack, output_dir, panels, channel, dead_channel, overlay, overwrite, **opts):
    """Draw maximum-intensity projection panels of one z-stack (no measuring).

    Writes <panel>.png/.pdf/.svg for each panel and run_config.json.
    """
    stack_path = Path(stack)
    out = cli_paths.output_apart(stack_path, Path(output_dir))
    clip = opts.pop("clip")
    if clip is not None and clip[0] >= clip[1]:
        raise click.UsageError("--clip LOW HIGH needs LOW < HIGH")
    chosen = _panels(panels, dead_channel)
    arr, meta = load_stack(stack_path)
    live = channel_index(meta, arr.shape[0], channel, "--channel")
    dead = (
        None
        if dead_channel is None
        else channel_index(meta, arr.shape[0], dead_channel, "--dead-channel")
    )
    bar = _scalebar(meta, opts["scalebar"], arr.shape[-1])
    look = {"percentile_clip": clip, "gamma": opts["gamma"]}
    seg = {k: opts[k] for k in cli_options.SEGMENTATION_KEYWORDS}
    if overlay:  # the mask's settings in µm on a file with no calibration
        cli_units.note_um_in_pixels(meta, seg)
    ctx = {
        "arr": arr,
        "names": meta["channel_names"],
        "stem": stack_path.stem,
        "vol": arr[live],
        "dead": None if dead is None else arr[dead],
        "mask": cli_measure.segment_with_options(
            arr[live], voxel_size_um=meta["voxel_size_um"], **seg
        )[1]
        if overlay
        else None,
        "look": {k: v for k, v in look.items() if v is not None},
        "split": opts["split"],
    }
    use_style(opts["style"], opts["font_scale"])
    owned = [p for panel in PANELS for p in figure_paths(out, panel)]
    previous = cli_paths.claim_folder(out, "project", owned, overwrite)
    report.mark_output_dir(out, "project")
    for panel in chosen:
        fig = PANELS[panel](ctx)
        if bar:
            for ax in (a for a in fig.axes if a.images):
                pubfig.scalebar(ax, bar[1], f"{bar[0]:g} µm")
        write_figure(fig, out, panel)
    params = {"stack": stack_path.resolve(), "output_dir": out.resolve(), "channel": channel}
    params.update(dead_channel=dead_channel, overlay=overlay, **opts)
    nested = {"panels": chosen, "clip": clip, "channels_used": {"live": live, "dead": dead}}
    finish_run(out, "project", params, nested, previous)

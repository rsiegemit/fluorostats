"""``fluorostats render``: a 3D render of one stack's thresholded channel.

The channel is segmented exactly as ``quant3d`` measures it (the shared
`cli_options.segmentation_options` and `cli_measure.segment_with_options`) and
drawn by `render3d` on the file's micrometre grid; optionally the isosurface
mesh is exported (`render3d.save_mesh`).
"""

from __future__ import annotations

from pathlib import Path

import click
import matplotlib.colors as mcolors

from . import cli_measure, cli_options, cli_paths, cli_units, render3d, report
from .cli_figures import (
    channel_index,
    echo_written,
    figure_paths,
    finish_run,
    library_default,
    load_stack,
    use_style,
)

_ISO = render3d.render_isosurface

# Renders by name: the library writer and the options only it takes.
RENDERS = {
    "isosurface": (render3d.save_isosurface, ("theme", "smooth", "shade", "scalebar")),
    "voxels": (render3d.save_voxel_cloud, ()),
}

# CLI option name -> render3d keyword.
_KEYWORDS = {"theme": "style", "smooth": "smooth_iter", "scalebar": "scalebar_um"}

_MESH_FORMATS = [suffix.lstrip(".") for suffix in render3d.MESH_WRITERS]


def _render_kwargs(kind: str, o: dict) -> dict:
    """The render3d keywords of one render: the shared view options, plus the
    isosurface's own; options left at None take the library's default."""
    names = ["color", "downsample", "elev", "azim", "title", *RENDERS[kind][1]]
    kwargs = {_KEYWORDS.get(n, n): o[n] for n in names if o[n] is not None}
    if kwargs.get("scalebar_um") == 0:
        kwargs["scalebar_um"] = None  # 0 = no scale bar
    return kwargs


def _mesh(mask, voxel_size_um, o: dict):
    """The isosurface mesh as the render draws it; an empty mask is an error."""
    kwargs = {"smooth_iter": o["smooth"]}
    if o["downsample"] is not None:
        kwargs["downsample"] = o["downsample"]
    try:
        return render3d.isosurface_mesh(mask, voxel_size_um, **kwargs)
    except ValueError as e:
        raise click.ClickException(f"no mesh to export: {e}") from e


@click.command("render", short_help="3D render of one z-stack")
@click.argument("stack", type=click.Path(exists=True))
@click.option("--output", "output_dir", required=True, type=click.Path(), help="Output folder")
@cli_options.segmentation_options
@click.option(
    "--draw",
    "kinds",
    multiple=True,
    type=click.Choice(list(RENDERS)),
    help="What to draw, repeatable: isosurface (marching-cubes surface) or voxels "
    "(voxel cloud); default: isosurface",
)
@click.option(
    "--theme",
    type=click.Choice(list(render3d.THEMES)),
    default=library_default(_ISO, "style"),
    show_default=True,
    help="Isosurface look: light (publication) or dark (black background, for slides)",
)
@click.option(
    "--color",
    default=None,
    help=f"Surface colour, a name or #hex (default: {library_default(_ISO, 'color')})",
)
@click.option(
    "--downsample",
    nargs=3,
    type=click.IntRange(min=1),
    default=None,
    metavar="Z Y X",
    help="Max-pool block per axis before drawing (default: isosurface "
    f"{library_default(_ISO, 'downsample')}, voxels "
    f"{library_default(render3d.render_voxel_cloud, 'downsample')})",
)
@click.option(
    "--smooth",
    type=click.IntRange(min=0),
    default=library_default(_ISO, "smooth_iter"),
    show_default=True,
    help="Laplacian smoothing passes of the isosurface (1-3: smoother tubes)",
)
@click.option(
    "--shade/--flat",
    default=library_default(_ISO, "shade"),
    show_default=True,
    help="Light the isosurface faces, or fill them flat",
)
@click.option(
    "--elev",
    type=float,
    default=library_default(_ISO, "elev"),
    show_default=True,
    help="Camera elevation in degrees",
)
@click.option(
    "--azim",
    type=float,
    default=library_default(_ISO, "azim"),
    show_default=True,
    help="Camera azimuth in degrees",
)
@click.option(
    "--scalebar",
    type=click.FloatRange(min=0),
    default=library_default(_ISO, "scalebar_um"),
    show_default=True,
    help="Isosurface scale bar length in µm (0 = none)",
)
@click.option("--title", default=None, help="Figure title")
@click.option(
    "--mesh",
    type=click.Choice(_MESH_FORMATS),
    default=None,
    help="Also export the isosurface mesh as isosurface.<format>, in µm (for Blender, "
    "MeshLab, ParaView or a slicer)",
)
@cli_options.style_options
@cli_options.overwrite_option
def render(stack, output_dir, kinds, channel, mesh, style, font_scale, overwrite, **opts):
    """Render the thresholded channel of one z-stack in 3D on its µm grid.

    The channel is thresholded with quant3d's options, so the render shows the
    mask quant3d measures. Writes isosurface.png/.pdf/.svg (and voxels.*,
    isosurface.<mesh>) and run_config.json.
    """
    stack_path = Path(stack)
    out = cli_paths.output_apart(stack_path, Path(output_dir))
    if opts["color"] is not None and not mcolors.is_color_like(opts["color"]):
        raise click.UsageError(f"--color {opts['color']} is not a colour name or #hex")
    kinds = kinds or ("isosurface",)
    arr, meta = load_stack(stack_path)
    ch = channel_index(meta, arr.shape[0], channel, "--channel")
    seg = {k: opts[k] for k in cli_options.SEGMENTATION_KEYWORDS}
    mask = cli_measure.segment_with_options(arr[ch], voxel_size_um=meta["voxel_size_um"], **seg)[1]
    cli_units.note_um_in_pixels(meta, seg)  # a setting in µm on a file with no calibration
    voxel = meta["voxel_size_um"]
    surface = _mesh(mask, voxel, opts) if mesh else None
    use_style(style, font_scale)
    owned = [p for kind in RENDERS for p in figure_paths(out, kind)]
    owned += [out / f"isosurface.{fmt}" for fmt in _MESH_FORMATS]
    previous = cli_paths.claim_folder(out, "render", owned, overwrite)
    report.mark_output_dir(out, "render")
    for kind in RENDERS:
        if kind in kinds:
            paths = figure_paths(out, kind)
            RENDERS[kind][0](mask, paths, voxel, **_render_kwargs(kind, opts))
            echo_written(paths)
    if surface is not None:
        render3d.save_mesh(*surface, out / f"isosurface.{mesh}")
        echo_written([out / f"isosurface.{mesh}"])
    params = {"stack": stack_path.resolve(), "output_dir": out.resolve(), "channel": channel}
    params.update(mesh=mesh, style=style, font_scale=font_scale, **opts)
    nested = {"renders": [k for k in RENDERS if k in kinds], "downsample": opts["downsample"]}
    nested.update(channel_used=ch)
    nested.update(voxel_size_um=list(voxel), voxel_size_source=meta.get("voxel_size_source"))
    finish_run(out, "render", params, nested, previous)

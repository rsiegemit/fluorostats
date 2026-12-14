"""Guards against a new hard-coded assumption (GEN-1/2/3, REU-5): each test fails when a
setting, format or default is added that assumes one lab's microscope, stain or numbers
without saying so. The sets below are the reviewed exceptions, each with its reason; a
new entry needs one too."""

import click
import tifffile

from fluorostats import io, report
from fluorostats.cli import cli
from fluorostats.gui.catalog import catalog

# Channel settings that default to a position (channel 0) and say nothing when they take
# it: being fixed to resolve by name or note the position (gen-engine M1).
_POSITIONAL_CHANNELS = {("depth", "channel"), ("domains", "channel")}


def test_every_channel_setting_defaults_to_choosing_by_name():
    """A channel setting defaults to None (found from the file's channel names, a positional
    guess announced) so the app asks when it cannot tell, never to a fixed position."""
    fixed = {
        (a.id, p.name)
        for a in catalog()
        for p in a.params
        if p.kind == "channel" and p.default is not None
    }
    assert fixed <= _POSITIONAL_CHANNELS


# Settings counted in pixels or voxels: the same number is a different size in the sample
# at another magnification. Each records the pixels used (run_config.json) and is marked
# not benchmarked; the Live/Dead one also has seg.min_diameter_um and a note when it drops
# most of the signal, and bg_radius is off by default.
_PIXEL_SETTINGS = {
    ("quant3d", "min_size"),
    ("quant3d", "sigma"),
    ("quant3d", "bg_radius"),
    ("quant2d", "min_size"),
    ("quant2d", "sigma"),
    ("quant2d", "bg_radius"),
    ("viability", "min_size"),
}


def test_no_new_size_setting_counts_pixels():
    """A new size setting is in µm (converted per file), or is reviewed here."""
    in_pixels = {
        (a.id, p.name) for a in catalog() for p in a.params if p.unit in ("px", "voxels", "pixels")
    }
    assert in_pixels <= _PIXEL_SETTINGS


# TIFF flavours tifffile opens that the app leaves to other software, with the reason.
_TIFF_NOT_READ = {
    "ome.tif": "read as .tif (OME metadata included)",
    **dict.fromkeys(("ndpi", "svs", "scn", "bif", "qptiff", "zif"), "whole-slide pyramid"),
    **dict.fromkeys(("btf", "tf2", "tf8"), "BigTIFF saved under a rare suffix"),
    **dict.fromkeys(("ptif", "ptiff"), "pyramidal TIFF for viewers"),
    **dict.fromkeys(("gel", "qpi"), "gel scanner / multiplex vendor format"),
    **dict.fromkeys(("avs", "eer", "pcoraw", "seq"), "camera or electron-microscope stream"),
}


def test_every_suffix_tifffile_reads_is_a_format_or_reviewed():
    """A file tifffile opens is never called unreadable by accident (gen-engine S14)."""
    readable = {s.lstrip(".") for s in io.FORMATS}
    assert set(tifffile.TIFF.FILE_EXTENSIONS) - readable <= set(_TIFF_NOT_READ)


# Result-changing CLI defaults that need no benchmark: each is the identity (no change),
# the earlier releases' value with its own documented home, or a standard convention.
_NEUTRAL_DEFAULTS = {
    "time_points": "the first time point, announced (io_canonical)",
    "threshold": "Otsu, the standard global threshold (quant3d, project, render)",
    "opening": "the smallest 3D opening, documented in segment.OPENINGS",
    "downsample_xy": "1: no pooling",
    "min_branch_length": "skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM, documented there",
    "tile_grid": "spatial.DEFAULT_GRID, the grid of earlier releases",
    "tile_reducer": "mean: the coverage fraction itself",
    "threshold_scale": "1.0: the threshold unscaled (quant2d)",
    "auto_crop": "crops only constant padding, and says so (preprocess.auto_crop)",
    "iou": "0.5, the usual IoU match (validate)",
}


def _options(group: click.Group, prefix: str = ""):
    for name, command in group.commands.items():
        if isinstance(command, click.Group):
            yield from _options(command, f"{prefix}{name} ")
        else:
            yield from ((f"{prefix}{name}", p) for p in command.params)


def test_every_result_changing_default_names_its_evidence():
    """REU-5: a default that changes results is marked not benchmarked, or is reviewed here."""
    unexplained = {
        f"{command} --{p.name}"
        for command, p in _options(cli)
        if report.CHANGES_RESULTS in (getattr(p, "help", "") or "")
        and (p.default is True or not getattr(p, "is_flag", False))  # a switch off unless given
        and p.default not in (None, False, 0, ())
        and report.NOT_BENCHMARKED not in p.help
        and p.name not in _NEUTRAL_DEFAULTS
    }
    assert not unexplained

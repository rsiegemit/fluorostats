"""Figures of a `viability_batch` run (``figures``): each stack's live/dead projection
and a box plot of each compared measure by condition. Loaded only when a run draws them,
so a run without figures never loads matplotlib."""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import plots, pubfig
from .projections import live_dead_mip, pooled_range

# A scale bar's label is this share of the image's width tall (in points), its line this
# share thick: the same look on a 800- or a 1024-pixel image.
BAR_LABEL_SHARE = 0.03
_BAR_LINE_SHARE = 0.01
# A scale bar is at most this share of the image's width (`pubfig.scalebar_length`).
_BAR_SHARE = 0.2


def livedead_figures(drawn: list[tuple[str, str]]) -> None:
    """Each ``(projections, path)`` pair's live/dead figure (`livedead_figure`), the
    projections an `analyse_stack` ``.npz``: every figure of the run over one display range
    per channel (`projections.pooled_range`), each pixel in its stronger channel's colour."""

    def channel(name: str):
        for mips, _ in drawn:
            with np.load(mips) as f:
                yield f[name]

    levels = (pooled_range(channel("live"), len(drawn)), pooled_range(channel("dead"), len(drawn)))
    for mips, path in drawn:
        with np.load(mips) as f:
            px = float(f["px"])
            livedead_figure(
                f["live"][None], f["dead"][None], path, None if np.isnan(px) else px, levels
            )


def livedead_figure(
    live: np.ndarray,
    dead: np.ndarray,
    path: str,
    px_um: float | None,
    levels: tuple[tuple[float, float], tuple[float, float]] | None = None,
) -> None:
    """The stack's live/dead projection (`projections.live_dead_mip`, over ``levels`` when
    given, each pixel its stronger channel's colour) saved at ``path``: the image alone at
    its own pixels (at `pubfig.EXPORT_DPI`, the box plots' resolution), no title (the
    figures list names it) and no frame, with a scale bar sized to the image's width when
    the file gives the pixel size (``px_um``, µm per pixel)."""
    dpi = pubfig.EXPORT_DPI  # the run's one figure resolution, the box plots' too

    pubfig.apply_style("house")
    ny, nx = live.shape[-2:]
    # made at the dpi it is saved at, so its size is whole pixels of the image
    fig = plt.figure(figsize=(nx / dpi, ny / dpi), dpi=dpi)
    ax = fig.add_axes((0.0, 0.0, 1.0, 1.0))
    live_dead_mip(live, dead, ax=ax, border=None, levels=levels, mix="max")
    ax.set_axis_off()
    if px_um:
        bar = pubfig.scalebar_length(nx * px_um, _BAR_SHARE)
        width_pt = nx / dpi * 72
        pubfig.scalebar(
            ax,
            bar / px_um,
            f"{bar:g} µm",
            fontsize=BAR_LABEL_SHARE * width_pt,
            lw=_BAR_LINE_SHARE * width_pt,
        )
    with plt.rc_context({"savefig.bbox": "standard"}):  # the image to its edges, no margin
        pubfig.save_figure(fig, {Path(path): dpi})


def box_figures(
    fig_dir: Path,
    rows: list[dict],
    groups: list[str],
    metrics: tuple[str, ...],
    palette: dict[str, str] | None = None,
    control: str | None = None,
) -> list[Path]:
    """A box plot in ``fig_dir`` of each of ``metrics`` by condition
    (`plots.boxplot_by_condition`), each condition in its ``palette`` colour (the groups'
    ``color``), else the board's (the ``control`` grey); a share in %, as the board shows it."""
    pubfig.apply_style("house")
    df, labels = plots.as_percent(pd.DataFrame(rows), list(metrics))
    paths = []
    for metric in metrics:
        path = fig_dir / f"{metric}_box.png"
        fig = plots.boxplot_by_condition(
            df, metric, path, labels.get(metric), group_col="group", order=groups,
            palette=palette, control=control, dpi=pubfig.EXPORT_DPI,
        )  # fmt: skip
        plt.close(fig)
        paths.append(path)
    return paths

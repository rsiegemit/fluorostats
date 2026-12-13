"""The figures of a `depth_batch` run: the depth curves (absolute and normalised), the
AUC of each window, the retention at each depth asked for and, with several windows, the
retention across them, each as PNG and PDF in the run's depth unit."""

from __future__ import annotations

from pathlib import Path

from . import depth, depth_figures
from .depth_manifest import DEFAULTS
from .depth_tables import retention_column

# The stems of the figures a run writes: the two depth curves, the retention across the
# windows, and the prefixes of the per-window AUC and per-depth retention figures.
CURVES_ABSOLUTE, CURVES_NORMALIZED = "fig_depth_absolute", "fig_depth_normalized"
RETENTION_MULTIWINDOW = "fig_auc_retention_multiwindow"
AUC_NORMALIZED, AUC_ABSOLUTE = "fig_auc_normalized_", "fig_auc_absolute_"
RETENTION = "fig_"  # + `depth_tables.retention_column`: "fig_retention_240um"
_EXTENSIONS = ("png", "pdf")


def owned_figures(out_dir: Path) -> list[Path]:
    """Every figure `write_figures` can write in ``out_dir`` (any window or depth) that
    is there or always written, so an earlier run's are removed before a run starts."""
    figs = [
        out_dir / f"{stem}.{ext}"
        for ext in _EXTENSIONS
        for stem in (CURVES_ABSOLUTE, CURVES_NORMALIZED, RETENTION_MULTIWINDOW)
    ]
    for prefix in (AUC_NORMALIZED, AUC_ABSOLUTE, f"{RETENTION}retention_"):
        for ext in _EXTENSIONS:
            figs += out_dir.glob(f"{prefix}*.{ext}")
    return figs


def _blank_words(groups: list[dict]) -> str:
    """How the absolute intensity axis says what was subtracted: "a.u." when no group had
    a blank, "blank-subtracted" when every one did, else where one was given."""
    blanked = [bool(g.get("background")) for g in groups]
    if not any(blanked):
        return "a.u."
    return "a.u., blank-subtracted" + ("" if all(blanked) else " where a blank was given")


def _surface_words(n_surface: int) -> str:
    """What a normalised intensity of 1 is: the mean of the first ``n_surface`` slices."""
    return "first slice = 1" if n_surface == 1 else f"mean of the first {n_surface} slices = 1"


def write_figures(
    rows, aggregates, colors, cfg: dict, sig: str, out_dir: Path, groups: list[dict]
) -> None:
    """Depth-vs curves (absolute + normalised), per-window AUC plots, retention summary,
    in the run's depth unit (`depth_figures.depth_unit`)."""
    windows = cfg["windows"]
    unit = depth_figures.depth_unit(rows)
    # The narrowest fixed window is shaded on the depth-vs curves.
    fixed = [w for w in windows if w != depth.FULL]
    shade_window = min(fixed, key=lambda w: w[1]) if fixed else None
    # the default name is a common noun: "Mean signal intensity", never "Mean Signal intensity";
    # a dye's own name ("FITC-dextran") keeps its case
    mid = sig.lower() if sig == DEFAULTS["signal_label"] else sig
    surface = _surface_words(cfg["n_surface"])
    depth_figures.plot_depth_curves(
        rows,
        aggregates,
        colors,
        "bg_subtracted",
        f"Mean {mid} intensity ({_blank_words(groups)})",
        None,  # untitled, as every saved figure: its file and the Figures list name it
        out_dir / CURVES_ABSOLUTE,
        auc_window=shade_window,
        unit=unit,
    )
    depth_figures.plot_depth_curves(
        rows,
        aggregates,
        colors,
        "normalized",
        f"Normalised intensity ({surface})",
        None,
        out_dir / CURVES_NORMALIZED,
        auc_window=shade_window,
        unit=unit,
    )
    for w in windows:
        lab = depth.window_label(w)
        out_norm, out_abs = out_dir / f"{AUC_NORMALIZED}{lab}", out_dir / f"{AUC_ABSOLUTE}{lab}"
        depth_figures.plot_auc(rows, colors, w, out_norm, use_normalized=True, unit=unit)
        depth_figures.plot_auc(rows, colors, w, out_abs, use_normalized=False, unit=unit)
    # the signal left at each depth asked for, as the AUC windows are drawn (r14 paper L9)
    for d in cfg.get("retention_depths_um", []):
        out_ret = out_dir / f"{RETENTION}{retention_column(d)}"
        depth_figures.plot_retention(rows, colors, d, out_ret, unit=unit)
    if len(windows) > 1:
        depth_figures.plot_retention_multiwindow(
            rows,
            colors,
            windows,
            out_dir / RETENTION_MULTIWINDOW,
            ylabel=f"Fraction retained ({surface})",
            unit=unit,
        )

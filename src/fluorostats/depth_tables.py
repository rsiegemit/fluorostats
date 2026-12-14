"""Group aggregation and the CSV tables of a depth batch run (`depth_batch`).

`aggregate_group` averages the primary stacks of one group on a shared depth grid
(mean ± SEM of the background-subtracted and normalised curves, and the group λ
over accepted fits); the writers produce ``depth_profiles_long.csv``,
``auc_per_stack.csv`` and ``group_depth_summary.csv`` from `depth_batch`'s
per-stack result dicts (`depth_batch.analyse_volume`).
"""

from __future__ import annotations

import csv
from collections.abc import Sequence
from pathlib import Path

import numpy as np

from . import depth, stats


def common_grid(profiles: list[dict]) -> np.ndarray:
    """Shared depth axis for group aggregation (``profiles``: dicts with ``depth_um``
    and ``max_depth_um``; also `viability_batch`'s per-depth group table).

    The step is the median of the stacks' (median) z-steps. The grid starts at 0 and
    stops at the last whole step within the shallowest stack's max depth, so every
    stack contributes at every grid point (no extrapolation). Independent of the AUC
    window — AUC is computed per stack on full-resolution data.
    """
    steps = [np.median(np.diff(p["depth_um"])) for p in profiles if p["depth_um"].size >= 2]
    step = float(np.median(steps)) if steps else 1.0  # guard single-slice stacks (np.diff -> [])
    top = min(p["max_depth_um"] for p in profiles)
    n = int(np.floor(top / step + 1e-9)) + 1  # 1e-9: a whole number of steps keeps its end
    return np.arange(n) * step


def aggregate_group(primary: list[dict]) -> dict | None:
    """Mean ± SEM of bg-subtracted and normalised curves over primary stacks."""
    if not primary:
        return None
    grid = common_grid(primary)
    # per depth over the stacks; SEM NaN for one stack (no measured spread)
    sub = stats.describe(
        [np.interp(grid, p["depth_um"], p["bg_subtracted"]) for p in primary], axis=0
    )
    nrm = stats.describe([np.interp(grid, p["depth_um"], p["normalized"]) for p in primary], axis=0)

    # Penetration constant λ over primary stacks. Only fits that converged,
    # cleared the R² threshold, AND landed within the acquired depth range
    # (fit_ok) contribute to the group λ AND to the reported mean R², so the two
    # describe the same set of accepted fits; degenerate/out-of-range fits are
    # excluded rather than dragging the mean, and their count is reported.
    ok_fits = [p["fit"] for p in primary if p["fit"].fit_ok]
    ok_lams = [f.lambda_um for f in ok_fits]
    ok_r2 = [f.r_squared for f in ok_fits]
    lam = stats.describe(ok_lams)
    return {
        "depth_um": grid,
        "sub_mean": sub["mean"],
        "sub_sem": sub["sem"],
        "norm_mean": nrm["mean"],
        "norm_sem": nrm["sem"],
        "n": len(primary),
        "lambda_mean_um": lam["mean"],
        "lambda_sem_um": lam["sem"],
        "n_lambda_ok": lam["n"],
        "r_squared_mean": float(np.mean(ok_r2)) if ok_r2 else float("nan"),
    }


def write_profiles_csv(out: Path, rows: list[dict]) -> None:
    """Long-form per-stack depth profiles: raw, background-subtracted and normalised."""
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(
            ["group", "stack", "role", "depth_um", "raw_mean", "bg_subtracted", "normalized"]
        )
        for r in rows:
            g, s, role, res = r["group"], r["stack"], r["role"], r["result"]
            for i, z in enumerate(res["depth_um"]):
                w.writerow(
                    [
                        g,
                        s,
                        role,
                        f"{z:.4g}",
                        f"{res['raw_mean'][i]:.6g}",
                        f"{res['bg_subtracted'][i]:.6g}",
                        f"{res['normalized'][i]:.6g}",
                    ]
                )


def retention_column(depth_um: float) -> str:
    """The column of the retention at ``depth_um``: ``retention_240um``, ``retention_12p5um`` (a "p" for the point: an underscore names a window)."""
    return f"retention_{depth_um:g}um".replace(".", "p")


def write_auc_csv(
    out: Path, rows: list[dict], windows: list[tuple], retention: Sequence[float] = ()
) -> None:
    """One row per stack: acquisition, λ fit, absolute/normalised AUC per window,
    ``voxel_size_source`` (which voxel axes were read from the file vs defaulted) and
    ``window_complete_<window>`` (1 when the stack covers the whole window, 0 when
    its AUC is over only ``window_covered_um`` of it), ``channel_used`` (the channel
    measured, `preprocess.measured_channel`) and ``starts_above_surface``
    (`depth.starts_above_surface`; blank for a detected surface); with ``retention`` depths (opt-in),
    last, the surface-normalised profile at each (`retention_column`)."""
    labels = [depth.window_label(w) for w in windows]
    header = (
        "group stack role voxel_z_um n_slices max_depth_um surface_intensity_subtracted "
        "lambda_um lambda_I0 lambda_offset lambda_r_squared lambda_rmse lambda_fit_ok"
    ).split()
    for lab in labels:
        header += [f"auc_absolute_{lab}", f"auc_normalized_{lab}", f"window_covered_um_{lab}"]
    # appended last so existing column positions hold
    header += ["voxel_size_source"] + [f"window_complete_{lab}" for lab in labels]
    header += ["surface_mode", "surface_offset_um", "surface_censored_fraction"]
    header += ["lambda_censored", "lambda_bound_um", "channel_used", "starts_above_surface"]
    header += [retention_column(d) for d in retention]
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(header)
        for r in rows:
            res = r["result"]
            fit = res["fit"]
            row = [
                r["group"],
                r["stack"],
                r["role"],
                f"{res['voxel_z_um']:g}",
                res["n_slices"],
                f"{res['max_depth_um']:.4g}",
                f"{res['surface_reference']:.6g}",
                f"{fit.lambda_um:.6g}",
                f"{fit.I0:.6g}",
                "" if fit.offset is None else f"{fit.offset:.6g}",
                f"{fit.r_squared:.6g}",
                f"{fit.rmse:.6g}",
                int(fit.fit_ok),
            ]
            for lab in labels:
                a = res["auc"][lab]
                row += [f"{a['absolute']:.6g}", f"{a['normalized']:.6g}", f"{a['covered_um']:.4g}"]
            complete = [
                int(res["auc"][lab]["covered_um"] >= res["auc"][lab]["width_um"]) for lab in labels
            ]
            surf = [
                res.get("surface_mode", "first_slice"),
                *(
                    "" if res.get(k) is None else f"{res[k]:.4g}"
                    for k in ("surface_offset_um", "surface_censored_fraction")
                ),
            ]
            censor = [fit.censored, "" if fit.bound_um is None else f"{fit.bound_um:.4g}"]
            # 1 for a stack measured from its first slice that seems to start above the
            # sample (`depth.starts_above_surface`); blank for a detected surface
            above = res.get("starts_above_surface")
            flags = [res["channel_used"], "" if above is None else int(above)]
            kept = [f"{res['retention'][d]:.6g}" for d in retention]
            w.writerow(row + [res["voxel_size_source"], *complete, *surf, *censor, *flags, *kept])


def write_group_summary_csv(out: Path, aggregates: dict) -> None:
    """Long-form group mean ± SEM profiles, with each group's λ repeated per depth row."""
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(
            [
                "group",
                "n_primary_stacks",
                "depth_um",
                "bg_subtracted_mean",
                "bg_subtracted_sem",
                "normalized_mean",
                "normalized_sem",
                "lambda_mean_um",
                "lambda_sem_um",
                "n_lambda_ok",
                "r_squared_mean",
            ]
        )
        for g, agg in aggregates.items():
            if agg is None:
                continue
            # Group λ is a single value per group (repeated per depth row so the
            # long-form CSV stays self-contained for Prism/pandas).
            lam = (
                f"{agg['lambda_mean_um']:.6g}",
                f"{agg['lambda_sem_um']:.6g}",
                agg["n_lambda_ok"],
                f"{agg['r_squared_mean']:.6g}",
            )
            for i, z in enumerate(agg["depth_um"]):
                w.writerow(
                    [
                        g,
                        agg["n"],
                        f"{z:.4g}",
                        f"{agg['sub_mean'][i]:.6g}",
                        f"{agg['sub_sem'][i]:.6g}",
                        f"{agg['norm_mean'][i]:.6g}",
                        f"{agg['norm_sem'][i]:.6g}",
                        *lam,
                    ]
                )


__all__ = [
    "common_grid",
    "aggregate_group",
    "write_profiles_csv",
    "retention_column",
    "write_auc_csv",
    "write_group_summary_csv",
]

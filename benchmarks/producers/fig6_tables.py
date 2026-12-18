"""Produce results/fig6_*.csv — the Figure 6 tables, from the two batch drivers' outputs.

Figure 6 rests on laboratory confocal stacks that are not deposited. The tables
come from ``fluorostats depth`` (FITC-dextran penetration time course) and
``fluorostats viability`` (HUVEC/GelMA Live/Dead) run on them; this producer
copies the drivers' own CSVs under ``fig6_*`` names, adds the hydrogel ``unit`` column
(``fig6_units``) to the two per-stack tables, and derives
``fig6_depth_lambda_timecourse`` from the per-stack λ fits:

- time points with fitted stacks: the mean, SEM and mean R² of λ over the
  primary stacks whose fit passed the range guard (``lambda_fit_ok``);
- time points with none (λ beyond the acquired depth): the unguarded λ of the
  first stack, i.e. the same exponential fit with the range guard not applied,
  reported to show what an unguarded fit would claim.

Figure 6 takes the hydrogel as the unit (``fig6_units``), so its primary summaries are
``fig6_depth_group_summary_per_hydrogel``, ``fig6_depth_lambda_timecourse_per_hydrogel`` and
``fig6_viability_group_summary_per_hydrogel``, which this producer writes from the
``fig6_*`` tables in results/; the per-stack summaries beside them are the drivers' own
and feed only the supplementary per-stack figure. Run with neither variable set, it does only that (and adds
``unit`` to the per-stack tables already there), so no driver run is needed.

Each table's .run.json carries the driver's run record: tool, fluorostats commit
and package versions, and the analysis settings (data paths omitted).
Inputs: the driver output folders in ``$FIG6_DEPTH_OUT`` and ``$FIG6_VIABILITY_OUT``; a
table set is rewritten only when its variable is set, so the Live/Dead tables can be
regenerated without touching the depth ones. The Live/Dead run is
``fluorostats viability fig6_viability_manifest.json`` and the depth run
``fluorostats depth fig6_depth_manifest.json``, each with its manifest placed in a folder
that holds the stacks (its paths are relative to it; a folder of links to the stacks does).
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np
import pandas as pd

from common import RESULTS, require, write_table
from fig6_units import RULE, add_unit, per_hydrogel
from fluorostats import depth_fit

TIME_H = {"4h": 4, "12h": 12, "24h": 24, "72h": 72}
DEPTH_TABLES = {"depth_profiles_long": "fig6_depth_profiles_long",
                "auc_per_stack": "fig6_depth_auc_per_stack",
                "group_depth_summary": "fig6_depth_group_summary"}
VIABILITY_TABLES = {"viability_per_stack": "fig6_viability_per_stack",
                    "viability_group_summary": "fig6_viability_group_summary"}
PER_STACK = ("fig6_depth_auc_per_stack", "fig6_viability_per_stack")


def driver_record(folder: Path) -> dict:
    """The driver's run_config.json without data paths."""
    cfg = json.loads(require(folder / "run_config.json").read_text(encoding="utf-8"))
    resolved = {k: v for k, v in cfg.get("resolved", {}).items() if k not in ("groups", "output_dir")}
    groups = cfg.get("resolved", {}).get("groups", [])
    return {"tool": cfg["tool"], "status": cfg.get("status"), "settings": resolved,
            "groups": {g["name"]: len(g["stacks"]) for g in groups},
            "environment": cfg.get("_environment", {})}


def unguarded_lambda(profile: pd.DataFrame) -> tuple[float, float]:
    """λ and R² of the exponential fit with the range guard not applied."""
    z, y = profile.depth_um.to_numpy(float), profile.bg_subtracted.to_numpy(float)
    i0, lam = depth_fit._initial_guess(z, y, len(z))   # the fit fit_penetration_depth runs
    model, _, lam_fit, _ = depth_fit._fit_exponential(z, y, False, i0, lam)
    return float(lam_fit), float(depth_fit._fit_quality(y, model)[0])


def lambda_timecourse(auc: pd.DataFrame, prof: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for g, t in TIME_H.items():
        a = auc[(auc.group == g) & (auc.role.fillna("primary") == "primary")]
        ok = a[a.lambda_fit_ok == 1]     # a hydrogel's fit is ok when every region's is
        row = {"group": g, "time_h": t, "n_ok": len(ok)}
        if len(ok):
            row.update(guarded_lambda_mean=ok.lambda_um.mean(),
                       guarded_lambda_sem=ok.lambda_um.std(ddof=1) / np.sqrt(len(ok)),
                       guarded_r2_mean=ok.lambda_r_squared.mean())
        else:
            first = f"{g} #1"
            lam, r2 = unguarded_lambda(prof[(prof.group == g) & (prof["stack"] == first)])
            row.update(naive_repr_lambda=round(lam, 1), naive_repr_r2=round(r2, 4), naive_repr_stack=first)
        rows.append(row)
    return pd.DataFrame(rows)


def depth_summary_per_hydrogel(prof: pd.DataFrame, auc: pd.DataFrame) -> pd.DataFrame:
    """The driver's group depth summary, over hydrogels: mean ± SEM of the per-hydrogel
    profiles at each depth every hydrogel of the group reaches, and the group λ."""
    h = per_hydrogel(prof, by=("depth_um",))
    g = h.groupby(["group", "depth_um"], sort=False)
    out = g[["bg_subtracted", "normalized"]].agg(["mean", "sem"])
    out.columns = [f"{c}_{s}" for c, s in out.columns]
    out = out.join(g.size().rename("n_hydrogels")).reset_index()
    out = out[out.n_hydrogels == out.groupby("group").n_hydrogels.transform("max")]
    ok = auc[auc.lambda_fit_ok == 1].groupby("group").agg(
        lambda_mean_um=("lambda_um", "mean"), lambda_sem_um=("lambda_um", "sem"),
        n_lambda_ok=("lambda_um", "size"), r_squared_mean=("lambda_r_squared", "mean"))
    out = out.join(ok, on="group")
    out["n_lambda_ok"] = out.n_lambda_ok.fillna(0).astype(int)
    return out[["group", "n_hydrogels", *out.columns.drop(["group", "n_hydrogels"])]]


def viability_summary_per_hydrogel(v: pd.DataFrame) -> pd.DataFrame:
    """The driver's ``group, n, metric, mean, sem`` summary, over hydrogels."""
    h = per_hydrogel(v[v.role.fillna("primary") == "primary"])
    metrics = [c for c in h.columns if c not in ("group", "unit", "min_size_px", "n_regions")
               and h[c].notna().any()]
    rows = [{"group": g, "n": int(d[k].notna().sum()), "metric": k, "mean": d[k].mean(), "sem": d[k].sem()}
            for g, d in h.groupby("group", sort=False) for k in metrics]
    return pd.DataFrame(rows)


def write_hydrogel_tables() -> None:
    """Add ``unit`` to the per-stack tables in results/ and write the per-hydrogel summaries."""
    for stem in PER_STACK:
        rec = json.loads(require(RESULTS / f"{stem}.run.json").read_text(encoding="utf-8"))
        df = pd.read_csv(RESULTS / f"{stem}.csv")   # pandas 3 reads floats round-trip: values unchanged
        write_table(add_unit(df), stem, {**rec["params"], "unit": RULE})
    auc = pd.read_csv(RESULTS / "fig6_depth_auc_per_stack.csv")
    auc = per_hydrogel(auc[auc.role.fillna("primary") == "primary"]).assign(role="primary")
    prof = pd.read_csv(RESULTS / "fig6_depth_profiles_long.csv")
    prof = prof[prof.role.fillna("primary") == "primary"]
    src = {"unit": RULE}
    write_table(depth_summary_per_hydrogel(prof, auc), "fig6_depth_group_summary_per_hydrogel",
                {**src, "derived_from": ["fig6_depth_profiles_long.csv", "fig6_depth_auc_per_stack.csv"]})
    write_table(lambda_timecourse(auc, prof), "fig6_depth_lambda_timecourse_per_hydrogel",
                {**src, "derived_from": ["fig6_depth_auc_per_stack.csv", "fig6_depth_profiles_long.csv"],
                 "rule": "guarded: mean/SEM of lambda over fit_ok hydrogels; else unguarded fit of stack #1"})
    write_table(viability_summary_per_hydrogel(pd.read_csv(RESULTS / "fig6_viability_per_stack.csv")),
                "fig6_viability_group_summary_per_hydrogel",
                {**src, "derived_from": ["fig6_viability_per_stack.csv"]})


def main():
    dep = os.environ.get("FIG6_DEPTH_OUT")
    via = os.environ.get("FIG6_VIABILITY_OUT")
    wrote = []
    if dep:
        dep = require(Path(dep))
        write_driver_tables(dep, DEPTH_TABLES)
        timecourse = lambda_timecourse(pd.read_csv(dep / "auc_per_stack.csv"),
                                       pd.read_csv(dep / "depth_profiles_long.csv"))
        write_table(timecourse, "fig6_depth_lambda_timecourse",
                    {"driver": driver_record(dep), "derived_from": ["auc_per_stack.csv", "depth_profiles_long.csv"],
                     "rule": "guarded: mean/SEM of lambda over fit_ok primary stacks; else unguarded fit of stack #1"})
        wrote.append("depth")
    if via:
        write_driver_tables(require(Path(via)), VIABILITY_TABLES)
        wrote.append("viability")
    write_hydrogel_tables()
    print("wrote the fig6_* tables of:", ", ".join(wrote + ["hydrogel units"]))


def write_driver_tables(folder: Path, tables: dict) -> None:
    rec = driver_record(folder)
    for src, stem in tables.items():
        write_table(pd.read_csv(require(folder / f"{src}.csv")), stem, {"driver": rec, "source": f"{src}.csv"})


if __name__ == "__main__":
    main()

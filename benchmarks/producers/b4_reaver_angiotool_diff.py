"""Produce results/b4_reaver_angiotool_diff.csv — fluorostats against AngioTool on REAVER, paired.

Summarises the committed per-image table ``results/b4_reaver_ranking_perimage.csv`` (no raw
data needed). Per image, each tool's absolute area-fraction error against the manual mask;
the paired difference fluorostats - AngioTool (positive: fluorostats is further from the
manual value) over the 36 images gets a 95% percentile-bootstrap interval of its mean
(10,000 resamples, seed 0, ``stats.bootstrap_mean_ci``).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from common import RESULTS, write_table
from fluorostats.stats import bootstrap_mean_ci

SEED = 0
N_BOOT = 10000
TOOL, COMPARATOR = "fluorostats", "AngioTool"


def paired_error_difference(per_image: pd.DataFrame, tool: str = TOOL, comparator: str = COMPARATOR) -> dict:
    """The one table row: both tools' mean absolute error and the paired difference's mean and CI."""
    gt = per_image["manual_GT"].to_numpy(float)
    err = {t: np.abs(per_image[t].to_numpy(float) - gt) for t in (tool, comparator)}
    diff = err[tool] - err[comparator]
    ci = bootstrap_mean_ci(diff, n_boot=N_BOOT, ci=0.95, seed=SEED)
    return {"comparison": f"{tool} - {comparator}", "n_images": len(diff),
            f"MAE_{tool}": err[tool].mean(), f"MAE_{comparator}": err[comparator].mean(),
            "mean_diff": ci["mean"], "CI_low": ci["ci_low"], "CI_high": ci["ci_high"]}


def main():
    df = pd.DataFrame([paired_error_difference(pd.read_csv(RESULTS / "b4_reaver_ranking_perimage.csv"))])
    write_table(df, "b4_reaver_angiotool_diff", {"seed": SEED, "n_boot": N_BOOT, "ci": 0.95,
                                                 "difference": "|fluorostats - manual| - |AngioTool - manual|"})
    print(df.to_string(index=False))


if __name__ == "__main__":
    main()

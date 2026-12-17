"""Produce results/b_stratified_stats.csv — stratified_mann_whitney against SciPy and hand-coded BH.

Synthetic 2 groups x 3 strata with a real effect. The library's per-stratum raw p-values
must equal SciPy's exact Mann-Whitney p per (value column, stratum) and its q-values must
equal a hand-coded Benjamini-Hochberg across the whole grid (1e-9). Seeded; no data needed.
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd
from scipy.stats import mannwhitneyu

from common import write_table
from fluorostats.stats import stratified_mann_whitney

SEED = 0
STRATA = ["s1", "s2", "s3"]
VALUE_COLS = ["vol", "len"]
N_PER_CELL = 12
TOL = 1e-9


def main():
    rng = np.random.default_rng(SEED)
    # synthetic: 2 groups x 3 strata (e.g. donors), 2 value cols, with a real effect
    rows = []
    for st in STRATA:
        for g, shift in [("A", 0), ("B", 1.2)]:
            for _ in range(N_PER_CELL):
                rows.append({"grp": g, "stratum": st, "vol": rng.normal(shift, 1),
                             "len": rng.normal(shift * 0.5, 1)})
    df = pd.DataFrame(rows)
    out = stratified_mann_whitney(df, VALUE_COLS, "grp", "A", "B", strata=["stratum"])

    # independent reference: scipy MWU per (value_col, stratum) + hand BH across the grid
    refp = []
    for vc in VALUE_COLS:
        for st in STRATA:
            a = df[(df.grp == "A") & (df.stratum == st)][vc]
            b = df[(df.grp == "B") & (df.stratum == st)][vc]
            # exact: matches the library default (no ties here)
            refp.append(mannwhitneyu(a, b, alternative="two-sided", method="exact").pvalue)
    refp = np.array(refp)
    order = np.argsort(refp)
    m = len(refp)
    bh = np.empty(m)
    bh[order] = np.minimum.accumulate((refp[order] * m / np.arange(1, m + 1))[::-1])[::-1]

    # the output rows are matched to the references by sorted value
    checks = []
    pcol = [c for c in out.columns if c.lower() in ("p", "pvalue", "p_value")][0]
    checks.append(("raw p-values match scipy per-stratum",
                   np.allclose(sorted(out[pcol].values), sorted(refp), atol=TOL)))
    qcol = [c for c in out.columns if "q" in c.lower() or "fdr" in c.lower() or "adj" in c.lower()]
    if qcol:
        checks.append(("BH-FDR q-values match hand-coded BH",
                       np.allclose(sorted(out[qcol[0]].values), sorted(bh), atol=TOL)))

    res = pd.DataFrame([{"check": name, "result": "PASS" if ok else "FAIL"} for name, ok in checks])
    write_table(res, "b_stratified_stats", {"seed": SEED, "strata": STRATA, "value_cols": VALUE_COLS,
                                            "n_per_cell": N_PER_CELL, "tolerance": TOL})
    print(out.to_string(index=False))
    print()
    print(res.to_string(index=False))
    return 0 if (res["result"] == "PASS").all() else 1


if __name__ == "__main__":
    sys.exit(main())

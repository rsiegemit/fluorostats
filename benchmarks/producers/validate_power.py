"""Produce results/validate_power.csv — fluorostats.power calibrated against simulated true power.

Bootstrap-from-pilot power (pilot of n per group) is compared with the empirical rejection
rate of ``mann_whitney`` at alpha 0.05 on the generating populations (d = 0.8), within an
absolute 0.20. Also checks that the power curve rises with n and that a null effect gives
power <= 0.15. Bootstrap power from a small pilot is noisier and mildly optimistic, so some
calibration rows are expected to fail: the table records that, and this producer exits 0
either way. Synthetic and seeded; no data needed.
"""
from __future__ import annotations

import sys

import numpy as np
import pandas as pd

from common import write_table
from fluorostats.power import bootstrap_power, power_curve
from fluorostats.stats import mann_whitney

SEED = 0
SIMS = 400
CALIBRATION_TOL = 0.20


def main():
    rng = np.random.default_rng(SEED)
    rows = []

    # Empirical calibration: does predicted power match the true rejection rate?
    # Ground-truth populations: d=0.8 effect.
    def true_power(n, d, sims=SIMS, alpha=0.05):
        hits = 0
        for _ in range(sims):
            a = rng.normal(0, 1, n)
            b = rng.normal(d, 1, n)
            if mann_whitney(a, b)["p"] < alpha:
                hits += 1
        return hits / sims

    for n in [8, 15, 25]:
        # pilot of size n from the same populations, bootstrap-predict power at n
        pilot_a = rng.normal(0, 1, n)
        pilot_b = rng.normal(0.8, 1, n)
        pred = bootstrap_power(pilot_a, pilot_b, n=n, n_sims=SIMS, seed=1)
        emp = true_power(n, 0.8)
        rows.append({"test": f"calibration_n{n}_d0.8", "predicted_power": round(pred, 3),
                     "empirical_power": round(emp, 3), "abs_diff": round(abs(pred - emp), 3),
                     "PASS": abs(pred - emp) < CALIBRATION_TOL})

    # Monotonicity: power rises with n for a real effect
    pc = power_curve(rng.normal(0, 1, 30), rng.normal(0.9, 1, 30), ns=[5, 10, 20, 40],
                     n_sims=SIMS, seed=2)
    mono = bool(np.all(np.diff(pc["power"].values) >= -0.05))
    rows.append({"test": "power_curve_monotonic_increasing", "predicted_power": None,
                 "empirical_power": None, "abs_diff": None, "PASS": mono})

    # Null control: power ~ alpha for no effect (d=0)
    null_pow = bootstrap_power(rng.normal(0, 1, 30), rng.normal(0, 1, 30), n=20, n_sims=500,
                               alpha=0.05, seed=3)
    rows.append({"test": "null_effect_power<=0.15(≈alpha)", "predicted_power": round(null_pow, 3),
                 "empirical_power": 0.05, "abs_diff": None, "PASS": null_pow <= 0.15})

    df = pd.DataFrame(rows)
    write_table(df, "validate_power", {"seed": SEED, "sims": SIMS, "calibration_tolerance": CALIBRATION_TOL,
                                       "monotonic_slack": 0.05, "null_power_max": 0.15})
    print(df.to_string(index=False))
    print(f"\n{int(df.PASS.sum())}/{len(df)} PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())

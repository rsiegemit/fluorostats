"""Tests for fluorostats.table_power: power from a pilot table equals `power`'s
functions on the same samples, and bad options are refused with a message."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from fluorostats import power, table_power


def _pilot(groups=("A", "B", "C"), n=6, seed=0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = [
        {"group": g, "m1": rng.normal(3.0 * gi, 1.0), "m2": rng.normal(0.0, 1.0)}
        for gi, g in enumerate(groups)
        for _ in range(n)
    ]
    return pd.DataFrame(rows)


def _samples(df, g, m):
    return df.loc[df["group"] == g, m].to_numpy(float)


def test_parse_ns():
    assert table_power.parse_ns("8, 4,4,6,") == [4, 6, 8]
    with pytest.raises(ValueError, match="whole numbers separated by commas"):
        table_power.parse_ns("4,six")
    with pytest.raises(ValueError, match="at least 2"):
        table_power.parse_ns("1,4")
    with pytest.raises(ValueError, match="at least 2"):
        table_power.parse_ns(" , ")


def test_comparisons():
    assert table_power.comparisons(["A", "B"], None) == [("A", "B")]
    assert table_power.comparisons(["A", "B", "C"], "B") == [("B", "A"), ("B", "C")]
    with pytest.raises(ValueError, match="has 3 groups .*name the --reference"):
        table_power.comparisons(["A", "B", "C"], None)
    with pytest.raises(ValueError, match="--reference 'D': not a group; groups: A, B"):
        table_power.comparisons(["A", "B"], "D")


def test_pilot_refuses_fewer_than_two_values():
    df = _pilot(groups=("A", "B"))
    df.loc[df["group"] == "B", "m2"] = [1.0] + [np.nan] * 5
    assert set(table_power.pilot(df, "group", "A", ["m1", "m2"])) == {"m1", "m2"}
    with pytest.raises(
        ValueError, match=r"group 'B' has fewer than 2 measured values of m2 \(n=1\)"
    ):
        table_power.pilot(df, "group", "B", ["m1", "m2"])


def test_power_curves_equal_power_curve_per_metric():
    df = _pilot()
    seen = []
    curve = table_power.power_curves(
        df,
        "group",
        [("A", "B"), ("A", "C")],
        ["m1", "m2"],
        [3, 5],
        n_boot=60,
        alpha=0.05,
        seed=3,
        fdr=False,
        on_row=seen.append,
    )
    assert len(curve) == len(seen) == 2 * 2 * 2
    for (a, b, m), sub in curve.groupby(["group_a", "group_b", "metric"]):
        ref = power.power_curve(_samples(df, a, m), _samples(df, b, m), [3, 5], n_sims=60, seed=3)
        np.testing.assert_array_equal(sub["power"], ref["power"])
    assert set(curve["correction"]) == {"none (alpha per metric)"}
    assert set(curve["n_boot"]) == {60} and set(curve["seed"]) == {3}


def test_power_curves_with_fdr_equal_fdr_power_curve():
    df = _pilot(groups=("A", "B"))
    curve = table_power.power_curves(
        df, "group", [("A", "B")], ["m1", "m2"], [3, 6], n_boot=40, alpha=0.1, seed=1, fdr=True
    )
    ref = power.fdr_power_curve(
        {m: _samples(df, "A", m) for m in ("m1", "m2")},
        {m: _samples(df, "B", m) for m in ("m1", "m2")},
        [3, 6],
        n_sims=40,
        alpha=0.1,
        seed=1,
    )
    np.testing.assert_array_equal(curve["power"], ref["power"])
    assert curve["correction"].iloc[0].startswith("Benjamini-Hochberg FDR across 2 metrics")


def test_required_n():
    df = _pilot(groups=("A", "B"))
    curve = pd.DataFrame(
        {
            "group_a": "A",
            "group_b": "B",
            "metric": ["m1"] * 3 + ["m2"] * 3,
            "n": [4, 6, 8] * 2,
            "power": [0.5, 0.85, 0.95, 0.1, 0.2, 0.3],
        }
    )
    out = table_power.required_n(curve, df, "group", 0.8)
    m1, m2 = out.to_dict("records")
    assert (m1["n_required"], m1["power_at_n_required"], m1["power_at_max_n"]) == (6, 0.85, 0.95)
    assert pd.isna(m2["n_required"]) and np.isnan(m2["power_at_n_required"])
    assert (m2["max_n"], m2["n_pilot_a"], m2["n_pilot_b"]) == (8, 6, 6)

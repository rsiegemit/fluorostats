"""Tests for fluorostats.stats."""

from __future__ import annotations

import warnings
from unittest.mock import patch

import numpy as np
import scipy.stats as sps
import pandas as pd
import pytest

from fluorostats import stats, stats_combine
from fluorostats.stats import (
    cliffs_delta,
    bh_fdr,
    mann_whitney,
    stratified_mann_whitney,
    bootstrap_fold_change_ci,
    stouffer_combine,
    scheirer_ray_hare,
)


# ---------------------------------------------------------------------------
# Effect sizes
# ---------------------------------------------------------------------------


def test_cliffs_delta_full_separation():
    assert cliffs_delta([1, 2, 3], [10, 11, 12]) == pytest.approx(-1.0)
    assert cliffs_delta([10, 11, 12], [1, 2, 3]) == pytest.approx(1.0)


def test_cliffs_delta_identical_samples_zero():
    a = [1, 2, 3, 4]
    assert cliffs_delta(a, a) == pytest.approx(0.0)


# ---------------------------------------------------------------------------
# BH-FDR
# ---------------------------------------------------------------------------


def test_bh_fdr_matches_known_values():
    # p = [0.001, 0.008, 0.039, 0.041, 0.042], N=5
    # raw q_i = p_i * N / rank_i = [0.005, 0.020, 0.0650, 0.05125, 0.042]
    # Monotone-from-right gives [0.005, 0.020, 0.042, 0.042, 0.042].
    p = np.array([0.001, 0.008, 0.039, 0.041, 0.042])
    q = bh_fdr(p)
    assert q[0] == pytest.approx(0.005, abs=1e-3)
    assert q[1] == pytest.approx(0.020, abs=1e-3)
    assert q[2] == pytest.approx(0.042, abs=1e-3)
    assert q[3] == pytest.approx(0.042, abs=1e-3)
    assert q[4] == pytest.approx(0.042, abs=1e-3)


def test_bh_fdr_monotone():
    rng = np.random.default_rng(0)
    p = np.sort(rng.uniform(size=20))
    q = bh_fdr(p)
    # q must be non-decreasing when p is sorted ascending
    assert np.all(np.diff(q) >= -1e-12)


def test_bh_fdr_preserves_nans():
    q = bh_fdr(np.array([0.01, np.nan, 0.05]))
    assert np.isnan(q[1])
    assert q[0] <= q[2]


# ---------------------------------------------------------------------------
# Mann-Whitney + stratified
# ---------------------------------------------------------------------------


def test_mann_whitney_returns_sample_sizes():
    res = mann_whitney([1, 2, 3], [10, 20, 30])
    assert res["n_x"] == 3 and res["n_y"] == 3
    assert res["p"] < 0.2
    assert res["cliffs_delta"] == pytest.approx(-1.0)


def test_stratified_mann_whitney_fdr_across_grid():
    rng = np.random.default_rng(42)
    rows = []
    for region in ["top", "mid"]:
        for cond in ["A", "B"]:
            shift = 10 if (region == "mid" and cond == "B") else 0
            for _ in range(12):
                rows.append(
                    {
                        "region": region,
                        "condition": cond,
                        "v": rng.normal(loc=shift),
                    }
                )
    df = pd.DataFrame(rows)
    out = stratified_mann_whitney(
        df,
        value_cols=["v"],
        group_col="condition",
        group_a="A",
        group_b="B",
        strata=["region"],
    )
    assert {"region", "metric", "p", "q", "sig_q05"}.issubset(out.columns)
    assert len(out) == 2
    mid = out[out["region"] == "mid"].iloc[0]
    top = out[out["region"] == "top"].iloc[0]
    # Real effect in mid; null effect in top → mid much more significant
    assert mid["q"] < 0.05
    assert mid["q"] < top["q"]
    assert abs(mid["cliffs_delta"]) > abs(top["cliffs_delta"])


# ---------------------------------------------------------------------------
# Bootstrap fold-change
# ---------------------------------------------------------------------------


def test_bootstrap_fold_change_ci_brackets_truth():
    rng = np.random.default_rng(0)
    a = rng.lognormal(mean=0.0, sigma=0.2, size=30)
    b = rng.lognormal(mean=1.0, sigma=0.2, size=30)
    res = bootstrap_fold_change_ci(a, b, n_boot=2000, ci=0.95, seed=0)
    # True ratio of medians ≈ e^1 ≈ 2.72; CI must include it
    assert res["ci_low"] < 2.7 < res["ci_high"]
    assert res["fold_change_median"] == pytest.approx(2.7, rel=0.4)


# ---------------------------------------------------------------------------
# Stouffer
# ---------------------------------------------------------------------------


def test_stouffer_combine_amplifies_consistent_signal():
    res = stouffer_combine([0.04, 0.05, 0.06])
    assert res["p"] < 0.04
    assert res["n"] == 3


def test_stouffer_combine_handles_single_p():
    res = stouffer_combine([0.5])
    assert res["p"] == pytest.approx(0.5, abs=1e-6)


# ---------------------------------------------------------------------------
# Scheirer-Ray-Hare
# ---------------------------------------------------------------------------


def test_scheirer_ray_hare_detects_interaction():
    rng = np.random.default_rng(0)
    rows = []
    for mat in ["A", "B"]:
        for day in [1, 7, 14]:
            shift = 5 if (mat == "B" and day == 14) else 0
            for _ in range(10):
                rows.append({"mat": mat, "day": day, "v": rng.normal(loc=shift)})
    df = pd.DataFrame(rows)
    out = scheirer_ray_hare(df, value_col="v", factor_a="mat", factor_b="day")
    assert len(out) == 3
    inter = out[out["source"] == "mat:day"].iloc[0]
    assert inter["p"] < 0.05


# ---------------------------------------------------------------------------
# cliffs_delta — line 38: empty array early return
# ---------------------------------------------------------------------------


def test_cliffs_delta_empty_x_returns_nan():
    result = cliffs_delta([], [1, 2, 3])
    assert np.isnan(result)


def test_cliffs_delta_empty_y_returns_nan():
    result = cliffs_delta([1, 2, 3], [])
    assert np.isnan(result)


def test_cliffs_delta_both_empty_returns_nan():
    result = cliffs_delta([], [])
    assert np.isnan(result)


# ---------------------------------------------------------------------------
# bh_fdr — line 57: all-NaN input returns all-NaN
# ---------------------------------------------------------------------------


def test_bh_fdr_all_nan_returns_all_nan():
    p = np.array([np.nan, np.nan, np.nan])
    q = bh_fdr(p)
    assert np.all(np.isnan(q))


# ---------------------------------------------------------------------------
# mann_whitney — lines 83-84 (empty after NaN drop), 87-88 (ValueError)
# ---------------------------------------------------------------------------


def test_mann_whitney_empty_x_returns_nan():
    """x is all NaN → after drop size < 1 → early return (lines 83-84)."""
    res = mann_whitney([np.nan, np.nan], [1.0, 2.0, 3.0])
    assert np.isnan(res["u"])
    assert np.isnan(res["p"])
    assert np.isnan(res["cliffs_delta"])
    assert res["n_x"] == 0
    assert res["n_y"] == 3


def test_mann_whitney_empty_y_returns_nan():
    """y is all NaN → after drop size < 1 → early return (lines 83-84)."""
    res = mann_whitney([1.0, 2.0], [np.nan])
    assert np.isnan(res["u"])
    assert res["n_y"] == 0


def test_mann_whitney_does_not_test_a_group_of_one():
    # Regression (M3): n = 1 vs 1 gave p = 1.0, which entered BH denominators as a
    # tested row, while compute_pvalues called the same pair "n<2". One rule now.
    res = mann_whitney([5.0], [7.0, 8.0])
    assert np.isnan(res["p"]) and np.isnan(res["u"]) and np.isnan(res["cliffs_delta"])
    assert (res["n_x"], res["n_y"], res["reason"]) == (1, 2, f"n<{stats.MIN_N}")
    assert mann_whitney([1.0, 2.0], [3.0, 4.0])["reason"] == ""


def test_twins_name_the_first_measure_with_the_same_values_nan_equal_to_nan():
    nan = float("nan")
    values = {
        "a": [1, 2, nan],
        "b": [1.0, 2.0, nan],  # an int and a float column alike
        "c": [1.0, 2.0, 3.0],
        "d": [1, 2, None],
        "e": [nan, nan, nan],
        "f": [nan, nan, nan],
    }
    assert stats.twins(values) == {"b": "a", "d": "a", "f": "e"}


def test_compute_pvalues_tests_a_twin_once():
    # Regression (r15 correctness N4): a measure equal to an earlier one in every sample
    # (n_junction_nodes == n_junctions) was tested twice and counted twice in BH
    rng = np.random.default_rng(11)
    df = pd.DataFrame({"condition": np.repeat(list("abc"), 4)})
    df["m1"] = rng.normal(np.repeat([0.0, 1.0, 2.0], 4))
    df["m2"] = rng.normal(size=12)
    df["twin"] = df["m1"]
    df["on"] = df["m1"]
    t = stats.compute_pvalues(df, ["m1", "twin", "m2"], ["on"])
    twin = t[t["metric"].isin(["twin", "on"])]
    assert set(twin["reason"]) == {"same values as m1"}
    assert twin[["p_value", "q_value", "cliffs_delta"]].isna().all().all()
    assert set(twin["significance"]) == {""}
    kept = t[t["metric"].isin(["m1", "m2"])]
    want = sps.false_discovery_control(kept["p_value"].to_numpy(float), method="bh")
    assert np.allclose(kept["q_value"].to_numpy(float), want, rtol=0, atol=1e-15)


def test_mann_whitney_refuses_an_unknown_alternative():
    # Regression (S3): a misspelt alternative was swallowed into p = NaN.
    with pytest.raises(ValueError, match="alternative must be one of"):
        mann_whitney([1.0, 2.0], [3.0, 4.0], alternative="two_sided")


def test_mann_whitney_says_why_a_nan_p_was_not_computed():
    with patch("scipy.stats.mannwhitneyu", return_value=(1.0, float("nan"))):
        res = mann_whitney([1.0, 2.0], [3.0, 4.0], method="scipy")  # scipy computes p
    assert np.isnan(res["p"]) and res["reason"] == "test not computable"


# ---------------------------------------------------------------------------
# stratified_mann_whitney — single stratum column, missing metric
# ---------------------------------------------------------------------------


def test_stratified_mann_whitney_single_stratum_column_keeps_whole_key():
    """One stratum column: each row carries the full stratum value, not its first character."""
    rng = np.random.default_rng(7)
    df = pd.DataFrame(
        {
            "region": np.repeat(["top", "mid"], 12),
            "condition": np.tile(["A", "B"], 12),
            "v": rng.normal(size=24),
        }
    )
    out = stratified_mann_whitney(
        df,
        value_cols=["v"],
        group_col="condition",
        group_a="A",
        group_b="B",
        strata=["region"],
    )
    assert sorted(out["region"]) == ["mid", "top"]
    assert (out[["n_a", "n_b"]] == 6).all().all()


def test_stratified_mann_whitney_skips_missing_metric():
    """Metric not in sub.columns is skipped (line 135)."""
    rng = np.random.default_rng(9)
    df = pd.DataFrame(
        {
            "condition": np.repeat(["A", "B"], 10),
            "v": rng.normal(size=20),
        }
    )
    # 'missing' is not in df → skipped → 1 row (only 'v')
    out = stratified_mann_whitney(
        df,
        value_cols=["v", "missing"],
        group_col="condition",
        group_a="A",
        group_b="B",
    )
    assert set(out["metric"]) == {"v"}


# ---------------------------------------------------------------------------
# bootstrap_fold_change_ci — line 182: empty array early return
# ---------------------------------------------------------------------------


def test_bootstrap_fold_change_ci_empty_x_returns_nan():
    res = bootstrap_fold_change_ci([], [1.0, 2.0])
    assert np.isnan(res["fold_change_median"])
    assert np.isnan(res["ci_low"])
    assert np.isnan(res["ci_high"])
    assert res["n_boot"] == 0


def test_bootstrap_fold_change_ci_empty_y_returns_nan():
    res = bootstrap_fold_change_ci([1.0, 2.0], [])
    assert np.isnan(res["fold_change_median"])
    assert res["n_boot"] == 0


def test_bootstrap_fold_change_ci_all_nan_x_returns_nan():
    res = bootstrap_fold_change_ci([np.nan, np.nan], [1.0, 2.0])
    assert np.isnan(res["fold_change_median"])


# ---------------------------------------------------------------------------
# stouffer_combine — line 221 (empty after NaN drop), line 224 (one_sided=True)
# ---------------------------------------------------------------------------


def test_stouffer_combine_all_nan_returns_nan():
    """All-NaN p-values → p.size == 0 after keep mask → early return (line 221)."""
    res = stouffer_combine([np.nan, np.nan])
    assert np.isnan(res["z"])
    assert np.isnan(res["p"])
    assert res["n"] == 0


def test_stouffer_combine_one_sided_true():
    """one_sided=True uses isf(p) instead of isf(p/2) (line 224)."""
    # Three small one-sided p-values → positive z → combined p still significant
    res = stouffer_combine([0.04, 0.03, 0.02], one_sided=True)
    assert res["p"] < 0.05
    assert res["n"] == 3
    # Sanity: one_sided returns a different (larger) p than two-sided for positive z
    # because sf(z) > 2*sf(|z|) only when z < 0; here z > 0 so one-sided > two-sided.
    res_two = stouffer_combine([0.04, 0.03, 0.02], one_sided=False)
    assert res["p"] != res_two["p"]  # the two code paths produce different results


def test_stouffer_combine_with_weights_one_sided():
    """Weighted + one_sided exercises both paths together."""
    res = stouffer_combine([0.01, 0.05], weights=[2.0, 1.0], one_sided=True)
    assert res["n"] == 2
    assert not np.isnan(res["p"])


# ---------------------------------------------------------------------------
# scheirer_ray_hare — line 253 (empty sub), line 277 (_row with df_ <= 0)
# ---------------------------------------------------------------------------


def test_scheirer_ray_hare_empty_df_returns_empty():
    """After dropna, sub is empty → early return pd.DataFrame() (line 253)."""
    df = pd.DataFrame(
        {
            "v": [np.nan, np.nan],
            "A": ["x", "y"],
            "B": ["p", "q"],
        }
    )
    out = scheirer_ray_hare(df, value_col="v", factor_a="A", factor_b="B")
    assert out.empty


def test_scheirer_ray_hare_single_level_factor_zero_df():
    """Factor with only one level has df_=0 → _row returns NaN H and p (line 277)."""
    # factor_a has 2 levels, factor_b has only 1 level → df_b = 0
    df = pd.DataFrame(
        {
            "v": [1.0, 2.0, 3.0, 4.0],
            "A": ["x", "x", "y", "y"],
            "B": ["p", "p", "p", "p"],  # single level
        }
    )
    out = scheirer_ray_hare(df, value_col="v", factor_a="A", factor_b="B")
    assert len(out) == 3
    b_row = out[out["source"] == "B"].iloc[0]
    assert np.isnan(b_row["H"])
    assert np.isnan(b_row["p"])


# Regression (release hardening): a dropped NaN p-value shifted its weight onto another p.
def test_stouffer_weights_align_after_nan_drop():
    """A NaN p-value must drop its weight too, not shift it onto a surviving p."""
    full = stats.stouffer_combine([0.01, 0.5], weights=[1.0, 1.0])
    with_nan = stats.stouffer_combine([0.01, np.nan, 0.5], weights=[1.0, 100.0, 1.0])
    assert with_nan["n"] == 2
    assert with_nan["z"] == pytest.approx(full["z"], rel=1e-9)


def test_bootstrap_mean_ci_is_seeded_and_brackets_mean():
    x = np.random.default_rng(2).normal(0.8, 0.1, 50)
    r = stats.bootstrap_mean_ci(x, n_boot=2000, seed=0)
    assert r == stats.bootstrap_mean_ci(x, n_boot=2000, seed=0)
    assert r["ci_low"] < r["mean"] < r["ci_high"]
    assert r["mean"] == float(np.sort(x).mean())  # the values are summed in sorted order
    wide = stats.bootstrap_mean_ci(x, n_boot=2000, ci=0.99, seed=0)
    assert wide["ci_low"] <= r["ci_low"] and wide["ci_high"] >= r["ci_high"]


def test_bootstrap_mean_ci_shared_rng_continues_one_stream():
    """Several intervals drawn from one generator equal the documented block draw."""
    x = np.random.default_rng(3).normal(1.0, 0.2, 20)
    rng = np.random.default_rng(0)
    first = stats.bootstrap_mean_ci(x, n_boot=500, rng=rng)
    second = stats.bootstrap_mean_ci(x, n_boot=500, rng=rng)
    ref = np.random.default_rng(0)
    for got in (first, second):
        means = np.sort(x)[ref.integers(0, len(x), (500, len(x)))].mean(1)
        assert got["ci_low"] == float(np.percentile(means, 2.5))
        assert got["ci_high"] == float(np.percentile(means, 97.5))
    assert first != second
    assert first == stats.bootstrap_mean_ci(x, n_boot=500, seed=0)


def test_all_lists_every_public_function():
    import inspect

    public = {
        n
        for n, f in inspect.getmembers(stats, inspect.isfunction)
        if f.__module__ == stats.__name__ and not n.startswith("_")
    }
    # plus the constants, and what stats re-exports: the pooled/two-factor tests
    # (stats_combine), the descriptive summaries and the bootstrap intervals
    from fluorostats import stats_bootstrap, stats_describe

    moved = (stats_combine, stats_describe, stats_bootstrap)
    reexported = {n for m in moved for n in m.__all__}
    constants = {
        "MIN_N",
        "MWU_METHODS",
        "MWU_METHOD_ENV",
        "EXACT_MAX_N",
        "SAME_VALUES_REASON",
    }
    assert set(stats.__all__) - constants == public | reexported
    assert all(getattr(stats, n) is getattr(m, n) for m in moved for n in m.__all__)


def test_bootstrap_mean_ci_drops_nan_like_the_fold_change_bootstrap():
    x = np.random.default_rng(4).normal(1.0, 0.2, 20)
    with_nan = stats.bootstrap_mean_ci(np.r_[x[:7], np.nan, x[7:], np.nan], n_boot=500, seed=1)
    assert with_nan == stats.bootstrap_mean_ci(x, n_boot=500, seed=1)


@pytest.mark.parametrize("x", [[], [np.nan, np.nan]])
def test_bootstrap_mean_ci_rejects_empty_input(x):
    with pytest.raises(ValueError, match="bootstrap_mean_ci needs at least one non-NaN value"):
        stats.bootstrap_mean_ci(x)


def test_bootstrap_fold_change_ci_warns_on_zero_denominator():
    """A zero agg(x) is divided by the smallest float; the blown-up ratio is announced."""
    x = np.array([0.0, 0.0, 0.0, 1.0])
    y = np.array([1.0, 2.0, 3.0])
    with pytest.warns(RuntimeWarning, match=r"agg\(x\) was 0 in \d+ of 300 resamples"):
        res = stats.bootstrap_fold_change_ci(x, y, n_boot=300)
    assert res["ci_high"] > 1e300  # numbers unchanged: still the tiny-eps ratio


def test_scheirer_ray_hare_warns_on_unbalanced_design():
    df = pd.DataFrame(
        {
            "v": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0],
            "A": ["x", "x", "x", "y", "y", "x", "y"],
            "B": ["p", "q", "p", "q", "p", "q", "q"],
        }
    )
    with pytest.warns(
        RuntimeWarning, match=r"unbalanced \(4 of 4 cells observed, cell sizes 1-2\)"
    ):
        unbalanced = scheirer_ray_hare(df, value_col="v", factor_a="A", factor_b="B")
    assert len(unbalanced) == 3


def test_scheirer_ray_hare_warns_on_empty_cell():
    df = pd.DataFrame(
        {
            "v": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            "A": ["x", "x", "y", "y", "x", "x"],
            "B": ["p", "p", "p", "p", "q", "q"],
        }
    )  # (y, q) has no observations
    with pytest.warns(
        RuntimeWarning, match=r"unbalanced \(3 of 4 cells observed, cell sizes 2-2\)"
    ):
        scheirer_ray_hare(df, value_col="v", factor_a="A", factor_b="B")


@pytest.mark.parametrize(
    "values,n,mean,sd",
    [
        ([2.0, 4.0, 6.0], 3, 4.0, 2.0),
        ([2.0, np.nan, 6.0], 2, 4.0, np.sqrt(8.0)),
        ([5.0], 1, 5.0, np.nan),
        ([], 0, np.nan, np.nan),
        ([np.nan], 0, np.nan, np.nan),
    ],
)
def test_describe_drops_nan_and_leaves_undefined_spread_nan(values, n, mean, sd):
    d = stats.describe(values)
    assert d["n"] == n
    np.testing.assert_equal([d["mean"], d["sd"]], [mean, sd])
    np.testing.assert_equal(d["sem"], sd / np.sqrt(n) if n > 1 else np.nan)


def test_mann_whitney_all_tied_is_undefined_on_every_scipy():
    """Every value equal: the test has no information. p is NaN (scipy >= 1.18 says
    NaN, older scipy said 1.0); the library fixes it so results do not depend on
    the installed scipy. U and Cliff's delta are still reported."""
    r = stats.mann_whitney([2.0, 2.0, 2.0], [2.0, 2.0])
    assert np.isnan(r["p"]) and r["u"] == 3.0 and r["cliffs_delta"] == 0.0
    assert stats.mann_whitney([1.0, 2.0, 3.0], [1.0, 2.0, 3.0])["p"] == 1.0


def test_describe_along_an_axis_is_per_column_and_nan_aware():
    a = np.array([[1.0, 2.0, np.nan, 7.0], [3.0, np.nan, np.nan, 7.0], [5.0, 4.0, np.nan, 7.0]])
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # no empty-slice / ddof warnings
        d = stats.describe(a, axis=0)
    np.testing.assert_array_equal(d["n"], [3, 2, 0, 3])
    np.testing.assert_allclose(d["mean"], [3.0, 3.0, np.nan, 7.0])
    np.testing.assert_allclose(d["sd"], [2.0, np.sqrt(2.0), np.nan, 0.0])
    np.testing.assert_allclose(d["sem"], [2.0 / np.sqrt(3), 1.0, np.nan, 0.0])
    one = stats.describe(a[:1], axis=0)  # a single value has no spread
    assert np.isnan(one["sd"]).all() and np.isnan(one["sem"]).all()
    np.testing.assert_allclose(one["mean"], [1.0, 2.0, np.nan, 7.0])
    rows = stats.describe(a, axis=1)
    np.testing.assert_array_equal(rows["n"], [3, 2, 3])


def test_bootstrap_fold_change_ci_refuses_an_unknown_agg_by_name():
    # Regression: an unknown agg raised a bare KeyError('mode').
    with pytest.raises(ValueError, match="agg must be 'mean' or 'median', got 'mode'"):
        stats.bootstrap_fold_change_ci([1.0, 2.0], [3.0, 4.0], agg="mode")


def test_one_reducer_registry_serves_depth_and_the_bootstrap():
    from fluorostats import depth

    assert depth.REDUCERS is stats.REDUCERS
    assert stats.REDUCERS == {"mean": np.mean, "median": np.median}


def test_cliffs_delta_drops_nan_instead_of_counting_it_as_a_tie():
    # Regression (S1): NaN compared False both ways, so it counted as a tie that
    # stayed in the denominator and pulled delta toward 0 (0.667 here).
    assert cliffs_delta([1.0, 2.0, np.nan], [0.0, 0.0]) == 1.0
    assert np.isnan(cliffs_delta([np.nan], [1.0]))


def test_stratified_mann_whitney_records_why_a_cell_was_not_tested():
    df = pd.DataFrame({"g": ["A", "B", "B"], "v": [1.0, 2.0, 3.0]})
    out = stratified_mann_whitney(df, ["v"], "g", "A", "B")
    assert out["reason"].tolist() == ["n<2"] and np.isnan(out["q"]).all()


@pytest.mark.parametrize(
    "call, match",
    [
        (lambda: stats.bootstrap_mean_ci([1.0, 2.0], n_boot=0), "n_boot must be"),
        (lambda: stats.bootstrap_fold_change_ci([1.0], [2.0], n_boot=0), "n_boot must be"),
        (lambda: stats.bootstrap_mean_ci([1.0, 2.0], ci=1.5), "ci must be"),
        (lambda: stats.bootstrap_fold_change_ci([1.0], [2.0], ci=0), "ci must be"),
    ],
)
def test_bootstraps_refuse_degenerate_sizes_by_name(call, match):
    # Regression (S4): n_boot=0 raised IndexError, ci>1 numpy's quantile error.
    with pytest.raises(ValueError, match=match):
        call()


@pytest.mark.parametrize("x,y", [([1.0], [2.0, 3.0]), ([1.0, 2.0], [])])
def test_welch_t_follows_the_minimum_n_rule(x, y):
    # Regression (L3): a group of one gave p NaN with no reason.
    res = stats.welch_t(x, y)
    assert np.isnan(res["t"]) and np.isnan(res["p"])
    assert (res["n_x"], res["n_y"], res["reason"]) == (len(x), len(y), f"n<{stats.MIN_N}")
    assert np.isnan(res["mean_difference"]) and np.isnan(res["df"])
    assert stats.welch_t([1.0, 2.0], [3.0, 5.0])["reason"] == ""


@pytest.mark.parametrize(
    "x,y,reason",
    [
        ([1.0, 1.0], [2.0, 2.0], "no variance in either group"),
        ([1.0, 1.0], [1.0, 1.0], "no variance in either group"),
        ([1.0, np.nan], [2.0, 3.0], "test not computable"),
    ],
)
def test_welch_t_reports_an_untestable_pair_instead_of_p_0(x, y, reason):
    # Regression (cycle engine #1): two constant groups gave t = -inf, p = 0.0 and no
    # reason, so the row joined the BH family with q = 0; equal constants gave p NaN
    # with no reason.
    res = stats.welch_t(x, y)
    assert np.isnan(res["t"]) and np.isnan(res["p"]) and res["reason"] == reason


def test_welch_t_matches_scipy_when_testable():
    x, y = [4.1, 5.3, 6.0, 5.5, 4.8], [2.0, 2.0, 2.0]  # one constant group is testable
    res, ref = stats.welch_t(x, y), sps.ttest_ind(x, y, equal_var=False)
    assert (res["t"], res["p"], res["reason"]) == (
        pytest.approx(ref.statistic),
        pytest.approx(ref.pvalue),
        "",
    )


def test_welch_t_gives_the_mean_difference_with_scipys_interval_and_df():
    x, y = [4.1, 5.3, 6.0, 5.5, 4.8], [2.0, 3.1, 2.4, 6.5]
    res = stats.welch_t(x, y)
    ref = sps.ttest_ind(x, y, equal_var=False)
    ci = ref.confidence_interval(0.95)
    assert res["mean_difference"] == pytest.approx(np.mean(x) - np.mean(y))
    assert (res["ci_low"], res["ci_high"]) == pytest.approx((ci.low, ci.high))
    assert res["df"] == pytest.approx(ref.df)


# ---------------------------------------------------------------------------
# mann_whitney's p method: exact under ties by default, scipy's on request
# ---------------------------------------------------------------------------


def _permutation_p(x, y, alternative):
    """The exact permutation p of the rank sum, by scipy's own enumeration."""
    from scipy import stats as sps

    def rank_sum(a, b):
        return sps.rankdata(np.concatenate([a, b]))[: len(a)].sum()

    return sps.permutation_test(
        (x, y), rank_sum, permutation_type="independent", alternative=alternative,
        n_resamples=np.inf, vectorized=False,
    ).pvalue  # fmt: skip


def test_mann_whitney_with_ties_never_goes_below_the_exact_floor():
    # Regression (H1): three tied zeros against three larger values gave the normal
    # approximation's p = 0.064, below the 0.1 that 3 vs 3 can reach at all.
    tied = ([0.0, 0.0, 0.0], [1.0, 2.0, 3.0])
    assert stats.mann_whitney(*tied)["p"] == pytest.approx(0.1)
    assert stats.mann_whitney(*tied, method="scipy")["p"] < 0.1  # the earlier method, kept


@pytest.mark.parametrize("alternative", ["two-sided", "less", "greater"])
def test_mann_whitney_exact_p_is_the_permutation_p_under_ties(alternative):
    rng = np.random.default_rng(3)
    for _ in range(20):
        x = rng.integers(0, 4, rng.integers(2, 7)).astype(float)
        y = rng.integers(0, 5, rng.integers(2, 7)).astype(float)
        if np.ptp(np.concatenate([x, y])) == 0:
            continue
        got = stats.mann_whitney(x, y, alternative)["p"]
        assert got == pytest.approx(_permutation_p(x, y, alternative), abs=1e-12)


def test_mann_whitney_exact_p_without_ties_is_scipys_exact_test():
    from scipy import stats as sps

    rng = np.random.default_rng(4)
    x, y = rng.normal(size=12), rng.normal(size=15) + 0.8  # scipy's default: asymptotic
    want = sps.mannwhitneyu(x, y, method="exact").pvalue
    assert stats.mann_whitney(x, y)["p"] == pytest.approx(want, abs=1e-12)


def test_mann_whitney_above_the_exact_size_uses_the_normal_approximation():
    from scipy import stats as sps

    x = np.arange(30.0) % 7  # ties, 30 + 25 values > EXACT_MAX_N
    y = np.arange(25.0) % 5 + 1
    assert x.size + y.size > stats.EXACT_MAX_N
    assert stats.mann_whitney(x, y)["p"] == sps.mannwhitneyu(x, y).pvalue


def test_mann_whitney_method_follows_the_entry_points_choice(monkeypatch):
    monkeypatch.setitem(stats._MWU_DEFAULT, "method", "exact")  # put back after the test
    monkeypatch.setenv(stats.MWU_METHOD_ENV, "scipy")  # read by entry points only (CFG-3)
    tied = ([0.0, 0.0, 0.0], [1.0, 2.0, 3.0])
    assert stats.mwu_method() == "exact" and stats.method_record() == {}
    stats.use_mwu_method("scipy")
    assert stats.mwu_method() == "scipy" and stats.mann_whitney(*tied)["p"] < 0.1
    assert stats.method_record() == {"mwu_method": "scipy"}
    assert stats.mann_whitney(*tied, method="exact")["p"] == pytest.approx(0.1)  # given wins
    stats.use_mwu_method("")
    assert stats.mwu_method() == "exact"
    with pytest.raises(ValueError, match="Mann–Whitney method must be one of"):
        stats.use_mwu_method("asymptotic")
    with pytest.raises(ValueError, match="Mann–Whitney method must be one of"):
        stats.mann_whitney(*tied, method="asymptotic")


def test_a_bootstrap_interval_does_not_depend_on_the_order_of_the_values():
    rng = np.random.default_rng(3)
    a, b = rng.lognormal(0, 0.4, 9), rng.lognormal(0.3, 0.4, 7)
    fold = stats.bootstrap_fold_change_ci(a, b, n_boot=500, seed=1)
    mean = stats.bootstrap_mean_ci(a, n_boot=500, seed=1)
    assert stats.bootstrap_fold_change_ci(a[::-1], rng.permutation(b), n_boot=500, seed=1) == fold
    assert stats.bootstrap_mean_ci(rng.permutation(a), n_boot=500, seed=1) == mean

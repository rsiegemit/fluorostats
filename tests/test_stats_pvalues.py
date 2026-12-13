"""Tests for fluorostats.stats.compute_pvalues and significance_stars (the per-metric
condition-pair p-value table and its star labels)."""

from __future__ import annotations

from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest

from fluorostats import stats


def _two_condition_df():
    """Two conditions with a clear separation -> significant p-values."""
    rng = np.random.default_rng(0)
    lo = rng.normal(1.0, 0.05, 6)
    hi = rng.normal(5.0, 0.05, 6)
    return pd.DataFrame(
        {
            "condition": ["ctrl"] * 6 + ["treat"] * 6,
            "volume_fraction": np.concatenate([lo, hi]),
            "n_components": np.concatenate([lo * 10, hi * 10]),
        }
    )


def test_compute_pvalues_flags_significance():
    pvals = stats.compute_pvalues(_two_condition_df(), ["volume_fraction", "missing_metric"])
    assert set(pvals["metric"]) == {"volume_fraction"}
    assert (pvals["significance"] != "ns").all()


def test_compute_pvalues_names_test_correction_and_effect_size():
    # pvalues.csv named neither the test nor the correction and had no effect size.
    df = _two_condition_df()
    df.loc[df.index[:3], "n_components"] = np.nan
    pvals = stats.compute_pvalues(df, ["volume_fraction", "n_components"])
    assert list(pvals.columns) == [
        "metric",
        "condition_a",
        "condition_b",
        "n_a",
        "n_b",
        "p_value",
        "q_value",
        "significance",
        "cliffs_delta",
        "test",
        "correction",
        "reason",
    ]
    assert (pvals["reason"] == "").all()
    assert (pvals["test"] == "Mann-Whitney U, two-sided").all()
    assert (pvals["correction"] == "Benjamini-Hochberg FDR across all tested rows").all()
    for row in pvals.itertuples():
        a = df.loc[df["condition"] == row.condition_a, row.metric].dropna()
        b = df.loc[df["condition"] == row.condition_b, row.metric].dropna()
        ref = stats.mann_whitney(a, b)
        assert (row.n_a, row.n_b) == (len(a), len(b))
        assert row.p_value == ref["p"] and row.cliffs_delta == ref["cliffs_delta"] == -1.0
    assert list(pvals["q_value"]) == list(stats.bh_fdr(pvals["p_value"].to_numpy()))


def test_significance_stars_triple_and_double_star():
    # p < 0.001 → "***"; p in [0.001, 0.01) → "**"
    assert stats.significance_stars(0.0009) == "***"
    assert stats.significance_stars(0.001) == "**"  # exactly at threshold: not < 0.001
    assert stats.significance_stars(0.005) == "**"
    assert stats.significance_stars(0.009) == "**"


def test_significance_stars_single_star():
    # p in [0.01, 0.05) → "*"  (line 258)
    assert stats.significance_stars(0.01) == "*"
    assert stats.significance_stars(0.04) == "*"
    assert stats.significance_stars(0.049) == "*"


def test_significance_stars_ns():
    # p >= 0.05 → "ns"
    assert stats.significance_stars(0.05) == "ns"
    assert stats.significance_stars(0.99) == "ns"


def test_compute_pvalues_keeps_untestable_pairs_with_a_reason():
    # Regression: pairs that could not be tested were dropped silently, so pvalues.csv
    # did not show that a comparison had been attempted.
    df = pd.DataFrame(
        {
            "condition": ["a", "b", "b", "b", "c", "c", "c", "d", "d"],
            "metric": [1.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 5.0, 6.0],
        }
    )
    result = stats.compute_pvalues(df, ["metric"])
    rows = {(r.condition_a, r.condition_b): r for r in result.itertuples()}
    assert len(rows) == 6  # every pair is listed
    assert rows[("a", "b")].reason == "n<2" and rows[("a", "b")].n_a == 1
    assert rows[("b", "c")].reason == "all values tied"
    for pair in (("a", "b"), ("b", "c")):
        assert np.isnan(rows[pair].p_value) and np.isnan(rows[pair].q_value)
        assert rows[pair].significance == ""
    assert rows[("b", "d")].reason == "" and rows[("b", "d")].p_value > 0
    tested = result[result["reason"] == ""]
    assert list(tested["q_value"]) == list(stats.bh_fdr(tested["p_value"].to_numpy()))


def test_compute_pvalues_skips_missing_metric():
    """Metrics not in df are skipped."""
    df = pd.DataFrame({"condition": ["a", "b"], "metric": [1.0, 2.0]})
    result = stats.compute_pvalues(df, ["does_not_exist"])
    assert result.empty


def test_compute_pvalues_reports_a_nan_p_as_not_computable(monkeypatch):
    monkeypatch.setenv(stats.MWU_METHOD_ENV, "scipy")  # scipy computes p, so it can say NaN
    df = pd.DataFrame({"condition": ["a", "a", "b", "b"], "metric": [1.0, 2.0, 3.0, 4.0]})
    with patch("scipy.stats.mannwhitneyu", return_value=(1.0, float("nan"))):
        result = stats.compute_pvalues(df, ["metric"])
    assert result["reason"].tolist() == ["test not computable"]
    assert np.isnan(result["p_value"]).all()


def test_compute_pvalues_leaves_out_unlabelled_rows_and_sorts_mixed_labels():
    # Regression (S2): a NaN label, or int and str labels mixed (a CSV round trip),
    # made sorted() raise TypeError.
    df = pd.DataFrame({"condition": ["b", "b", 1, 1, np.nan], "metric": [1.0, 2.0, 3.0, 4.0, 5.0]})
    with pytest.warns(RuntimeWarning, match="left out 1 row\\(s\\) with no condition label"):
        result = stats.compute_pvalues(df, ["metric"])
    assert (result.condition_a[0], result.condition_b[0], result.n_a[0]) == (1, "b", 2)


def test_switched_on_measures_are_tested_in_their_own_labelled_family():
    # Regression (paper 2, ld U-k): measures switched on for a run were never tested;
    # they are, corrected only among themselves, and the main family's q are unchanged
    rng = np.random.default_rng(4)
    df = pd.DataFrame({"condition": np.repeat(["a", "b", "c"], 5)})
    for m in ("m1", "m2", "extra1", "extra2"):
        df[m] = rng.normal(np.repeat([0.0, 1.0, 2.0], 5), 0.5)
    main = stats.compute_pvalues(df, ["m1", "m2"])
    both = stats.compute_pvalues(df, ["m1", "m2"], secondary=["extra1", "extra2", "m1", "absent"])
    first = both[both["family"] == "main"].drop(columns="family").reset_index(drop=True)
    # its correction names the main measures beside the second family (r13 corr, r12 L3)
    assert set(first["correction"]) == {stats.MAIN_PAIRS_CORRECTION}
    pd.testing.assert_frame_equal(first.drop(columns="correction"), main.drop(columns="correction"))
    extra = both[both["family"] == "secondary"]
    assert list(dict.fromkeys(extra["metric"])) == ["extra1", "extra2"]
    alone = stats.compute_pvalues(df, ["extra1", "extra2"])
    assert np.allclose(extra["q_value"], alone["q_value"])
    assert set(extra["correction"]) == {stats.SECONDARY_PAIRS_CORRECTION}
    # no switched-on measure: the table as before, without a family column
    assert "family" not in stats.compute_pvalues(df, ["m1"], secondary=["m1"]).columns


# BH over 7 measures makes p = 1/70 at rank 2 exactly 0.05, stored a hair below it (r14 corr H-A).
_PS_AT_LEVEL = [1 / 70, 1 / 70, 0.5, 0.6, 0.7, 0.8, 0.9]
_Q_AT_LEVEL = stats.bh_fdr(_PS_AT_LEVEL)[1]


def test_a_q_of_exactly_the_level_is_not_clear():
    assert _Q_AT_LEVEL < stats.ALPHA  # the floating-point residue the rule absorbs
    assert not stats.below_alpha(_Q_AT_LEVEL)
    assert stats.significance_stars(_Q_AT_LEVEL) == "ns"
    assert stats.stat_text(_Q_AT_LEVEL) == "0.0500"
    assert stats.below_alpha(0.0499) and not stats.below_alpha(0.0501)
    assert stats.significance_stars(0.0499) == "*"
    assert stats.significance_stars(0.0501) == "ns"
    assert stats.below_alpha([0.0499, _Q_AT_LEVEL, np.nan]).tolist() == [True, False, False]


def _seven_measures():
    # distinct values each: a measure with the very values of another is tested once (r15 correctness N4)
    return pd.DataFrame(
        {"condition": ["a", "b"] * 3, **{f"m{i}": range(i, i + 6) for i in range(7)}}
    )


def _mw_with(ps):
    it = iter(ps)
    return lambda a, b, **kw: {
        "u": 1.0,
        "p": next(it),
        "cliffs_delta": 1.0,
        "n_x": 3,
        "n_y": 3,
        "reason": "",
    }


def test_tables_do_not_flag_a_q_of_exactly_the_level(monkeypatch):
    cols = [f"m{i}" for i in range(7)]
    monkeypatch.setattr(stats, "mann_whitney", _mw_with(_PS_AT_LEVEL))
    grid = stats.stratified_mann_whitney(_seven_measures(), cols, "condition", "a", "b")
    assert grid["q"].iloc[1] == _Q_AT_LEVEL
    assert not grid["sig_q05"].any()
    monkeypatch.setattr(stats, "mann_whitney", _mw_with(_PS_AT_LEVEL))
    table = stats.compute_pvalues(_seven_measures(), cols)
    assert (table["significance"] == "ns").all()
    # 0.0499 is clear, 0.0501 is not
    for p, clear in ((0.0499, True), (0.0501, False)):
        monkeypatch.setattr(stats, "mann_whitney", _mw_with([p]))
        grid = stats.stratified_mann_whitney(_seven_measures(), ["m0"], "condition", "a", "b")
        assert grid["sig_q05"].tolist() == [clear]

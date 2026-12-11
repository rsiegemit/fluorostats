"""Tests for fluorostats.stats_trend against brute force, exhaustive permutation
null distributions and hand-computed values."""

from __future__ import annotations

import math
from itertools import permutations

import numpy as np
import pytest
from scipy import stats as sps

from fluorostats import stats, stats_trend


def _j_by_counting(groups):
    """J by looping over every pair of values, one at a time."""
    j = 0.0
    for i in range(len(groups)):
        for k in range(i + 1, len(groups)):
            for x in groups[i]:
                for y in groups[k]:
                    j += 1.0 if y > x else 0.5 if y == x else 0.0
    return j


def test_jt_statistic_by_hand():
    # (1, 2) < (2, 4) < (3, 5): pairs 1-2: 1<2 ✓, 1<4 ✓, 2=2 ½, 2<4 ✓ -> 3.5;
    # 1-3: all four ✓ -> 4; 2-3: 2<3 ✓, 2<5 ✓, 4>3 ✗, 4<5 ✓ -> 3. J = 10.5
    r = stats_trend.jonckheere_terpstra([[1, 2], [2, 4], [3, 5]])
    assert r["J"] == 10.5
    assert r["mean"] == (36 - 12) / 4 == 6.0
    assert (r["n"], r["n_groups"], r["reason"]) == (6, 3, "")


def test_jt_matches_counting_and_the_exact_null_moments():
    # ties within and across groups, unequal sizes
    groups = [[1.0, 2.0], [2.0, 3.0, 3.0], [3.0, 4.0]]
    values = [v for g in groups for v in g]
    sizes = [len(g) for g in groups]
    r = stats_trend.jonckheere_terpstra(groups)
    assert r["J"] == _j_by_counting(groups)
    # every assignment of the 7 values to the groups (7! orderings), equally likely
    null = []
    for perm in permutations(values):
        cut = np.cumsum([0, *sizes])
        null.append(_j_by_counting([perm[cut[i] : cut[i + 1]] for i in range(3)]))
    null = np.array(null)
    assert r["mean"] == pytest.approx(null.mean(), rel=1e-12)
    assert r["var"] == pytest.approx(null.var(), rel=1e-12)
    assert r["z"] == pytest.approx((r["J"] - null.mean()) / null.std(), rel=1e-12)
    # a small design's p is exact: that very null, ties included (twice the smaller tail)
    tail = min((null >= r["J"] - 1e-9).mean(), (null <= r["J"] + 1e-9).mean())
    assert r["p_method"] == stats_trend.JT_EXACT
    assert r["p"] == pytest.approx(min(1.0, 2 * tail), rel=1e-12)
    # the normal p under the scipy policy, as the Mann-Whitney's
    normal = stats_trend.jonckheere_terpstra(groups, method="scipy")
    assert normal["p_method"] == stats_trend.JT_NORMAL
    assert normal["p"] == pytest.approx(2 * sps.norm.sf(abs(r["z"])), rel=1e-12)


def test_jt_is_normal_beyond_the_exact_design():
    rng = np.random.default_rng(0)
    big = [rng.normal(i, 1, 20) for i in range(3)]  # 60 values: past the exact limit
    r = stats_trend.jonckheere_terpstra(big)
    assert r["p_method"] == stats_trend.JT_NORMAL
    assert r["p"] == pytest.approx(2 * sps.norm.sf(abs(r["z"])), rel=1e-12)
    many = [rng.normal(i, 1, 4) for i in range(8)]  # 32 values, 5^8 count states
    assert stats_trend.jonckheere_terpstra(many)["p_method"] == stats_trend.JT_NORMAL


def test_jt_without_ties_has_the_textbook_variance():
    groups = [[1.1, 2.3, 0.4], [3.5, 2.9, 5.0, 4.2], [6.1, 5.5, 7.7]]
    n, sizes = 10, np.array([3, 4, 3])
    var = (n * (n - 1) * (2 * n + 5) - (sizes * (sizes - 1) * (2 * sizes + 5)).sum()) / 72
    r = stats_trend.jonckheere_terpstra(groups)
    assert r["var"] == pytest.approx(var, rel=1e-12)
    assert r["J"] == 3 * 4 + 3 * 3 + 4 * 3  # every later value larger
    assert r["z"] > 0 and r["p"] < 0.01
    falling = stats_trend.jonckheere_terpstra(groups[::-1])
    assert falling["z"] == pytest.approx(-r["z"]) and falling["p"] == pytest.approx(r["p"])


def test_jt_two_groups_is_mann_whitney():
    a, b = [1.0, 4, 2, 8], [3.0, 9, 7, 5, 6]
    r = stats_trend.jonckheere_terpstra([a, b])
    mw = sps.mannwhitneyu(b, a, method="asymptotic", use_continuity=False)
    assert r["J"] == mw.statistic
    # exact, as the exact Mann-Whitney of the same two groups
    assert r["p"] == pytest.approx(stats.mann_whitney(a, b)["p"], rel=1e-12)
    normal = stats_trend.jonckheere_terpstra([a, b], method="scipy")
    assert normal["p"] == pytest.approx(mw.pvalue, rel=1e-12)


def test_spearman_trend_equals_rho_on_any_increasing_coding():
    # the methods paper coded its time course in hours (4, 12, 24, 72)
    rng = np.random.default_rng(3)
    hours = (4, 12, 24, 72)
    groups = [rng.normal(h / 24, 0.4, 5) for h in hours]
    r = stats_trend.spearman_trend(groups, method="scipy")  # the t approximation, as scipy
    on_hours = sps.spearmanr(np.repeat(hours, 5), np.concatenate(groups))
    assert r["rho"] == pytest.approx(on_hours.statistic, rel=1e-12)
    assert r["p"] == pytest.approx(on_hours.pvalue, rel=1e-12)
    # and Pearson's r of the average ranks, by hand
    ranks_x = sps.rankdata(np.repeat([1, 2, 3, 4], 5))
    ranks_y = sps.rankdata(np.concatenate(groups))
    assert r["rho"] == pytest.approx(np.corrcoef(ranks_x, ranks_y)[0, 1], rel=1e-12)
    assert (r["n"], r["n_groups"]) == (20, 4)


def test_nan_values_are_left_out_and_degenerate_samples_refused():
    r = stats_trend.spearman_trend([[1.0, np.nan], [2.0, 3.0]])
    assert r["n"] == 3 and r["rho"] == pytest.approx(sps.spearmanr([1, 2, 2], [1, 2, 3])[0])
    for test in (stats_trend.spearman_trend, stats_trend.jonckheere_terpstra):
        one = test([[1.0, 2.0], [np.nan], []])
        assert np.isnan(one["p"]) and "fewer than 2 conditions" in one["reason"]
        flat = test([[2.0, 2.0], [2.0]])
        assert np.isnan(flat["p"]) and flat["reason"] == "every value is the same"
    two = stats_trend.jonckheere_terpstra([[1.0], [2.0]])
    assert two["var"] == pytest.approx(0.25) and two["J"] == 1.0


def test_a_small_design_has_the_exact_spearman_p_no_lower_than_it_can_be():
    # four conditions of one value each, in order: 2 of the 4! orders are as extreme
    one_each = stats_trend.spearman_trend([[1.0], [2.0], [3.0], [4.0]])
    assert one_each["rho"] == pytest.approx(1.0)
    assert one_each["p"] == pytest.approx(2 / 24) and one_each["p_method"] == "exact"
    # three against three, apart: 2 of the C(6, 3) = 20 splits
    three = stats_trend.spearman_trend([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])
    assert three["p"] == pytest.approx(2 / 20)
    # the t approximation claims far less
    assert stats_trend.spearman_trend([[1.0], [2.0], [3.0], [4.0]], method="scipy")["p"] < 1e-10


def test_the_exact_spearman_p_counts_every_arrangement_ties_included():

    groups = [np.array([1.0, 2.0]), np.array([2.0, 5.0]), np.array([4.0, 4.0])]
    pooled = np.concatenate(groups)
    position = np.repeat([1, 2, 3], 2)
    observed = sps.spearmanr(position, pooled).statistic
    rhos = [sps.spearmanr(position, pooled[list(p)]).statistic for p in permutations(range(6))]
    greater = np.mean([r >= observed - 1e-12 for r in rhos])
    less = np.mean([r <= observed + 1e-12 for r in rhos])
    assert stats_trend._exact_spearman_p(groups) == pytest.approx(min(1.0, 2 * min(greater, less)))


def test_a_design_too_large_to_walk_quickly_is_sampled_and_a_large_one_approximated():
    rng = np.random.default_rng(5)
    walked = [rng.normal(0.3 * i, 1, 6) for i in range(4)]
    assert stats_trend.spearman_trend(walked)["p_method"] == stats_trend.SPEARMAN_EXACT
    wide = [rng.normal(0.3 * i, 1, 4) for i in range(7)]  # more states than SPEARMAN_MAX_STATES
    assert stats_trend._exact_spearman_p(wide, stats_trend.SPEARMAN_MAX_STATES) is None
    assert stats_trend.spearman_trend(wide)["p_method"] == stats_trend.SPEARMAN_PERMUTATION
    # the scipy method keeps scipy's t approximation, as before the exact policy
    r = stats_trend.spearman_trend(wide, method="scipy")
    position = np.repeat(np.arange(7), 4)
    assert r["p_method"] == stats_trend.SPEARMAN_T
    assert r["p"] == pytest.approx(sps.spearmanr(position, np.concatenate(wide)).pvalue)
    # beyond the exact policy's size, the t approximation too
    big = [rng.normal(0.1 * i, 1, 20) for i in range(3)]
    assert stats_trend.spearman_trend(big)["p_method"] == stats_trend.SPEARMAN_T


def test_a_small_design_too_wide_to_walk_has_a_seeded_permutation_p_never_below_its_floor():
    # 7 conditions of 3, perfectly ordered: rho = 1, where the t approximation claims p = 0
    ordered = [np.arange(3.0) + 10 * i for i in range(7)]
    r = stats_trend.spearman_trend(ordered)
    labellings = math.factorial(21) // math.factorial(3) ** 7
    assert r["p_method"] == stats_trend.SPEARMAN_PERMUTATION and r["p_bound"]
    assert r["p"] >= 2 / labellings and r["p"] >= 1.1e-14
    assert r["p"] == pytest.approx(2 / (stats_trend.RESAMPLES + 1))
    assert stats_trend.spearman_trend(ordered)["p"] == r["p"]  # seeded
    rng = np.random.default_rng(5)
    wide = [rng.normal(0.3 * i, 1, 4) for i in range(7)]
    sampled = stats_trend.spearman_trend(wide)
    position = np.repeat(np.arange(7), 4)
    assert sampled["p_method"] == stats_trend.SPEARMAN_PERMUTATION and not sampled["p_bound"]
    t_p = sps.spearmanr(position, np.concatenate(wide)).pvalue
    assert sampled["p"] == pytest.approx(t_p, abs=0.02)


def test_every_spearman_p_is_at_least_the_smallest_the_design_allows():
    rng = np.random.default_rng(1)
    big = [np.sort(rng.normal(size=20)) + 50 * i for i in range(3)]  # rho = 1, N = 60
    r = stats_trend.spearman_trend(big)
    assert r["p_method"] == stats_trend.SPEARMAN_T and not r["p_bound"]
    floor = 2 / (math.factorial(60) // math.factorial(20) ** 3)
    assert r["p"] == pytest.approx(floor, rel=1e-9) and r["p"] > 0  # rho 1: t claims 0
    exact = stats_trend.spearman_trend([[1.0], [2.0], [3.0], [4.0]])
    assert not exact["p_bound"] and exact["p"] == pytest.approx(2 / 24)

"""Tests for fluorostats.stats_trend against brute force, exhaustive permutation
null distributions and hand-computed values."""

from __future__ import annotations

import math
from itertools import combinations, permutations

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
    r = stats_trend.jonckheere_terpstra([a, b], min_groups=2)
    mw = sps.mannwhitneyu(b, a, method="asymptotic", use_continuity=False)
    assert r["J"] == mw.statistic
    # exact, as the exact Mann-Whitney of the same two groups
    assert r["p"] == pytest.approx(stats.mann_whitney(a, b)["p"], rel=1e-12)
    normal = stats_trend.jonckheere_terpstra([a, b], method="scipy", min_groups=2)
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
    r = stats_trend.spearman_trend([[1.0, np.nan], [2.0, 3.0]], min_groups=2)
    assert r["n"] == 3 and r["rho"] == pytest.approx(sps.spearmanr([1, 2, 2], [1, 2, 3])[0])
    for test in (stats_trend.spearman_trend, stats_trend.jonckheere_terpstra):
        one = test([[1.0, 2.0], [np.nan], []])
        assert np.isnan(one["p"]) and "fewer than 3 conditions" in one["reason"]
        # two conditions are the pairwise test, never a trend (`MIN_GROUPS`)
        two = test([[1.0, 2.0], [3.0, 4.0], [np.nan]])
        assert np.isnan(two["p"]) and two["reason"] == "fewer than 3 conditions have a value"
        flat = test([[2.0, 2.0], [2.0]], min_groups=2)
        assert np.isnan(flat["p"]) and flat["reason"] == "every value is the same"
    two = stats_trend.jonckheere_terpstra([[1.0], [2.0]], min_groups=2)
    assert two["var"] == pytest.approx(0.25) and two["J"] == 1.0


def test_a_small_design_has_the_exact_spearman_p_no_lower_than_it_can_be():
    # four conditions of one value each, in order: 2 of the 4! orders are as extreme
    one_each = stats_trend.spearman_trend([[1.0], [2.0], [3.0], [4.0]])
    assert one_each["rho"] == pytest.approx(1.0)
    assert one_each["p"] == pytest.approx(2 / 24) and one_each["p_method"] == "exact"
    # three against three, apart: 2 of the C(6, 3) = 20 splits
    three = stats_trend.spearman_trend([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]], min_groups=2)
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
    wide = [rng.normal(0.3 * i, 1, 4) for i in range(7)]  # more work than SPEARMAN_MAX_WORK
    assert stats_trend._exact_spearman_p(wide, stats_trend.SPEARMAN_MAX_WORK) is None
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
    # 7 conditions of 4, perfectly ordered: rho = 1, where the t approximation claims p = 0
    ordered = [np.arange(4.0) + 10 * i for i in range(7)]
    r = stats_trend.spearman_trend(ordered)
    labellings = math.factorial(28) // math.factorial(4) ** 7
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


def _brute_force_spearman_p(groups):
    """The two-sided permutation p of Spearman's ρ by listing every distinct assignment of
    the pooled values to groups of these sizes (each once) and computing ρ of each."""
    sizes = [len(g) for g in groups]
    pooled = np.concatenate(groups)
    position = np.repeat(np.arange(len(sizes)), sizes)
    observed = sps.spearmanr(position, pooled).statistic
    value_rank, position_rank = sps.rankdata(pooled), sps.rankdata(position)
    rhos = []

    def assign(left, labels):
        if not left:
            # rho: Pearson's r of the ranks, each value's beside its assigned group's
            order = np.argsort(labels, kind="stable")
            rhos.append(np.corrcoef(position_rank, value_rank[order])[0, 1])
            return
        g = len(sizes) - len(left)
        for chosen in combinations([i for i in range(pooled.size) if labels[i] < 0], left[0]):
            nxt = labels.copy()
            nxt[list(chosen)] = g
            assign(left[1:], nxt)

    assign(sizes, np.full(pooled.size, -1))
    rhos = np.array(rhos)
    assert rhos.size == math.factorial(pooled.size) // math.prod(map(math.factorial, sizes))
    greater = np.mean(rhos >= observed - 1e-12)
    less = np.mean(rhos <= observed + 1e-12)
    return min(1.0, 2 * min(greater, less))


def test_the_exact_spearman_p_of_unequal_tied_groups_matches_brute_force():
    # 3/2/2/3 values (the time course's unequal-size shape, smaller), ties within and
    # across groups: 10! / (3! 2! 2! 3!) = 25,200 assignments, each listed
    groups = [
        np.array([1.0, 3.0, 3.0]),
        np.array([2.0, 5.0]),
        np.array([3.0, 7.0]),
        np.array([5.0, 8.0, 9.0]),
    ]
    want = _brute_force_spearman_p(groups)
    assert stats_trend._exact_spearman_p(groups) == pytest.approx(want, rel=1e-12)
    falling = [g[::-1] for g in groups[::-1]]
    assert stats_trend._exact_spearman_p(falling) == pytest.approx(
        _brute_force_spearman_p(falling), rel=1e-12
    )


# A 4-point time course of 7/6/6/7 stacks (a normalised 0-200 µm penetration AUC).
TIME_COURSE = [
    [105.617, 137.165, 167.816, 160.329, 165.389, 147.406, 128.859],
    [160.768, 160.34, 162.771, 161.407, 161.445, 163.201],
    [178.442, 181.844, 181.5, 181.603, 182.177, 182.194],
    [193.249, 187.869, 188.536, 192.48, 195.067, 197.029, 193.659],
]


def test_the_time_course_has_its_exact_spearman_p_in_a_batch_run_and_a_preview():
    r = stats_trend.spearman_trend(TIME_COURSE, max_work=stats_trend.SPEARMAN_BATCH_MAX_WORK)
    assert r["rho"] == pytest.approx(0.9133, abs=1e-4)
    assert r["p_method"] == stats_trend.SPEARMAN_EXACT and not r["p_bound"]
    assert r["p"] == pytest.approx(9.73e-10, rel=1e-3)
    assert stats_trend.spearman_trend(TIME_COURSE)["p"] == r["p"]  # a quick count either way


def test_a_batch_run_counts_exactly_what_a_preview_samples_and_bounds_the_rest():
    ordered = [np.arange(4.0) + 10 * i for i in range(7)]  # rho = 1: one assignment each way
    preview = stats_trend.spearman_trend(ordered)
    batch = stats_trend.spearman_trend(ordered, max_work=stats_trend.SPEARMAN_BATCH_MAX_WORK)
    assert preview["p_method"] == stats_trend.SPEARMAN_PERMUTATION and preview["p_bound"]
    labellings = math.factorial(28) // math.factorial(4) ** 7
    assert batch["p_method"] == stats_trend.SPEARMAN_EXACT and not batch["p_bound"]
    assert batch["p"] == pytest.approx(2 / labellings, rel=1e-9)
    # past the walk's arrangements (6^10) or one step's memory: sampled whatever the budget
    rng = np.random.default_rng(2)
    ten = [rng.normal(size=5) for _ in range(10)]
    assert stats_trend._exact_spearman_p(ten) is None
    six = [rng.normal(size=8) for _ in range(6)]
    assert stats_trend._exact_spearman_p(six) is None


def test_more_assignments_than_62_bits_are_counted_in_floats():
    rng = np.random.default_rng(3)
    groups = [rng.normal(0.15 * i, 1, 12) for i in range(4)]  # 48! / 12!^4 ~ 1e26
    p = stats_trend._exact_spearman_p(groups)
    position = np.repeat(np.arange(4), 12)
    sampled = stats_trend._permutation_spearman_p(groups)[0]
    assert p == pytest.approx(sampled, abs=0.01)
    assert p == pytest.approx(sps.spearmanr(position, np.concatenate(groups)).pvalue, abs=0.02)


def test_a_sampled_trend_p_does_not_depend_on_the_order_of_the_values_within_a_condition():
    rng = np.random.default_rng(5)
    wide = [rng.normal(0.3 * i, 1, 4) for i in range(7)]
    want = stats_trend.spearman_trend(wide)
    assert want["p_method"] == stats_trend.SPEARMAN_PERMUTATION
    for other in ([g[::-1] for g in wide], [rng.permutation(g) for g in wide]):
        got = stats_trend.spearman_trend(other)
        assert (got["rho"], got["p"]) == (want["rho"], want["p"])

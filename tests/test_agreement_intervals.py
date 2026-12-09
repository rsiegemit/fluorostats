"""Confidence intervals of the agreement statistics (fluorostats.agreement), against
published worked examples, the formulas written out by hand, and Monte Carlo coverage."""

from __future__ import annotations

import numpy as np
import pytest

from fluorostats import agreement
from fluorostats.agreement import icc, lins_ccc

# Peak expiratory flow (l/min), Wright vs mini Wright meter, first reading of each of
# 17 people: Bland & Altman (1986), Lancet i:307, Table 1.
WRIGHT = [494, 395, 516, 434, 476, 557, 413, 442, 650, 433, 417, 656, 267, 478, 178, 423, 427]
MINI = [512, 430, 520, 428, 500, 600, 364, 380, 658, 445, 432, 626, 260, 477, 259, 350, 451]
# Shrout & Fleiss (1979), Psychol Bull 86:420, Table 2: 6 targets x 4 judges.
SHROUT_FLEISS = np.array(
    [[9, 2, 5, 8], [6, 1, 3, 2], [8, 4, 6, 8], [7, 1, 2, 6], [10, 5, 6, 9], [6, 2, 4, 7]], float
)


def test_bland_altman_ci_reproduces_the_published_pefr_example():
    r = agreement.bland_altman_ci(WRIGHT, MINI)
    # published: mean difference -2.1, SD 38.8, bias 95% CI -22.1 to 17.9 (t = 2.12)
    assert (r["n"], round(r["bias"], 1), round(r["sd_diff"], 1)) == (17, -2.1, 38.8)
    assert r["bias_ci_low"] == pytest.approx(-22.1, abs=0.1)
    assert r["bias_ci_high"] == pytest.approx(17.9, abs=0.1)
    # published: standard error of each limit, sqrt(3 s^2 / n) = 16.3
    t = 2.1199052992  # Student's t, 0.975 quantile, 16 df (tables)
    for limit in ("loa_lower", "loa_upper"):
        half = (r[f"{limit}_ci_high"] - r[f"{limit}_ci_low"]) / 2
        assert half / t == pytest.approx(16.3, abs=0.05)
        assert r[f"{limit}_ci_low"] < r[limit] < r[f"{limit}_ci_high"]


def test_icc_interval_reproduces_shrout_fleiss():
    # ICC(2,1) = 0.29 (Shrout & Fleiss), 95% CI 0.019 to 0.76 (McGraw & Wong case 2A,
    # as R's psych::ICC reports it for this table)
    low, high = agreement.icc_interval(SHROUT_FLEISS)
    assert (round(low, 3), round(high, 2)) == (0.019, 0.76)
    # two raters: the interval holds icc()'s estimate
    a, b = SHROUT_FLEISS[:, 0], SHROUT_FLEISS[:, 3]
    lo2, hi2 = agreement.icc_ci(a, b)
    assert lo2 < icc(a, b) < hi2


def _ccc_by_hand(a, b, z975=1.959963984540054):
    """Lin's CCC interval written out from Lin (1989) and its 2000 correction."""
    a, b, n = np.asarray(a, float), np.asarray(b, float), len(a)
    sa2, sb2 = a.var(), b.var()
    sab = ((a - a.mean()) * (b - b.mean())).sum() / n
    p = 2 * sab / (sa2 + sb2 + (a.mean() - b.mean()) ** 2)
    r = sab / np.sqrt(sa2 * sb2)
    u = (a.mean() - b.mean()) / (sa2 * sb2) ** 0.25
    terms = (
        (1 - r * r) * p * p * (1 - p * p) / (r * r)
        + 2 * p**3 * (1 - p) * u * u / r
        - 0.5 * p**4 * u**4 / (r * r)
    )
    se_z = np.sqrt(terms / (n - 2)) / (1 - p * p)
    zt = 0.5 * np.log((1 + p) / (1 - p))
    return np.tanh(zt - z975 * se_z), np.tanh(zt + z975 * se_z)


def test_ccc_interval_matches_the_formula_by_hand():
    low, high = agreement.lins_ccc_ci(WRIGHT, MINI)
    assert (low, high) == pytest.approx(_ccc_by_hand(WRIGHT, MINI), rel=1e-12)
    assert low < lins_ccc(WRIGHT, MINI) < high


@pytest.mark.parametrize(
    "which, offset",
    [("ccc", 0.3), ("bias", 0.3), ("loa_upper", 0.3), ("icc", 0.0)],
)
def test_intervals_cover_the_truth_about_95_percent(which, offset):
    # Monte Carlo: two noisy methods (error SD 0.5) of one true value (SD 1), the
    # second reading ``offset`` higher: each method has variance 1.25, covariance 1.
    # ICC(A,1)'s interval treats the raters as random, so its check has no fixed offset.
    rng = np.random.default_rng(7)
    sims, n = 1500, 40
    truth = rng.normal(0, 1, (sims, n))
    noise = rng.normal(0, 0.5, (sims, 2, n))
    true = {
        "ccc": 2 / (1.25 + 1.25 + offset**2),
        "icc": 1 / 1.25,
        "bias": -offset,
        "loa_upper": -offset + 1.96 * np.sqrt(0.5),
    }
    hits = 0
    for i in range(sims):
        a, b = truth[i] + noise[i, 0], truth[i] + offset + noise[i, 1]
        r = agreement.agreement_intervals(a, b)
        hits += r[f"{which}_ci_low"] <= true[which] <= r[f"{which}_ci_high"]
    assert hits / sims == pytest.approx(0.95, abs=0.02)


def test_intervals_are_nan_where_undefined():
    one = agreement.agreement_intervals([1.0], [1.0])
    assert np.isnan([one["bias_ci_low"], one["loa_upper_ci_high"], one["ccc_ci_low"]]).all()
    assert np.isnan(one["icc_ci_low"])
    same = agreement.agreement_intervals([1.0, 2, 4], [1.0, 2, 4])  # CCC and ICC of 1
    assert np.isnan([same["ccc_ci_low"], same["icc_ci_high"]]).all()
    assert agreement.agreement_intervals([], [])["n"] == 0
    assert np.isnan(agreement.icc_interval(np.ones((1, 2)))).all()

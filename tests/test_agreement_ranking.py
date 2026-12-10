"""``fluorostats agreement`` opt-ins: several methods ranked against one reference (--also),
with the one-sample t-test of zero bias at a Bonferroni level ("unbiased"), and a ratio
(log) Bland-Altman for a proportional offset (--ratio). Checked against independent
computations: numpy and scipy by hand, and the benchmark producer's own rule."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from click.testing import CliRunner
from scipy import stats as sps

from fluorostats import table_agreement
from fluorostats.cli import cli


def _run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


@pytest.fixture
def methods(tmp_path):
    """A reference and three methods: one close, one under it by 0.07, one 1.7 times it."""
    rng = np.random.default_rng(3)
    truth = rng.uniform(0.1, 0.5, 30)
    df = pd.DataFrame(
        {
            "condition": np.repeat(["A", "B"], 15),
            "manual": truth,
            "good": truth + rng.normal(0, 0.01, 30),
            "under": truth - 0.07 + rng.normal(0, 0.02, 30),
            "scaled": truth * 1.7 * np.exp(rng.normal(0, 0.05, 30)),
        }
    )
    df.loc[4, "good"] = np.nan  # one image one method missed
    path = tmp_path / "per_image.csv"
    df.to_csv(path, index=False)
    return path, df


def test_default_outputs_are_unchanged(methods, tmp_path):
    path, _ = methods
    out = tmp_path / "o"
    assert _run("agreement", path, "--a", "good", "--b", "manual", "--output", out).exit_code == 0
    names = {p.name for p in out.iterdir()}
    assert "agreement_ranking.csv" not in names and "agreement_ratio.csv" not in names


def test_several_methods_are_ranked_by_mae_with_the_bonferroni_bias_test(methods, tmp_path):
    path, df = methods
    out = tmp_path / "o"
    args = [
        "agreement",
        path,
        "--a",
        "under",
        "--b",
        "manual",
        "--also",
        "good",
        "--also",
        "scaled",
    ]
    res = _run(*args, "--output", out)
    assert res.exit_code == 0, res.output
    rank = pd.read_csv(out / "agreement_ranking.csv")
    assert list(rank.method) == ["good", "under", "scaled"]  # by mean absolute error
    alpha = 0.05 / 3
    for row in rank.itertuples():
        both = df[[row.method, "manual"]].dropna()
        res_ = both[row.method].to_numpy() - both["manual"].to_numpy()
        assert row.n == len(res_) and row.reference == "manual"
        assert row.mae == pytest.approx(np.abs(res_).mean())
        assert row.mean_bias == pytest.approx(res_.mean())
        assert row.residual_sd == pytest.approx(res_.std(ddof=1))
        assert row.bias_p == pytest.approx(sps.ttest_1samp(res_, 0).pvalue)
        assert row.bonferroni_alpha == pytest.approx(alpha)
        assert row.unbiased == (row.bias_p > alpha)
        half = sps.t.ppf(0.975, len(res_) - 1) * res_.std(ddof=1) / np.sqrt(len(res_))
        assert (row.bias_ci_low, row.bias_ci_high) == pytest.approx(
            (res_.mean() - half, res_.mean() + half)
        )
        assert row.spearman == pytest.approx(sps.spearmanr(both[row.method], both["manual"])[0])
    assert list(rank.unbiased) == [True, False, False]
    # agreement.csv has every method's rows; the first method's as before
    summary = pd.read_csv(out / "agreement.csv")
    assert list(summary.method_a) == ["under", "good", "scaled"]
    assert "ranked against manual" in res.output
    assert "no bias detected" in res.output and "unbiased" not in res.output  # M2
    # never "no significant bias" beside a 95% CI that excludes 0
    row = {"unbiased": True, "bias_ci_low": 0.001, "bias_ci_high": 0.03}
    assert table_agreement.bias_verdict(row) == (
        "bias by the 95% CI only, not significant after Bonferroni"
    )
    assert table_agreement.bias_verdict({**row, "bias_ci_high": -0.002, "bias_ci_low": -0.03})
    assert table_agreement.bias_verdict({**row, "unbiased": False}) == "significant bias"
    config = json.loads((out / "run_config.json").read_text())
    assert config["also"] == ["good", "scaled"]


def test_ratio_bland_altman_gives_the_proportional_offset(methods, tmp_path):
    path, df = methods
    out = tmp_path / "o"
    args = ["agreement", path, "--a", "scaled", "--b", "manual", "--by", "condition", "--ratio"]
    res = _run(*args, "--output", out)
    assert res.exit_code == 0, res.output
    ratio = pd.read_csv(out / "agreement_ratio.csv")
    assert list(ratio.subset) == [table_agreement.ALL, "A", "B"]
    logs = np.log(df["scaled"]) - np.log(df["manual"])
    mean, sd, n = logs.mean(), logs.std(ddof=1), len(logs)
    t = sps.t.ppf(0.975, n - 1)
    row = ratio.iloc[0]
    assert row.ratio == pytest.approx(np.exp(mean)) and row.ratio == pytest.approx(1.7, rel=0.05)
    assert (row.ratio_ci_low, row.ratio_ci_high) == pytest.approx(
        (np.exp(mean - t * sd / np.sqrt(n)), np.exp(mean + t * sd / np.sqrt(n)))
    )
    assert (row.loa_ratio_lower, row.loa_ratio_upper) == pytest.approx(
        (np.exp(mean - 1.96 * sd), np.exp(mean + 1.96 * sd))
    )
    assert row.n == 30 and row.n_left_out == 0


def test_ratio_leaves_out_values_that_are_not_positive_and_counts_them(tmp_path):
    path = tmp_path / "t.csv"
    pd.DataFrame({"a": [1.0, 2.0, 0.0, 4.0], "b": [1.0, 1.0, 1.0, -2.0]}).to_csv(path, index=False)
    res = _run("agreement", path, "--a", "a", "--b", "b", "--ratio", "--output", tmp_path / "o")
    assert res.exit_code == 0, res.output
    row = pd.read_csv(tmp_path / "o" / "agreement_ratio.csv").iloc[0]
    assert (row.n, row.n_left_out) == (2, 2)
    assert row.ratio == pytest.approx(np.sqrt(2))


def test_also_refuses_a_column_that_is_not_numeric_or_repeats_a_method(methods, tmp_path):
    path, _ = methods
    base = ["agreement", path, "--a", "good", "--b", "manual", "--output", tmp_path / "o"]
    assert "condition" in _run(*base, "--also", "condition").output
    res = _run(*base, "--also", "good")
    assert res.exit_code != 0 and "more than once" in res.output


def test_the_bundled_vascular_benchmark_ranking_is_reproduced(tmp_path):
    """benchmarks/results/b4_reaver_ranking.csv, made by its producer from the per-image table."""
    results = Path(__file__).parents[1] / "benchmarks" / "results"
    per_image = results / "b4_reaver_ranking_perimage.csv"
    tools = [c for c in pd.read_csv(per_image, nrows=0).columns if c not in ("image", "manual_GT")]
    args = ["agreement", per_image, "--a", tools[0], "--b", "manual_GT"]
    args += [x for t in tools[1:] for x in ("--also", t)]
    assert _run(*args, "--output", tmp_path / "o").exit_code == 0
    ours = pd.read_csv(tmp_path / "o" / "agreement_ranking.csv")
    paper = pd.read_csv(results / "b4_reaver_ranking.csv")
    assert list(ours.method) == list(paper.tool)
    for a, b in (("mae", "MAE"), ("mean_bias", "mean_bias"), ("residual_sd", "residual_SD")):
        assert np.allclose(ours[a], paper[b], rtol=1e-12)
    assert np.allclose(ours.bias_p, paper.bias_ttest_p, rtol=1e-9)
    assert list(ours.unbiased) == list(paper.unbiased)

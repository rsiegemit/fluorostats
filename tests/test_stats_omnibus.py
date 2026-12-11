"""The Kruskal-Wallis omnibus test (`stats_omnibus`): H as scipy's, p exact, sampled
or approximate by the exact Mann-Whitney's policy, and one row per measure."""

from __future__ import annotations

from itertools import permutations

import numpy as np
import pandas as pd
import pytest
from scipy import stats as sps

from fluorostats import stats_omnibus


def test_h_is_scipys_and_a_tiny_design_has_the_exact_p():
    groups = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]]
    r = stats_omnibus.kruskal_wallis(groups)
    assert r["H"] == pytest.approx(sps.kruskal(*groups).statistic)
    # 9! / (3! 3! 3!) = 1680 splits; the 3! orders of the three blocks are as extreme
    assert r["p"] == pytest.approx(6 / 1680) and r["p_method"] == stats_omnibus.EXACT
    assert (r["df"], r["n"], r["n_groups"], r["reason"]) == (2, 9, 3, "")
    assert isinstance(r["p"], float)


def test_the_exact_p_counts_every_arrangement_ties_included():
    groups = [np.array([1.0, 2.0]), np.array([2.0, 5.0]), np.array([4.0, 4.0, 3.0])]
    pooled = np.concatenate(groups)
    sizes = [2, 2, 3]
    edges = np.cumsum([0, *sizes])
    observed = sps.kruskal(*groups).statistic
    hs = [
        sps.kruskal(*[pooled[list(p)][a:b] for a, b in zip(edges[:-1], edges[1:])]).statistic
        for p in permutations(range(7))
    ]
    brute = np.mean([h >= observed - 1e-9 for h in hs])
    assert stats_omnibus.kruskal_wallis(groups)["p"] == pytest.approx(brute)


def test_a_larger_small_design_is_sampled_with_a_seed_and_a_large_one_approximated():
    rng = np.random.default_rng(2)
    groups = [rng.normal(0.4 * i, 1, 4) for i in range(7)]
    r = stats_omnibus.kruskal_wallis(groups)
    assert r["p_method"] == stats_omnibus.PERMUTATION
    assert r["p"] == stats_omnibus.kruskal_wallis(groups)["p"]
    assert r["p"] == pytest.approx(sps.kruskal(*groups).pvalue, abs=0.02)
    big = [rng.normal(0.1 * i, 1, 20) for i in range(3)]
    approx = stats_omnibus.kruskal_wallis(big)
    assert approx["p_method"] == stats_omnibus.CHI2
    assert approx["p"] == pytest.approx(sps.kruskal(*big).pvalue)
    assert stats_omnibus.kruskal_wallis(groups, method="scipy")["p_method"] == stats_omnibus.CHI2


def test_a_p_no_random_arrangement_reaches_is_only_an_upper_bound():
    # seven groups of four, entirely apart: H at its largest, met by no random split
    apart = [np.arange(4.0) + 10 * i for i in range(7)]
    r = stats_omnibus.kruskal_wallis(apart)
    assert r["p_method"] == stats_omnibus.PERMUTATION and r["p_bound"]
    assert r["p"] == pytest.approx(1 / (stats_omnibus.RESAMPLES + 1))
    rng = np.random.default_rng(2)
    reached = stats_omnibus.kruskal_wallis([rng.normal(0.4 * i, 1, 4) for i in range(7)])
    assert reached["p_method"] == stats_omnibus.PERMUTATION and not reached["p_bound"]
    df = pd.DataFrame({"condition": np.repeat(list("abcdefg"), 4), "m": np.concatenate(apart)})
    row = stats_omnibus.omnibus_table(df, ["m"], "condition").iloc[0]
    assert bool(row["p_is_upper_bound"]) and row["q"] == pytest.approx(row["p"])
    # the chi-squared approximation, far off in this tail, claims a p well above even the bound
    assert sps.chi2.sf(r["H"], 6) > 10 * r["p"]


def test_what_cannot_be_tested_says_why():
    assert stats_omnibus.kruskal_wallis([[1.0], [np.nan]])["reason"] == "fewer than 2 groups"
    tied = stats_omnibus.kruskal_wallis([[2.0, 2.0], [2.0], [2.0]])
    assert tied["reason"] == "all values tied" and np.isnan(tied["p"])


def test_the_table_tests_each_measure_and_corrects_across_them():
    df = pd.DataFrame(
        {
            "condition": ["a"] * 3 + ["b"] * 3 + ["c"] * 3 + [None],
            "m1": [1, 2, 3, 4, 5, 6, 7, 8, 9, 0],
            "m2": [5, 5, 5, 5, 5, 5, 5, 5, 5, 0],
        }
    )
    t = stats_omnibus.omnibus_table(df, ["m1", "m2"], "condition")
    assert list(t.metric) == ["m1", "m2"]
    assert t.loc[0, "q"] == pytest.approx(t.loc[0, "p"])  # one tested measure
    assert t.loc[1, "reason"] == "all values tied" and np.isnan(t.loc[1, "q"])
    assert t.loc[0, "test"] == stats_omnibus.TESTS[stats_omnibus.EXACT]
    assert set(t.correction) == {"Benjamini-Hochberg FDR across 1 measure"}
    two = df[df.condition != "c"]
    assert stats_omnibus.omnibus_table(two, ["m1"], "condition").empty


def test_a_quant_run_of_three_conditions_writes_the_omnibus_table(tmp_path):
    import tifffile
    from click.testing import CliRunner

    from cli_data import blob_2d, make_dataset
    from fluorostats.cli import cli

    root = tmp_path / "in"
    make_dataset(root, blob_2d)
    (root / "Third").mkdir()
    for i in range(3):
        tifffile.imwrite(root / "Third" / f"s{i}.tif", blob_2d(30 + i))
    args = ["quant2d", "--input", str(root), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, "--no-overlays", "--workers", "1"])
    assert res.exit_code == 0, res.output
    table = pd.read_csv(tmp_path / "o" / "plots" / "omnibus.csv")
    assert set(table.n_groups) == {3} and table["metric"].is_unique
    # two conditions: the pairwise test is the whole question, no omnibus table
    two = tmp_path / "two"
    make_dataset(two, blob_2d)
    out = ["quant2d", "--input", str(two), "--output", str(tmp_path / "o2")]
    assert CliRunner().invoke(cli, [*out, "--no-overlays", "--workers", "1"]).exit_code == 0
    assert not (tmp_path / "o2" / "plots" / "omnibus.csv").exists()


def test_the_interface_tests_the_samples_its_board_draws(tmp_path):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from fluorostats.gui import create_app
    from fluorostats.gui.security import TOKEN_HEADER
    from fluorostats.gui.settings import GuiSettings

    settings = GuiSettings.create([tmp_path], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    measures = [
        {"measure": "vf", "groups": [[1, 2, 3], [4, 5, None, 6], [7, 8, 9]]},
        {"measure": "flat", "groups": [[1, 1], [1], [1]]},
    ]
    got = client.post("/api/stats/omnibus", json={"measures": measures})
    assert got.status_code == 200, got.text
    vf, flat = got.json()
    assert vf["measure"] == "vf" and vf["p"] == pytest.approx(6 / 1680)
    assert vf["q"] == pytest.approx(6 / 1680) and vf["p_method"] == "exact" and not vf["p_bound"]
    assert (vf["n"], vf["n_groups"], vf["df"]) == (9, 3, 2)
    assert flat["p"] is None and flat["q"] is None and flat["reason"] == "all values tied"
    assert client.post("/api/stats/omnibus", json={"measures": []}).json() == []


def test_too_few_conditions_or_samples_are_not_tested_and_say_why():
    two = stats_omnibus.kruskal_wallis([[1.0, 2.0], [3.0, 4.0], [np.nan]])
    assert np.isnan(two["p"]) and two["reason"] == "values in fewer than 3 conditions"
    ones = stats_omnibus.kruskal_wallis([[1.0], [2.0], [3.0]])
    assert np.isnan(ones["p"]) and ones["reason"] == "every condition has one sample"
    lone = stats_omnibus.kruskal_wallis([[1.0, 2.0], [3.0], [4.0]])
    assert lone["reason"] == "fewer than 2 conditions have 2 or more samples"
    # a measure measured in only two of three conditions: listed, not tested
    df = pd.DataFrame({"condition": list("aabbcc"), "m": [1, 2, 3, 4, np.nan, np.nan]})
    row = stats_omnibus.omnibus_table(df, ["m"], "condition").iloc[0]
    assert np.isnan(row["p"]) and row["reason"] == "values in fewer than 3 conditions"


def test_a_measure_refused_is_listed_untested_and_kept_out_of_the_correction():
    df = pd.DataFrame({"condition": np.repeat(list("abc"), 3), "m1": range(9), "m2": range(9)})
    why = {"m2": "some samples' values lie beyond what was measured (censored)"}
    t = stats_omnibus.omnibus_table(df, ["m1", "m2"], "condition", refused=why)
    assert list(t.metric) == ["m1", "m2"] and np.isnan(t.loc[1, "p"])
    assert t.loc[1, "reason"] == why["m2"] and t.loc[1, "n_groups"] == 3
    assert set(t.correction) == {"Benjamini-Hochberg FDR across 1 measure"}
    # nothing tested: no correction, said as such (never "across 0 measures")
    none = stats_omnibus.omnibus_table(df, ["m1"], "condition", refused={"m1": "x"})
    assert set(none.correction) == {"none (no test had a p-value)"}


def test_the_omnibus_file_is_written_only_with_three_conditions(tmp_path):
    rows = [{"group": g, "role": "primary", "m": float(i)} for i, g in enumerate("aabbcc")]
    out = tmp_path / "omnibus.csv"
    assert stats_omnibus.write_omnibus_csv(out, rows, ["m"])
    t = pd.read_csv(out)
    assert list(t.metric) == ["m"] and t.loc[0, "n_groups"] == 3
    assert not stats_omnibus.write_omnibus_csv(tmp_path / "two.csv", rows[:4], ["m"])
    assert not (tmp_path / "two.csv").exists()

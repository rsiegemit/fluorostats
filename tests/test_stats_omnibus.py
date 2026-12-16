"""The Kruskal-Wallis omnibus test (`stats_omnibus`): H as scipy's, p exact, sampled
or approximate by the exact Mann-Whitney's policy, and one row per measure."""

from __future__ import annotations

from itertools import combinations, permutations

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner
from scipy import stats as sps

from cli_data import blob_2d
from fluorostats import stats_omnibus
from fluorostats.cli import cli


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


def test_the_p_method_follows_the_smallest_group_and_the_arrangements():
    # Regression (corr L12 / walk S19): 3 x 20 + one group of 3 is past 50 values but its
    # small group makes chi-squared unreliable: a seeded permutation p, not chi-squared
    rng = np.random.default_rng(5)
    small_group = [rng.normal(0.2 * i, 1, 20) for i in range(3)] + [rng.normal(1, 1, 3)]
    r = stats_omnibus.kruskal_wallis(small_group)
    assert r["p_method"] == stats_omnibus.PERMUTATION
    assert r["p"] == pytest.approx(sps.kruskal(*small_group).pvalue, abs=0.02)
    # four groups of 4: 63,063,000 arrangements, past the exact count: permutation
    four = [rng.normal(0.3 * i, 1, 4) for i in range(4)]
    assert stats_omnibus.kruskal_wallis(four)["p_method"] == stats_omnibus.PERMUTATION
    # 4 + 4 + 5 values: 90,090 arrangements, past the old 20,000 but counted exactly now
    mid = [rng.normal(0.5 * i, 1, s) for i, s in enumerate((4, 4, 5))]
    r = stats_omnibus.kruskal_wallis(mid)
    assert r["p_method"] == stats_omnibus.EXACT
    assert stats_omnibus.EXACT_ARRANGEMENTS == 10**6


def test_the_exact_p_is_the_full_count_at_the_largest_exact_design():
    # 4 + 5 + 5 values: 252,252 arrangements, counted exactly; the count equals the
    # share of a brute-force walk through every split
    rng = np.random.default_rng(9)
    groups = [np.round(rng.normal(0.4 * i, 1, s), 1) for i, s in enumerate((4, 5, 5))]
    r = stats_omnibus.kruskal_wallis(groups)
    assert r["p_method"] == stats_omnibus.EXACT
    pooled = np.concatenate(groups)
    ranks = sps.rankdata(pooled)
    observed = sum(ranks[a:b].sum() ** 2 / (b - a) for a, b in ((0, 4), (4, 9), (9, 14)))
    hits = total = 0
    every = set(range(14))
    for g1 in combinations(range(14), 4):
        rest = sorted(every - set(g1))
        s1 = ranks[list(g1)].sum() ** 2 / 4
        for g2 in combinations(rest, 5):
            g3 = [i for i in rest if i not in g2]
            spread = s1 + ranks[list(g2)].sum() ** 2 / 5 + ranks[g3].sum() ** 2 / 5
            hits += spread >= observed - 1e-9 * observed
            total += 1
    assert total == 252_252 and r["p"] == pytest.approx(hits / total)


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
    # Regression (r15 correctness N4): an older run's board sends a measure with another's
    # very values: tested once, as a run's own omnibus.csv lists it, and out of the family
    other = {"measure": "m2", "groups": [[3, 1, 2], [6, 4, 5], [9, 8, 7]]}
    sent = [measures[0], {**measures[0], "measure": "copy"}, other]
    vf, copy, m2 = client.post("/api/stats/omnibus", json={"measures": sent}).json()
    assert copy["p"] is None and copy["q"] is None and copy["h"] is None
    assert copy["reason"] == "same values as vf" and copy["p_method"] == ""
    want = sps.false_discovery_control([vf["p"], m2["p"]], method="bh")
    assert [vf["q"], m2["q"]] == pytest.approx(list(want), rel=0, abs=1e-15)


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
    # Regression (corr L7, L3): a measure the test itself cannot run names its own reason
    # first, then the refusal's, so the file and the board say the same
    df["m3"] = np.where(df["condition"] == "c", np.nan, 1.0 + df["m1"])
    t = stats_omnibus.omnibus_table(df, ["m3"], "condition", refused={"m3": "c censored"})
    assert t.loc[0, "reason"] == "values in fewer than 3 conditions; c censored"


def test_a_measure_identical_to_an_earlier_one_is_tested_once():
    # Regression (ood L4, r15 correctness N4): a measure with the very values of an
    # earlier one in every sample (a window the stacks fill alike, a count equal to
    # another) is the same test: named, not tested and left out of the BH family
    rng = np.random.default_rng(3)
    df = pd.DataFrame({"condition": np.repeat(list("abc"), 4), "m1": rng.normal(size=12)})
    df["m2"] = rng.normal(size=12) + np.repeat([0.0, 1.0, 2.0], 4)
    df["m3"] = rng.normal(size=12) + np.repeat([0.0, 0.5, 1.0], 4)
    df["copy"] = df["m2"]
    t = stats_omnibus.omnibus_table(df, ["m1", "m2", "copy", "m3"], "condition")
    t = t.set_index("metric")
    assert list(t["same_as"]) == ["", "", "m2", ""]
    assert np.isnan(t.loc["copy", ["H", "p", "q"]].astype(float)).all()
    assert t.loc["copy", "reason"] == "same values as m2"
    assert set(t.correction) == {"Benjamini-Hochberg FDR across 3 measures"}
    # the family is the other three: their q are scipy's BH over m = 3
    kept = ["m1", "m2", "m3"]
    want = sps.false_discovery_control(t.loc[kept, "p"].to_numpy(float), method="bh")
    assert np.allclose(t.loc[kept, "q"].to_numpy(float), want, rtol=0, atol=1e-15)
    # NaN equals NaN; a measure that differs in one sample is no twin
    df.loc[0, ["m2", "copy"]] = np.nan
    df["near"] = df["m3"].where(df.index != 5, df["m3"] + 1e-12)
    t = stats_omnibus.omnibus_table(df, ["m2", "copy", "m3", "near"], "condition")
    assert list(t["same_as"]) == ["", "m2", "", ""]
    # a measure the test refuses keeps its own reason, never the twin's
    tied = df.assign(c1=1.0, c2=1.0)
    t = stats_omnibus.omnibus_table(tied, ["c1", "c2"], "condition")
    assert list(t["reason"]) == ["all values tied"] * 2 and list(t["same_as"]) == ["", "c1"]


def test_the_omnibus_file_is_written_only_with_three_conditions(tmp_path):
    rows = [{"group": g, "role": "primary", "m": float(i)} for i, g in enumerate("aabbcc")]
    out = tmp_path / "omnibus.csv"
    assert stats_omnibus.write_omnibus_csv(out, rows, ["m"])
    t = pd.read_csv(out)
    assert list(t.metric) == ["m"] and t.loc[0, "n_groups"] == 3
    assert not stats_omnibus.write_omnibus_csv(tmp_path / "two.csv", rows[:4], ["m"])
    assert not (tmp_path / "two.csv").exists()


def test_switched_on_measures_are_tested_in_their_own_labelled_family(tmp_path):
    # Regression (paper 2, ld U-k): the main family's q unchanged; the switched-on
    # measures corrected among themselves only, each row naming its family
    rng = np.random.default_rng(5)
    df = pd.DataFrame({"condition": np.repeat(list("abc"), 4)})
    for m in ("m1", "m2", "x1", "x2", "x3"):
        df[m] = rng.normal(np.repeat([0.0, 1.0, 2.0], 4), 0.7)
    main = stats_omnibus.omnibus_table(df, ["m1", "m2"], "condition")
    both = stats_omnibus.omnibus_table(
        df, ["m1", "m2"], "condition", secondary=["x1", "x2", "m2", "x3"]
    )
    first = both[both["family"] == "main"].drop(columns="family").reset_index(drop=True)
    pd.testing.assert_frame_equal(first, main)
    extra = both[both["family"] == "secondary"]
    alone = stats_omnibus.omnibus_table(df, ["x1", "x2", "x3"], "condition")
    assert list(extra["metric"]) == ["x1", "x2", "x3"]
    assert np.allclose(extra["q"], alone["q"])
    # an analysis's own secondary measures are never called "switched-on"; those a run
    # option added are (r14 walk-1 N-1)
    assert set(extra["correction"]) == {"Benjamini-Hochberg FDR across 3 secondary measures"}
    opted = stats_omnibus.omnibus_table(
        df,
        ["m1"],
        "condition",
        secondary=["x1", "x2"],
        secondary_noun=stats_omnibus.SWITCHED_ON_NOUN,
    )
    assert set(opted.loc[opted["family"] == "secondary", "correction"]) == {
        "Benjamini-Hochberg FDR across 2 switched-on measures"
    }
    assert (
        "family"
        not in stats_omnibus.omnibus_table(df, ["m1"], "condition", secondary=["m1"]).columns
    )
    # a manifest run's file carries them too
    rows = df.rename(columns={"condition": "group"}).to_dict("records")
    assert stats_omnibus.write_omnibus_csv(tmp_path / "o.csv", rows, ["m1"], secondary=["x1"])
    assert list(pd.read_csv(tmp_path / "o.csv")["family"]) == ["main", "secondary"]
    # Regression (r13 corr, r12 L5; r15 correctness N4): a switched-on measure with a main
    # one's very values names it and is not tested again: its family is the rest
    copy = df.assign(x1=df["m2"])
    named = stats_omnibus.omnibus_table(copy, ["m1", "m2"], "condition", secondary=["x1", "x2"])
    apart = named[named["family"] == "secondary"].set_index("metric")
    assert list(apart["same_as"]) == ["m2", ""] and apart.loc["x1", "reason"] == "same values as m2"
    assert np.isnan(apart.loc["x1", "q"]) and apart.loc["x2", "q"] == apart.loc["x2", "p"]
    assert set(apart["correction"]) == {"Benjamini-Hochberg FDR across 1 secondary measure"}


# ---------------------------------------------------------------------------
# A run of three or more conditions built its omnibus table with an empty
# ``.loc`` assignment that pandas 3.1 refuses
# ---------------------------------------------------------------------------


@pytest.fixture
def strict_empty_assignment(monkeypatch):
    """Make ``.loc`` refuse what pandas 3.1 refuses, whatever pandas is installed: an
    empty Series assigned through a mask that selects no row ("TypeError: Invalid value
    '[]' for dtype 'float64'")."""
    loc = type(pd.DataFrame().loc)
    real = loc.__setitem__

    def refuse(self, key, value):
        rows = key[0] if isinstance(key, tuple) else key
        mask = np.asarray(rows)
        if mask.dtype == bool and not mask.any() and isinstance(value, pd.Series):
            raise TypeError("Invalid value '[]' for dtype 'float64'")
        return real(self, key, value)

    monkeypatch.setattr(loc, "__setitem__", refuse)


@pytest.mark.parametrize("metrics", [["a"], ["a", "a_again"]])
def test_an_omnibus_table_of_three_conditions_assigns_nothing_through_an_empty_mask(
    strict_empty_assignment, metrics
):
    """``a_again`` holds the same values as ``a`` (a duplicate window): its row names
    ``a`` and is not tested, so there is no row to assign."""
    values = np.random.default_rng(0).normal(size=9)
    frame = pd.DataFrame({"group": np.repeat(["A", "B", "C"], 3), "a": values, "a_again": values})
    table = stats_omnibus.omnibus_table(frame, metrics, "group")
    assert list(table["metric"]) == metrics
    assert (
        table["q"].dtype == np.float64 and list(table["q"].notna()) == [True, False][: len(metrics)]
    )
    assert list(table["same_as"]) == ["", "a"][: len(metrics)]


def test_a_quant2d_run_of_three_conditions_finishes_and_writes_its_omnibus_table(
    strict_empty_assignment, tmp_path
):
    root = tmp_path / "in"
    for ci, condition in enumerate(("A", "B", "C")):
        (root / condition).mkdir(parents=True)
        for i in range(3):
            tifffile.imwrite(root / condition / f"s{i}.tif", blob_2d(10 * ci + i))
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(root), "--output", str(out), "--no-overlays"]
    result = CliRunner().invoke(cli, [*args, "--workers", "1"])
    assert result.exit_code == 0, result.output
    omnibus = pd.read_csv(out / "plots" / "omnibus.csv")
    assert omnibus["n_groups"].eq(3).all() and omnibus["q"].notna().any()


def test_a_sampled_p_does_not_depend_on_the_order_of_the_values_or_the_conditions():
    rng = np.random.default_rng(2)
    groups = [rng.normal(0.4 * i, 1, 4) for i in range(7)]
    want = stats_omnibus.kruskal_wallis(groups)
    assert want["p_method"] == stats_omnibus.PERMUTATION
    for other in (
        [g[::-1] for g in groups],
        [rng.permutation(g) for g in groups],
        groups[::-1],
        [groups[i] for i in rng.permutation(len(groups))],
    ):
        got = stats_omnibus.kruskal_wallis(other)
        assert (got["H"], got["p"], got["p_bound"]) == (want["H"], want["p"], want["p_bound"])

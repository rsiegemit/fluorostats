"""Tests for fluorostats.depth_contrasts (the depth driver's two-group statistics)."""

import dataclasses
import json
from pathlib import Path

import numpy as np
import pytest
import scipy.stats as sps

from fluorostats import depth_contrasts, stats
from fluorostats.depth import PenetrationFit


def _row(group, i, auc, lam, role="primary", fit_ok=True, covered=10.0):
    fit = PenetrationFit(
        lambda_um=lam, I0=1.0, offset=None, r_squared=0.99, rmse=0.0, n_points=10, fit_ok=fit_ok
    )
    return {
        "group": group,
        "stack": f"{group}{i}",
        "role": role,
        "result": {
            "auc": {
                "0_10um": {"normalized": auc, "covered_um": covered, "width_um": 10.0},
                "full": {"normalized": 2 * auc, "covered_um": 20.0, "width_um": 20.0},
            },
            "fit": fit,
        },
    }


WINDOWS = [(0.0, 10.0), ("full",)]
ROWS = (
    [_row("a", i, v, 5.0 + i) for i, v in enumerate((1.0, 2.0, 3.0))]
    + [_row("b", i, v, 9.0 + i) for i, v in enumerate((4.0, 5.0, 6.0))]
    + [_row("b", 9, 100.0, 1.0, role="aux")]  # aux: never tested
    + [_row("a", 9, 0.5, 50.0, fit_ok=False)]
)  # rejected fit: no λ


def test_contrasts_are_the_library_tests_with_bh_across_windows():
    tests = depth_contrasts.contrasts(ROWS, WINDOWS)
    assert [(c["metric"], c["window"]) for c in tests] == [
        ("auc_normalized", "0_10um"),
        ("auc_normalized", "full"),
        ("lambda_um", ""),
    ]
    a0 = [0.5, 1.0, 2.0, 3.0]  # group a's primary AUCs
    ref = stats.mann_whitney(a0, [4.0, 5.0, 6.0])
    c = tests[0]
    assert (c["group_a"], c["group_b"], c["n_a"], c["n_b"]) == ("a", "b", 4, 3)
    assert (c["U"], c["p"], c["cliffs_delta"]) == (ref["u"], ref["p"], ref["cliffs_delta"])
    qs = stats.bh_fdr([tests[0]["p"], tests[1]["p"]])
    assert [tests[0]["q"], tests[1]["q"]] == list(qs)
    assert tests[0]["correction"] == "Benjamini-Hochberg FDR across 2 windows"
    lam = tests[2]
    assert (lam["n_a"], lam["n_b"]) == (3, 3) and lam["q"] == lam["p"]
    assert lam["correction"] == "none (single test; q = p)"
    assert all(c["test"] == "Mann-Whitney U, two-sided" for c in tests)


def test_no_contrasts_with_one_group():
    assert depth_contrasts.contrasts([r for r in ROWS if r["group"] == "a"], WINDOWS) == []


def test_three_groups_give_every_pair_with_bh_across_the_window_pair_grid():
    three = ROWS + [_row("c", i, v, 20.0 + i) for i, v in enumerate((7.0, 8.0, 9.0))]
    tests = depth_contrasts.contrasts(three, WINDOWS)
    pairs = [("a", "b"), ("a", "c"), ("b", "c")]
    assert [(c["metric"], c["window"], c["group_a"], c["group_b"]) for c in tests] == [
        ("auc_normalized", w, a, b) for w in ("0_10um", "full") for a, b in pairs
    ] + [("lambda_um", "", a, b) for a, b in pairs]
    auc = {"a": [0.5, 1.0, 2.0, 3.0], "b": [4.0, 5.0, 6.0], "c": [7.0, 8.0, 9.0]}
    for c in tests[:3]:  # the direct library calls
        ref = stats.mann_whitney(auc[c["group_a"]], auc[c["group_b"]])
        assert (c["U"], c["p"], c["cliffs_delta"]) == (ref["u"], ref["p"], ref["cliffs_delta"])
    assert [c["q"] for c in tests[:6]] == list(stats.bh_fdr([c["p"] for c in tests[:6]]))
    assert {c["correction"] for c in tests[:6]} == {
        "Benjamini-Hochberg FDR across 6 window x group-pair tests"
    }
    lam = tests[6:]
    lam_vals = {"a": [5.0, 6.0, 7.0], "b": [9.0, 10.0, 11.0], "c": [20.0, 21.0, 22.0]}
    for c in lam:
        ref = stats.mann_whitney(lam_vals[c["group_a"]], lam_vals[c["group_b"]])
        assert (c["U"], c["p"]) == (ref["u"], ref["p"])
    assert [c["q"] for c in lam] == list(stats.bh_fdr([c["p"] for c in lam]))
    assert {c["correction"] for c in lam} == {"Benjamini-Hochberg FDR across 3 group pairs"}


def test_three_group_summary_prints_every_pair(capsys):
    three = ROWS + [_row("c", i, v, 20.0 + i) for i, v in enumerate((7.0, 8.0, 9.0))]
    tests = depth_contrasts.contrasts(three, WINDOWS)
    depth_contrasts.print_auc_summary(three, WINDOWS, True, tests)
    depth_contrasts.print_lambda_summary(three, True, tests)
    text = capsys.readouterr().out
    assert text.count("Mann–Whitney a vs c:") == 2 and text.count("Mann–Whitney b vs c:") == 2
    assert "across 6 window x group-pair tests" in text
    assert text.count("Mann–Whitney on λ,") == 3 and text.count("Welch") == 9
    assert "skipped" not in text
    # each λ pair says its q, as contrasts.csv has it (r13 corr L14)
    assert text.count("across 3 group pairs") == 3


def test_a_console_p_is_never_rounded_onto_or_across_the_clear_level():
    # Regression (r13 corr R1): a q of 0.04996 printed "0.0500", read as not clear
    assert stats.stat_text(0.04996) == "0.04996"
    assert stats.stat_text(0.05004) == "0.05004"
    assert stats.stat_text(0.05) == "0.0500"
    assert stats.stat_text(0.0123) == "0.0123"
    assert stats.stat_text(0.049996, 4, "g") == "0.049996"
    assert stats.stat_text(1.2e-5, 4, "g") == "1.2e-05"


def test_write_contrasts_csv_formats_floats_and_keeps_text(tmp_path):
    out = tmp_path / "c.csv"
    depth_contrasts.write_contrasts_csv(out, depth_contrasts.contrasts(ROWS, WINDOWS))
    lines = out.read_text().splitlines()
    assert (
        lines[0]
        == "metric,window,group_a,group_b,n_a,n_b,U,p,q,cliffs_delta,test,correction,reason,n_partial,same_as"
    )
    assert lines[1].startswith("auc_normalized,0_10um,a,b,4,3,0,")
    assert lines[3].startswith("lambda_um,,a,b,3,3,")


def test_printed_summary_is_the_contrasts_rows(capsys):
    tests = depth_contrasts.contrasts(ROWS, WINDOWS)
    depth_contrasts.print_auc_summary(ROWS, WINDOWS, False, tests)
    depth_contrasts.print_lambda_summary(ROWS, True, tests)
    text = capsys.readouterr().out
    c = tests[0]
    assert (
        f"Mann–Whitney a vs b: U={c['U']:.1f}, p={c['p']:.4f}, Cliff's δ="
        f"{c['cliffs_delta']:+.2f}, BH q={c['q']:.4f} across 2 windows (n=4,3)"
    ) in text
    assert text.count("Welch") == 1 and "Welch t-test (parametric, requested) on λ," in text
    assert "[a/primary] a9: λ=  50.00 µm  R²=0.9900  [fit_ok=False]" in text


def test_printed_lambda_never_reads_nan(capsys):
    # Regression (r13 walk-6 L27): a censored stack printed "λ=    nan µm" and a group
    # with no measured λ "λ mean=    nan µm SEM=  nan"
    beyond = _row("c", 0, 1.0, float("nan"), fit_ok=False)
    fit = beyond["result"]["fit"]
    beyond["result"]["fit"] = dataclasses.replace(fit, censored="above", bound_um=475.2)
    one = _row("d", 0, 1.0, 7.0)
    depth_contrasts.print_lambda_summary([*ROWS, beyond, one], False, [])
    text = capsys.readouterr().out
    assert "nan" not in text
    assert "[c/primary] c0: λ=    —  R²=0.9900  [fit_ok=False]  [λ > 475.2 µm" in text
    assert "d        n=1  λ mean=   7.00 µm  SEM=—" in text


@pytest.mark.parametrize("n_groups,which", [(0, "s"), (1, "")])
def test_summary_says_why_contrasts_are_skipped(capsys, n_groups, which):
    rows = [_row(g, 0, 1.0, 5.0) for g in "abc"[:n_groups]]
    depth_contrasts.print_auc_summary(rows, WINDOWS[:1], False, [])
    depth_contrasts.print_lambda_summary(rows, False, [])
    text = capsys.readouterr().out
    assert f"contrasts skipped: {n_groups} group{which}; a contrast needs at least 2" in text
    assert f"contrasts skipped: {n_groups} group{which} with an accepted λ fit" in text


def test_mann_whitney_contrasts_serve_any_driver():
    # e.g. a viability run: one family of metrics, BH across them; untestable entries skipped
    entries = [
        ("viability", "", {"d1": [0.9, 0.8, 0.85], "d5": [0.5, 0.6, 0.55]}),
        ("density", "", {"d1": [10.0, 12.0, 11.0], "d5": [10.5, 12.5, 9.0]}),
        ("only_one_group", "", {"d1": [1.0, 2.0]}),
    ]
    rows = depth_contrasts.mann_whitney_contrasts(entries, across="metrics")
    assert [r["metric"] for r in rows] == ["viability", "density"]
    assert [r["q"] for r in rows] == list(stats.bh_fdr([r["p"] for r in rows]))
    assert {r["correction"] for r in rows} == {"Benjamini-Hochberg FDR across 2 metrics"}
    single = depth_contrasts.mann_whitney_contrasts(entries[:1])
    assert single[0]["q"] == single[0]["p"] and single[0]["correction"].startswith("none")


def test_correction_label_counts_only_the_tested_p_values():
    # Regression: an untestable entry (NaN p, excluded by BH) was counted in the label.
    entries = [
        ("m", "w1", {"a": [1.0, 2.0, 3.0], "b": [4.0, 5.0, 6.0]}),
        ("m", "w2", {"a": [1.0, 2.0, 3.0], "b": [4.0, 6.0, 5.0]}),
        ("m", "w3", {"a": [1.0], "b": []}),
    ]
    rows = depth_contrasts.mann_whitney_contrasts(entries, across="windows")
    assert np.isnan(rows[2]["p"]) and np.isnan(rows[2]["q"])
    assert {r["correction"] for r in rows} == {"Benjamini-Hochberg FDR across 2 windows"}


def test_a_group_of_one_is_reported_untested_with_the_reason():
    # Regression (M3): one accepted λ per group gave p = 1.0, reported as tested.
    rows = [_row("a", 0, 1.0, 5.0), _row("b", 0, 2.0, 6.0), _row("b", 1, 3.0, 7.0)]
    tests = depth_contrasts.contrasts(rows, WINDOWS)
    assert all(np.isnan(c["p"]) and np.isnan(c["q"]) and c["reason"] == "n<2" for c in tests)
    assert tests[0]["correction"] == "none (no test had a p-value)"


def test_a_group_with_no_accepted_lambda_keeps_its_pairs_as_untested_rows():
    # every λ beyond the stack in "c": its pairs are listed with the reason, never dropped
    rows = [_row(g, i, 1.0 + i, 5.0 + i) for g in ("a", "b") for i in range(3)]
    rows += [_row("c", i, 2.0, float("nan"), fit_ok=False) for i in range(2)]
    lam = [c for c in depth_contrasts.contrasts(rows, WINDOWS) if c["metric"] == "lambda_um"]
    assert [(c["group_a"], c["group_b"], c["reason"]) for c in lam] == [
        ("a", "b", ""),
        ("a", "c", "n<2"),
        ("b", "c", "n<2"),
    ]
    assert lam[0]["correction"] == "none (single test; q = p)"
    assert lam[0]["q"] == lam[0]["p"]


def test_contrasts_count_the_stacks_that_cover_a_window_only_partly(capsys):
    # Regression (M2): a stack shorter than the window entered the test with its
    # clamped AUC, and contrasts.csv did not say so.
    rows = ROWS + [_row("b", 5, 7.0, 9.0, covered=6.0), _row("a", 5, np.nan, 9.0, covered=0.0)]
    tests = depth_contrasts.contrasts(rows, WINDOWS)
    assert [c["n_partial"] for c in tests] == [1, 0, 0]
    assert [c["n_partial"] for c in depth_contrasts.contrasts(ROWS, WINDOWS)] == [0, 0, 0]
    depth_contrasts.print_auc_summary(rows, WINDOWS, False, tests)
    out = capsys.readouterr().out
    assert out.count("1 stack covers only part of the window: its area is over the depth") == 1


def test_n_partial_counts_only_the_tested_groups():
    # Regression (L9): every primary stack was counted, not only the two groups tested.
    rows = [_row("a", 0, 1.0, 5.0, covered=4.0), _row("c", 0, 1.0, 5.0, covered=4.0)]
    rows += [_row("b", 0, 1.0, 5.0), _row("b", 1, 1.0, 5.0, covered=4.0, role="aux")]
    assert depth_contrasts._n_partial(rows, (0.0, 10.0), ("a", "b")) == 1


def test_a_full_depth_window_counts_the_stacks_shallower_than_the_deepest(capsys):
    # stacks of different depths: each one's full-depth AUC is over its own depth
    shallow = _row("b", 7, 5.0, 9.0)
    shallow["result"]["auc"]["full"] = {"normalized": 9.0, "covered_um": 15.0, "width_um": 15.0}
    assert depth_contrasts._n_partial([*ROWS, shallow], ("full",), ("a", "b")) == 1
    assert depth_contrasts._n_partial(ROWS, ("full",), ("a", "b")) == 0
    # Regression (r13 corr, r12 L1): a stack one z-step shallower reaches the same depth,
    # as the test itself counts it (`same_depth`), so it is never counted partial
    step = _row("b", 8, 5.0, 9.0)
    step["result"]["auc"]["full"] = {"normalized": 9.0, "covered_um": 19.0, "width_um": 19.0}
    step["result"]["voxel_z_um"] = 1.0
    assert depth_contrasts._n_partial([*ROWS, step], ("full",), ("a", "b")) == 0
    assert depth_contrasts._n_partial([], ("full",), ("a", "b")) == 0
    tests = depth_contrasts.contrasts([*ROWS, shallow], WINDOWS)
    depth_contrasts.print_auc_summary([*ROWS, shallow], WINDOWS, False, tests)
    out = capsys.readouterr().out
    # Regression (corr L1): the console said "1 stack reaches less deep" over a
    # refused pair; a full-depth pair is refused (or of one depth), so no caveat is printed
    assert "less deep" not in out and "Mann–Whitney a vs b: not tested (depths differ)" in out


def test_the_console_says_why_a_pair_is_not_tested_and_never_prints_nan(capsys):
    # Regression: an untested λ printed "U=nan, p=nan, Cliff's δ=+nan"
    row = {"group_a": "a", "group_b": "b", "p": np.nan, "reason": "censored", "U": np.nan}
    depth_contrasts._print_mann_whitney("Mann–Whitney on λ,", row)
    depth_contrasts._print_mann_whitney("Mann–Whitney", {**row, "reason": ""})
    out = capsys.readouterr().out
    assert "nan" not in out
    assert "Mann–Whitney on λ, a vs b: not tested (censored)" in out
    assert "a vs b: not tested (too few samples)" in out


def test_several_partial_stacks_are_said_in_the_plural(capsys):
    rows = ROWS + [_row("b", 5, 7.0, 9.0, covered=6.0), _row("a", 6, 7.0, 9.0, covered=6.0)]
    depth_contrasts.print_auc_summary(
        rows, WINDOWS, False, depth_contrasts.contrasts(rows, WINDOWS)
    )
    assert (
        "2 stacks cover only part of the window: their areas are over the depth"
        in capsys.readouterr().out
    )


def test_a_full_depth_window_over_stacks_of_different_depths_is_not_tested(tmp_path, capsys):
    # Regression (fd M1/N6): a deeper stack sums more, so the full-depth AUC does not
    # compare; it was tested, called clear and counted in the windows' BH family
    shallow = _row("b", 7, 5.0, 9.0)
    shallow["result"]["auc"]["full"] = {"normalized": 9.0, "covered_um": 15.0, "width_um": 15.0}
    rows = [*ROWS, shallow, _row("c", 0, 7.0, 4.0), _row("c", 1, 8.0, 4.0)]
    tests = depth_contrasts.contrasts(rows, WINDOWS)
    full = [c for c in tests if c["window"] == "full"]
    refused = [(c["group_a"], c["group_b"]) for c in full if c["reason"] == "depths differ"]
    assert refused == [("a", "b"), ("b", "c")]
    assert all(np.isnan(c["p"]) and np.isnan(c["q"]) for c in full if c["reason"])
    # the pair whose stacks are equally deep is still tested
    (ac,) = [c for c in full if (c["group_a"], c["group_b"]) == ("a", "c")]
    assert ac["reason"] == "" and ac["p"] == ac["p"]
    # the family: the 3 fixed-window pairs and the 1 comparable full-window pair
    assert {c["correction"] for c in tests[:6]} == {
        "Benjamini-Hochberg FDR across 4 window x group-pair tests"
    }
    window = [c for c in tests if c["window"] == "0_10um"]
    tested = [c["p"] for c in window] + [ac["p"]]
    assert [c["q"] for c in window] == list(stats.bh_fdr(tested))[:3]
    depth_contrasts.print_auc_summary(rows, WINDOWS, False, tests)
    assert "not tested (depths differ)" in capsys.readouterr().out
    # stacks within 1 % of one depth compare (the interface's rule)
    alike = _row("b", 8, 5.0, 9.0)
    alike["result"]["auc"]["full"] = {"normalized": 9.0, "covered_um": 19.9, "width_um": 19.9}
    two = depth_contrasts.contrasts([*ROWS, alike], WINDOWS)
    assert all(c["reason"] == "" for c in two if c["window"] == "full")
    # the omnibus refuses it too, and keeps it out of the measures' correction
    assert depth_contrasts.write_omnibus_csv(tmp_path / "o.csv", rows, WINDOWS)
    import pandas as pd

    o = pd.read_csv(tmp_path / "o.csv", keep_default_na=False)
    assert list(o.loc[o.metric == "auc_normalized_full", "reason"]) == ["depths differ"]
    assert set(o["correction"]) == {"Benjamini-Hochberg FDR across 2 measures"}


def test_a_window_inside_the_normalising_slices_is_not_tested_for_that_reason_never_as_n_below_2(
    tmp_path,
):
    # r37 synthetic F2: a 0-10 µm window inside the first 3 slices has no normalised AUC for
    # any stack; the table said "n<2" with n = 0, the real reason only in the log
    three = ROWS + [_row("c", i, v, 20.0 + i) for i, v in enumerate((7.0, 8.0, 9.0))]
    rows = []
    for r in three:
        auc = {**r["result"]["auc"]["0_10um"], "normalized": np.nan, "inside_reference_slices": 3}
        rows.append({**r, "result": {**r["result"], "auc": {**r["result"]["auc"], "0_10um": auc}}})
    tests = depth_contrasts.contrasts(rows, WINDOWS)
    inside = [c for c in tests if c["window"] == "0_10um"]
    why = "the window ends inside the first 3 slices every profile is normalised to"
    assert len(inside) == 3 and {c["reason"] for c in inside} == {why}
    assert all(np.isnan(c["p"]) for c in inside)
    # a window that reaches past them, and a run that recorded no such slices, are as before
    assert {c["reason"] for c in tests if c["window"] == "full"} == {""}
    assert {c["reason"] for c in depth_contrasts.contrasts(three, WINDOWS)} == {""}
    # the omnibus says it too
    assert depth_contrasts.write_omnibus_csv(tmp_path / "o.csv", rows, WINDOWS)
    import pandas as pd

    o = pd.read_csv(tmp_path / "o.csv", keep_default_na=False)
    (said,) = o.loc[o.metric == "auc_normalized_0_10um", "reason"]
    assert said.endswith(why)


def test_stacks_one_z_step_apart_are_one_depth():
    # Regression: 475.2 and 480.0 µm stacks (one 4.8 µm step) differ by
    # 1.0000000000000022 % by float rounding, so their full-depth window was refused.
    # The interface decides on the same cases (findings.ts depthsAlike).
    cases = json.loads((Path(__file__).parent / "same_depth_cases.json").read_text("utf-8"))
    for case in cases["cases"]:
        stacks = [(d, np.nan if s is None else s) for d, s in case["stacks"]]
        assert depth_contrasts.depths_alike(stacks) is case["alike"], case["why"]


def test_a_full_depth_pair_one_z_step_apart_is_tested():
    rows = [{**r, "result": {**r["result"], "voxel_z_um": 4.8}} for r in ROWS]
    for r in rows:
        r["result"]["auc"] = {**r["result"]["auc"]}
        deep = 480.0 if r["group"] == "b" else 475.2
        r["result"]["auc"]["full"] = {**r["result"]["auc"]["full"], "covered_um": deep}
    full = [c for c in depth_contrasts.contrasts(rows, WINDOWS) if c["window"] == "full"]
    assert [c["reason"] for c in full] == [""]
    assert full[0]["p"] == full[0]["p"]


def test_the_retention_switched_on_is_tested_in_its_own_family(tmp_path):
    # Regression (paper 2): retention switched on for a run was never tested; it is, in a
    # labelled family of its own, and the windows' and λ's q are unchanged
    rows = [{**r, "result": dict(r["result"])} for r in ROWS]
    for k, r in enumerate(rows):
        r["result"]["retention"] = {240.0: 0.1 * k, 12.5: float("nan") if k == 0 else 0.2 * k}
    main = depth_contrasts.contrasts(ROWS, WINDOWS)
    tests = depth_contrasts.contrasts(rows, WINDOWS)
    assert [{k: v for k, v in c.items() if k != "family"} for c in tests[: len(main)]] == main
    assert {c["family"] for c in tests[: len(main)]} == {"main"}
    extra = tests[len(main) :]
    assert [(c["metric"], c["family"]) for c in extra] == [
        ("retention_12p5um", "secondary"),
        ("retention_240um", "secondary"),
    ]
    assert (extra[0]["n_a"], extra[1]["n_a"]) == (3, 4)
    assert extra[0]["correction"] == "Benjamini-Hochberg FDR across 2 switched-on measures"
    assert [c["q"] for c in extra] == list(stats.bh_fdr([c["p"] for c in extra]))
    depth_contrasts.write_contrasts_csv(tmp_path / "c.csv", tests)
    assert (tmp_path / "c.csv").read_text().splitlines()[0].endswith(",same_as,family")
    # the omnibus, with three groups
    three = [*rows, *[{**r, "group": "c"} for r in rows[:3]]]
    assert depth_contrasts.write_omnibus_csv(tmp_path / "o.csv", three, WINDOWS)
    import pandas as pd

    o = pd.read_csv(tmp_path / "o.csv")
    assert list(o.loc[o.family == "secondary", "metric"]) == ["retention_12p5um", "retention_240um"]
    # the retention depths are a run option: switched on, unlike an analysis's own secondary
    assert set(o.loc[o.family == "secondary", "correction"]) == {
        "Benjamini-Hochberg FDR across 2 switched-on measures"
    }


def test_welch_print_says_why_a_pair_is_not_tested(capsys):
    depth_contrasts._print_welch("Welch", {"a": [1.0], "b": [2.0, float("nan"), 3.0]})
    assert "Welch a vs b: not tested (n<2) (n=1,2" in capsys.readouterr().out


def test_metric_contrasts_drop_nan_and_skip_a_metric_with_an_empty_group():
    values = (("a", 1.0), ("a", 2.0), ("a", np.nan), ("b", 3.0), ("b", 4.0))
    rows = [{"group": g, "m": v, "e": np.nan if g == "b" else 1.0} for g, v in values]
    assert depth_contrasts.by_group(rows, ["a", "b"], "m") == {"a": [1.0, 2.0], "b": [3.0, 4.0]}
    (c,) = depth_contrasts.metric_contrasts(rows, ["a", "b"], ["m", "e"])
    assert (c["metric"], c["window"], c["n_a"], c["n_b"]) == ("m", "", 2, 2)
    assert c["correction"] == "none (single test; q = p)"
    assert depth_contrasts.metric_contrasts(rows, ["a"], ["m"]) == []


def test_metric_contrasts_test_secondary_measures_in_their_own_family():
    rng = np.random.default_rng(2)
    rows = [
        {"group": g, "m": rng.normal(), "n": rng.normal(), "x": rng.normal()} for g in "aabbbcc"
    ]
    main = depth_contrasts.metric_contrasts(rows, ["a", "b", "c"], ["m", "n"])
    both = depth_contrasts.metric_contrasts(rows, ["a", "b", "c"], ["m", "n"], secondary=["x", "m"])
    assert [{k: v for k, v in c.items() if k != "family"} for c in both[:6]] == main
    extra = both[6:]
    assert [(c["metric"], c["family"]) for c in extra] == [("x", "secondary")] * 3
    assert (
        extra[0]["correction"]
        == "Benjamini-Hochberg FDR across 3 secondary measure x group-pair tests"
    )
    alone = depth_contrasts.metric_contrasts(rows, ["a", "b", "c"], ["m"])
    assert depth_contrasts.metric_contrasts(rows, ["a", "b", "c"], ["m"], secondary=["m"]) == alone


def test_metric_contrasts_test_a_twin_once_in_either_family():
    # Regression (r15 correctness N4): a measure with the very values of one before it in
    # every sample is not tested and leaves its family, main or secondary
    rng = np.random.default_rng(4)
    rows = [{"group": g, "m": rng.normal(), "x": rng.normal()} for g in "aaabbbccc"]
    rows = [{**r, "n": r["m"], "s": r["m"]} for r in rows]
    tests = depth_contrasts.metric_contrasts(rows, ["a", "b", "c"], ["m", "n", "x"], ["s"])
    main = [c for c in tests if c["family"] == "main"]
    twin = [c for c in main if c["metric"] == "n"]
    assert {(c["same_as"], c["reason"]) for c in twin} == {("m", "same values as m")}
    assert all(np.isnan([c["p"], c["q"], c["U"]]).all() for c in twin)
    kept = [c for c in main if c["metric"] != "n"]
    want = sps.false_discovery_control([c["p"] for c in kept], method="bh")
    assert np.allclose([c["q"] for c in kept], want, rtol=0, atol=1e-15)
    assert {c["correction"] for c in main} == {
        "Benjamini-Hochberg FDR across 6 metric x group-pair tests"
    }
    apart = [c for c in tests if c["family"] == "secondary"]
    assert {(c["metric"], c["reason"]) for c in apart} == {("s", "same values as m")}
    assert {c["correction"] for c in apart} == {"none (no test had a p-value)"}


def test_metric_contrasts_of_three_groups_test_every_pair_with_bh_across_the_grid():
    vals = {"a": (1.0, 2.0, 3.0), "b": (4.0, 5.0, 6.0), "c": (7.0, 8.0, np.nan)}
    rows = [{"group": g, "m": v, "n": -v, "e": 1.0} for g, vs in vals.items() for v in vs]
    rows += [{"group": "d", "m": np.nan, "n": np.nan, "e": np.nan}]  # d: empty, never paired
    tests = depth_contrasts.metric_contrasts(rows, ["a", "b", "c", "d"], ["m", "n"])
    pairs = [("a", "b"), ("a", "c"), ("b", "c")]
    assert [(c["metric"], c["group_a"], c["group_b"]) for c in tests] == [
        (mk, a, b) for mk in ("m", "n") for a, b in pairs
    ]
    for c in tests:
        bg = depth_contrasts.by_group(rows, [c["group_a"], c["group_b"]], c["metric"])
        ref = stats.mann_whitney(*bg.values())
        assert (c["U"], c["p"], c["cliffs_delta"]) == (ref["u"], ref["p"], ref["cliffs_delta"])
    assert [c["q"] for c in tests] == list(stats.bh_fdr([c["p"] for c in tests]))
    assert {c["correction"] for c in tests} == {
        "Benjamini-Hochberg FDR across 6 metric x group-pair tests"
    }


def test_across_pairs_names_the_family():
    assert depth_contrasts.across_pairs("metrics", 2) == "metrics"
    assert depth_contrasts.across_pairs("metrics", 3) == "metric x group-pair tests"


def test_lambda_summary_says_which_side_a_rejected_lambda_fell(capsys):
    # M1: λ beyond the stack is right-censored, not missing; shorter than a step is
    # not resolved. The log says which, and warns that a λ ranking is then unreliable.
    from dataclasses import replace

    rows = [
        _row("a", 0, 1.0, float("nan"), fit_ok=False),
        _row("b", 0, 1.0, float("nan"), fit_ok=False),
    ]
    rows += [_row("c", 0, 1.0, float("nan"), role="aux", fit_ok=False)]
    for r, side, bound in zip(rows, ("above", "below", "above"), (92.0, 2.0, 90.0)):
        r["result"]["fit"] = replace(r["result"]["fit"], censored=side, bound_um=bound)
    depth_contrasts.print_lambda_summary(rows, False, [])
    text = capsys.readouterr().out
    assert "[λ > 92 µm, the stack's depth: right-censored]" in text
    assert "[λ < 2 µm, the z-step: not resolved]" in text
    assert "WARNING λ is longer than the stack in some stacks of a:" in text  # not aux c


def test_a_window_identical_to_an_earlier_one_is_tested_once():
    # Regression (ood L4, r15 correctness N4): every stack fills "full" as it fills
    # 0-10 µm: the same test, named in same_as, not tested and not counted in the family
    rows = [
        _row(g, i, v, 5.0 + i)
        for g, vals in (("a", (1, 2, 3)), ("b", (4, 5, 7)))
        for i, v in enumerate(vals)
    ]
    for r in rows:
        r["result"]["auc"]["full"] = dict(r["result"]["auc"]["0_10um"])
    tests = [c for c in depth_contrasts.contrasts(rows, WINDOWS) if c["metric"] == "auc_normalized"]
    first, full = tests
    assert (first["same_as"], full["same_as"]) == ("", "0_10um")
    assert np.isnan([full["U"], full["p"], full["q"], full["cliffs_delta"]]).all()
    assert full["reason"] == "same values as 0_10um" and first["q"] == first["p"]
    assert {c["correction"] for c in tests} == {"none (single test; q = p)"}
    # the table command's pairs follow the same rule
    import pandas as pd

    from fluorostats import table_stats

    df = pd.DataFrame({"group": list("aaabbb"), "m1": [1, 2, 3, 4, 5, 7.0]})
    df["m2"] = df["m1"]
    pairs = table_stats.pairwise(table_stats.Design(df, "group", ["a", "b"], ["m1", "m2"]))
    tab = pairs["pairwise.csv"]
    assert list(tab.same_as) == ["", "m1"] and tab.q[0] == tab.p[0] and np.isnan(tab.q[1])
    assert list(tab.reason) == ["", "same values as m1"]


def test_a_full_depth_equal_to_the_last_window_is_tested_once_in_pairs_and_omnibus(tmp_path):
    # Regression (r15 walk G-6, r15 correctness N4): every stack ends inside the
    # last window, so its full depth holds that window's very values: the full-depth tests
    # leave the BH family, listed "same values as" the last window, in contrasts.csv and
    # omnibus.csv alike
    import pandas as pd

    windows = [(0.0, 10.0), (10.0, 20.0), ("full",)]
    rows = []
    for gi, g in enumerate("abc"):
        for i in range(3):
            r = _row(g, i, 1.0 + 3 * gi + i, 5.0 + i)
            last = {"normalized": 0.5 + 2 * gi + 0.1 * i, "covered_um": 10.0, "width_um": 10.0}
            r["result"]["auc"]["10_20um"] = last
            r["result"]["auc"]["full"] = dict(last)
            rows.append(r)
    tests = [c for c in depth_contrasts.contrasts(rows, windows) if c["metric"] == "auc_normalized"]
    full = [c for c in tests if c["window"] == "full"]
    kept = [c for c in tests if c["window"] != "full"]
    assert {(c["same_as"], c["reason"]) for c in full} == {("10_20um", "same values as 10_20um")}
    assert all(np.isnan([c["p"], c["q"]]).all() for c in full)
    want = sps.false_discovery_control([c["p"] for c in kept], method="bh")
    assert np.allclose([c["q"] for c in kept], want, rtol=0, atol=1e-15)
    assert {c["correction"] for c in tests} == {
        "Benjamini-Hochberg FDR across 6 window x group-pair tests"
    }
    assert depth_contrasts.write_omnibus_csv(tmp_path / "o.csv", rows, windows)
    omni = pd.read_csv(tmp_path / "o.csv", keep_default_na=False).set_index("metric")
    twin = omni.loc["auc_normalized_full"]
    assert (twin["reason"], twin["same_as"], twin["q"]) == (
        "same values as auc_normalized_10_20um",
        "auc_normalized_10_20um",
        "",
    )
    assert set(omni["correction"]) == {"Benjamini-Hochberg FDR across 3 measures"}


def test_a_lambda_pair_with_a_censored_group_is_refused_and_out_of_the_family():
    # Regression (corr L5): a group with a λ beyond its stack was still compared on its
    # accepted fits, as the omnibus refuses to (LAMBDA_CENSORED)
    import dataclasses

    rows = [_row(g, i, 1.0 + i, 5.0 + 4 * gi + i) for gi, g in enumerate("abc") for i in range(3)]
    beyond = _row("c", 5, 1.0, np.nan, fit_ok=False)
    beyond["result"]["fit"] = dataclasses.replace(
        beyond["result"]["fit"], censored="above", bound_um=40.0
    )
    lam = [
        c for c in depth_contrasts.contrasts([*rows, beyond], WINDOWS) if c["metric"] == "lambda_um"
    ]
    pairs = {(c["group_a"], c["group_b"]): c for c in lam}
    for pair in (("a", "c"), ("b", "c")):
        c = pairs[pair]
        assert np.isnan(c["p"]) and np.isnan(c["q"]) and np.isnan(c["U"])
        assert c["reason"] == depth_contrasts.LAMBDA_CENSORED
    ab = pairs[("a", "b")]
    ref = stats.mann_whitney([5.0, 6.0, 7.0], [9.0, 10.0, 11.0])
    assert ab["p"] == pytest.approx(ref["p"]) and ab["q"] == ab["p"]
    assert {c["correction"] for c in lam} == {"none (single test; q = p)"}


def test_three_groups_write_the_omnibus_of_each_window_and_of_lambda(tmp_path):
    import dataclasses

    import pandas as pd

    from fluorostats import stats_omnibus

    rows = ROWS + [_row("c", i, v, 20.0 + i) for i, v in enumerate((7.0, 8.0, 9.0))]
    out = tmp_path / "omnibus.csv"
    assert depth_contrasts.write_omnibus_csv(out, rows, WINDOWS)
    t = pd.read_csv(out)
    assert list(t.metric) == ["auc_normalized_0_10um", "auc_normalized_full", "lambda_um"]
    auc = [[0.5, 1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]]  # primary only
    assert t.loc[0, "p"] == pytest.approx(stats_omnibus.kruskal_wallis(auc)["p"])
    lam = [[5.0, 6.0, 7.0], [9.0, 10.0, 11.0], [20.0, 21.0, 22.0]]  # accepted fits only
    assert t.loc[2, "p"] == pytest.approx(stats_omnibus.kruskal_wallis(lam)["p"])
    # a λ beyond the stack: its order is not known, so λ is listed, not tested
    beyond = _row("c", 5, 1.0, np.nan, fit_ok=False)
    beyond["result"]["fit"] = dataclasses.replace(
        beyond["result"]["fit"], censored="above", bound_um=40.0
    )
    assert depth_contrasts.write_omnibus_csv(out, [*rows, beyond], WINDOWS)
    t = pd.read_csv(out)
    assert np.isnan(t.loc[2, "p"]) and t.loc[2, "reason"] == depth_contrasts.LAMBDA_CENSORED
    assert t.loc[0, "correction"] == "Benjamini-Hochberg FDR across 2 measures"
    # two groups: no file
    assert not depth_contrasts.write_omnibus_csv(tmp_path / "two.csv", ROWS, WINDOWS)

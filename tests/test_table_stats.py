"""Tests for fluorostats.table_stats: each analysis equals the library function it
calls on the same data, and bad tables and options are refused with a message."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from fluorostats import report, stats, stats_trend, table_stats
from fluorostats.table_stats import Design


def _table(groups=("A", "B", "C"), n=4, seed=0) -> pd.DataFrame:
    """``n`` replicates per group and day; ``m1`` shifts with the group, ``m2`` does not."""
    rng = np.random.default_rng(seed)
    rows = [
        {
            "group": g,
            "stack": f"{g}{day}{i}",
            "role": "primary",
            "replicate": i,
            "day": day,
            "fit_ok": True,
            "m1": rng.normal(gi + 1.0, 0.5),
            "m2": rng.normal(1.0, 0.5),
        }
        for gi, g in enumerate(groups)
        for day in (1, 2)
        for i in range(n)
    ]
    return pd.DataFrame(rows)


def _design(df=None, **kw) -> Design:
    df = _table() if df is None else df
    groups = list(pd.unique(df["group"]))
    return Design(df, "group", groups, ["m1", "m2"], **kw)


def _vals(df, g, m):
    return df.loc[df["group"] == g, m].dropna().to_numpy(float)


# ---------------------------------------------------------------------------
# reading and checking the table
# ---------------------------------------------------------------------------


def test_load_table_filters_rows_with_where(tmp_path):
    df = _table()
    df.loc[0, "role"] = "reference"
    df.to_csv(tmp_path / "t.csv", index=False)
    out = table_stats.load_table(tmp_path / "t.csv", ["role=primary", "day=1"])
    assert len(out) == len(df[(df["role"] == "primary") & (df["day"] == 1)])


def test_load_table_leaves_rows_out_with_not_equal(tmp_path):
    df = _table()
    df.to_csv(tmp_path / "t.csv", index=False)
    first = str(df["group"].iloc[0])
    out = table_stats.load_table(tmp_path / "t.csv", [f"group!={first}", "day=1"])
    assert len(out) == len(df[(df["group"].astype(str) != first) & (df["day"] == 1)])
    with pytest.raises(ValueError, match="--where nope: no such column"):
        table_stats.load_table(tmp_path / "t.csv", ["nope!=1"])


@pytest.mark.parametrize(
    "where,message",
    [
        (["role"], "write it as COLUMN=VALUE"),
        (["colour=red"], "--where colour: no such column"),
        (["role=other"], "no rows to analyse matching --where role=other"),
    ],
)
def test_load_table_refuses_bad_where(tmp_path, where, message):
    _table().to_csv(tmp_path / "t.csv", index=False)
    with pytest.raises(ValueError, match=message):
        table_stats.load_table(tmp_path / "t.csv", where)


def test_load_table_refuses_an_empty_table(tmp_path):
    (tmp_path / "t.csv").write_text("group,m1\n")
    with pytest.raises(ValueError, match="no rows to analyse$"):
        table_stats.load_table(tmp_path / "t.csv")


def test_resolve_group_named_and_default():
    df = _table()
    assert table_stats.resolve_group(df, "day") == "day"
    assert table_stats.resolve_group(df, None) == "group"
    per_file = df.rename(columns={"group": "condition"})
    assert table_stats.resolve_group(per_file, None) == "condition"
    with pytest.raises(ValueError, match="--group material: no such column"):
        table_stats.resolve_group(df, "material")
    with pytest.raises(ValueError, match="no column says which group each row is in"):
        table_stats.resolve_group(df.drop(columns="group"), None)
    # in any case, and in the language a lab's sheet is written in
    assert (
        table_stats.resolve_group(df.rename(columns={"group": " Condition "}), None)
        == " Condition "
    )
    assert table_stats.resolve_group(df.rename(columns={"group": "Gruppe"}), None) == "Gruppe"
    assert table_stats.resolve_group(df.rename(columns={"group": "条件"}), None) == "条件"


@pytest.mark.parametrize(
    ("name", "text", "columns", "first"),
    [
        # a European spreadsheet's CSV: semicolons, decimal commas, units in brackets
        (
            "de.csv",
            "Probe;Gruppe;Fläche [µm²]\nK1;Kontrolle;89,25\nB1;Behandelt;106,5\n",
            ["Probe", "Gruppe", "Fläche [µm²]"],
            89.25,
        ),
        ("tab.tsv", "well\tgroup\tsignal\nA1\tA\t1.5\n", ["well", "group", "signal"], 1.5),
        (
            "bom.csv",
            "﻿サンプル,条件,面積 (µm²)\n対照1,対照,83.88\n",
            ["サンプル", "条件", "面積 (µm²)"],
            83.88,
        ),
        # spaces around names, an empty and a repeated one
        ("odd.csv", " name ,,name\nx,1,2.5\n", ["name", "column 2", "name (2)"], "x"),
    ],
)
def test_a_table_written_elsewhere_is_read_whatever_its_dialect(
    tmp_path, name, text, columns, first
):
    from fluorostats import table_io

    p = tmp_path / name
    p.write_text(text, encoding="utf-8")
    df = table_io.read_table(p)
    assert (
        list(df.columns) == columns and df.iloc[0, -1 if isinstance(first, float) else 0] == first
    )
    cols, rows, _ = table_io.read_rows(p)
    assert cols == columns and len(rows) == len(df)


def test_a_windows_encoded_table_and_a_plain_one_read_as_pandas_reads_them(tmp_path):
    from fluorostats import table_io

    win = tmp_path / "win.csv"
    win.write_bytes("Gruppe;Wert\nK\xe4se;1,5\n".encode("cp1252"))
    assert table_io.read_table(win).iloc[0].tolist() == ["Käse", 1.5]
    latin = tmp_path / "latin.csv"
    latin.write_bytes(b"a\n\x81\n")  # a byte no Windows code page has: read as Latin-1
    assert table_io.table_format(latin).encoding == "latin-1"
    plain = tmp_path / "plain.csv"
    plain.write_text("group,value\nA,1.5\nB,2\n")
    assert table_io.table_format(plain).plain
    pd.testing.assert_frame_equal(table_io.read_table(plain), pd.read_csv(plain))
    empty = tmp_path / "empty.csv"
    empty.write_text("")
    assert table_io.read_rows(empty)[:2] == ([], [])
    # Regression (ood M5): an empty file failed with pandas' "No columns to parse from file"
    with pytest.raises(
        ValueError, match="^empty.csv is empty: it has no header row and no values$"
    ):
        table_io.read_table(empty)
    # r15 paper G5: a file of binary data was read (as Latin-1) into a table of noise
    binary = tmp_path / "corrupt.csv"
    binary.write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x01,\x02\n")
    # UTF-16 without decodable text after its byte-order mark is no table either
    broken = tmp_path / "broken.csv"
    broken.write_bytes(b"\xff\xfea\x00,\x00b")  # an odd byte left over
    nul = tmp_path / "nul.csv"
    nul.write_bytes(b"\xff\xfea\x00\x00\x00")  # UTF-32: a NUL character
    for read in (table_io.read_table, table_io.read_rows):
        for bad in (binary, broken, nul):
            with pytest.raises(
                ValueError, match=f"^{bad.name} could not be read as a table: it is not text$"
            ):
                read(bad)


@pytest.mark.parametrize("codec", ["utf-16-le", "utf-16-be"])
@pytest.mark.parametrize("sep", [",", "\t"])
def test_a_utf16_table_with_its_byte_order_mark_reads_as_text(tmp_path, codec, sep):
    # Excel saves "Unicode text" and UTF-16 CSV with a byte-order mark: never refused as binary
    from fluorostats import table_io

    bom = b"\xff\xfe" if codec == "utf-16-le" else b"\xfe\xff"
    text = sep.join(["Gruppe", "Fläche [µm²]"]) + "\n" + sep.join(["Käse", "1.5"]) + "\n"
    path = tmp_path / "excel.csv"
    path.write_bytes(bom + text.encode(codec))
    assert table_io.table_format(path) == table_io.TableFormat("utf-16", sep, ".")
    assert table_io.read_table(path).iloc[0].tolist() == ["Käse", 1.5]
    assert table_io.read_rows(path)[:2] == (["Gruppe", "Fläche [µm²]"], [["Käse", "1.5"]])


@pytest.mark.parametrize(
    ("text", "values"),
    [
        ("group;value\nA;1,5E-3\nB;2,5e-3\n", [0.0015, 0.0025]),  # exponents
        ("group;value\n" + "A;1\n" * 60 + "B;2,5\n", [1.0] * 60 + [2.5]),  # decimals late
        ("group;value\nA;1,5\nB;1,7\nC;3.5\nD;2,25\n", [1.5, 1.7, 3.5, 2.25]),  # a stray point
        ('group,value\nA,"1,5"\nB,"2,5"\n', [1.5, 2.5]),  # quoted decimal commas
        ("group;value\nA;1.234,5\nB;980,5\nC;1.000.000\n", [1234.5, 980.5, 1e6]),  # thousands
        ('group,value\nA,"1,234.5"\nB,2.5\nC,−3\n', [1234.5, 2.5, -3.0]),  # and a minus
        # grouped whole numbers ("1.000") say nothing of the decimal mark: the commas decide
        ("group;value;x\nA;1.000;1,5\nB;2.000;2,5\nC;6.000;3,5\n", [1000.0, 2000.0, 6000.0]),
        # only grouped whole numbers: a semicolon table is a decimal-comma one
        ("group;value\nA;1.000\nB;12.500\n", [1000.0, 12500.0]),
        # and a comma table a decimal-point one
        ('group,value\nA,"1,000"\nB,"12,500"\n', [1000.0, 12500.0]),
    ],
)
def test_numbers_are_read_as_people_write_them(tmp_path, text, values):
    from fluorostats import table_io

    p = tmp_path / "t.csv"
    p.write_text(text, encoding="utf-8")
    df = table_io.read_table(p)
    assert df["value"].tolist() == pytest.approx(values)
    # the interface reads the same numbers
    cols, rows, fmt = table_io.read_rows(p)
    assert [table_io.number(r[1], fmt.decimal) for r in rows] == pytest.approx(values)


def test_a_decimal_mark_only_the_separator_decided_is_said(tmp_path):
    # Regression (corr L6): "1.000" and "12.500" alone could be thousands or decimals
    from fluorostats import table_io

    p = tmp_path / "t.csv"
    p.write_text("group;value\nA;1.000\nB;12.500\n", encoding="utf-8")
    with pytest.warns(RuntimeWarning, match=r"t.csv: numbers such as '1.000' could be read"):
        assert table_io.read_table(p)["value"].tolist() == [1000.0, 12500.0]
    # a decimal written plainly decides it: nothing to say
    plain = tmp_path / "p.csv"
    plain.write_text("group;value\nA;1.000\nB;2,5\n", encoding="utf-8")
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert table_io.read_table(plain)["value"].tolist() == [1000.0, 2.5]


def test_a_mostly_numeric_column_with_a_word_in_it_is_said_never_dropped(tmp_path):
    from fluorostats import table_io

    p = tmp_path / "t.csv"
    p.write_text("group;value;name\nA;1,5;x\nB;n.d.;y\nC;2,5;z\n", encoding="utf-8")
    with pytest.warns(RuntimeWarning, match=r"t.csv: column 'value' is read as text: 1 of its 3"):
        df = table_io.read_table(p)
    assert df["value"].tolist() == ["1,5", "n.d.", "2,5"]
    assert table_io.number("n.d.") is None and table_io.number(" 7 ") == 7
    # a column of numbers written with the other decimal mark is said too, never dropped
    other = tmp_path / "o.csv"
    other.write_text('group,a,b\nA,1.5,"1,5"\nB,2.5,"2,5"\nC,3.5,x\n', encoding="utf-8")
    with pytest.warns(RuntimeWarning, match=r"column .b. is read as text: .*e\.g\. .1,5."):
        assert table_io.read_table(other)["b"].tolist() == ["1,5", "2,5", "x"]


def test_split_groups_drops_unlabelled_rows_and_keeps_order():
    df = _table(groups=("B", "A"))
    df.loc[0, "group"] = None
    rows, groups, dropped = table_stats.split_groups(df, "group")
    assert groups == ["B", "A"] and dropped == 1 and len(rows) == len(df) - 1
    # numeric labels become text, so they can be named on the command line
    _, days, _ = table_stats.split_groups(df, "day")
    assert days == ["1", "2"]


def test_split_groups_refuses_fewer_than_two_groups():
    with pytest.raises(ValueError, match=r"'role' has 1 group\(s\) \(primary\)"):
        table_stats.split_groups(_table(), "role")
    with pytest.raises(ValueError, match=r"has 0 group\(s\) \(none\)"):
        table_stats.split_groups(_table().assign(role=None), "role")


def test_resolve_metrics_default_leaves_out_ids_flags_and_excluded():
    df = _table()
    assert table_stats.resolve_metrics(df, [], ["group", "day"]) == ["m1", "m2"]
    assert table_stats.resolve_metrics(df, ["m2"], []) == ["m2"]


def test_resolve_metrics_default_leaves_out_empty_columns():
    # an empty text or bookkeeping column (a note, a method name) reads as all-NaN numbers:
    # never a measure when none is named (r13 walk-3 R13-2)
    df = _table().assign(note=np.nan, n_live=np.nan)
    assert table_stats.resolve_metrics(df, [], ["group", "day"]) == ["m1", "m2"]


def test_resolve_metrics_refusals():
    df = _table()
    with pytest.raises(ValueError, match="no numeric metric column"):
        table_stats.resolve_metrics(df[["group", "stack"]], [], [])
    with pytest.raises(ValueError, match="--metric m9: no such column"):
        table_stats.resolve_metrics(df, ["m9"], [])
    with pytest.raises(ValueError, match="--metric stack, fit_ok: not numeric; numeric columns"):
        table_stats.resolve_metrics(df, ["stack", "fit_ok"], [])


@pytest.mark.parametrize(
    "analyses,strata,factor,message",
    [
        (["stratified"], [], None, "needs --stratum"),
        (["pairs"], ["day"], None, "--stratum is used only by"),
        (["srh"], [], None, "needs --factor"),
        (["pairs"], [], "day", "--factor is used only by"),
        (["stratified"], ["week"], None, "--stratum week: no such column"),
        (["srh"], [], "week", "--factor week: no such column"),
    ],
)
def test_check_options_refusals(analyses, strata, factor, message):
    with pytest.raises(ValueError, match=message):
        table_stats.check_options(_table(), analyses, strata, factor)


@pytest.mark.parametrize(
    "analyses,strata,factor,message",
    [
        (["srh"], [], "group", "the second factor must be another column than the groups"),
        (["stratified"], ["group"], None, "a stratum must be another column than the groups"),
    ],
)
def test_check_options_refuse_the_group_column_as_a_second_grouping(
    analyses, strata, factor, message
):  # r15 Live/Dead R15-2: said in words, never a pandas error
    with pytest.raises(ValueError, match=message):
        table_stats.check_options(_table(), analyses, strata, factor, group="group")


def test_check_options_accepts_a_complete_set():
    table_stats.check_options(_table(), ["stratified", "srh"], ["day"], "day")


# ---------------------------------------------------------------------------
# analyses: equal to the library function on the same data
# ---------------------------------------------------------------------------


def test_pairwise_equals_mann_whitney_and_one_bh_family():
    d = _design()
    out = table_stats.pairwise(d)["pairwise.csv"]
    assert list(out.columns) == [*table_stats.TWO_GROUP_COLUMNS, "same_as"]
    assert len(out) == 2 * 3
    for r in out.to_dict("records"):
        mw = stats.mann_whitney(
            _vals(d.df, r["group_a"], r["metric"]), _vals(d.df, r["group_b"], r["metric"])
        )
        assert (r["statistic"], r["p"], r["cliffs_delta"]) == (mw["u"], mw["p"], mw["cliffs_delta"])
        assert (r["n_a"], r["n_b"]) == (mw["n_x"], mw["n_y"])
    np.testing.assert_array_equal(out["q"], stats.bh_fdr(out["p"]))
    assert set(out["test"]) == {"Mann-Whitney U, two-sided"}
    assert set(out["correction"]) == {"Benjamini-Hochberg FDR across 6 metric x group-pair tests"}


def test_pairwise_matches_compute_pvalues():
    d = _design()
    out = table_stats.pairwise(d)["pairwise.csv"]
    ref = stats.compute_pvalues(d.df.rename(columns={"group": "condition"}), ["m1", "m2"])
    np.testing.assert_array_equal(out["p"], ref["p_value"])
    np.testing.assert_array_equal(out["q"], ref["q_value"])


def test_pairwise_untested_pair_keeps_its_reason():
    df = _table(groups=("A", "B"))
    df.loc[df["group"] == "B", "m2"] = np.nan
    out = table_stats.pairwise(_design(df))["pairwise.csv"]
    row = out[out["metric"] == "m2"].iloc[0]
    assert np.isnan(row["p"]) and row["reason"] == "n<2"
    assert out["correction"].iloc[0] == "none (single test; q = p)"


def test_welch_equals_welch_t_and_is_labelled_parametric():
    d = _design()
    out = table_stats.welch(d)["welch.csv"]
    for r in out.to_dict("records"):
        a, b = _vals(d.df, r["group_a"], r["metric"]), _vals(d.df, r["group_b"], r["metric"])
        w = stats.welch_t(a, b)
        assert (r["statistic"], r["p"]) == (w["t"], w["p"])
        assert r["cliffs_delta"] == stats.cliffs_delta(a, b)
        assert (r["mean_difference"], r["ci_low"], r["ci_high"], r["df"]) == (
            w["mean_difference"], w["ci_low"], w["ci_high"], w["df"]
        )  # fmt: skip
    np.testing.assert_array_equal(out["q"], stats.bh_fdr(out["p"]))
    assert set(out["test"]) == {"Welch t-test, two-sided (parametric, requested)"}


def test_stratified_equals_stratified_mann_whitney_for_two_groups():
    df = _table(groups=("A", "B"))
    out = table_stats.stratified(_design(df, strata=("day",)))
    ref = stats.stratified_mann_whitney(df, ["m1", "m2"], "group", "A", "B", ["day"])
    tab = out["stratified.csv"]
    for col in ("day", "metric", "n_a", "n_b", "median_a", "median_b", "p", "q", "cliffs_delta"):
        np.testing.assert_array_equal(tab[col], ref[col])
    np.testing.assert_array_equal(tab["statistic"], ref["u"])
    pooled = out["stouffer.csv"]
    for r in pooled.to_dict("records"):
        expect = stats.stouffer_combine(ref.loc[ref["metric"] == r["metric"], "p"].to_numpy())
        assert (r["z"], r["p"], r["n_strata"]) == (expect["z"], expect["p"], expect["n"])
    np.testing.assert_array_equal(pooled["q"], stats.bh_fdr(pooled["p"]))
    assert set(pooled["strata"]) == {"day"}


def test_stratified_one_bh_family_across_every_pair():
    out = table_stats.stratified(_design(strata=("day",)))["stratified.csv"]
    assert len(out) == 2 * 2 * 3  # days x metrics x pairs
    np.testing.assert_array_equal(out["q"], stats.bh_fdr(out["p"]))
    assert out["correction"].iloc[0].endswith("across 12 stratum x metric x group-pair tests")


def test_scheirer_ray_hare_equals_the_library():
    d = _design(factor="day")
    out = table_stats.scheirer_ray_hare(d)["scheirer_ray_hare.csv"]
    for m in ("m1", "m2"):
        ref = stats.scheirer_ray_hare(d.df, m, "group", "day")
        sub = out[out["metric"] == m]
        np.testing.assert_array_equal(sub["H"], ref["H"])
        np.testing.assert_array_equal(sub["p"], ref["p"])
        assert list(sub["source"]) == list(ref["source"])
    np.testing.assert_array_equal(out["q"], stats.bh_fdr(out["p"]))
    assert set(out["n"]) == {len(d.df)}


def test_bootstrap_equals_the_library_with_the_seed():
    d = _design(n_boot=300, seed=7)
    out = table_stats.bootstrap(d)
    for r in out["bootstrap_fold_change.csv"].to_dict("records"):
        a, b = _vals(d.df, r["group_a"], r["metric"]), _vals(d.df, r["group_b"], r["metric"])
        ref = stats.bootstrap_fold_change_ci(a, b, n_boot=300, seed=7)
        assert (r["fold_change_median"], r["ci_low"], r["ci_high"]) == (
            ref["fold_change_median"],
            ref["ci_low"],
            ref["ci_high"],
        )
    for r in out["bootstrap_mean.csv"].to_dict("records"):
        ref = stats.bootstrap_mean_ci(_vals(d.df, r["group"], r["metric"]), n_boot=300, seed=7)
        assert (r["mean"], r["ci_low"], r["ci_high"]) == (
            ref["mean"],
            ref["ci_low"],
            ref["ci_high"],
        )
        assert (r["seed"], r["n_boot"], r["ci"]) == (7, 300, 0.95)
    # deterministic: the same seed gives the same table
    again = table_stats.bootstrap(d)
    pd.testing.assert_frame_equal(out["bootstrap_mean.csv"], again["bootstrap_mean.csv"])


def test_bootstrap_mean_of_a_group_without_values_is_nan():
    df = _table(groups=("A", "B"))
    df.loc[df["group"] == "B", "m2"] = np.nan
    mean = table_stats.bootstrap(_design(df, n_boot=50))["bootstrap_mean.csv"]
    row = mean[(mean["metric"] == "m2") & (mean["group"] == "B")].iloc[0]
    assert row["n"] == 0 and np.isnan(row["mean"]) and np.isnan(row["ci_low"])


def test_trend_equals_the_library_in_order_with_bh_per_test():
    df = _table()
    d = _design(df, order=("C", "A", "B"))
    out = table_stats.trend(d)
    tab, means = out["trend.csv"], out["trend_means.csv"]
    # 24 values in three groups: the Spearman and JT p are exact (their tests say so)
    assert (
        list(tab["test"]) == [table_stats.SPEARMAN_EXACT_TEST] * 2 + [table_stats.JT_EXACT_TEST] * 2
    )
    assert set(tab["order"]) == {"C < A < B"}
    samples = [df.loc[df.group == g, "m1"].to_numpy() for g in ("C", "A", "B")]
    rho = stats_trend.spearman_trend(samples)
    jt = stats_trend.jonckheere_terpstra(samples)
    m1 = tab[tab.metric == "m1"].set_index("test")
    assert m1.loc[table_stats.SPEARMAN_EXACT_TEST, "statistic"] == rho["rho"]
    assert np.isnan(m1.loc[table_stats.SPEARMAN_EXACT_TEST, "z"])
    assert (
        m1.loc[table_stats.JT_EXACT_TEST, ["statistic", "z", "p"]] == [jt["J"], jt["z"], jt["p"]]
    ).all()
    jt_row = m1.loc[table_stats.JT_EXACT_TEST]
    assert jt_row["n"] == 24 and jt_row["n_groups"] == 3
    jt_rows = tab[tab.test == table_stats.JT_EXACT_TEST]
    assert list(jt_rows.q) == pytest.approx(list(stats.bh_fdr(jt_rows.p)))
    assert set(tab.correction) == {"Benjamini-Hochberg FDR across 2 metrics"}
    c = means[(means.metric == "m1") & (means.group == "C")].iloc[0]
    assert (c.position, c.n) == (1, 8)
    assert c["mean"] == pytest.approx(samples[0].mean())
    assert c["sem"] == pytest.approx(samples[0].std(ddof=1) / np.sqrt(8))


def test_trend_of_a_group_without_values():
    df = _table()
    df.loc[df.group != "A", "m2"] = np.nan
    out = table_stats.trend(_design(df, order=("A", "B")))
    row = out["trend.csv"].query("metric == 'm2'").iloc[0]
    assert np.isnan(row.p) and row.reason == "values in 1 of the 2 ordered groups: not a trend"
    b = out["trend_means.csv"].query("metric == 'm2' and group == 'B'").iloc[0]
    assert b.n == 0 and np.isnan(b["mean"]) and np.isnan(b["sem"])


@pytest.mark.parametrize(
    "order, analyses, message",
    [
        (None, ["trend"], "--analysis trend needs --order"),
        ("A,B", ["pairs"], "--order is used only by --analysis trend"),
        ("A,Z", ["trend"], "--order Z: no such group"),
        ("A,A", ["trend"], "names a group twice"),
        ("A,B", ["trend"], "at least 3 groups"),
    ],
)
def test_resolve_order_refusals(order, analyses, message):
    with pytest.raises(ValueError, match=message):
        table_stats.resolve_order(order, analyses, ["A", "B", "C"])


def test_resolve_order():
    assert table_stats.resolve_order(" C, A ,B", ["trend"], ["A", "B", "C"]) == ["C", "A", "B"]
    assert table_stats.resolve_order(None, ["pairs"], ["A", "B"]) == []
    # Regression (N1): a group named with a comma was split in two and refused
    groups = ["4 h, early", "12 h", "24 h"]
    given = '"4 h, early", 12 h, 24 h'
    assert table_stats.resolve_order(given, ["trend"], groups) == groups


def test_every_analysis_writes_the_files_it_registers():
    d = _design(strata=("day",), factor="day", n_boot=20, order=("A", "B"))
    for func, files in table_stats.ANALYSES.values():
        assert tuple(func(d)) == files


def test_omnibus_is_the_librarys_and_pairs_of_three_groups_add_it():
    from fluorostats import stats_omnibus

    d = _design()
    assert len(d.groups) >= stats_omnibus.MIN_GROUPS
    got = table_stats.omnibus(d)["omnibus.csv"]
    pd.testing.assert_frame_equal(got, stats_omnibus.omnibus_table(d.df, d.metrics, "group"))
    assert table_stats.pairwise(d)["omnibus.csv"].equals(got)
    two = _design(_table(groups=("A", "B")))
    assert list(table_stats.pairwise(two)) == ["pairwise.csv"]
    with pytest.raises(ValueError, match="--analysis omnibus needs 3 or more groups"):
        table_stats.check_options(two.df, ["omnibus"], [], None, n_groups=2)


def test_a_trend_names_its_method_and_a_bound():
    # 10 groups of 5, perfectly ordered: too wide to count exactly even in a batch run
    wide = pd.DataFrame(
        {"group": np.repeat([f"g{i}" for i in range(10)], 5), "m1": np.arange(50.0), "m2": 1.0}
    )
    d = _design(wide, order=tuple(f"g{i}" for i in range(10)))
    rows = table_stats.trend(d)["trend.csv"]
    assert rows.loc[0, "test"] == table_stats.SPEARMAN_BOUND_TEST
    assert rows.loc[0, "p"] == pytest.approx(2 / (stats_trend.RESAMPLES + 1))
    # 7 groups of 4, ordered: a preview's permutation bound, the batch run's exact p
    seven = pd.DataFrame(
        {"group": np.repeat([f"g{i}" for i in range(7)], 4), "m1": np.arange(28.0), "m2": 1.0}
    )
    rows = table_stats.trend(_design(seven, order=tuple(f"g{i}" for i in range(7))))["trend.csv"]
    assert rows.loc[0, "test"] == table_stats.SPEARMAN_EXACT_TEST
    labellings = math.factorial(28) // math.factorial(4) ** 7
    assert rows.loc[0, "p"] == pytest.approx(2 / labellings, rel=1e-9)


def test_a_measure_missing_from_some_ordered_groups_is_no_trend_and_out_of_the_family():
    # Regression (corr M1): a measure measured in 2 of 4 ordered groups (a fit refused
    # at the late time points) was tested as a trend and counted in the BH family
    df = _table(groups=("A", "B", "C", "D"))
    df["m3"] = df["m1"].where(df["group"].isin(["A", "B"]))
    order = ("A", "B", "C", "D")
    full = table_stats.trend(Design(df, "group", list(order), ["m1", "m2", "m3"], order=order))
    alone = table_stats.trend(Design(df, "group", list(order), ["m1", "m2"], order=order))
    tab, ref = full["trend.csv"], alone["trend.csv"]
    m3 = tab[tab.metric == "m3"]
    assert m3.p.isna().all() and m3.q.isna().all() and m3.statistic.isna().all()
    assert set(m3.reason) == {"values in 2 of the 4 ordered groups: not a trend"}
    tested = tab[tab.metric != "m3"].reset_index(drop=True)
    assert list(tested.q) == list(ref.q)
    assert set(tab.correction) == set(ref.correction) == {"Benjamini-Hochberg FDR across 2 metrics"}


def test_summary_line():
    row = {"day": 1, "metric": "m1", "group_a": "A", "group_b": "B", "p": 0.01, "q": float("nan")}
    assert table_stats.summary_line(row, ["day"]) == "day=1 m1 A vs B: p=0.01"
    untested = {"metric": "m1", "group": "A", "mean": float("nan"), "reason": "n<2"}
    assert table_stats.summary_line(untested) == "m1 A: no value (not tested: n<2)"
    # Regression (corr L10): a p no random arrangement reached prints as a bound
    bound = {"metric": "m1", "H": 27.0, "p": 1e-5, "q": 2e-5, "p_is_upper_bound": True}
    assert table_stats.summary_line(bound) == "m1: H=27, p≤1e-05, q≤2e-05"


@pytest.mark.parametrize(
    ("analysis", "file"),
    [
        ("pairwise", "pairwise.csv"),
        ("omnibus", "omnibus.csv"),
        ("welch", "welch.csv"),
        ("stratified", "stratified.csv"),
        ("stratified", "stouffer.csv"),
        ("scheirer_ray_hare", "scheirer_ray_hare.csv"),
        ("trend", "trend.csv"),
    ],
)
def test_a_secondary_measure_is_corrected_apart_and_leaves_the_main_q_unchanged(analysis, file):
    # Regression (r13 walk-1 M-c): a trend side run corrected an analysis's secondary
    # measure together with the main ones, so the main measures' q depended on it
    df = _table()
    df["m3"] = df["m1"] * 2 + 1
    kw = {"strata": ("day",), "factor": "day", "order": ("A", "B", "C")}
    groups = ["A", "B", "C"]
    run = getattr(table_stats, analysis)
    both = run(Design(df, "group", groups, ["m1", "m2", "m3"], secondary=("m3", "x"), **kw))[file]
    alone = run(Design(df, "group", groups, ["m1", "m2"], **kw))[file]
    main, more = both[both.family == "main"], both[both.family == "secondary"]
    assert list(main.q) == pytest.approx(list(alone.q), nan_ok=True)
    assert set(more.metric) == {"m3"} and set(main.metric) == {"m1", "m2"}
    assert len(both) == len(main) + len(more)
    # one secondary measure per test (a trend's) is a single test, so not corrected
    assert all(
        ("secondary" in c or "switched-on" in c or c.startswith("none")) for c in more.correction
    )


@pytest.mark.parametrize(
    ("analysis", "file", "stat"),
    [
        ("pairwise", "pairwise.csv", "statistic"),
        ("omnibus", "omnibus.csv", "H"),
        ("welch", "welch.csv", "statistic"),
        ("stratified", "stratified.csv", "statistic"),
        ("stratified", "stouffer.csv", "z"),
        ("scheirer_ray_hare", "scheirer_ray_hare.csv", "H"),
        ("trend", "trend.csv", "statistic"),
    ],
)
@pytest.mark.parametrize("secondary", [(), ("twin",)])
def test_every_analysis_tests_a_twin_once(analysis, file, stat, secondary):
    # Regression (r15 correctness N4): a measure with the very values of one before it in
    # every row is the same test: not tested, its reason naming that one, and out of its
    # family (main or secondary), in every analysis's table alike
    df = _table()
    df["twin"] = df["m1"]
    kw = {"strata": ("day",), "factor": "day", "order": ("A", "B", "C"), "secondary": secondary}
    groups = ["A", "B", "C"]
    run = getattr(table_stats, analysis)
    out = run(Design(df, "group", groups, ["m1", "twin", "m2"], **kw))[file]
    alone = run(Design(df, "group", groups, ["m1", "m2"], **kw))[file]
    twin, rest = out[out.metric == "twin"], out[out.metric != "twin"]
    assert len(twin) and twin[["p", "q", stat]].isna().all().all()
    if "reason" in out:
        assert set(twin.reason) == {"same values as m1"}
    # the others' q are those of the run without the twin: it is not counted
    assert list(rest.q) == pytest.approx(list(alone.q), nan_ok=True)
    assert set(rest.correction) == set(alone.correction)


def test_a_secondary_measure_not_analysed_adds_no_family_column():
    d = Design(_table(), "group", ["A", "B", "C"], ["m1", "m2"], secondary=("m3",))
    assert d.apart == [] and d.family_columns() == []
    assert "family" not in table_stats.pairwise(d)["pairwise.csv"].columns


# ---------------------------------------------------------------------------
# a depth run's full-depth window over stacks of different depths
# ---------------------------------------------------------------------------


def _depth_table(depths=None) -> pd.DataFrame:
    """A depth run's per-stack table: A and B reach 480 µm, C reaches 499.2 µm (four
    z-steps deeper), every stack in 4.8 µm steps; both windows rise with the group."""
    depths = depths or {"A": 480.0, "B": 480.0, "C": 499.2}
    rows = [
        {
            "group": g,
            "role": "primary",
            "voxel_z_um": 4.8,
            "window_covered_um_full": depth,
            "auc_absolute_0_100um": 10.0 * gi + i,
            "auc_absolute_full": 100.0 * gi + depth + i,
        }
        for gi, (g, depth) in enumerate(depths.items())
        for i in range(5)
    ]
    return pd.DataFrame(rows)


def _depth_design(df: pd.DataFrame) -> Design:
    metrics = ["auc_absolute_0_100um", "auc_absolute_full"]
    return Design(df, "group", list(pd.unique(df["group"])), metrics)


def test_a_full_depth_pair_is_tested_only_over_stacks_of_one_depth():
    """The run's same-depth rule (`depth_contrasts.same_depth`), pair by pair: a side
    test of a full depth tests A vs B (one depth) and refuses the pairs with C, as the
    depth run does, out of the BH family (r14 walk-6 N2)."""
    out = table_stats.pairwise(_depth_design(_depth_table()))["pairwise.csv"]
    full = out[out["metric"] == "auc_absolute_full"].set_index(["group_a", "group_b"])
    assert full.loc[("A", "B"), "p"] == full.loc[("A", "B"), "p"]
    assert full.loc[("A", "B"), "reason"] == ""
    for pair in (("A", "C"), ("B", "C")):
        assert np.isnan(full.loc[pair, "p"]) and np.isnan(full.loc[pair, "statistic"])
        assert full.loc[pair, "reason"] == table_stats.DEPTHS_DIFFER
    # the fixed window compares across every stack: all its pairs tested
    assert out[out["metric"] == "auc_absolute_0_100um"]["p"].notna().all()
    assert set(out["correction"]) == {"Benjamini-Hochberg FDR across 4 metric x group-pair tests"}


def test_a_full_depth_across_all_groups_is_refused_when_depths_differ():
    """The test across all groups of a full depth over stacks of different depths is
    refused, as the depth run's omnibus.csv refuses it; the fixed window is tested."""
    out = table_stats.omnibus(_depth_design(_depth_table()))[report.OMNIBUS_FILE]
    by = out.set_index("metric")
    assert np.isnan(by.loc["auc_absolute_full", "p"])
    assert table_stats.DEPTHS_DIFFER in by.loc["auc_absolute_full", "reason"]
    assert by.loc["auc_absolute_0_100um", "p"] == by.loc["auc_absolute_0_100um", "p"]


def test_welch_refuses_a_full_depth_pair_of_different_depths():
    out = table_stats.welch(_depth_design(_depth_table()))["welch.csv"]
    full = out[out["metric"] == "auc_absolute_full"].set_index(["group_a", "group_b"])
    assert full.loc[("A", "B"), "p"] == full.loc[("A", "B"), "p"]
    assert np.isnan(full.loc[("A", "C"), "p"])
    assert np.isnan(full.loc[("A", "C"), "mean_difference"])
    assert full.loc[("A", "C"), "reason"] == table_stats.DEPTHS_DIFFER


def test_stacks_of_one_depth_test_every_full_depth_pair():
    """Within one z-step every stack is one depth: nothing refused, the table as before."""
    df = _depth_table({"A": 480.0, "B": 475.2, "C": 480.0})
    out = table_stats.pairwise(_depth_design(df))["pairwise.csv"]
    assert out["p"].notna().all() and set(out["reason"]) == {""}
    assert table_stats.depths_differ(df, "auc_absolute_full") is False


def test_depths_differ_reads_only_a_full_depth_with_its_depth_column():
    df = _depth_table()
    assert table_stats.depths_differ(df, "auc_absolute_full") is True
    assert table_stats.depths_differ(df, "auc_absolute_0_100um") is False
    no_depth = df.drop(columns="window_covered_um_full")
    assert table_stats.depths_differ(no_depth, "auc_absolute_full") is False
    # an unknown z-step: the 1 % rule alone (19.2 µm of 499.2 is more than 1 %)
    assert table_stats.depths_differ(df.drop(columns="voxel_z_um"), "auc_absolute_full") is True
    # a stack with no value of the measure is not one of its stacks
    unvalued = df.assign(auc_absolute_full=df["auc_absolute_full"].where(df["group"] != "C"))
    assert table_stats.depths_differ(unvalued, "auc_absolute_full") is False

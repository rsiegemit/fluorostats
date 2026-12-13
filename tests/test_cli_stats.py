"""Tests for the stats and power commands (fluorostats.cli_stats): outputs, printed
lines, refusals, output-folder ownership and determinism."""

from __future__ import annotations

import json

import click

import numpy as np
import pandas as pd
import pytest
from click.testing import CliRunner

from fluorostats import cli_stats, report, stats, stats_trend
from fluorostats.cli import cli


@pytest.fixture
def table(tmp_path):
    rng = np.random.default_rng(0)
    rows = [
        {
            "group": g,
            "stack": f"{g}{i}",
            "day": i % 2,
            "m1": rng.normal(gi, 0.5),
            "m2": rng.normal(),
        }
        for gi, g in enumerate(("A", "B", "C"))
        for i in range(6)
    ]
    path = tmp_path / "per_stack.csv"
    pd.DataFrame(rows).to_csv(path, index=False)
    return path


def _run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


@pytest.mark.parametrize("cmd", ["stats", "power"])
def test_help(cmd):
    res = _run(cmd, "--help")
    assert res.exit_code == 0
    for opt in ("--output", "--group", "--metric", "--where", "--seed", "--overwrite"):
        assert opt in res.output


def test_stats_all_analyses_write_tables_lines_and_record(table, tmp_path):
    out = tmp_path / "out"
    args = ["stats", table, "--output", out, "--n-boot", 50, "--seed", 3]
    for a in ("pairs", "welch", "stratified", "srh", "bootstrap", "trend", "pairs"):
        args += ["--analysis", a]
    res = _run(*args, "--stratum", "day", "--factor", "day", "--order", "C,A,B")
    assert res.exit_code == 0, res.output
    assert sorted(p.name for p in out.iterdir()) == sorted(cli_stats.STATS_OUTPUTS)
    pairs = pd.read_csv(out / "pairwise.csv")
    a = pd.read_csv(table)
    mw = stats.mann_whitney(a.loc[a.group == "A", "m1"], a.loc[a.group == "B", "m1"])
    assert pairs.loc[0, "p"] == pytest.approx(mw["p"], rel=1e-15)
    assert "  [pairs] m1 A vs B: statistic=" in res.output
    assert "  [stratified] day=0 m1 A vs B:" in res.output
    assert "  [srh] m1 group:" in res.output
    assert res.output.count("  [pairs] ") == 6  # --analysis pairs twice runs once
    config = json.loads((out / "run_config.json").read_text())
    assert config["tool"] == "stats" and config["status"] == "complete"
    assert config["analyses"] == ["pairs", "welch", "stratified", "srh", "bootstrap", "trend"]
    assert config["metrics"] == ["m1", "m2"] and config["groups"] == ["A", "B", "C"]
    assert (config["seed"], config["n_boot"], config["strata"]) == (3, 50, ["day"])
    assert config["files_read"]["table"] == str(table.resolve())
    assert config["order"] == ["C", "A", "B"]
    assert "  [trend] m1: statistic=" in res.output
    assert set(pd.read_csv(out / "trend.csv")["order"]) == {"C < A < B"}


def test_stats_records_the_mann_whitney_method_the_environment_sets(table, tmp_path, monkeypatch):
    # Regression (cycle engine #3): FLUOROSTATS_MWU_METHOD changed every p with no record.
    monkeypatch.setitem(stats._MWU_DEFAULT, "method", "exact")  # the CLI sets it: put back
    monkeypatch.setenv(stats.MWU_METHOD_ENV, "scipy")
    assert _run("stats", table, "--output", tmp_path / "s").exit_code == 0
    assert json.loads((tmp_path / "s" / "run_config.json").read_text())["mwu_method"] == "scipy"
    monkeypatch.setenv(stats.MWU_METHOD_ENV, "")
    assert _run("stats", table, "--output", tmp_path / "e").exit_code == 0
    assert "mwu_method" not in json.loads((tmp_path / "e" / "run_config.json").read_text())
    monkeypatch.setenv(stats.MWU_METHOD_ENV, "asymptotic")
    res = _run("stats", table, "--output", tmp_path / "x")
    assert res.exit_code == 2 and "FLUOROSTATS_MWU_METHOD: Mann–Whitney method" in res.output


def test_stats_records_no_order_without_trend(table, tmp_path):
    res = _run("stats", table, "--output", tmp_path / "o")
    assert res.exit_code == 0, res.output
    record = json.loads((tmp_path / "o" / "run_config.json").read_text())
    assert "order" not in record and "secondary" not in record


def test_stats_secondary_corrects_a_measure_apart_and_records_it(table, tmp_path):
    out = tmp_path / "o"
    args = ["--analysis", "trend", "--order", "A,B,C", "--secondary", "m2", "--secondary", "zz"]
    res = _run("stats", table, "--output", out, *args)
    assert res.exit_code == 0, res.output
    assert json.loads((out / "run_config.json").read_text())["secondary"] == ["m2"]
    trend = pd.read_csv(out / "trend.csv")
    assert dict(zip(trend.metric, trend.family)) == {"day": "main", "m1": "main", "m2": "secondary"}


def test_stats_tests_three_groups_across_all_of_them_and_refuses_two(table, tmp_path):
    from fluorostats import stats_omnibus

    res = _run("stats", table, "--output", tmp_path / "o")  # the default: pairs
    assert res.exit_code == 0, res.output
    got = pd.read_csv(tmp_path / "o" / "omnibus.csv")
    a = pd.read_csv(table)
    kw = stats_omnibus.kruskal_wallis([a.loc[a.group == g, "m1"] for g in "ABC"])
    assert got.set_index("metric").loc["m1", "p"] == pytest.approx(kw["p"])
    assert "  [omnibus] m1: H=" in res.output
    only = _run("stats", table, "--output", tmp_path / "k", "--analysis", "omnibus")
    assert only.exit_code == 0 and (tmp_path / "k" / "omnibus.csv").is_file()
    assert not (tmp_path / "k" / "pairwise.csv").exists()
    two = _run(
        "stats", table, "--output", tmp_path / "t", "--analysis", "omnibus", "--where", "group!=C"
    )
    assert two.exit_code != 0 and "--analysis omnibus needs 3 or more groups" in two.output


def test_stats_trend_refuses_an_unknown_group(table, tmp_path):
    res = _run("stats", table, "--output", tmp_path / "o", "--analysis", "trend", "--order", "A,Z")
    assert res.exit_code == 1 and "--order Z: no such group" in res.output


def _with_fit(table, rejected):
    """The table with a validity column ``ok``: 0 on the rows ``rejected`` picks."""
    df = pd.read_csv(table)
    df["ok"] = (~rejected(df)).astype(int)
    df.to_csv(table, index=False)
    return df


def test_stats_measure_where_filters_one_measure_only(table, tmp_path):
    # m1's value is rejected in all of C and one row of A; m2 keeps every row
    df = _with_fit(table, lambda d: (d.group == "C") | (d["stack"] == "A0"))
    out = tmp_path / "o"
    args = ["stats", table, "--output", out, "--analysis", "trend", "--order", "A,B,C"]
    res = _run(*args, "--metric", "m1", "--metric", "m2", "--measure-where", "m1:ok=1")
    assert res.exit_code == 0, res.output
    trend = pd.read_csv(out / "trend.csv").groupby("metric").first()
    assert trend.loc["m1", "n"] == 11 and trend.loc["m1", "n_groups"] == 2
    assert trend.loc["m2", "n"] == 18 and trend.loc["m2", "n_groups"] == 3
    # each metric's order is the groups its test ran on
    assert (trend.loc["m1", "order"], trend.loc["m2", "order"]) == ("A < B", "A < B < C")
    # m1 has values in 2 of the 3 ordered groups: not a trend, not tested (corr M1)
    assert np.isnan(trend.loc["m1", "p"]) and np.isnan(trend.loc["m1", "statistic"])
    assert trend.loc["m1", "reason"] == "values in 2 of the 3 ordered groups: not a trend"
    ref = stats_trend.spearman_trend([df.loc[df.group == g, "m2"] for g in "ABC"])
    assert trend.loc["m2", "statistic"] == pytest.approx(ref["rho"])
    config = json.loads((out / "run_config.json").read_text())
    assert config["measure_where"] == ["m1:ok=1"]
    plain = _run("stats", table, "--output", tmp_path / "p", "--metric", "m1")
    assert "measure_where" not in json.loads((tmp_path / "p" / "run_config.json").read_text())
    assert plain.exit_code == 0
    # != keeps the rows that differ
    res = _run(
        *args[:2], "--output", tmp_path / "d", "--metric", "m1", "--measure-where", "m1:ok!=0"
    )
    assert res.exit_code == 0, res.output


@pytest.mark.parametrize(
    "spec,message",
    [
        ("ok=1", "write it as METRIC:COLUMN=VALUE"),
        ("m1:ok", "write it as METRIC:COLUMN=VALUE"),
        ("m1:nope=1", "nope"),
        ("nope:ok=1", "nope"),
    ],
)
def test_stats_measure_where_refusals(table, tmp_path, spec, message):
    _with_fit(table, lambda d: d["stack"] == "A0")
    res = _run("stats", table, "--output", tmp_path / "o", "--measure-where", spec)
    assert res.exit_code == 1 and message in res.output, res.output


def test_stats_trend_leaves_out_groups_the_filter_empties(table, tmp_path):
    _with_fit(table, lambda d: d.group == "C")
    args = ["stats", table, "--analysis", "trend", "--where", "ok=1"]
    res = _run(*args, "--output", tmp_path / "o", "--order", "A,C,B")
    assert "C has no rows after --where and is left out of --order" in res.output
    # two groups left are their comparison, not a trend (`stats_trend.MIN_GROUPS`)
    assert res.exit_code == 1 and "--order needs at least 3 groups" in res.output
    res = _run(*args, "--output", tmp_path / "u", "--order", "A,Z,B")
    assert res.exit_code == 1 and "--order Z: no such group" in res.output
    out = CliRunner().invoke(
        click.command()(lambda: cli_stats._emptied(table, "group", ["A"], "A,B,C"))
    )
    assert "B and C have no rows after --where and are left out of --order" in out.output


def _run_table(tmp_path, contrast_rows):
    """A run's own per-stack table: A's last stack is aux and B's first λ fit rejected."""
    run = tmp_path / "run"
    run.mkdir()
    rows = [
        {"group": g, "stack": f"{g}{i}", "role": "aux" if (g, i) == ("A", 5) else "primary",
         "auc": gi + 0.1 * i, "lambda_um": 50.0 * gi + i,
         "lambda_fit_ok": int((g, i) != ("B", 0))}
        for gi, g in enumerate("AB")
        for i in range(6)
    ]  # fmt: skip
    pd.DataFrame(rows).to_csv(run / "auc_per_stack.csv", index=False)
    (run / "run_config.json").write_text(json.dumps({"tool": "depth", **contrast_rows}))
    return run / "auc_per_stack.csv"


def test_stats_on_a_runs_own_table_tests_the_rows_its_contrasts_tested(tmp_path):
    # cycle orch #4: stats tested the aux stack and the rejected fit the run left out
    rows = report.contrast_rows(
        "auc_per_stack.csv", [report.PRIMARY_ROWS], ["lambda_um:lambda_fit_ok=1"]
    )
    table = _run_table(tmp_path, rows)
    res = _run("stats", table, "--output", tmp_path / "o")
    assert res.exit_code == 0, res.output
    assert "--where role=primary, --measure-where lambda_um:lambda_fit_ok=1" in res.output
    pairs = pd.read_csv(tmp_path / "o" / "pairwise.csv").set_index("metric")
    assert (pairs.loc["auc", "n_a"], pairs.loc["auc", "n_b"]) == (5, 6)
    assert (pairs.loc["lambda_um", "n_a"], pairs.loc["lambda_um", "n_b"]) == (5, 5)
    config = json.loads((tmp_path / "o" / "run_config.json").read_text())
    assert config["where"] == ["role=primary"]
    assert config["measure_where"] == ["lambda_um:lambda_fit_ok=1"]
    assert config["rows_from"] == str((table.parent / "run_config.json").resolve())
    # a filter given by hand is used as given; the other still defaults to the run's
    res = _run("stats", table, "--output", tmp_path / "w", "--where", "role!=x")
    pairs = pd.read_csv(tmp_path / "w" / "pairwise.csv").set_index("metric")
    assert (pairs.loc["auc", "n_a"], pairs.loc["lambda_um", "n_b"]) == (6, 5)


@pytest.mark.parametrize(
    "record",
    [{}, {"contrast_rows": {"table": "other.csv", "where": ["role=primary"]}}, None],
)
def test_stats_on_another_table_takes_every_row(tmp_path, record):
    table = _run_table(tmp_path, record or {})
    if record is None:
        (table.parent / "run_config.json").write_text("[not json")
    res = _run("stats", table, "--output", tmp_path / "o")
    assert res.exit_code == 0 and "contrasts tested" not in res.output, res.output
    pairs = pd.read_csv(tmp_path / "o" / "pairwise.csv").set_index("metric")
    assert (pairs.loc["auc", "n_a"], pairs.loc["lambda_um", "n_b"]) == (6, 6)
    assert "rows_from" not in json.loads((tmp_path / "o" / "run_config.json").read_text())


def test_stats_help_says_to_filter_lambda():
    assert "lambda_fit_ok" in _run("stats", "--help").output


def test_stats_is_deterministic(table, tmp_path):
    for out in ("o1", "o2"):
        res = _run(
            "stats",
            table,
            "--output",
            tmp_path / out,
            "--analysis",
            "bootstrap",
            "--n-boot",
            40,
            "--metric",
            "m1",
        )
        assert res.exit_code == 0, res.output
    for f in ("bootstrap_fold_change.csv", "bootstrap_mean.csv"):
        assert (tmp_path / "o1" / f).read_bytes() == (tmp_path / "o2" / f).read_bytes()


def test_every_where_option_is_the_one_definition():
    """--where is `cli_options.where_option` wherever a command takes it: the same name,
    metavar and repeatability, its help differing only in the verb."""
    from fluorostats import cli_options

    wheres = {
        name: next(p for p in cmd.params if p.name == "where")
        for name, cmd in cli.commands.items()
        if any(p.name == "where" for p in cmd.params)
    }
    assert {"stats", "figure"} <= set(wheres)
    shared = next(p for p in click_params(cli_options.where_option("Use")) if p.name == "where")
    for name, p in wheres.items():
        assert (p.opts, p.multiple, p.metavar) == (shared.opts, True, shared.metavar), name
        assert p.help.split(" only rows")[1].startswith(" whose COLUMN equals VALUE (repeatable")


def click_params(decorator):
    """The parameters a click option decorator adds to a command."""
    import click

    return decorator(click.command()(lambda **_: None)).params


def test_stats_where_and_unlabelled_rows(table, tmp_path):
    df = pd.read_csv(table)
    df.loc[0, "group"] = None
    df.to_csv(table, index=False)
    res = _run("stats", table, "--output", tmp_path / "o", "--where", "day=1", "--metric", "m1")
    assert res.exit_code == 0, res.output
    assert "9 rows in 3 groups of 'group': A, B, C" in res.output
    res = _run("stats", table, "--output", tmp_path / "o2")
    assert "Left out 1 row(s) with no group label" in res.output


@pytest.mark.parametrize(
    "args,message",
    [
        (["--group", "stack", "--where", "stack=A0"], "has 1 group(s) (A0)"),
        (["--metric", "stack"], "--metric stack: not numeric"),
        (["--analysis", "srh"], "needs --factor"),
    ],
)
def test_stats_refusals(table, tmp_path, args, message):
    res = _run("stats", table, "--output", tmp_path / "o", *args)
    assert res.exit_code == 1
    assert message in res.output
    assert not (tmp_path / "o").exists()


def test_stats_output_folder_ownership(table, tmp_path):
    out = tmp_path / "o"
    out.mkdir()
    (out / "pairwise.csv").write_text("mine")
    res = _run("stats", table, "--output", out)
    assert res.exit_code == 1 and "would replace files it did not write" in res.output
    assert (out / "pairwise.csv").read_text() == "mine"
    with pytest.warns(RuntimeWarning, match="replacing pairwise.csv"):
        assert _run("stats", table, "--output", out, "--overwrite").exit_code == 0
    # a rerun replaces its own files and names the ones it did not write again
    assert _run("stats", table, "--output", out, "--analysis", "welch").exit_code == 0
    res = _run("stats", table, "--output", out, "--analysis", "pairs")
    assert res.exit_code == 0
    assert "Removed stale" in res.output and "welch.csv" in res.output


def test_stats_refuses_a_table_it_would_overwrite(table, tmp_path):
    out = tmp_path / "o"
    assert _run("stats", table, "--output", out).exit_code == 0
    res = _run("stats", out / "pairwise.csv", "--output", out, "--group", "group_a")
    assert res.exit_code == 1 and "is a file this command writes" in res.output


def test_power_writes_curve_summary_figure_and_record(table, tmp_path):
    out = tmp_path / "p"
    res = _run(
        "power",
        table,
        "--output",
        out,
        "--reference",
        "A",
        "--metric",
        "m1",
        "--metric",
        "m2",
        "--ns",
        "3,6",
        "--n-boot",
        30,
        "--fdr",
        "--target",
        0.5,
    )
    assert res.exit_code == 0, res.output
    curve = pd.read_csv(out / "power_curve.csv")
    assert len(curve) == 2 * 2 * 2
    assert "  [B vs A] m1 n=3: power=" in res.output
    summary = pd.read_csv(out / "power_summary.csv")
    assert list(summary["metric"]) == ["m1", "m2", "m1", "m2"]
    assert "m1 (C vs A): power 0.5 n=" in res.output
    assert (out / "power_curve.png").stat().st_size > 0
    config = json.loads((out / "run_config.json").read_text())
    assert config["tool"] == "power" and config["fdr"] is True and config["ns"] == "3,6"
    assert config["reference"] == "A"


def test_power_two_groups_and_target_not_reached(table, tmp_path):
    out = tmp_path / "p"
    res = _run(
        "power",
        table,
        "--output",
        out,
        "--where",
        "day=0",
        "--group",
        "group",
        "--metric",
        "m2",
        "--ns",
        "3",
        "--n-boot",
        20,
        "--target",
        0.99,
        "--reference",
        "A",
    )
    assert res.exit_code == 0, res.output
    assert "m2 (B vs A): power 0.99 not reached" in res.output


@pytest.mark.parametrize(
    "args,message",
    [
        ([], "name the --reference group"),
        (["--reference", "A", "--ns", "1"], "at least 2"),
        (["--reference", "A", "--where", "stack=A0"], "has 1 group(s)"),
    ],
)
def test_power_refusals(table, tmp_path, args, message):
    res = _run("power", table, "--output", tmp_path / "p", *args)
    assert res.exit_code == 1 and message in res.output
    assert not (tmp_path / "p").exists()


def test_power_refuses_a_too_small_pilot_before_claiming_the_folder(table, tmp_path):
    df = pd.read_csv(table)
    df.loc[df["group"] == "B", "m2"] = np.nan
    df.to_csv(table, index=False)
    res = _run("power", table, "--output", tmp_path / "p", "--reference", "A")
    assert res.exit_code == 1 and "group 'B' has fewer than 2 measured values of m2" in res.output
    assert not (tmp_path / "p").exists()


@pytest.mark.parametrize("codec", ["utf-16-le", "utf-16-be"])
@pytest.mark.parametrize("sep", [",", "\t"])
def test_stats_reads_a_utf16_table_as_its_utf8_twin(table, tmp_path, codec, sep):
    # a UTF-16 table Excel saves (byte-order mark first) gives the same tests as the same table in UTF-8
    bom = b"\xff\xfe" if codec == "utf-16-le" else b"\xfe\xff"
    twin = tmp_path / "excel.csv"
    twin.write_bytes(bom + pd.read_csv(table).to_csv(index=False, sep=sep).encode(codec))
    for path, out in ((table, tmp_path / "a"), (twin, tmp_path / "b")):
        res = _run("stats", path, "--output", out, "--metric", "m1", "--seed", 1)
        assert res.exit_code == 0, res.output
    pd.testing.assert_frame_equal(
        pd.read_csv(tmp_path / "a" / "pairwise.csv"), pd.read_csv(tmp_path / "b" / "pairwise.csv")
    )

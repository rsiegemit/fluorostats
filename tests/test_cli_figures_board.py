"""``fluorostats figure`` drawing what the GUI's board draws: --where, --center mean,
--percent and the axis titles the GUI sends."""

from __future__ import annotations

import json

import pandas as pd
import pytest
from click.testing import CliRunner

from fluorostats import pubfig, stats_plots
from fluorostats.cli import cli


def run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


def test_figure_draws_what_the_board_draws_with_where_mean_and_percent(tmp_path, monkeypatch):
    # Regression (A1): the figure sheet's PDF drew extra fields as samples, a median bar,
    # fractions and the raw column name; the board draws primaries, their mean, in %.
    table = tmp_path / "per_stack.csv"
    pd.DataFrame(
        {
            "group": ["A", "A", "A", "B", "B"],
            "role": ["primary", "primary", "aux", "primary", "primary"],
            "valid": [True, True, True, True, False],
            "volume_fraction": [0.1, 0.2, 0.9, 0.3, 0.5],
        }
    ).to_csv(table, index=False)
    drawn = []
    real = stats_plots.condition_strip
    monkeypatch.setattr(
        stats_plots,
        "condition_strip",
        lambda df, *a, **k: drawn.append((df, k)) or real(df, *a, **k),
    )
    metric = ["--metric", "volume_fraction", "--group", "group"]
    board = ["--where", "role=primary", "--where", "valid!=False", "--center", "mean", "--percent"]
    axes = ["--xlabel", "Condition", "--ylabel", "Volume fraction (%)"]
    res = run("figure", "strip", table, "--output", tmp_path / "f", *metric, *board, *axes)
    assert res.exit_code == 0, res.output
    df, kwargs = drawn[0]
    # the same data as the board's panel: the valid primaries, as percentages
    means = df.groupby("group")["volume_fraction"].mean().to_dict()
    assert means == pytest.approx({"A": 15.0, "B": 30.0})
    assert kwargs["center"] == "mean"
    svg = (tmp_path / "f" / "strip_volume_fraction.svg").read_text()
    assert "Volume fraction (%)" in svg and "Condition" in svg
    config = json.loads((tmp_path / "f" / "run_config.json").read_text())
    assert config["where"] == ["role=primary", "valid!=False"]
    assert config["options"]["percent"] is True
    box = run("figure", "box", table, "--output", tmp_path / "b", *metric, "--percent", *axes)
    assert box.exit_code == 0, box.output
    assert "Condition" in (tmp_path / "b" / "box_volume_fraction.svg").read_text()
    bad = run("figure", "strip", table, "--output", tmp_path / "x", *metric, "--where", "role")
    assert bad.exit_code == 2 and "write it as COLUMN=VALUE" in bad.output
    no = run("figure", "box", table, "--output", tmp_path / "y", *metric, "--center", "mean")
    assert no.exit_code == 2 and "figure box does not take --center" in no.output


def test_condition_strip_draws_the_mean_when_asked():
    pubfig.apply_style("house")
    df = pd.DataFrame({"g": ["A"] * 3, "v": [1.0, 2.0, 6.0]})
    assert stats_plots.condition_strip(df, "g", "v", center="mean").lines[0].get_ydata()[0] == 3.0
    assert stats_plots.condition_strip(df, "g", "v").lines[0].get_ydata()[0] == 2.0

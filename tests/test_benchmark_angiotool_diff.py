"""The paired fluorostats-vs-AngioTool comparison on REAVER (benchmarks/producers/b4_reaver_angiotool_diff.py)."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks" / "producers"))
import b4_reaver_angiotool_diff as producer  # noqa: E402


def _per_image() -> pd.DataFrame:
    gt = [0.1, 0.2, 0.3, 0.4]
    return pd.DataFrame(
        {
            "manual_GT": gt,
            "fluorostats": [g + d for g, d in zip(gt, [0.05, -0.1, 0.0, 0.02])],
            "AngioTool": [g + d for g, d in zip(gt, [-0.1, 0.1, 0.05, 0.0])],
        }
    )


def test_the_row_is_the_mean_of_the_paired_absolute_error_differences():
    row = producer.paired_error_difference(_per_image())
    # errors 0.05 0.10 0.00 0.02 against 0.10 0.10 0.05 0.00
    assert row["comparison"] == "fluorostats - AngioTool"
    assert row["n_images"] == 4
    assert row["MAE_fluorostats"] == pytest.approx(0.0425)
    assert row["MAE_AngioTool"] == pytest.approx(0.0625)
    assert row["mean_diff"] == pytest.approx(-0.02)
    assert row["CI_low"] <= row["mean_diff"] <= row["CI_high"]


def test_the_interval_is_the_same_on_every_run_and_in_any_row_order():
    frame = _per_image()
    first = producer.paired_error_difference(frame)
    assert producer.paired_error_difference(frame) == first
    assert producer.paired_error_difference(frame.iloc[::-1]) == first


def test_the_committed_table_is_the_producers_output_on_the_committed_per_image_table():
    results = Path(__file__).parents[1] / "benchmarks" / "results"
    per_image = pd.read_csv(results / "b4_reaver_ranking_perimage.csv")
    committed = pd.read_csv(results / "b4_reaver_angiotool_diff.csv").iloc[0]
    expected = producer.paired_error_difference(per_image)
    assert committed.comparison == expected["comparison"]
    assert committed.n_images == expected["n_images"] == 36
    for column in ("MAE_fluorostats", "MAE_AngioTool", "mean_diff", "CI_low", "CI_high"):
        assert committed[column] == pytest.approx(expected[column], rel=1e-9)

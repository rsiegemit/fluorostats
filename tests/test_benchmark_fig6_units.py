"""The hydrogel unit of each Figure 6 stack (benchmarks/producers/fig6_units.py)."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks" / "producers"))
import fig6_units  # noqa: E402

RESULTS = Path(__file__).parents[1] / "benchmarks" / "results"


@pytest.mark.parametrize(
    "stack, hydrogel",
    [
        ("4h #1", "4h-H1"),
        ("4h #7", "4h-H?"),
        ("72h #2", "72h-H2"),
        ("72h #3", "72h-H2"),
        ("72h #4", "72h-H4"),
        ("Day1 #7", "Day1-H?"),
        ("Day5 #6", "Day5-H6"),
    ],
)
def test_each_stack_maps_to_its_hydrogel(stack, hydrogel):
    assert fig6_units.unit(stack) == hydrogel


def test_regions_of_one_hydrogel_are_averaged_and_unassigned_ones_dropped():
    df = pd.DataFrame(
        {
            "group": ["72h"] * 3 + ["4h"] * 2,
            "stack": ["72h #2", "72h #3", "72h #4", "4h #1", "4h #7"],
            "auc": [1.0, 3.0, 5.0, 7.0, 100.0],
            "label": list("abcde"),
        }
    )
    h = fig6_units.per_hydrogel(df)
    assert h.unit.tolist() == ["72h-H2", "72h-H4", "4h-H1"]
    assert h.auc.tolist() == [2.0, 5.0, 7.0]
    assert h.n_regions.tolist() == [2, 1, 1]
    assert "label" not in h


def test_add_unit_puts_the_column_after_stack_once():
    df = pd.DataFrame({"group": ["4h"], "stack": ["4h #2"], "x": [1.0]})
    twice = fig6_units.add_unit(fig6_units.add_unit(df))
    assert twice.columns.tolist() == ["group", "stack", "unit", "x"]


@pytest.mark.parametrize("stem", ["fig6_depth_auc_per_stack", "fig6_viability_per_stack"])
def test_the_committed_tables_have_six_hydrogels_per_group(stem):
    df = pd.read_csv(RESULTS / f"{stem}.csv")
    df = df[df.role.fillna("primary") == "primary"]
    assert (df["unit"] == df["stack"].map(fig6_units.unit)).all()
    assert (fig6_units.per_hydrogel(df).groupby("group").size() == 6).all()


@pytest.mark.parametrize(
    "unit, n, printed",
    [
        ("hydrogel", 24, ["rho = 0.904", "U = 0, p = 0.0022", "5.66 -> 34.65%"]),
        ("stack", 26, ["rho = 0.913", "p = 0.0012", "(per stack)"]),
    ],
)
def test_figure_6_counts_and_tests_over_its_unit(unit, n, printed):
    sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks"))
    import fig6_applications

    d = fig6_applications.load(unit)
    assert len(d["auc"]) == n
    caption = fig6_applications.caption_text(d)
    assert all(s in caption for s in printed), caption

"""One rule of a dose or time series for the command line's figures and the interface:
natural_order.ordered_series reads the cases the interface's orderedSeries reads
(gui/src/features/commands/commandModel.test.ts)."""

from __future__ import annotations

import json
from pathlib import Path

from fluorostats import natural_order

CASES = json.loads(
    (Path(__file__).parent / "ordered_series_cases.json").read_text(encoding="utf-8")
)["cases"]


def test_the_command_line_calls_the_same_names_a_series_as_the_interface():
    # Regression: names the board drew as a series (a ramp) were not one in the saved
    # figures, so one condition had two colours
    assert len(CASES) >= 20
    for case in CASES:
        got = natural_order.ordered_series(case["names"], case["control"])
        assert got == case["series"], case["names"]


def test_a_names_quantities_are_read_as_the_interface_reads_them():
    q = natural_order.quantities_in
    assert q("Gel B 1.5%") == [("percent", 1.5)]
    assert q("KO1 batch 3 P001") == []  # a clone, a batch, an identifier
    assert q("Day 3") == [("time", 72.0)]
    assert q("t=-5") == [("plain", -5.0)]  # a sign where it cannot be a separator
    assert q("1-2") == [("plain", 1.0), ("plain", 2.0)]  # a hyphen between numbers separates
    assert q("Agar 0,5") == [("plain", 0.5)]
    assert q("Cond 3") == []
    assert q("pH 7") == [("plain", 7.0)]
    assert q("１０ nM") == [("concentration", q("10 nM")[0][1])]

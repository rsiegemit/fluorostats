"""The default reading order of condition names in figures (`natural_order`)."""

import json
from pathlib import Path

import pytest

from fluorostats.natural_order import natural_key, natural_sorted


@pytest.mark.parametrize(
    "names, expected",
    [
        (["1", "10", "100", "2"], ["1", "2", "10", "100"]),
        (["Cond 1", "Cond 10", "Cond 2"], ["Cond 1", "Cond 2", "Cond 10"]),
        (["0 nM", "1 µM", "10 nM", "10 µM"], ["0 nM", "10 nM", "1 µM", "10 µM"]),
        (["t=0", "t=1d", "t=2h", "t=30min"], ["t=0", "t=30min", "t=2h", "t=1d"]),
        (["4°C", "-20°C", "37°C"], ["-20°C", "4°C", "37°C"]),
        (["1e-1", "1e-3", "1e-2"], ["1e-3", "1e-2", "1e-1"]),
        # a hyphen inside a name is not a sign; case is ignored
        (["wt", "KO-1", "KO1", "KO2"], ["KO1", "KO2", "KO-1", "wt"]),
        # names of no common unit keep their reading order
        (["Sample B", "12h", "Sample A", "4h"], ["4h", "12h", "Sample A", "Sample B"]),
        (["1 mM", "5 M", "100 µM"], ["100 µM", "1 mM", "5 M"]),
        # a metre is not a molar unit: reading order
        (["2 mm", "10 m"], ["2 mm", "10 m"]),
        (["0", "1", "2"], ["0", "1", "2"]),
        # a decimal comma is a decimal point, an underscore a space (r15 quant walk S15)
        (["dose 0,5 a", "Dose_1 a", "dose 0.1 a"], ["dose 0.1 a", "dose 0,5 a", "Dose_1 a"]),
        (["dose 0,5µM", "Dose_1uM", "dose 0.1 µM"], ["dose 0.1 µM", "dose 0,5µM", "Dose_1uM"]),
        ([], []),
    ],
)
def test_reading_order(names, expected):
    assert natural_sorted(names) == expected


def test_greek_letters_spelled_out_follow_the_alphabet():
    # Regression (ood P42): Alpha, Beta, Delta, Epsilon, Gamma (English reading order)
    names = ["Epsilon", "gamma", "Omega", "Beta", "Alpha", "Delta", "Sigma 2", "Sigma 10", "Rho"]
    assert natural_sorted(names) == [
        "Alpha", "Beta", "gamma", "Delta", "Epsilon", "Rho", "Sigma 2", "Sigma 10", "Omega"
    ]  # fmt: skip
    assert natural_sorted(["Gamma cells", "Alpha cells"]) == ["Alpha cells", "Gamma cells"]
    # a word holding a letter's name is not a letter; an all-capital short one is an
    # abbreviation (PI, propidium iodide), read as written
    assert natural_sorted(["Alphabet", "Betamax"]) == ["Alphabet", "Betamax"]
    assert natural_sorted(["PI", "MU", "Calcein"]) == ["Calcein", "MU", "PI"]


def test_key_reads_numbers_by_value_and_text_without_case():
    assert natural_key("Day 2") < natural_key("day 14")
    assert natural_key("−3") < natural_key("1")


def test_the_command_line_orders_every_shared_unit_series_as_the_interface_does():
    # the interface's units.test.ts checks the same series with commandModel.trendOrder

    cases = json.loads((Path(__file__).parent / "units_cases.json").read_text(encoding="utf-8"))
    for series in cases["series"]:
        assert natural_sorted(reversed(series)) == series
        assert natural_sorted(sorted(series)) == series
    from fluorostats.natural_order import quantities_in

    assert [quantities_in(n) for n in cases["labels"]] == [[]] * len(cases["labels"])


def test_a_time_word_before_a_number_makes_it_a_time():
    from fluorostats.natural_order import _quantity

    assert _quantity("Day 3") == ("time", 72.0)
    assert _quantity("week_2") == ("time", 336.0)
    assert _quantity("Glass day 1") == ("time", 24.0)
    # glued to its word, or a word that is no time, it is a label's number
    assert _quantity("Day3") is None and _quantity("Gel 3") is None


def test_quant_plots_put_conditions_a_given_order_leaves_out_in_run_order():
    # gen-engine S20: 100 nM after 10 µM, by text, before
    import pandas as pd

    from fluorostats.cli_quant import _plot_order

    df = pd.DataFrame({"condition": ["1 µM", "10 µM", "100 nM", "Control"]})
    assert _plot_order(df, ["Control"]) == ["Control", "100 nM", "1 µM", "10 µM"]

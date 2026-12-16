"""Joining a second table onto a results table by sample (fluorostats.table_join)."""

from __future__ import annotations

import pandas as pd
import pytest

from fluorostats.table_join import join_tables

# fluorostats's per-sample table: the same stack name in two conditions
OURS = pd.DataFrame(
    {
        "group": ["A", "A", "B", "B"],
        "stack": ["s1", "s2", "s1", "s2"],
        "count": [10, 12, 20, 22],
    }
)
# a sheet of manual counts, in another order, its keys with stray spaces, one stack missing
MANUAL = pd.DataFrame(
    {
        "stack": [" s2", "s1", "s1 "],
        "group": ["B", "B", "A"],
        "count": [21, 19, 11],
        "who": ["x", "y", "z"],
    }
)


def test_rows_match_on_every_key_as_text_and_keep_the_first_tables_order():
    out = join_tables(OURS, MANUAL, ["group", "stack"], "manual")
    # written out by hand: A/s1 -> 11 (z); A/s2 has no manual count; B/s1 -> 19 (y); B/s2 -> 21 (x)
    expected = pd.DataFrame(
        {
            "group": ["A", "B", "B"],
            "stack": ["s1", "s1", "s2"],
            "count": [10, 20, 22],
            "count_manual": [11, 19, 21],
            "who": ["z", "y", "x"],
        }
    )
    pd.testing.assert_frame_equal(out.table, expected)
    assert out.unmatched == 1
    assert out.renamed == {"count": "count_manual"}


def test_numbers_and_text_keys_match_and_nothing_is_renamed_without_a_clash():
    first = pd.DataFrame({"sample": [1, 2, 3], "ours": [0.1, 0.2, 0.3]})
    second = pd.DataFrame({"sample": ["3", "1"], "theirs": [3.5, 1.5]})
    out = join_tables(first, second, ["sample"], "theirs")
    assert out.table.to_dict("list") == {"sample": [1, 3], "ours": [0.1, 0.3], "theirs": [1.5, 3.5]}
    assert (out.unmatched, out.renamed) == (1, {})


@pytest.mark.parametrize(
    ("second", "on", "message"),
    [
        (MANUAL, [], "at least one column"),
        (MANUAL.drop(columns="group"), ["group", "stack"], "second table has no column group"),
        (pd.DataFrame({"stack": ["s1", "s1"], "n": [1, 2]}), ["stack"], "more than one row for s1"),
        (pd.DataFrame({"stack": ["zz"], "n": [1]}), ["stack"], "no row of the two tables"),
    ],
)
def test_ambiguous_or_impossible_joins_are_refused(second, on, message):
    with pytest.raises(ValueError, match=message):
        join_tables(OURS, second, on, "other")


def test_a_key_the_first_table_lacks_is_named():
    with pytest.raises(ValueError, match="first table has no column label"):
        join_tables(OURS, MANUAL, ["label"], "manual")

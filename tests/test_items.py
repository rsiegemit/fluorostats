"""List-valued options (--order, --plot-order, --colors) have one encoding, safe for any
condition name; the interface writes it with the same rule (gui/src/lib/listItems.test.ts
holds the same cases)."""

import pytest

from fluorostats.items import join_items, list_item, split_items

NAMES = [
    "4 h, early",
    "x=y",
    'say "hi"',
    "Gélatine 1 % ✓",
    "  leading spaces",
    "trailing ",
    '"quoted"',
    "plain",
    "日本語",
]


@pytest.mark.parametrize("name", NAMES)
def test_every_name_comes_back_as_written(name):
    assert split_items(list_item(name)) == [name]


def test_a_list_of_any_names_round_trips():
    assert split_items(join_items(NAMES)) == NAMES
    assert join_items(["A", "B"]) == "A, B"  # plain names stay as typed


def test_typed_lists_read_as_before():
    assert split_items(None) == split_items("") == split_items(" , ,") == []
    assert split_items("A, B,, C ") == ["A", "B", "C"]
    assert split_items("4h,12h,24h") == ["4h", "12h", "24h"]
    assert split_items("A,\nB") == ["A", "B"]  # a wrapped line
    assert split_items('"1,5 mM"=#112233, B=#445566') == ["1,5 mM=#112233", "B=#445566"]
    assert split_items('"open, never closed') == ["open, never closed"]
    assert split_items('a"b, c') == ['a"b', "c"]  # a quote inside a plain item is a quote

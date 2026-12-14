"""Tests for fluorostats.viability_channels: the dye vocabulary read from dyes.json.
The channel choice itself is tested through `viability` in test_viability.py."""

from __future__ import annotations

import pytest

from fluorostats import viability_channels


def test_dye_names_read_as_the_shared_cases_say():
    # src/fluorostats/dyes.json is the one home of the dye vocabulary; the interface's
    # unit tests check the same cases (gui lib/dyes.test.ts)
    import json
    from pathlib import Path

    cases = json.loads((Path(__file__).parent / "dyes_cases.json").read_text(encoding="utf-8"))
    for case in cases["names"]:
        found = (
            bool(viability_channels.LIVE_DYES.search(case["name"])),
            bool(viability_channels.DEAD_DYES.search(case["name"])),
        )
        assert found == (case["live"], case["dead"]), case["name"]


def test_the_dye_vocabulary_is_read_from_its_one_file():
    import json
    import re
    from pathlib import Path

    table = json.loads(
        (Path(viability_channels.__file__).with_name("dyes.json")).read_text(encoding="utf-8")
    )

    def every(role: str) -> list[str]:
        return [
            p
            for section in ("dyes", "filter_sets", "words", "imaged_as")
            for p in table[role].get(section, [])
        ]

    assert viability_channels.LIVE_DYES.pattern == "|".join(every("live"))
    assert viability_channels.DEAD_DYES.pattern == "|".join(every("dead"))
    imaged = table["live"]["imaged_as"] + table["dead"]["imaged_as"]
    assert viability_channels._IMAGED_AS.pattern == "|".join(imaged)
    never = table["nuclear_or_transmitted"] + table["not_live_dead"]
    assert viability_channels.NOT_LIVE_DEAD.pattern == "|".join(never)
    # every display pattern is one Python reads too
    for _, patterns in table["display"]["colors"]:
        for p in patterns:
            re.compile(p)


def test_a_death_marker_is_never_taken_as_the_live_channel():
    # Annexin V marks apoptotic cells: its FITC says nothing of a live cell (gen-engine M7)
    from fluorostats import notes

    note = viability_channels.channel_note(["Annexin V-FITC", "PI"])
    assert "cannot be measured until its live channel is chosen" in note
    for name in ("Caspase-3 488", "TUNEL FITC"):
        with notes.quiet(), pytest.raises(ValueError, match="set live_channel"):
            viability_channels.live_dead_channels([name, "PI"])


def test_a_refused_channel_is_named_for_what_it_is():
    """r16 N10: Annexin V-FITC was refused as "a nuclear stain or transmitted light"."""
    import re

    from fluorostats import notes

    annexin = "the channel left by position (Annexin V-FITC) is an apoptosis marker"
    with notes.quiet(), pytest.raises(ValueError, match=re.escape(annexin)) as e:
        viability_channels.live_dead_channels(["Annexin V-FITC", "PI"])
    assert str(e.value).endswith(", not a live dye; set live_channel to choose it")
    assert "channel left for live is an apoptosis marker or a fixed-cell stain, so it cannot" in (
        viability_channels.channel_note(["Annexin V-FITC", "PI"])
    )
    with notes.quiet(), pytest.raises(ValueError, match=viability_channels.NUCLEAR_LEFT):
        viability_channels.live_dead_channels(["DAPI", "PI"])  # a nuclear stain: as before


@pytest.mark.parametrize(
    ("names", "expected"),
    [
        (["SYTO 9", "PI"], (0, 1)),  # the bacterial kit
        (["CFSE", "Zombie NIR"], (0, 1)),
        (["LIVE/DEAD Fixable Red", "Calcein AM"], (1, 0)),  # the fixable dye is dead
        (["CellTracker Green CMFDA", "YOYO-1"], (0, 1)),
    ],
)
def test_common_kits_are_taken_by_their_names(names, expected):
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert viability_channels.live_dead_channels(names) == expected
    assert viability_channels.channel_note(names) == ""

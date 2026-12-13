"""Tests for fluorostats.viability_channels: the dye vocabulary read from dyes.json.
The channel choice itself is tested through `viability` in test_viability.py."""

from __future__ import annotations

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
    assert viability_channels.NOT_LIVE_DEAD.pattern == "|".join(table["not_live_dead"])
    # every display pattern is one Python reads too
    for _, patterns in table["display"]["colors"]:
        for p in patterns:
            re.compile(p)

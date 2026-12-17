"""The interface's help for a setting never points at another setting by where it sits (design review r44 HLP-1)."""

from __future__ import annotations

import re

from fluorostats.gui.catalog import catalog
from fluorostats.gui.commands import commands

# "the split distance above", "the limit below", "(see above)": where a row sits depends on the analysis and on the groups
# the form folds it into, and two settings that share a row (a size in px or in µm) are not "the pixel radius" beside it.
# "set it above the radius of the largest object" and "below 1 counts fainter voxels" compare numbers, and a preset "fills the
# settings below" it (its row is first in every form): fine.
POSITIONAL = re.compile(
    r"\b(?:setting|limit|correction|distance|radius|field|row|menu|slider|count) (?:above|below)\b"
    r"|\b(?:above|below)\s*(?:[.,;:)]|$)"
    r"|\bthe pixel (?:radius|count)\b"
    r"|\bthe voxel count\b",
    re.IGNORECASE,
)


def test_no_help_points_at_a_setting_by_its_place():
    found = []
    for owner in [*catalog(), *commands()]:
        for p in owner.params:
            for hit in POSITIONAL.finditer(p.help or ""):
                found.append(f"{owner.id}: {p.name}: {hit.group(0)!r}")
    assert found == []


def test_the_pattern_catches_what_the_review_found():
    assert POSITIONAL.search("Shape uses the narrow necks (the split distance above).")
    assert POSITIONAL.search("The limit above as an area in the sample.")
    assert POSITIONAL.search("Use it or the pixel radius, not both.")
    assert not POSITIONAL.search("Set it above the radius of the largest object.")
    assert not POSITIONAL.search(
        "Multiplies the automatic threshold: below 1 counts fainter voxels as signal."
    )

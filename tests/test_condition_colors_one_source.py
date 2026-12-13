"""Figures follow the screen (r15 desktop N5): every condition has the board's colour in every
figure, for any number of conditions, from the one palette the interface reads too."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from fluorostats import colors

PALETTE = json.loads(
    (Path(colors.__file__).with_name("condition_colors.json")).read_text(encoding="utf-8")
)
# the board's colours (tokens --c-1 to --c-6, --c-ctrl, --c-7 to --c-12 and --ramp-1 to --ramp-4)
SCREEN = [
    "#62b6e8",
    "#2fb58a",
    "#d58cb8",
    "#e3743c",
    "#e8dc5a",
    "#b9e280",
    "#c9c4bb",
    "#f7635e",
    "#dea138",
    "#009c34",
    "#3ad8d8",
    "#4d97fd",
    "#f63075",
]
SCREEN_RAMP = ["#e3bc4c", "#86c66f", "#45bcb4", "#6a9ff0"]
GREY = SCREEN[6]
CATEGORICAL = SCREEN[:6] + SCREEN[7:]


def test_the_figures_read_the_palette_the_board_reads():
    assert list(colors.FIGURE_SERIES) == PALETTE["series"] == SCREEN
    assert colors.CONTROL_SLOT == PALETTE["control_slot"] == 6
    assert list(colors.FIGURE_RAMP) == PALETTE["ramp"] == SCREEN_RAMP


@pytest.mark.parametrize("n", [1, 7, 12, 30])
def test_every_condition_takes_its_screen_colour(n):
    # names that form no series: a categorical run, as the board colours it
    names = [f"Gel {chr(65 + i // 26)}{chr(65 + i % 26)}" for i in range(n)]
    got = colors.board_colors(names)
    want = CATEGORICAL[:n] if n <= len(CATEGORICAL) else [CATEGORICAL[0]] * n
    assert [got[x] for x in names] == want
    with_control = colors.board_colors(["Ctrl", *names], "Ctrl")
    assert with_control["Ctrl"] == GREY
    assert [with_control[x] for x in names] == want
    if n == 12:
        assert got[names[11]] == "#f63075"  # condition 12 is the board's rose, never a maroon


def test_an_ordered_series_takes_the_screen_ramp():
    got = colors.board_colors(["4 h", "12 h", "24 h", "72 h"])
    assert list(got.values()) == SCREEN_RAMP


def test_the_colours_runs_wrote_before_are_no_choice():
    # the darker figure palette Experiment wrote into manifests before the figures followed the screen
    old = PALETTE["legacy_paper_series"]
    groups = [{"name": "Ctrl", "control": True, "color": old[6]}, {"name": "B", "color": old[0]}]
    assert colors.manifest_colors(groups) == {}
    old_ramp = colors.ramp_steps(PALETTE["legacy_paper_ramp"], 3)
    days = [{"name": d, "color": c} for d, c in zip(["Day 1", "Day 2", "Day 3"], old_ramp)]
    assert colors.manifest_colors(days) == {}
    # a colour someone chose still wins
    assert colors.manifest_colors([{"name": "B", "color": "#123456"}]) == {"B": "#123456"}

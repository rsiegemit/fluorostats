"""The figures a run writes follow the board (W38): measures named from the one shared
dictionary, shares in %, the board's colours and order with the control grey, a white
page, a legible overlay and depth axes that hold their labels and their deepest stack."""

from __future__ import annotations

import json
import re
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import pytest
from matplotlib.colors import to_hex

from fluorostats import colors, depth_figures, figure_fit, measures, plots, pubfig, qc, stats_plots
from fluorostats.natural_order import run_order

TOKENS = Path(__file__).resolve().parents[1] / "gui" / "src" / "styles" / "tokens.css"


@pytest.fixture(autouse=True)
def _house():
    pubfig.apply_style("house")
    yield
    plt.close("all")
    plt.rcdefaults()


def test_tokens_css_holds_no_second_copy_of_the_condition_colours():
    # one palette, condition_colors.json, which the interface sets as its tokens at start-up
    # (tests/test_condition_colors_one_source.py): no condition or ramp colour in tokens.css
    css = TOKENS.read_text(encoding="utf-8")
    assert not re.search(r"--(fig-)?(c-(\d+|ctrl)|ramp-\d):\s*#", css)


def test_board_colours_put_the_control_in_grey_and_the_others_in_turn():
    grey = colors.FIGURE_SERIES[colors.CONTROL_SLOT]
    got = colors.board_colors(["a", "ctrl", "b"], "ctrl")
    assert got == {"a": colors.FIGURE_SERIES[0], "ctrl": grey, "b": colors.FIGURE_SERIES[1]}
    # names that form no series ("c0", "c1", … would: a number glued to one letter is a level)
    letters = [f"c{chr(97 + i // 26)}{chr(97 + i % 26)}" for i in range(30)]
    ten = colors.board_colors([*letters[:10], "ctrl"], "ctrl")
    assert len(set(ten.values())) == 11  # ten conditions and a control: all distinct
    assert ten[letters[6]] == colors.FIGURE_SERIES[7]  # the grey is only ever the control's
    # past the colours every condition other than the control takes the first colour, its
    # name telling it apart: no near-identical neighbours, never the grey, no hatches
    # (gui/src/lib/color.ts conditionColors)
    names = letters
    many = colors.board_colors([*names, "ctrl"], "ctrl")
    assert {many[n] for n in names} == {colors.FIGURE_SERIES[0]}
    assert many["ctrl"] == grey
    # the board computes the same colours (gui/src/lib/color.test.ts reads the same cases)
    cases = json.loads(
        (Path(__file__).parent / "condition_colors_cases.json").read_text(encoding="utf-8")
    )
    assert {len(c["names"]) for c in cases["cases"]} >= {4, 10, 11, 30}
    for case in cases["cases"]:
        got = colors.board_colors(case["names"], case["control"])
        assert [got[n] for n in case["names"]] == case["colors"]
        assert (colors.ordered_series(case["names"], case["control"]) is not None) == case[
            "ordered"
        ]
    assert colors.board_colors(names, None, {names[3]: "#abcdef"})[names[3]] == "#abcdef"
    assert colors.board_colors(["a"], None, {"a": "#123456"}) == {"a": "#123456"}


def test_the_figure_palette_keeps_every_pair_apart_on_white_paper():
    # ΔE 2000 >= 20 between every two of the ten colours and the grey on white: no two
    # olives or ochres in one legend (the CIE 1976 distance passed pairs that read alike)
    from skimage.color import deltaE_ciede2000, rgb2lab

    lab = rgb2lab(np.array([[to_rgb_255(h) for h in colors.FIGURE_SERIES]]) / 255)[0]
    pairs = [(a, b) for a in range(len(lab)) for b in range(a + 1, len(lab))]
    gaps = {(a, b): float(deltaE_ciede2000(lab[a], lab[b])) for a, b in pairs}
    assert min(gaps.values()) >= 20, min(gaps.items(), key=lambda kv: kv[1])


def to_rgb_255(hex_colour: str) -> list[int]:
    return [int(hex_colour[i : i + 2], 16) for i in (1, 3, 5)]


def lum(hex_colour: str) -> float:
    c = np.array(to_rgb_255(hex_colour)) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return float(c @ [0.2126, 0.7152, 0.0722])


def test_every_condition_colour_reads_on_white_paper():
    # 3:1 or more on white, the yellow included: no dot fades into the page
    assert all(1.05 / (lum(h) + 0.05) >= 3 for h in colors.FIGURE_SERIES), colors.FIGURE_SERIES


def test_the_ordered_ramp_is_the_boards_and_reads_on_paper():
    assert colors.ordered_ramp(4) == list(colors.FIGURE_RAMP)
    assert colors.ordered_ramp(1) == [colors.FIGURE_RAMP[0]] and colors.ordered_ramp(0) == []
    seven = colors.ordered_ramp(7)
    assert seven[0] == colors.FIGURE_RAMP[0] and seven[-1] == colors.FIGURE_RAMP[-1]
    assert seven[2] == colors.FIGURE_RAMP[1] and len(set(seven)) == 7  # through every stop
    assert all(1.05 / (lum(h) + 0.05) >= 3 for h in colors.ordered_ramp(30))
    # the board computes the same steps (gui/src/lib/color.test.ts reads the same cases)
    cases = json.loads((Path(__file__).parent / "ramp_cases.json").read_text(encoding="utf-8"))
    for n, steps in cases["steps"].items():
        assert colors.ordered_ramp(int(n)) == steps


def test_an_ordered_series_takes_the_ramp_in_its_order_the_control_grey():
    grey = colors.FIGURE_SERIES[colors.CONTROL_SLOT]
    # names given in any order: the ramp follows the series (4 h, 12 h, 24 h, 72 h)
    got = colors.board_colors(["24 h", "4 h", "72 h", "12 h"])
    ramp = colors.ordered_ramp(4)
    assert [got[n] for n in ["4 h", "12 h", "24 h", "72 h"]] == ramp
    # the control stays grey and takes no step; a base without a number starts the ramp
    got = colors.board_colors(["Gel B 2 %", "Ctrl", "Gel B 1 %", "Gel B 0.5 %"], "Ctrl")
    assert got["Ctrl"] == grey
    assert [got[n] for n in ["Gel B 0.5 %", "Gel B 1 %", "Gel B 2 %"]] == colors.ordered_ramp(3)
    got = colors.board_colors(["Gel B 2 %", "Gel B", "Gel B 1 %"])
    assert [got[n] for n in ["Gel B", "Gel B 1 %", "Gel B 2 %"]] == colors.ordered_ramp(3)
    # thirty time points: thirty steps, none repeated, none the categorical first colour
    days = [f"Day {i}" for i in range(1, 31)]
    many = colors.board_colors(days)
    assert len(set(many.values())) == 30
    # names that are no series keep the categorical colours; a hand-chosen one wins
    assert colors.board_colors(["Cond 1", "Cond 2", "Cond 3"])["Cond 3"] == colors.FIGURE_SERIES[2]
    assert colors.board_colors(["1 h", "2 h", "3 h"], None, {"2 h": "#abcdef"})["2 h"] == "#abcdef"


def test_a_manifest_colour_counts_only_when_chosen_by_hand():
    k = colors.CONDITION_COLOURS
    old_cycle = [colors.FIGURE_SERIES[i % k + (i % k >= colors.CONTROL_SLOT)] for i in range(30)]
    groups = [{"name": f"Cond {i + 1}", "color": c} for i, c in enumerate(old_cycle)]
    groups += [
        {"name": "Mine", "color": "#123456"},
        {"name": "Upper", "color": "#9C9900"},  # an earlier default, any case
        {"name": "None"},
        "not a group",
    ]
    assert colors.manifest_colors(groups) == {"Mine": "#123456"}
    # thirty conditions an earlier Experiment wrote cycling through the colours: the board's one now
    names = [g["name"] for g in groups[:30]]
    drawn = colors.board_colors(names, None, colors.manifest_colors(groups))
    assert drawn == colors.board_colors(names) and set(drawn.values()) == {colors.FIGURE_SERIES[0]}
    assert set(colors.WRITTEN_BY_DEFAULT) >= set(colors.FIGURE_SERIES)
    # an ordered series Experiment wrote along the board's ramp: the board's own colours, no choice
    days = ["Day 0", "Day 1", "Day 2", "Day 3"]
    ramp = colors.ordered_ramp(3)
    series = [
        {"name": "Day 0", "control": True, "color": colors.FIGURE_SERIES[colors.CONTROL_SLOT]}
    ]
    series += [{"name": d, "color": c.upper()} for d, c in zip(days[1:], ramp)]
    assert colors.manifest_colors(series) == {}
    # a step of a series of another length is no step of this one: kept as written (the first stop is every series')
    assert colors.manifest_colors(series[:3]) == {"Day 2": ramp[1].upper()}


def test_a_palette_colour_marked_chosen_reaches_the_figures():
    # gen-gui 10: a lab that draws KO in a palette colour (and a recoloured control) chose it,
    # as the board draws it; unmarked, the same hex is read as a default slot, as before
    ko, ctrl = colors.FIGURE_SERIES[7], colors.FIGURE_SERIES[2]
    groups = [
        {"name": "Ctrl", "control": True, "color": ctrl, colors.COLOR_CHOSEN: True},
        {"name": "WT", "color": colors.FIGURE_SERIES[0]},
        {"name": "KO", "color": ko, colors.COLOR_CHOSEN: True},
        {"name": "Old", "color": colors.FIGURE_SERIES[4], colors.COLOR_CHOSEN: False},
    ]
    assert colors.manifest_colors(groups) == {"Ctrl": ctrl, "KO": ko}
    drawn = depth_figures.group_colours(groups)
    assert (drawn["Ctrl"], drawn["KO"]) == (ctrl, ko)
    assert drawn["WT"] == colors.board_colors(["Ctrl", "WT", "KO", "Old"], "Ctrl")["WT"]
    # every driver's groups accept the mark beside the colour
    from fluorostats import domains_batch, manifest, viability_manifest

    for keys in (
        domains_batch.GROUP_FIELDS,
        manifest.DEPTH_GROUP_FIELDS,
        viability_manifest.GROUP_FIELDS,
    ):
        assert set(colors.GROUP_COLOR_FIELDS) <= set(keys)
    # the mark is true or false, said before any image is read
    assert colors.color_problems([{"name": "A", colors.COLOR_CHOSEN: "yes"}]) == [
        "group 'A': color_chosen must be true or false, got 'yes'"
    ]


def test_run_order_puts_a_base_before_its_doses_as_the_board_does():
    assert run_order(["Glass", "Agar 1.5%", "Agar 0.5%", "Agar 1%"]) == [
        "Glass",
        "Agar 0.5%",
        "Agar 1%",
        "Agar 1.5%",
    ]
    assert run_order(["10 nM", "1 µM", "ctrl", "100 nM"], "ctrl")[0] == "ctrl"
    # a number with decimals is an amount even without a unit; one alone stays a label
    assert run_order(["Agar 1,5", "Glass", "Agar 0.5", "Agar 1.0"])[:2] == ["Glass", "Agar 0.5"]
    assert run_order(["Gel B", "Gel A", "Gel 2.5 v1.5"]) == ["Gel 2.5 v1.5", "Gel A", "Gel B"]
    # not a series: reading order, the control where it falls
    assert run_order(["Cond 10", "Cond 2", "Cond 1"]) == ["Cond 1", "Cond 2", "Cond 10"]
    assert run_order(["B", "A"], "B") == ["A", "B"]
    # two bases, or two numbers alike: no series
    assert run_order(["X", "Y", "1 h", "2 h"]) == ["1 h", "2 h", "X", "Y"]
    assert run_order(["Base", "1 h", "60 min"]) == ["1 h", "60 min", "Base"]


def test_measure_names_and_units_come_from_the_shared_dictionary():
    assert measures.label("live_cov_frac") == "Live coverage"
    assert measures.axis_title("live_cov_frac") == "Live coverage (%)"
    assert measures.axis_title("live_cov_frac", percent=False) == "Live coverage"
    assert measures.axis_title("viability_area") == "Viability (by area, %)"
    assert measures.axis_title("total_length_um") == "Network length (µm)"
    assert measures.axis_title("enrichment") == "Brightness inside vs around (×)"
    assert measures.label("volume_fraction", "domains") == "Share of material volume"
    assert measures.axis_title("auc_normalized_0_100um") == "Normalised AUC (µm), 0–100 µm"
    assert measures.label("auc_absolute_full") == "Absolute AUC, full depth"
    assert measures.axis_title("retention_12p5um") == "Signal left (%) at 12.5 µm"
    assert measures.axis_title("radial_fraction_shell_3") == "Objects in ring 3 (%)"
    assert measures.is_share("retention_240um") and not measures.is_share("n_live")
    # a column no entry knows is spelt out, never title-cased ("Clark Evans R")
    assert measures.label("clark_evans_R") == "Spacing pattern (Clark–Evans R)"
    assert measures.label("nucleus_vol_um3_median") == "Nucleus volume median (µm³)"
    assert measures.label("density_per_mm3") == "Density per mm³"
    assert measures.label("nn_dist") == "NN distance"
    assert (
        measures.label("condensed_nucleus_frac") == "Condensed nucleus fraction"
    )  # r15 quant walk S9
    assert measures.label("um") == "µm" and measures.label("_") == ""
    assert measures.label("Fläche [µm²]") == "Fläche [µm²]"
    assert measures.label("weird_window_0_5um") == "Weird window 0 5um"
    assert measures.with_unit("Viability (by area)", "%") == "Viability (by area, %)"
    assert measures.with_unit("Mass", None) == "Mass"
    assert measures.label("retention_deep") == "Signal left at deep"


def _two_groups() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "condition": ["Agar 1%", "Agar 1%", "Glass", "Glass", "Agar 2%", "Agar 2%"],
            "live_cov_frac": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
        }
    )


def test_box_plots_name_the_measure_in_words_with_a_dark_median():
    df, labels = plots.as_percent(_two_groups(), ["live_cov_frac"])
    fig = plots.boxplot_by_condition(df, "live_cov_frac", ylabel=labels["live_cov_frac"])
    ax = fig.axes[0]
    # the axis names the measure, so no title repeats it (N29)
    assert ax.get_title() == "" and ax.get_ylabel() == "Live coverage (%)"
    assert [t.get_text() for t in ax.get_xticklabels()] == ["Glass", "Agar 1%", "Agar 2%"]
    # two values each: dots in the condition's colour and an ink mean, as on the board; a
    # base and its doses are an ordered series, so the base takes the ramp's first step
    assert to_hex(ax.collections[0].get_facecolor()[0]) == colors.FIGURE_RAMP[0]
    means = [line for line in ax.get_lines() if line.get_color() == pubfig.PALETTE["ink"]]
    assert len(means) == 3 and not ax.patches
    assert fig.get_facecolor()[:3] == (1.0, 1.0, 1.0)  # white paper, no tint


def test_conditions_past_the_colours_share_the_first_and_the_control_is_grey(tmp_path):
    names = [f"Probe {c}" for c in "ABCDEFGHIJKLMN"]
    df = pd.DataFrame({"condition": np.repeat(names, 5), "volume_fraction": np.arange(70.0)})
    plots.bar_mean_sem(df, "volume_fraction", tmp_path / "bar.png", control="Probe A")
    fig = plots.boxplot_by_condition(df, "volume_fraction", control="Probe A")
    boxes = fig.axes[0].patches
    assert to_hex(boxes[0].get_facecolor()) == colors.FIGURE_SERIES[colors.CONTROL_SLOT]
    assert {to_hex(b.get_facecolor()) for b in boxes[1:]} == {colors.FIGURE_SERIES[0]}
    assert {b.get_hatch() for b in boxes} == {None}
    plots.summary_panel(df, ["volume_fraction"], tmp_path / "s.png", control="Cond 1")
    assert (tmp_path / "bar.png").is_file() and (tmp_path / "s.png").is_file()


def test_tables_figures_name_their_axes_as_the_board_does():
    df = pd.DataFrame({"x": ["a", "b"], "r": ["clark_evans_R", "live_cov_frac"], "d": [0.1, -0.2]})
    fig = stats_plots.effect_size_heatmap(df, row_col="r", col_col="x", value_col="d")
    labels = [t.get_text() for t in fig.axes[0].get_yticklabels()]
    assert labels == ["Spacing pattern (Clark–Evans R)", "Live coverage"]
    ci = pd.DataFrame(
        {"label": ["a"], "fold_change_median": [2.0], "ci_low": [1.5], "ci_high": [3]}
    )
    assert stats_plots.forest_plot(ci).axes[0].get_xlabel() == "Fold change median (95% CI)"


def test_a_too_tall_y_title_wraps_and_one_that_fits_stays():
    fig, ax = plt.subplots(figsize=(3, 2))
    ax.set_ylabel("Mean Alexa Fluor 488 intensity (a.u., blank-subtracted)")
    pubfig.tight_layout(fig)
    assert figure_fit.fit_ylabel(fig, ax)
    renderer = fig.canvas.get_renderer()
    assert "\n" in ax.get_ylabel()
    assert (
        ax.yaxis.label.get_window_extent(renderer).height <= ax.get_window_extent(renderer).height
    )
    assert "blank-subtracted" in ax.get_ylabel()  # never broken inside a word
    assert not figure_fit.fit_ylabel(fig, ax)  # now it fits
    for text in ("", "Onelongwordthatcannotwrapatallbecauseithasnospacesanywhereinitwhatsoever"):
        ax.set_ylabel(text)
        assert not figure_fit.fit_ylabel(fig, ax)
    ax.set_ylabel("Area " + "W" * 300)  # too tall even on its most lines: as many as it has
    assert figure_fit.fit_ylabel(fig, ax) and ax.get_ylabel().count("\n") == 1


def _depth_row(group: str, deepest: float) -> dict:
    z = np.linspace(0, deepest, 30)
    curve = np.exp(-z / 100)
    return {
        "group": group,
        "role": "primary",
        "result": {"depth_um": z, "bg_subtracted": curve * 1000, "normalized": curve},
    }


def test_the_depth_axis_reaches_the_deepest_stack_on_a_tick(tmp_path):
    rows = [_depth_row("A", 475.0), _depth_row("A", 499.0)]
    agg = {"A": None}
    depth_figures.plot_depth_curves(
        rows, agg, {"A": "#3584c9"}, "normalized", "y", "t", tmp_path / "d"
    )
    fig, ax = plt.subplots()
    depth_figures._depth_axis(ax, rows)
    lo, hi = ax.get_xlim()
    assert lo == 0 and hi >= 499 and hi in list(ax.get_xticks())
    # one slice, or none with a depth: the axis is left as drawn
    before = ax.get_xlim()
    depth_figures._depth_axis(ax, [{"result": {"depth_um": np.array([5.0])}}])
    depth_figures._depth_axis(ax, [{"result": {"depth_um": np.array([np.nan])}}])
    assert ax.get_xlim() == before
    assert (tmp_path / "d.png").is_file()


def test_a_small_overlay_is_enlarged_whole_and_a_large_one_is_not():
    small = np.arange(3 * 4 * 3, dtype=np.uint8).reshape(3, 4, 3)
    big = qc.legible(small)
    assert big.shape == (128 * 3, 128 * 4, 3) and (big[::128, ::128] == small).all()
    large = np.zeros((600, 20, 3), np.uint8)
    assert qc.legible(large) is large


def test_a_unit_already_named_is_not_said_twice():
    assert measures.with_unit("Depth (µm)", "µm") == "Depth (µm)"


def test_the_figure_command_names_its_axes_from_the_dictionary(tmp_path, monkeypatch):
    from click.testing import CliRunner

    from fluorostats.cli import cli

    table = tmp_path / "t.csv"
    rows = {"formulation": ["A", "A", "B", "B"], "live_cov_frac": [0.1, 0.2, 0.3, 0.4]}
    pd.DataFrame(rows).to_csv(table, index=False)
    seen = []
    real = plt.Axes.set_ylabel
    monkeypatch.setattr(
        plt.Axes, "set_ylabel", lambda ax, t, **k: seen.append(t) or real(ax, t, **k)
    )
    for kind, extra in (("strip", ["--percent"]), ("box", [])):
        args = ["figure", kind, str(table), "--output", str(tmp_path / kind)]
        args += ["--group", "formulation", "--metric", "live_cov_frac", *extra]
        res = CliRunner().invoke(cli, args)
        assert res.exit_code == 0, res.output
    assert "Live coverage (%)" in seen and "Live coverage" in seen

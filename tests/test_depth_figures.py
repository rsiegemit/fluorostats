"""Tests for fluorostats.depth_figures (depth-batch figures)."""

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.collections import PathCollection  # noqa: E402
from matplotlib.transforms import Bbox  # noqa: E402
import pytest  # noqa: E402

from fluorostats import figure_fit  # noqa: E402
from fluorostats.colors import CONTROL_SLOT, FIGURE_SERIES  # noqa: E402
from fluorostats.depth import PenetrationFit, parse_window, window_label  # noqa: E402
from fluorostats.depth_figures import (
    group_colours,
    plot_auc,
    plot_depth_curves,  # noqa: E402
    plot_retention_multiwindow,
)


@pytest.fixture
def last_axes(monkeypatch):
    """Keep the figure a plot function saves open, and return its axes afterwards."""
    monkeypatch.setattr(plt, "close", lambda fig=None: None)
    yield lambda: plt.gcf().axes[0]
    monkeypatch.undo()
    plt.close("all")


def _auc_row(group, i, windows, norm, role="primary"):
    """A depth_batch row whose normalised AUC is ``norm * width`` for every window."""
    auc = {}
    for w in windows:
        width = 10.0 if w == ("full",) else w[1] - w[0]
        auc[window_label(w)] = {
            "normalized": norm * width,
            "absolute": 2 * norm * width,
            "width_um": width,
            "covered_um": width,
        }
    return {
        "group": group,
        "stack": f"{group}{i}",
        "role": role,
        "result": {"depth_um": np.linspace(0, 10, 8), "auc": auc},
    }


def _saved(out_base):
    return [(out_base.parent / f"{out_base.name}{ext}").exists() for ext in (".png", ".pdf")]


def test_depth_groups_take_the_boards_colours_the_control_grey_and_the_manifests_first():
    # W38b (figures follow screen): the depth figures drew the old house palette, a group
    # named Glass in its legacy blue, and no grey for the control
    groups = [
        {"name": "Glass"},
        {"name": "Blank gel", "control": True},
        {"name": "Hollow"},
        {"name": "PEG", "color": "#123456"},
    ]
    colours = group_colours(groups)
    assert colours == {
        "Glass": FIGURE_SERIES[0],
        "Blank gel": FIGURE_SERIES[CONTROL_SLOT],
        "Hollow": FIGURE_SERIES[1],
        "PEG": "#123456",
    }
    # a colour the manifest gives the control wins over the grey
    groups[1]["color"] = "#abcdef"
    assert group_colours(groups)["Blank gel"] == "#abcdef"


def test_plot_depth_curves_with_none_agg(tmp_path, last_axes):
    """A group whose aggregate is None (no primary stacks) still draws its stacks."""
    res = {
        "depth_um": np.linspace(0, 10, 8),
        "bg_subtracted": np.ones(8),
        "normalized": np.ones(8),
        "raw_mean": np.ones(8),
    }
    rows = [{"group": "A", "stack": "s0", "role": "aux", "result": res}]
    out_base = tmp_path / "fig_test"
    plot_depth_curves(
        rows, {"A": None}, {"A": "#3F6AB3"}, "bg_subtracted", "intensity", "title", out_base
    )
    assert _saved(out_base) == [True, True]
    lines = last_axes().get_lines()
    assert len(lines) == 1 and lines[0].get_linestyle() == "--"  # one faint aux stack


@pytest.mark.parametrize(("window", "end_line"), [((0.0, 100.0), False), ((0.0, 5.0), True)])
def test_plot_depth_curves_axis_spans_the_data(tmp_path, last_axes, window, end_line):
    """A shaded window deeper than the stacks (0-100 µm on 10 µm) does not stretch the axis."""
    res = {"depth_um": np.linspace(0, 10, 8), "normalized": np.ones(8)}
    rows = [{"group": "A", "stack": "s0", "role": "aux", "result": res}]
    plot_depth_curves(
        rows, {"A": None}, {"A": "#3F6AB3"}, "normalized", "y", "t", tmp_path / "c", window
    )
    ax = last_axes()
    assert ax.get_xlim()[1] == pytest.approx(10.0)
    assert (len(ax.get_lines()) == 2) is end_line  # the stack, and the end line if it shows


def test_plot_auc_group_no_primary_vals(tmp_path, last_axes):
    """A group whose stacks are all aux draws no bar but keeps its tick."""
    window = parse_window([0, 10])
    out_base = tmp_path / "auc_test"
    plot_auc(
        [_auc_row("A", 0, [window], 0.5, role="aux")],
        {"A": "#3F6AB3"},
        window,
        out_base,
        use_normalized=True,
    )
    ax = last_axes()
    assert _saved(out_base) == [True, True]
    assert len(ax.patches) == 0
    assert [t.get_text() for t in ax.get_xticklabels()] == ["A"]


def _means(ax):
    return [line.get_ydata()[0] for line in ax.get_lines() if line.get_gid() == "mean"]


def test_plot_auc_sem_errorbar(tmp_path, last_axes):
    """Three primary stacks: dots, their mean as a line (no bar) and an SEM whisker."""
    window = parse_window([0, 10])
    rows = [_auc_row("A", i, [window], v) for i, v in enumerate((1.0, 1.2, 1.1))]
    out_base = tmp_path / "auc_sem"
    plot_auc(rows, {"A": "#3F6AB3"}, window, out_base, use_normalized=True)
    ax = last_axes()
    assert _saved(out_base) == [True, True]
    assert not ax.patches and _means(ax) == [pytest.approx(11.0)]
    assert len(ax.containers) == 1  # the SEM whisker
    # A9/P24/P38: named as the board names the measure, with its unit
    # aes A5: no in-image title; the window is in the value axis's title
    assert ax.get_title() == ""
    assert ax.get_ylabel() == "Normalised AUC (µm), 0–10 µm"


def test_auc_figure_of_an_uncalibrated_run_says_px(tmp_path, last_axes):
    window = parse_window([0, 10])
    rows = [_auc_row("A", i, [window], v) for i, v in enumerate((1.0, 1.2))]
    plot_auc(rows, {"A": "#3F6AB3"}, window, tmp_path / "px", use_normalized=False, unit="px")
    ax = last_axes()
    assert ax.get_title() == ""
    assert ax.get_ylabel() == "Absolute AUC (a.u. × px), 0–10 px"
    assert len(ax.containers) == 0  # two stacks: no whisker


def test_many_auc_groups_are_listed_in_rows(tmp_path, last_axes):
    window = parse_window([0, 10])
    names = [f"Cond {i}" for i in range(1, 31)]
    rows = [_auc_row(n, i, [window], 1000.0) for n in names for i in range(2)]
    plot_auc(rows, dict.fromkeys(names, "#3584c9"), window, tmp_path / "rows", use_normalized=False)
    ax = last_axes()
    assert [t.get_text() for t in ax.get_yticklabels()][:2] == ["Cond 1", "Cond 2"]
    assert ax.get_xlabel() == "Absolute AUC (a.u. × µm), 0–10 µm"
    ax.figure.canvas.draw()
    assert any("," in t.get_text() for t in ax.get_xticklabels())  # 20,000 not 20000


def test_plot_retention_multiwindow_bars_are_mean_retained_fraction(tmp_path, last_axes):
    windows = [parse_window([0, 10]), parse_window([0, 20]), parse_window("full")]
    rows = (
        [_auc_row("A", i, windows, v) for i, v in enumerate((0.4, 0.6))]
        + [_auc_row("B", 0, windows, 0.9)]
        + [_auc_row("B", 1, windows, 0.1, role="aux")]
    )  # aux is excluded
    out_base = tmp_path / "retention"
    plot_retention_multiwindow(rows, {"A": "#3F6AB3", "B": "#B33F3F"}, windows, out_base, title="t")
    ax = last_axes()
    assert [round(m, 6) for m in _means(ax)] == [0.5, 0.5, 0.5, 0.9, 0.9, 0.9]
    assert [t.get_text() for t in ax.get_xticklabels()] == ["0–10 µm", "0–20 µm", "full depth"]
    assert ax.get_title() == "t"
    assert _saved(out_base) == [True, True]


def test_plot_auc_drops_a_nan_auc_instead_of_drawing_a_nan_bar(tmp_path, last_axes):
    # Regression: a stack whose window lies past its depth has AUC NaN, and the inline
    # np.mean made the whole group's mean NaN (the printed summary, which uses
    # stats.describe, said n=2, mean 5).
    window = parse_window([0, 10])
    rows = [_auc_row("A", i, [window], v) for i, v in enumerate((0.4, 0.6, 0.5, np.nan))]
    plot_auc(rows, {"A": "#3F6AB3"}, window, tmp_path / "auc_nan", use_normalized=True)
    ax = last_axes()
    assert _means(ax) == [pytest.approx(5.0)]
    (seg,) = ax.containers[0].lines[2][0].get_segments()  # the SD whisker (three stacks)
    np.testing.assert_allclose(seg[:, 1], [4.0, 6.0])


def test_retention_draws_no_whisker_under_three_stacks_and_holds_every_point(tmp_path, last_axes):
    # Regression: a group with one primary stack got an SEM of 0.0 (a drawn zero-length
    # whisker with caps), claiming a precision nobody measured. P14: the axis was cut at
    # 1.05, clipping points above it.
    windows = [parse_window([0, 10]), parse_window([0, 20])]
    rows = [_auc_row("A", i, windows, v) for i, v in enumerate((0.4, 0.6, 0.5))]
    rows += [_auc_row("B", 0, windows, 1.6)]
    plot_retention_multiwindow(
        rows, {"A": "#3F6AB3", "B": "#B33F3F"}, windows, tmp_path / "ret", title="t"
    )
    ax = last_axes()
    assert len(ax.containers) == 2  # A's whisker in each window; none for B
    assert ax.get_ylim()[1] == pytest.approx(1.6 * 1.08)


def test_fractional_window_names_keep_their_suffix(tmp_path):
    """'0.5_10um' and '0.25_10um' used to both save as 'fig_auc_0.png' and overwrite."""
    windows = [parse_window([0.5, 10]), parse_window([0.25, 10])]
    rows = [_auc_row("A", 0, windows, 0.5)]
    for w in windows:
        plot_auc(rows, {"A": "#3F6AB3"}, w, tmp_path / f"fig_auc_{window_label(w)}")
    names = sorted(p.name for p in tmp_path.iterdir())
    assert names == [
        "fig_auc_0.25_10um.pdf",
        "fig_auc_0.25_10um.png",
        "fig_auc_0.5_10um.pdf",
        "fig_auc_0.5_10um.png",
    ]


def test_import_keeps_the_callers_backend():
    """(Re)loading the module must not switch the user's matplotlib backend."""
    import subprocess
    import sys

    code = (
        "import importlib, matplotlib, fluorostats.depth_figures as m; matplotlib.use('svg'); "
        "importlib.reload(m); print(matplotlib.get_backend())"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "svg"


def _overlay_case(floor, fit_offset):
    """One group whose curve is exactly 100·exp(-z/10) + floor, with matching fits."""
    z = np.arange(0.0, 41.0, 2.0)
    curve = 100 * np.exp(-z / 10) + floor
    fit = PenetrationFit(
        lambda_um=10.0,
        I0=100.0,
        offset=floor if fit_offset else None,
        r_squared=1.0,
        rmse=0.0,
        n_points=z.size,
        fit_ok=True,
    )
    rows = [
        {
            "group": "A",
            "stack": f"s{i}",
            "role": "primary",
            "result": {"depth_um": z, "bg_subtracted": curve, "fit": fit},
        }
        for i in range(2)
    ]
    agg = {
        "depth_um": z,
        "sub_mean": curve,
        "sub_sem": np.zeros_like(z),
        "n": 2,
        "lambda_mean_um": 10.0,
        "lambda_sem_um": 0.0,
        "n_lambda_ok": 2,
        "r_squared_mean": 1.0,
    }
    return rows, {"A": agg}, curve


@pytest.mark.parametrize("floor, fit_offset", [(0.0, False), (50.0, True)])
def test_lambda_overlay_is_the_fitted_curve(tmp_path, last_axes, floor, fit_offset):
    """P12: the λ overlay is the fitted curve itself, I0·exp(-z/λ) + floor, so an exact
    fit lies on the data (it was anchored at the first slices, and drew below them)."""
    rows, aggs, curve = _overlay_case(floor, fit_offset)
    plot_depth_curves(rows, aggs, {"A": "#3F6AB3"}, "bg_subtracted", "y", "t", tmp_path / "c")
    overlay = [ln for ln in last_axes().get_lines() if ln.get_zorder() == 4]
    assert len(overlay) == 1
    np.testing.assert_allclose(overlay[0].get_ydata(), curve)
    legend = last_axes().get_legend().get_texts()[0].get_text()
    assert "(2/2 fits accepted)" in legend  # C3/P11: never "in range"


def _note(agg, fits, unit="µm"):
    from fluorostats.depth_figures import _lambda_note

    return _lambda_note(agg, fits, unit)


@pytest.mark.parametrize("sem, expected", [(1.6, "λ=10±2 µm"), (float("nan"), "λ=10 µm")])
def test_lambda_label_omits_the_sem_when_it_is_undefined(sem, expected):
    agg = {"lambda_mean_um": 10.0, "lambda_sem_um": sem, "n_lambda_ok": 1, "n": 1}
    assert expected in _note({**agg, "r_squared_mean": 0.9}, [])


def _fit(ok=False, censored="", bound=None):
    nan = float("nan")
    return PenetrationFit(nan, nan, None, 0.9, 1.0, 10, ok, censored, bound)


def test_lambda_beyond_the_stack_is_said_with_its_bound():
    # P11: fully censored groups drew no λ at all, partly censored ones hid it
    agg = {"lambda_mean_um": float("nan"), "n_lambda_ok": 0, "n": 3}
    beyond = [_fit(censored="above", bound=475.2), _fit(censored="above", bound=480.0)]
    assert _note(agg, [*beyond, _fit()]) == "\n  λ > 475 µm (2/3 beyond the stack)"
    assert _note(agg, [_fit()]) == "\n  no λ fit accepted (0/3)"
    assert _note(agg, []) == ""
    some = {"lambda_mean_um": 80.0, "lambda_sem_um": 2.0, "n_lambda_ok": 1, "n": 2}
    text = _note({**some, "r_squared_mean": 0.95}, [beyond[0]], "px")
    assert text == "\n  λ=80±2 px, R²=0.95 (1/2 fits accepted, 1 beyond the stack)"


def test_retention_divides_by_the_covered_width_not_the_window(tmp_path, last_axes):
    # Regression (M2): a stack covering 50 µm of a 0-100 µm window and keeping all its
    # signal has a normalised AUC of 50; it was drawn as 0.5 retained, not 1.
    windows = [parse_window([0, 100]), parse_window([0, 10])]
    row = _auc_row("A", 0, windows, 1.0)
    row["result"]["auc"]["0_100um"].update(normalized=50.0, covered_um=50.0)
    plot_retention_multiwindow([row], {"A": "#3F6AB3"}, windows, tmp_path / "r", title="t")
    assert _means(last_axes()) == [1.0, 1.0]


def test_depth_groups_get_distinct_colours_unless_the_manifest_sets_them():
    # GEN-1: unnamed materials all took one grey, and "Glass-Coral" took Glass's blue
    from fluorostats.depth_figures import group_colours

    groups = [
        {"name": "Glass"},
        {"name": "Glass-Coral"},
        {"name": "PEG"},
        {"name": "Alginate", "color": "#123456"},
    ]
    colours = group_colours(groups)
    assert colours["Alginate"] == "#123456"
    assert len(set(colours.values())) == 4
    marked = group_colours([{"name": "PEG"}, {"name": "Glass", "control": True}])
    assert marked == {"PEG": FIGURE_SERIES[0], "Glass": FIGURE_SERIES[CONTROL_SLOT]}


def _auc_names(tmp_path, last_axes, names, stem):
    """Draw the AUC figure of one stack per condition named ``names``; its axes and figure width."""
    window = parse_window([0, 10])
    rows = [_auc_row(n, 0, [window], 0.5) for n in names]
    plot_auc(rows, dict.fromkeys(names, "#3F6AB3"), window, tmp_path / stem)
    ax = last_axes()
    return ax, [t.get_text() for t in ax.get_xticklabels()], ax.figure.get_figwidth()


def test_auc_names_that_fit_are_left_as_they_are(tmp_path, last_axes):
    ax, texts, width = _auc_names(tmp_path, last_axes, ["A", "B", "C", "D"], "fit")
    assert texts == ["A", "B", "C", "D"]
    assert {t.get_rotation() for t in ax.get_xticklabels()} == {0.0}
    assert width == pytest.approx(3.6)


def test_auc_names_that_run_into_each_other_wrap_between_words(tmp_path, last_axes):
    names = ["Has a blank, deep", "Wrong-size blank", "No blank at all"]
    ax, texts, width = _auc_names(tmp_path, last_axes, names, "wrap")
    assert [t.replace("-\n", "-").replace("\n", " ") for t in texts] == names
    assert any("\n" in t for t in texts)
    assert {t.get_rotation() for t in ax.get_xticklabels()} == {0.0}
    assert width == pytest.approx(3.6)


def test_many_auc_names_are_angled_cut_and_given_room(tmp_path, last_axes):
    names = [f"Group {i:02d}" for i in range(1, 9)]
    ax, texts, width = _auc_names(tmp_path, last_axes, names, "angled")
    assert texts == names
    assert {t.get_rotation() for t in ax.get_xticklabels()} == {40.0}
    assert width >= 3.6  # widened when neighbours would not stand apart


def test_an_auc_name_too_long_to_wrap_is_angled_and_cut(tmp_path, last_axes):
    long = "A very long condition name that keeps going well past any reasonable chart label width"
    ax, texts, width = _auc_names(tmp_path, last_axes, [long, "B"], "long")
    assert texts == [long[:27].rstrip() + "…", "B"]
    assert {t.get_rotation() for t in ax.get_xticklabels()} == {40.0}
    # how wide the cut name is, so whether the figure had to widen to keep the two names apart,
    # depends on the installed fonts: the check is that they stand apart (a line and a bit across
    # their lean, as `figure_fit` measures it), widened or not, and that the default width holds
    # where the names already stand apart
    xs = ax.transData.transform([(x, 0) for x in ax.get_xticks()])[:, 0]
    line = max(t.get_fontsize() for t in ax.get_xticklabels()) * ax.figure.dpi / 72
    need = figure_fit._NAME_LEADING * line / np.sin(np.radians(figure_fit._NAME_ANGLE))
    assert np.diff(xs).min() >= need * 0.99
    assert width >= 3.6


def test_an_unbreakable_auc_name_that_still_does_not_fit_is_angled(tmp_path, last_axes):
    names = [f"Supercalifragilistic{i}" for i in range(4)]
    ax, texts, _ = _auc_names(tmp_path, last_axes, names, "word")
    assert texts == names
    assert {t.get_rotation() for t in ax.get_xticklabels()} == {40.0}


def test_each_stack_is_drawn_over_the_band_and_under_the_mean(tmp_path, last_axes):
    # ood L18: with two stacks the band's edges are the stacks; drawn under the band the
    # caption's "faint: each stack" showed nothing
    z = np.arange(0.0, 21.0, 5.0)
    curves = [np.exp(-z / 10), np.exp(-z / 14)]
    rows = [
        {
            "group": "A",
            "stack": f"s{i}",
            "role": "primary",
            "result": {"depth_um": z, "normalized": c},
        }
        for i, c in enumerate(curves)
    ]
    mean, sem = np.mean(curves, 0), np.std(curves, 0, ddof=1) / np.sqrt(2)
    aggs = {"A": {"depth_um": z, "norm_mean": mean, "norm_sem": sem, "n": 2}}
    plot_depth_curves(rows, aggs, {"A": "#3F6AB3"}, "normalized", "y", "t", tmp_path / "c")
    ax = last_axes()
    band = max(c.get_zorder() for c in ax.collections)
    lines = sorted(ln.get_zorder() for ln in ax.get_lines())
    assert lines[:2] == [2.5, 2.5] and band < 2.5 < lines[-1]


@pytest.mark.parametrize("n_groups", [2, 4, 7, 10])
def test_depth_legend_never_sits_on_the_curves(tmp_path, last_axes, n_groups):
    """However many conditions there are, the legend covers no curve: left inside the
    plot where it is clear of them, else below it (the figure made taller to hold it), in
    as many columns as the figure's width holds; past ten a panel per group."""
    z = np.arange(0.0, 101.0, 5.0)
    rows, aggs, colors = [], {}, {}
    for g in range(n_groups):
        name = f"Condition {g + 1} h, λ=126±20 µm"
        curve = 100 * np.exp(-z / (20 + 10 * g))
        result = {"depth_um": z, "normalized": curve}
        rows.append({"group": name, "stack": "s", "role": "primary", "result": result})
        aggs[name] = {"depth_um": z, "norm_mean": curve, "norm_sem": np.zeros_like(z), "n": 1}
        colors[name] = "#3F6AB3"
    plot_depth_curves(rows, aggs, colors, "normalized", "y", "t", tmp_path / "curves")
    ax = last_axes()
    fig = ax.figure
    renderer = fig.canvas.get_renderer()
    legend = ax.get_legend()
    box = legend.get_window_extent(renderer)
    for line in ax.get_lines():
        xy = ax.transData.transform(line.get_xydata())
        inside = (
            (xy[:, 0] > box.x0) & (xy[:, 0] < box.x1) & (xy[:, 1] > box.y0) & (xy[:, 1] < box.y1)
        )
        assert not inside.any(), f"the legend covers {line.get_label()}"
    assert box.x1 <= fig.bbox.x1 + 1 and box.y0 >= 0


def test_a_plot_without_labels_draws_no_legend(tmp_path, last_axes):
    z = np.arange(0.0, 11.0, 5.0)
    rows = [
        {"group": "A", "stack": "s", "role": "primary", "result": {"depth_um": z, "normalized": z}}
    ]
    plot_depth_curves(rows, {"A": None}, {"A": "#3F6AB3"}, "normalized", "y", "t", tmp_path / "c")
    assert last_axes().get_legend() is None
    assert last_axes().figure.get_figwidth() == pytest.approx(4.6)


def test_groups_past_the_palette_share_the_first_colour_and_draw_no_marks(tmp_path, last_axes):
    windows = [parse_window([0, 10]), parse_window("full")]
    # names that form no series ("G0", "G1", … would: a number glued to one letter is a level)
    names = [f"G{chr(97 + i)}" for i in range(22)]
    rows = [_auc_row(n, 0, windows, 0.5) for n in names]
    colors = group_colours([{"name": n} for n in names])
    assert set(colors.values()) == {FIGURE_SERIES[0]}
    plot_retention_multiwindow(rows, colors, windows, tmp_path / "ret", title="t")
    assert not last_axes().patches  # no hatched bars
    z = np.linspace(0, 10, 8)
    aggs = {
        n: {"depth_um": z, "norm_mean": np.exp(-z / 5), "norm_sem": np.zeros(8), "n": 1}
        for n in names
    }
    curves = [
        {
            "group": n,
            "stack": "s",
            "role": "aux",
            "result": {"depth_um": z, "normalized": np.exp(-z / 5)},
        }
        for n in names
    ]
    plot_depth_curves(curves, aggs, colors, "normalized", "y", "t", tmp_path / "c")
    assert {ln.get_marker() for ln in last_axes().get_lines()} == {"None"}


def test_depth_curves_of_thirty_groups_are_a_panel_each_named_over_it_and_no_legend(
    tmp_path, last_axes
):
    # thirty curves in one plot needed a legend of thirty swatches
    names = [f"Ψ sample {chr(0x3B1 + i)}" for i in range(30)]
    z = np.linspace(0, 40, 9)
    aggs = {
        n: {"depth_um": z, "norm_mean": np.exp(-z / (10 + i)), "norm_sem": np.zeros(9), "n": 2}
        for i, n in enumerate(names)
    }
    curves = [
        {"group": n, "stack": "s", "role": "primary", "result": {"depth_um": z, "normalized": a}}
        for n, a in ((n, aggs[n]["norm_mean"]) for n in names)
    ]
    colors = group_colours([{"name": n} for n in names])
    plot_depth_curves(
        curves, aggs, colors, "normalized", "Normalised", "t", tmp_path / "c", (0, 20)
    )
    fig = last_axes().figure
    shown = [ax for ax in fig.axes if ax.get_visible() and ax.axison]
    assert len(shown) == 30
    assert [ax.get_title() for ax in shown] == [f"{n} (n=2)" for n in names]
    assert all(ax.get_legend() is None for ax in fig.axes)
    # each panel draws its own group, in that group's colour
    assert {ax.get_lines()[-1].get_color() for ax in shown} == set(colors.values())
    assert (tmp_path / "c.png").is_file()


def test_the_dots_caption_says_when_a_whisker_is_left_out_and_which_spread_it_is():
    from fluorostats.depth_figures import _dots_caption

    window = parse_window([0, 10])
    few = [_auc_row("A", i, [window], 1.0) for i in range(3)]
    # fewer than ten stacks in every group: the SD, as the board draws condition means
    assert _dots_caption(few) == "Line: mean ± SD (no whisker under 3 stacks)"
    many = [_auc_row("A", i, [window], 1.0) for i in range(10)]
    assert _dots_caption(many) == "Line: mean ± SEM (no whisker under 3 stacks)"


def test_the_auc_whisker_is_the_sd_for_few_stacks(tmp_path, last_axes):
    window = parse_window([0, 10])
    rows = [_auc_row("A", i, [window], v) for i, v in enumerate((1.0, 1.2, 1.1))]
    plot_auc(rows, {"A": "#3F6AB3"}, window, tmp_path / "sd", use_normalized=True)
    (_, lo), (_, hi) = last_axes().containers[0].lines[2][0].get_segments()[0]
    assert (hi - lo) / 2 == pytest.approx(np.std([10.0, 12.0, 11.0], ddof=1))


def test_retention_of_many_groups_is_a_panel_per_window_and_a_row_per_group(tmp_path, monkeypatch):
    kept = []
    monkeypatch.setattr(plt, "close", lambda fig=None: kept.append(fig))
    windows = [parse_window([0, 10]), parse_window("full")]
    names = [f"Cond {i}" for i in range(1, 31)]
    rows = [_auc_row(n, i, windows, 0.5 + 0.01 * i) for n in names for i in range(3)]
    plot_retention_multiwindow(
        rows, dict.fromkeys(names, FIGURE_SERIES[0]), windows, tmp_path / "r", ylabel="Kept"
    )
    fig = kept[-1]
    first, second = fig.axes[:2]
    assert [t.get_text() for t in first.get_yticklabels()][:2] == ["Cond 1", "Cond 2"]
    assert (first.get_title(), second.get_title()) == ("0–10 µm", "full depth")
    assert fig.get_supxlabel() == "Kept" and first.get_legend() is None
    assert len(_means(first)) == 30
    plt.close("all")


# ---- round 10: λ overlay, beeswarm, extra fields, captions, one name, print geometry ----


def _accepted_fit(ok: bool):
    return PenetrationFit(
        lambda_um=10.0, I0=100.0, offset=None, r_squared=0.99 if ok else 0.2,
        rmse=0.0, n_points=21, fit_ok=ok,
    )  # fmt: skip


@pytest.mark.parametrize("accepted, drawn", [(1, False), (2, True), (3, True)])
def test_the_lambda_model_is_drawn_only_when_half_the_groups_fits_were_accepted(
    tmp_path, last_axes, accepted, drawn
):
    rows, aggs, _ = _overlay_case(0.0, False)
    fits = [_accepted_fit(i < accepted) for i in range(4)]
    rows = [{**rows[0], "stack": f"s{i}", "result": {**rows[0]["result"], "fit": f}} for i, f in enumerate(fits)]  # fmt: skip
    aggs["A"] = {**aggs["A"], "n": 4, "n_lambda_ok": accepted}
    plot_depth_curves(rows, aggs, {"A": "#3F6AB3"}, "bg_subtracted", "y", "t", tmp_path / "c")
    overlay = [ln for ln in last_axes().get_lines() if ln.get_zorder() == 4]
    assert bool(overlay) is drawn
    assert f"({accepted}/4 fits accepted)" in last_axes().get_legend().get_texts()[0].get_text()


def test_auc_dots_stand_apart_only_where_they_would_overlap(tmp_path, last_axes):
    window = parse_window([0, 10])
    values = (1.0, 1.0001, 1.0002, 5.0, 9.0)
    rows = [_auc_row("A", i, [window], v) for i, v in enumerate(values)]
    plot_auc(rows, {"A": "#3F6AB3"}, window, tmp_path / "s")
    offsets = last_axes().collections[0].get_offsets()
    xs, ys = offsets[:, 0], offsets[:, 1]
    assert np.all(np.abs(xs) <= 0.2 + 1e-9)  # within the group's ±0.2
    lone = [x for x, y in zip(xs, ys) if y > 20]  # 50 and 90: nothing near them
    assert lone == [0.0, 0.0]
    close = sorted(x for x, y in zip(xs, ys) if y < 20)  # three near-equal values
    assert len(set(close)) == 3 and min(np.diff(close)) > 0.04


def test_extra_fields_are_open_circles_and_the_caption_says_what_is_drawn(tmp_path, last_axes):
    window = parse_window([0, 10])
    rows = [_auc_row("A", i, [window], 1.0 + i) for i in range(3)]
    rows.append(_auc_row("A", 9, [window], 7.0, role="aux"))
    plot_auc(rows, {"A": "#3F6AB3"}, window, tmp_path / "s")
    ax = last_axes()
    hollow = [
        c for c in ax.collections if isinstance(c, PathCollection) and c.get_facecolor().size == 0
    ]
    assert len(hollow) == 1 and hollow[0].get_offsets()[0][1] == pytest.approx(70.0)
    caption = " ".join(t.get_text() for t in ax.figure.texts)
    assert "mean ± SD" in caption and "extra fields" in caption  # three stacks: SD
    # no extra field: the caption says only what is drawn
    plt.close("all")
    plot_auc(rows[:3], {"A": "#3F6AB3"}, window, tmp_path / "t")
    caption = " ".join(t.get_text() for t in last_axes().figure.texts)
    assert "mean ± SD" in caption and "extra field" not in caption


def test_depth_curves_say_their_band_and_retention_has_one_name(tmp_path, last_axes):
    rows, aggs, _ = _overlay_case(0.0, False)
    plot_depth_curves(rows, aggs, {"A": "#3F6AB3"}, "bg_subtracted", "y", "t", tmp_path / "c")
    assert "mean ± SEM" in " ".join(t.get_text() for t in last_axes().figure.texts)
    plt.close("all")
    windows = [parse_window([0, 10]), parse_window("full")]
    rows = [_auc_row("A", i, windows, 0.5) for i in range(3)]
    plot_retention_multiwindow(rows, {"A": "#3F6AB3"}, windows, tmp_path / "r")
    # a saved figure carries no title of its own (r14 paper L9)
    assert last_axes().get_title() == ""


def test_saved_depth_curves_carry_no_title_unless_given(tmp_path, last_axes):
    # r14 paper L9: titled curves stood apart from the untitled AUC figures
    rows, aggs, _ = _overlay_case(0.0, False)
    plot_depth_curves(rows, aggs, {"A": "#3F6AB3"}, "bg_subtracted", "y", None, tmp_path / "c")
    assert last_axes().get_title() == ""
    plt.close("all")
    plot_depth_curves(rows, aggs, {"A": "#3F6AB3"}, "bg_subtracted", "y", "t", tmp_path / "c")
    assert last_axes().get_title() == "t"


def test_the_signal_left_at_a_depth_is_drawn_in_percent_as_the_board_names_it(tmp_path, last_axes):
    # r14 paper L9: a run that measured the signal left at a depth saved no figure of it
    from fluorostats.depth_figures import plot_retention

    window = parse_window([0, 10])
    rows = [_auc_row("A", i, [window], 1.0) for i in range(3)]
    for i, r in enumerate(rows):
        r["result"]["retention"] = {12.5: 0.2 + 0.1 * i}
    plot_retention(rows, {"A": "#3F6AB3"}, 12.5, tmp_path / "fig_retention_12p5um")
    ax = last_axes()
    assert ax.get_ylabel() == "Signal left (%) at 12.5 µm"
    assert ax.get_title() == ""
    dots = [c for c in ax.collections if isinstance(c, PathCollection) and len(c.get_offsets())]
    drawn = np.concatenate([c.get_offsets()[:, 1] for c in dots])
    assert sorted(np.round(drawn, 6)) == [20.0, 30.0, 40.0]
    assert (tmp_path / "fig_retention_12p5um.png").exists()


def test_depth_figures_are_saved_at_the_export_resolution(tmp_path, monkeypatch):
    from fluorostats import depth_figures, pubfig

    saved = []
    monkeypatch.setattr(depth_figures, "save_figure", lambda fig, outs, **k: saved.append(outs))
    window = parse_window([0, 10])
    plot_auc([_auc_row("A", 0, [window], 1.0)], {"A": "#3F6AB3"}, window, tmp_path / "s")
    assert [d for o in saved for p, d in o.items() if p.suffix == ".png"] == [pubfig.EXPORT_DPI]


def test_a_group_of_extra_fields_only_draws_its_open_circles_and_no_mean(tmp_path, last_axes):
    window = parse_window([0, 10])
    rows = [_auc_row("A", 0, [window], 1.0), _auc_row("B", 1, [window], 2.0, role="aux")]
    plot_auc(rows, {"A": "#3F6AB3", "B": "#123456"}, window, tmp_path / "s")
    ax = last_axes()
    assert len([c for c in ax.collections if c.get_facecolor().size == 0]) == 1
    assert len(_means(ax)) == 1  # A's; B has no stack in the mean
    from fluorostats.plots import dot_spacing

    assert dot_spacing([float("nan")], 3.0) == 0.0  # a window no stack reaches


def _twelve_groups(names, fits=True):
    """Depth rows and aggregates of ``names``, each group's curve decaying more slowly,
    with an accepted λ fit when ``fits`` (its legend entry then takes a second line)."""
    z = np.arange(0.0, 93.0, 4.0)
    rows, aggs = [], {}
    for g, name in enumerate(names):
        lam = 20.0 + 10 * g
        curve = 600 * np.exp(-z / lam)
        fit = PenetrationFit(lam, 600.0, None, 0.99, 1.0, z.size, True)
        for i in range(2):
            result = {"depth_um": z, "bg_subtracted": curve, "normalized": curve / 600}
            result.update({"fit": fit} if fits else {})
            rows.append({"group": name, "stack": f"s{i}", "role": "primary", "result": result})
        aggs[name] = {
            "depth_um": z,
            "sub_mean": curve,
            "sub_sem": np.zeros_like(z),
            "norm_mean": curve / 600,
            "norm_sem": np.zeros_like(z),
            "n": 2,
        }
        if fits:
            aggs[name].update(
                {
                    "lambda_mean_um": lam,
                    "lambda_sem_um": 1.0,
                    "n_lambda_ok": 2,
                    "r_squared_mean": 0.99,
                }
            )
    return rows, aggs


def _saved_canvas(fig):
    """The canvas the saved file has, in display units: the figure, or its tight crop
    when the save is tight (the house theme's ``savefig.bbox``)."""
    if matplotlib.rcParams["savefig.bbox"] != "tight":
        return fig.bbox
    box = fig.get_tightbbox(fig.canvas.get_renderer())
    box = box.padded(matplotlib.rcParams["savefig.pad_inches"])
    return Bbox.from_extents(*(v * fig.dpi for v in box.extents))


def _outside(texts, canvas, renderer):
    """The texts of ``texts`` drawn past ``canvas`` (by more than a pixel)."""
    out = []
    for t in texts:
        e = t.get_window_extent(renderer)
        if min(e.x0 - canvas.x0, e.y0 - canvas.y0, canvas.x1 - e.x1, canvas.y1 - e.y1) < -1:
            out.append(t.get_text())
    return out


def _axis_texts(ax):
    """The titles of ``ax`` and the tick labels it draws (those within its limits)."""
    ticks = []
    for axis in (ax.xaxis, ax.yaxis):
        lo, hi = sorted(axis.get_view_interval())
        ticks += [t.label1 for t in axis.get_major_ticks() if lo <= t.get_loc() <= hi]
    return [ax.yaxis.label, ax.xaxis.label, *ticks]


_TWELVE_YLABELS = {
    "bg_subtracted": "Mean signal intensity (a.u., blank-subtracted)",
    "normalized": "Normalised intensity (mean of the first 3 slices = 1)",
}


@pytest.mark.parametrize("ykey", ["bg_subtracted", "normalized"])
def test_twelve_condition_depth_curves_keep_their_axis_text_inside_the_saved_file(
    tmp_path, last_axes, ykey
):
    # r14 desktop G1: under matplotlib 3.10 the y title of a 12-condition depth figure was
    # cut off in the saved file (its long legend moved below the plot); 3.11 keeps it whole
    from fluorostats import pubfig

    names = [f"Group {g + 1:02d}" for g in range(12)]
    rows, aggs = _twelve_groups(names)
    colors = dict.fromkeys(names, "#3F6AB3")
    with matplotlib.rc_context(pubfig.THEMES["house"](1.0)):
        plot_depth_curves(rows, aggs, colors, ykey, _TWELVE_YLABELS[ykey], None, tmp_path / "c")
        ax = last_axes()
        fig = ax.figure
        fig.canvas.draw()
        texts = _axis_texts(ax)
        assert _outside(texts, _saved_canvas(fig), fig.canvas.get_renderer()) == []


_LONG_NAMES = [f"Formulation number {g + 1} with a long crosslinker name" for g in range(10)]


@pytest.mark.parametrize("theme", [None, "house"])
@pytest.mark.parametrize(
    ("names", "fits", "ylabel"),
    [
        ([f"Group {g + 1:02d}" for g in range(10)], True, _TWELVE_YLABELS["bg_subtracted"]),
        (_LONG_NAMES, False, "Background-subtracted intensity (a.u.)"),
        (_LONG_NAMES, True, _TWELVE_YLABELS["normalized"]),
    ],
)
def test_a_y_title_fitted_before_the_legend_moved_below_is_fitted_again(
    tmp_path, last_axes, theme, names, fits, ylabel
):
    # r14 desktop G1: moving the legend below the plot made the figure taller, so the y
    # title was measured against a stretched plot; laid out again the plot was shorter and
    # the title ran past it, out of a default save and above the plot of a tight one
    from fluorostats import pubfig

    rows, aggs = _twelve_groups(names, fits)
    rc = pubfig.THEMES[theme](1.0) if theme else {}
    with matplotlib.rc_context(rc):
        plot_depth_curves(
            rows,
            aggs,
            dict.fromkeys(names, "#3F6AB3"),
            "bg_subtracted",
            ylabel,
            None,
            tmp_path / "c",
        )
        ax = last_axes()
        fig = ax.figure
        fig.canvas.draw()
        renderer = fig.canvas.get_renderer()
        texts = _axis_texts(ax)
        assert _outside(texts, fig.bbox, renderer) == []  # within the laid-out figure
        assert _outside(texts, _saved_canvas(fig), renderer) == []
        title, plot = ax.yaxis.label.get_window_extent(renderer), ax.get_window_extent(renderer)
        assert "\n" in ax.get_ylabel()  # wrapped, and so no taller than the plot
        assert title.y0 >= plot.y0 - 1 and title.y1 <= plot.y1 + 1
        assert ax.get_legend().get_window_extent(renderer).y1 < plot.y0  # still below it


def test_a_y_title_no_wrap_fits_keeps_its_wrap_and_the_figure_is_saved(tmp_path, last_axes):
    names = [f"Group {g + 1:02d}" for g in range(10)]
    rows, aggs = _twelve_groups(names)
    ylabel = " ".join(f"{i}" * 80 for i in range(1, 4))  # every word taller than the plot
    colors = dict.fromkeys(names, "#3F6AB3")
    plot_depth_curves(rows, aggs, colors, "bg_subtracted", ylabel, None, tmp_path / "c")
    assert last_axes().get_ylabel() == "\n".join(ylabel.split())
    assert _saved(tmp_path / "c") == [True, True]


def test_the_y_title_is_fitted_again_only_while_wrapping_makes_it_shorter(
    tmp_path, last_axes, monkeypatch
):
    # a title whose wraps alternated at one height (a word taller than the plot) was
    # fitted again and laid out again without end, and the figure never saved
    from fluorostats import figure_fit

    wraps = iter(["A B\nC", "A\nB C"] * 50)

    def alternate(fig, ax):
        ax.set_ylabel(next(wraps))
        return True

    names = [f"Group {g + 1:02d}" for g in range(10)]
    rows, aggs = _twelve_groups(names)
    monkeypatch.setattr(figure_fit, "fit_ylabel", alternate)
    colors = dict.fromkeys(names, "#3F6AB3")
    plot_depth_curves(rows, aggs, colors, "bg_subtracted", "A B C", None, tmp_path / "c")
    assert _saved(tmp_path / "c") == [True, True]
    assert last_axes().get_ylabel() == "A B\nC"  # the wrap that was no shorter is undone


_SWEEP_NAMES = [
    "Hydrogel formulation with 10 % w/v crosslinker, day {i}",
    "µ-slide 5 µm channel, 37 °C, replicate series {i}",
    "Sample set {i}",
    "Ünïcödé — tracer ⟨{i}⟩ in a very long condition name that keeps going past any label width",
]


def _sweep_names(n):
    return [_SWEEP_NAMES[i % 4].format(i=i + 1) for i in range(n)]


@pytest.mark.parametrize("n", [1, 2, 7])
@pytest.mark.parametrize("normalized", [True, False])
def test_long_auc_names_and_the_value_title_stay_inside_the_figure(
    tmp_path, last_axes, n, normalized
):
    # r16 figure sweep: a lone long name was never fitted and ran past both sides; names
    # angled under the plot shortened it after its title was fitted, which then ran past the top
    window = parse_window([0, 12])
    names = _sweep_names(n)
    rows = [
        _auc_row(g, i, [window], 0.3 + 0.1 * k + 0.05 * i)
        for k, g in enumerate(names)
        for i in range(2)
    ]
    plot_auc(rows, dict.fromkeys(names, "#3F6AB3"), window, tmp_path / "a", normalized)
    ax = last_axes()
    fig = ax.figure
    fig.canvas.draw()
    assert _outside(_axis_texts(ax), fig.bbox, fig.canvas.get_renderer()) == []


def test_thirty_long_panel_titles_wrap_to_their_panels_inside_the_figure(tmp_path, last_axes):
    # r16 figure sweep: the right column's long names ran up to 22 px past the figure
    names = _sweep_names(30)
    z = np.linspace(0, 20, 11)
    aggs = {
        n: {"depth_um": z, "norm_mean": np.exp(-z / (8 + i)), "norm_sem": np.zeros(11), "n": 2}
        for i, n in enumerate(names)
    }
    curves = [
        {"group": n, "stack": "s", "role": "primary", "result": {"depth_um": z, "normalized": a}}
        for n, a in ((n, aggs[n]["norm_mean"]) for n in names)
    ]
    colors = group_colours([{"name": n} for n in names])
    plot_depth_curves(curves, aggs, colors, "normalized", "Normalised", None, tmp_path / "c")
    fig = last_axes().figure
    fig.canvas.draw()
    renderer = fig.canvas.get_renderer()
    panels = [ax for ax in fig.axes if ax.axison]
    assert _outside([ax.title for ax in panels], fig.bbox, renderer) == []
    for ax in panels:
        assert ax.title.get_window_extent(renderer).width <= ax.get_window_extent(renderer).width
    assert any("\n" in ax.get_title() for ax in panels)


def test_a_title_of_one_word_too_wide_is_made_smaller():
    from fluorostats import figure_fit

    fig, ax = plt.subplots(figsize=(2, 2))
    ax.set_title("Supercalifragilisticexpialidocious" * 2)
    size = ax.title.get_fontsize()
    fig.canvas.draw()
    assert figure_fit.fit_titles(fig, [ax])
    renderer = fig.canvas.get_renderer()
    assert ax.title.get_fontsize() < size
    assert ax.title.get_window_extent(renderer).width <= ax.get_window_extent(renderer).width + 1
    assert not figure_fit.fit_titles(fig, [ax])  # fits now: left as it is
    plt.close(fig)


def test_a_title_with_no_room_at_all_is_fitted_in_a_bounded_number_of_steps():
    from fluorostats import figure_fit

    fig, ax = plt.subplots(figsize=(2, 2))
    title = ax.set_title("Supercalifragilisticexpialidocious")
    fig.canvas.draw()
    assert figure_fit.fit_width(title, 0.0)  # returns: no endless shrinking toward no room
    plt.close(fig)


def test_a_lone_unbreakable_auc_name_too_wide_is_angled_without_widening(tmp_path, last_axes):
    ax, texts, width = _auc_names(tmp_path, last_axes, ["Supercalifragilistic" * 4], "lone")
    assert {t.get_rotation() for t in ax.get_xticklabels()} == {40.0}
    assert width == pytest.approx(3.6)  # no neighbour to stand apart from


def test_an_axis_with_no_names_has_none_to_fit():
    from fluorostats import figure_fit

    fig, ax = plt.subplots()
    ax.set_xticks([])
    assert not figure_fit.fit_names(fig, ax)
    plt.close(fig)

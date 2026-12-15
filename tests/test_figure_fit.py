"""Tests for fluorostats.figure_fit: a figure's text is refitted only when it does not fit."""

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import pytest  # noqa: E402

from fluorostats.figure_fit import fit_legend  # noqa: E402


@pytest.fixture
def axes():
    fig, ax = plt.subplots(figsize=(4.6, 3.6))
    yield fig, ax
    plt.close(fig)


def _curves(ax, names):
    x = np.linspace(0, 90, 30)
    for i, name in enumerate(names):
        ax.plot(x, 700 * np.exp(-x / (20 + 6 * i)), label=name)


def test_a_legend_clear_of_the_lines_stays_where_it_is(axes):
    fig, ax = axes
    x = np.linspace(0, 90, 30)
    ax.plot(x, 700 * np.exp(-x / 20), label="Only condition")
    ax.legend(loc="upper right")
    before = ax.get_legend().get_window_extent(fig.canvas.get_renderer()).bounds
    assert fit_legend(fig, ax) is False
    assert ax.get_legend().get_window_extent(fig.canvas.get_renderer()).bounds == before
    assert fig.get_figwidth() == pytest.approx(4.6)


def test_no_legend_is_nothing_to_fit(axes):
    fig, ax = axes
    _curves(ax, ["A"])
    assert fit_legend(fig, ax) is False


def _below_the_plot(fig, ax):
    """Whether the legend of ``ax`` sits under the plot and its x-axis title, within the
    figure's width."""
    renderer = fig.canvas.get_renderer()
    box = ax.get_legend().get_window_extent(renderer)
    return box.y1 <= ax.xaxis.get_tightbbox(renderer).y0 and box.width <= fig.bbox.width


def test_a_legend_over_the_lines_goes_below_the_plot_and_the_figure_grows_taller(axes):
    # tc aes 9: beside the plot a legend took 45 % of the figure's width
    fig, ax = axes
    long = "A very long condition name that keeps going well past any reasonable chart label width"
    _curves(ax, ["Cond 1", "Cond 2", "Cond 3", "Cond 4", "Cond 5", "Cond 6", f"{long}\nλ=21 µm"])
    ax.set_xlabel("Depth (µm)")
    ax.legend()
    fig.canvas.draw()  # as the figure is laid out before it is fitted
    assert fit_legend(fig, ax) is True
    legend = ax.get_legend()
    assert _below_the_plot(fig, ax)
    assert fig.get_figwidth() == pytest.approx(4.6) and fig.get_figheight() > 3.6
    texts = [t.get_text() for t in legend.get_texts()]
    assert texts[:6] == [f"Cond {i}" for i in range(1, 7)]
    first, second = texts[6].split("\n")
    assert first == "A very long condition name that keeps…" and second == "λ=21 µm"


def test_a_legend_of_many_entries_takes_as_many_columns_as_the_width_holds(axes):
    fig, ax = axes
    _curves(ax, [f"Group {i:02d} (n=2)\nλ=21±0 µm" for i in range(1, 13)])
    ax.legend()
    fig.canvas.draw()  # as the figure is laid out before it is fitted
    assert fit_legend(fig, ax) is True
    assert ax.get_legend()._ncols > 1 and _below_the_plot(fig, ax)


def test_a_legend_over_bars_or_scattered_points_goes_below_the_plot(axes):
    # W38b: the retention chart's legend sat over its bars (only lines were checked)
    fig, ax = axes
    for i, name in enumerate(["Glass deep", "Hollow deep", "Glass short", "Hollow short"]):
        ax.bar([i], [0.9], label=name)
    ax.legend(loc="lower left")
    fig.canvas.draw()
    assert fit_legend(fig, ax) is True
    assert _below_the_plot(fig, ax)
    fig2, ax2 = plt.subplots(figsize=(4.6, 3.6))
    grid = np.mgrid[0:2:21j, 0:0.3:16j].reshape(2, -1)  # points over the whole lower band
    ax2.scatter(grid[0], grid[1], label="points")
    ax2.set_ylim(0, 1)
    ax2.legend(loc="lower center")
    fig2.canvas.draw()
    assert fit_legend(fig2, ax2) is True
    plt.close(fig2)


def test_a_legend_clear_of_short_bars_band_and_points_stays(axes):
    fig, ax = axes
    ax.bar([0, 1], [0.2, 0.3], label="bars")
    ax.scatter([0, 1], [0.2, 0.3], label="points")
    ax.fill_between([0, 1], [0.1, 0.1], [0.3, 0.3], label="band")
    ax.errorbar([0, 1], [0.2, 0.3], yerr=0.05, fmt="none")
    ax.set_ylim(0, 1)
    ax.legend(loc="upper right")
    fig.canvas.draw()
    before = ax.get_legend().get_window_extent(fig.canvas.get_renderer()).bounds
    assert fit_legend(fig, ax) is False
    assert ax.get_legend().get_window_extent(fig.canvas.get_renderer()).bounds == before


# ---- names cut so they stay apart (P8), shared prefixes, thousands (W46) ----

_LONG = (
    "Primary human dermal fibroblasts passage 4 seeded at 20000 cells per cm2 on 5 percent "
    "Glass cured 30 s at 405 nm then treated with "
)


def test_long_names_cut_in_the_middle_stay_apart():
    from fluorostats.figure_fit import distinct_names

    names = [_LONG + "TGF-beta1 10 ng per mL", _LONG + "vehicle", "Short"]
    cut = distinct_names(names, 28)
    assert cut[2] == "Short"  # a name that fits is left whole
    assert all(len(c) <= 28 and "…" in c for c in cut[:2])
    assert len(set(cut)) == 3
    assert cut[1].endswith("vehicle") and cut[0].startswith("Primary")


def test_names_sharing_their_first_words_lose_them_to_the_axis_title():
    from fluorostats.figure_fit import short_names

    names = [_LONG + "TGF-beta1 10 ng per mL", _LONG + "vehicle"]
    shown, prefix = short_names(names, 28)
    assert prefix == _LONG.rstrip() + " …"
    assert shown == ["TGF-beta1 10 ng per mL", "vehicle"]
    # names that fit, or share no whole word, keep everything
    assert short_names(["Cond 1", "Cond 2"], 28) == (["Cond 1", "Cond 2"], "")
    rtl = ["مجموعة المعالجة", "קבוצת טיפול", "12", "1e-3"]
    assert short_names(rtl, 28) == (rtl, "")


def test_names_that_cannot_be_told_apart_become_numbered_keys():
    from fluorostats.figure_fit import short_names

    names = ["x" * 40 + "a" + "y" * 40, "x" * 40 + "b" + "y" * 40]
    shown, key = short_names(names, 10)
    assert shown == ["1", "2"]
    assert key == f"1 = {names[0]}; 2 = {names[1]}"


@pytest.mark.parametrize("top", [1.2e6, 3.4e7, -2.5e9])
@pytest.mark.parametrize("which", ["x", "y"])
def test_values_past_a_million_draw_no_multiplier_over_the_axis(top, which):
    # r10 HIGH: "1e6" over the title while the ticks read 1,200,000 made the figure 10⁶ too large
    from fluorostats.figure_fit import thousands

    fig, ax = plt.subplots()
    ax.plot([0, top], [0, top])
    axis = ax.xaxis if which == "x" else ax.yaxis
    thousands(axis)
    fig.canvas.draw()
    labels = [
        t.get_text() for t in (ax.get_xticklabels() if which == "x" else ax.get_yticklabels())
    ]
    assert axis.get_offset_text().get_text() == ""
    assert axis.get_major_formatter().get_offset() == ""
    assert any(len(t.replace("−", "").replace(",", "")) >= 7 for t in labels), labels
    assert all("e" not in t for t in labels)
    plt.close(fig)


def test_large_values_take_thousands_separators():
    from fluorostats.figure_fit import thousands

    fig, ax = plt.subplots()
    ax.plot([0, 1], [0, 250000])
    thousands(ax.yaxis)
    fig.canvas.draw()
    labels = [t.get_text() for t in ax.get_yticklabels() if t.get_text()]
    assert "250,000" in labels or "200,000" in labels
    assert all("e" not in t for t in labels)
    ax.set_ylim(0, 0.5)  # small values keep the plain format
    fig.canvas.draw()
    assert "0.5" in [t.get_text() for t in ax.get_yticklabels()]
    ax.set_ylim(-2500.5, 2500.5)
    ax.set_yticks([-2000.5, 0, 2000.5])
    fig.canvas.draw()
    assert [t.get_text() for t in ax.get_yticklabels()] == ["−2,000.5", "0.0", "2,000.5"]
    plt.close(fig)


def test_names_sharing_their_start_say_it_once_under_the_plot(tmp_path, monkeypatch):
    from fluorostats import plots

    kept = []
    monkeypatch.setattr(plt, "close", lambda fig=None: kept.append(fig))
    names = [
        f"Long shared description of a condition and its treatment, dose {i}" for i in range(1, 7)
    ]
    df = pd.DataFrame({"condition": np.repeat(names, 3), "volume_fraction": np.arange(18.0)})
    plots.bar_mean_sem(df, "volume_fraction", tmp_path / "b.png")
    ax = kept[-1].axes[0]
    assert [t.get_text() for t in ax.get_xticklabels()] == [str(i) for i in range(1, 7)]
    assert ax.get_xlabel().replace("\n", " ") == (
        "Long shared description of a condition and its treatment, dose …"
    )


def test_the_ellipsis_after_the_shared_start_never_stands_alone_on_a_line():
    # r33 real-data N2: two conditions in a narrow box plot put the "…" on a line of its own
    from fluorostats import plots

    names = ["Endothelial inside lumen flow", "Endothelial inside lumen no flow monolayer"]
    df = pd.DataFrame({"condition": np.repeat(names, 1), "area": [14360.0, 3500.0]})
    fig = plots.boxplot_by_condition(df, "area", ylabel="Mean cluster area (µm²)")
    lines = fig.axes[0].get_xlabel().split("\n")
    plt.close(fig)
    assert " ".join(lines) == "Endothelial inside lumen …"
    assert all(line.strip("… ") for line in lines)


def test_angled_names_too_close_widen_the_figure():
    from fluorostats.figure_fit import fit_names

    fig, ax = plt.subplots(figsize=(1.5, 2))
    ax.set_xticks(range(10), [f"Supercalifragilistic{i}" for i in range(10)])
    fig.canvas.draw()
    assert fit_names(fig, ax) and fig.get_figwidth() > 1.5
    plt.close(fig)


def test_long_numbers_that_touch_are_thinned_and_numbers_that_fit_stay():
    from fluorostats import pubfig
    from fluorostats.figure_fit import fit_value_ticks, thousands

    pubfig.apply_style("house")  # 11 pt numbers, as a run's figures draw them

    def labels(fig, ax):
        fig.canvas.draw()
        return [t.get_window_extent() for t in ax.xaxis.get_ticklabels() if t.get_text()]

    fig, ax = plt.subplots(figsize=(3.6, 2))
    ax.plot([12_500, 27_500], [0, 1])
    thousands(ax.xaxis)
    fig.canvas.draw()
    before = len(ax.xaxis.get_majorticklocs())
    assert fit_value_ticks(fig, ax)
    boxes = sorted(labels(fig, ax), key=lambda b: b.x0)
    assert len(ax.xaxis.get_majorticklocs()) < before
    assert all(b.x0 - a.x1 >= 0 for a, b in zip(boxes, boxes[1:]))
    assert not fit_value_ticks(fig, ax)  # now they stand apart
    plt.close(fig)
    fig, ax = plt.subplots(figsize=(6, 2))
    ax.plot([0, 3], [0, 1])
    fig.canvas.draw()
    assert not fit_value_ticks(fig, ax)  # short numbers on a wide axis: left alone
    ax.set_xticks([0, 1], ["a", "b"])
    assert not fit_value_ticks(fig, ax)  # names, not numbers
    plt.close(fig)
    plt.rcdefaults()


def test_a_cut_legend_name_keeps_its_sample_count(axes):
    # r15 depth walk N6: a long name was cut with its "(n=3)", while the others kept theirs
    fig, ax = axes
    _curves(ax, ["x" * 100 + " (n=3)", "2 (repeat) (n=4)", f"{'y' * 60} (n=2)\nλ=21 µm"])
    ax.legend(loc="center")
    fig.canvas.draw()
    assert fit_legend(fig, ax) is True
    texts = [t.get_text() for t in ax.get_legend().get_texts()]
    assert texts[0].endswith("… (n=3)") and texts[0].startswith("x")
    assert texts[1] == "2 (repeat) (n=4)"
    first, second = texts[2].split("\n")
    assert first.endswith("… (n=2)") and second == "λ=21 µm"

"""Tests for fluorostats.figure_fit: a figure's text is refitted only when it does not fit."""

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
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


def test_a_legend_over_the_lines_goes_beside_the_plot_and_the_figure_widens(axes):
    fig, ax = axes
    long = "A very long condition name that keeps going well past any reasonable chart label width"
    _curves(ax, ["Cond 1", "Cond 2", "Cond 3", "Cond 4", "Cond 5", "Cond 6", f"{long}\nλ=21 µm"])
    ax.legend()
    fig.canvas.draw()  # as the figure is laid out before it is fitted
    assert fit_legend(fig, ax) is True
    legend = ax.get_legend()
    renderer = fig.canvas.get_renderer()
    assert legend.get_window_extent(renderer).x0 >= ax.get_window_extent(renderer).x1
    assert fig.get_figwidth() > 4.6
    texts = [t.get_text() for t in legend.get_texts()]
    assert texts[:6] == [f"Cond {i}" for i in range(1, 7)]
    first, second = texts[6].split("\n")
    assert first.endswith("…") and len(first) == 40 and second == "λ=21 µm"


def test_a_legend_taller_than_the_plot_takes_columns(axes):
    fig, ax = axes
    _curves(ax, [f"Group {i:02d} (n=2)\nλ=21±0 µm" for i in range(1, 13)])
    ax.legend()
    fig.canvas.draw()  # as the figure is laid out before it is fitted
    assert fit_legend(fig, ax) is True
    legend = ax.get_legend()
    renderer = fig.canvas.get_renderer()
    assert legend._ncols > 1
    assert legend.get_window_extent(renderer).height <= ax.get_window_extent(renderer).height

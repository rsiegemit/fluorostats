"""What the depth figures say: µm only for a calibrated run, "blank-subtracted" only where a
blank was given, long condition names kept apart, and whole ticks for values past a million."""

from __future__ import annotations

import json

import matplotlib
import numpy as np
import pytest
import tifffile
from click.testing import CliRunner

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
from depth_data import decay_stack, flat_stack  # noqa: E402
from fluorostats import depth_figures, figure_fit  # noqa: E402
from fluorostats.cli import cli  # noqa: E402
from fluorostats.depth import parse_window, window_label  # noqa: E402


# ---------------------------------------------------------------------------
# Depth figures say "µm" only for a calibrated run and "blank-subtracted" only
# where a blank was given (the retention figure's 1.05 clip is guarded in
# tests/test_depth_figures.py)
# ---------------------------------------------------------------------------


def _capture_figures(monkeypatch):
    """What each depth figure says as it is saved, by figure name (filled as figures are
    drawn): ``texts`` (everything written on it), and the first axes' ``xticks``, ``yticks``
    and ``offsets`` (the multipliers drawn beside its value axes)."""
    drawn = {}
    real = depth_figures.save_figure

    def capture(fig, outputs, **kwargs):
        fig.canvas.draw()
        ax = fig.axes[0]
        drawn[next(iter(outputs)).stem] = {
            "texts": [
                " ".join(t.get_text().split())
                for t in fig.findobj(matplotlib.text.Text)
                if t.get_text()
            ],  # a label may wrap differently by matplotlib version
            "xticks": [t.get_text() for t in ax.get_xticklabels() if t.get_text()],
            "yticks": [t.get_text() for t in ax.get_yticklabels() if t.get_text()],
            "offsets": [
                ax.xaxis.get_offset_text().get_text(),
                ax.yaxis.get_offset_text().get_text(),
            ],
        }
        return real(fig, outputs, **kwargs)

    monkeypatch.setattr(depth_figures, "save_figure", capture)
    return drawn


def _depth_run(tmp_path, monkeypatch, *, groups, names=None, calibrated=False, blank=False):
    """A depth run of ``groups`` conditions of two decaying stacks each, its figures as
    `_capture_figures` records them."""
    drawn = _capture_figures(monkeypatch)
    blank_path = tmp_path / "blank.tif"
    flat_stack(blank_path, n_z=20)
    manifest_groups = []
    for g in range(groups):
        stacks = []
        for i in range(2):
            path = tmp_path / f"g{g}_{i}.tif"
            if calibrated:  # a z step of 1 µm in the file
                z = np.arange(20)[:, None, None]
                vol = np.broadcast_to((150 * np.exp(-z / (6.0 + 3 * g + i)) + 5), (20, 8, 8))
                tifffile.imwrite(
                    path,
                    np.ascontiguousarray(vol, np.float32),
                    imagej=True,
                    resolution=(1, 1),
                    metadata={"spacing": 1.0, "unit": "um", "axes": "ZYX"},
                )
            else:
                decay_stack(path, lam=6.0 + 3 * g + i, n_z=20)
            stacks.append({"label": f"s{i}", "path": str(path)})
        group = {"name": names[g] if names else f"Cond {g + 1}", "stacks": stacks}
        manifest_groups.append({**group, "background": str(blank_path)} if blank else group)
    manifest = {
        "auc_windows_um": [[0, 5], [0, 10]],
        "n_surface": 1,
        "output_dir": str(tmp_path / "out"),
        "groups": manifest_groups,
    }
    (tmp_path / "manifest.json").write_text(json.dumps(manifest))
    args = ["depth", str(tmp_path / "manifest.json"), "--output", str(tmp_path / "out")]
    result = CliRunner().invoke(cli, [*args, "--workers", "1"])
    assert result.exit_code == 0, result.output
    return drawn


@pytest.mark.parametrize("groups", [2, 13])  # 13: a panel per condition, the retention in rows
def test_depth_figures_of_an_uncalibrated_run_without_blanks_say_px_and_no_blank_subtraction(
    tmp_path, monkeypatch, groups
):
    drawn = _depth_run(tmp_path, monkeypatch, groups=groups)
    said = {name: figure["texts"] for name, figure in drawn.items()}
    assert "fig_auc_retention_multiwindow" in said
    assert [t for texts in said.values() for t in texts if "µm" in t] == []
    assert [t for texts in said.values() for t in texts if "blank-subtracted" in t] == []
    for name in ("fig_depth_absolute", "fig_depth_normalized"):
        assert any(t.startswith("Depth (slices)") for t in said[name])
    assert "Mean signal intensity (a.u.)" in said["fig_depth_absolute"]
    assert {"0–5 slices", "0–10 slices"} <= set(said["fig_auc_retention_multiwindow"])


def test_depth_figures_of_a_calibrated_run_with_blanks_say_um_and_blank_subtracted(
    tmp_path, monkeypatch
):
    drawn = _depth_run(tmp_path, monkeypatch, groups=2, calibrated=True, blank=True)
    assert "Depth (µm)" in drawn["fig_depth_absolute"]["texts"]
    assert "Mean signal intensity (a.u., blank-subtracted)" in drawn["fig_depth_absolute"]["texts"]
    assert {"0–5 µm", "0–10 µm"} <= set(drawn["fig_auc_retention_multiwindow"]["texts"])


# ---------------------------------------------------------------------------
# Long condition names that differ only in their ends stay apart in the figures
# ---------------------------------------------------------------------------

_LONG_START = (
    "Primary human dermal fibroblasts passage 4 seeded at 20000 cells per cm2 on 5 percent "
    "Glass cured 30 s at 405 nm then treated with "
)


def test_long_condition_names_stay_apart_under_the_bars_of_a_depth_run(tmp_path, monkeypatch):
    names = [_LONG_START + "TGF-beta1 10 ng per mL", _LONG_START + "vehicle"]
    drawn = _depth_run(tmp_path, monkeypatch, groups=2, names=names)
    ticks = drawn["fig_auc_normalized_0_10um"]["xticks"]
    assert len(ticks) == 2 and len(set(ticks)) == 2
    assert not any(t.startswith(_LONG_START[:60]) and t.endswith("…") for t in ticks)


def test_a_legend_moved_below_the_plot_keeps_long_names_that_start_alike_apart():
    fig, ax = plt.subplots(figsize=(4, 3))
    labels = [_LONG_START + "TGF-beta1 10 ng per mL\n  λ=8 µm", _LONG_START + "vehicle\n  λ=9 µm"]
    for i, label in enumerate(labels):
        ax.plot([0, 1], [i, i + 1], label=label)
    ax.legend(loc="center")  # over the lines
    fig.canvas.draw()
    assert figure_fit.fit_legend(fig, ax)
    fig.canvas.draw()
    first_lines = [t.get_text().split("\n")[0] for t in ax.get_legend().get_texts()]
    plt.close(fig)
    assert len(set(first_lines)) == 2


# ---------------------------------------------------------------------------
# Values past a million take no "1e6" multiplier beside separated ticks
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("groups", [2, 12])  # the values on the y axis, then in rows on x
def test_an_absolute_auc_figure_of_millions_writes_whole_ticks_and_no_multiplier(
    tmp_path, monkeypatch, groups
):
    drawn = _capture_figures(monkeypatch)
    window = parse_window("full")
    names = [f"Cond {g + 1}" for g in range(groups)]
    rows = [
        {
            "group": name,
            "stack": f"{name} {i}",
            "role": "primary",
            "result": {
                "depth_um": np.linspace(0, 10, 8),
                "auc": {
                    window_label(window): {
                        "normalized": 1.0,
                        "absolute": 1.2e6 * (1 + 0.1 * g + 0.05 * i),
                        "width_um": 10.0,
                        "covered_um": 10.0,
                    }
                },
            },
        }
        for g, name in enumerate(names)
        for i in range(3)
    ]
    colors = dict.fromkeys(names, "#3F6AB3")
    depth_figures.plot_auc(rows, colors, window, tmp_path / "auc", use_normalized=False)
    figure = drawn["auc"]
    ticks = figure["xticks"] if groups >= figure_fit.ROWS_FROM else figure["yticks"]
    assert figure["offsets"] == ["", ""] and all("e" not in t for t in ticks)
    assert any(len(t.replace("−", "").replace(",", "")) >= 7 for t in ticks), ticks

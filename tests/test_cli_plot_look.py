"""quant2d / quant3d: the images they leave out (previews, earlier outputs), the
opt-in look of their comparison plots (--plot-order, --plot-colors, --plot-percent),
and the per-file progress lines they print where no progress bar is drawn."""

import json

import imageio.v3 as iio
import pandas as pd
import pytest
from click.testing import CliRunner
from matplotlib.colors import to_hex

from cli_data import blob_2d, make_dataset
from fluorostats import plots, pubfig
from fluorostats.cli import cli


def test_quant2d_leaves_out_a_preview_beside_its_raw_stack(tmp_path):
    # Regression (M4): a PNG render was measured beside the stack it shows.
    make_dataset(tmp_path / "in", blob_2d)
    iio.imwrite(tmp_path / "in" / "Glass" / "s0.png", blob_2d(0))
    out = tmp_path / "out"
    res = CliRunner().invoke(
        cli, ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out), "--no-plots"]
    )
    assert res.exit_code == 0, res.output
    assert "Left out 1 image(s) derived from raw data" in res.output
    assert "Glass/s0.png" in res.output
    assert list(pd.read_csv(out / "per_file.csv")["file"]) == ["s0.tif", "s1.tif", "s2.tif"] * 2


def test_a_quant_run_without_a_progress_bar_prints_a_line_per_file(tmp_path):
    # The GUI counts these lines (report.STACK_LINE) to show a folder run's progress.
    from fluorostats.report import STACK_LINE

    make_dataset(tmp_path / "in", blob_2d)
    args = ["quant2d", "--input", str(tmp_path / "in"), "--no-plots", "--no-overlays"]
    res = CliRunner().invoke(cli, [*args, "--output", str(tmp_path / "out")])
    assert res.exit_code == 0, res.output
    lines = [line for line in res.output.splitlines() if STACK_LINE.match(line)]
    assert len(lines) == 6 and "  [Glass] s0.tif" in lines


def test_quant_plot_look_options_change_the_plots_only(tmp_path, monkeypatch):
    # The GUI draws a run's own plots in its board's order and colours, fractions as %.
    make_dataset(tmp_path / "in", blob_2d)
    calls = []

    def spy(name, real):
        return lambda df, m, *a, **k: calls.append((name, df, m, a, k)) or real(df, m, *a, **k)

    for name in ("bar_mean_sem", "boxplot_by_condition", "summary_panel"):
        monkeypatch.setattr(plots, name, spy(name, getattr(plots, name)))
    args = ["quant2d", "--input", str(tmp_path / "in"), "--no-overlays", "--workers", "1"]
    plain = CliRunner().invoke(cli, [*args, "--output", str(tmp_path / "plain")])
    assert plain.exit_code == 0, plain.output
    assert all(k.get("order") is None and k.get("palette") is None for *_, k in calls)
    assert calls[0][3] == (tmp_path / "plain" / "plots" / "area_fraction_bar.png", None)
    calls.clear()
    look = [
        "--plot-order", "Hollow, nothing",
        "--plot-colors", "Hollow=#3584c9, Glass=#5e5a54",
        "--plot-percent",
    ]  # fmt: skip
    res = CliRunner().invoke(cli, [*args, *look, "--output", str(tmp_path / "look")])
    assert res.exit_code == 0, res.output
    bar = next(c for c in calls if c[0] == "bar_mean_sem" and c[2] == "area_fraction")
    palette = {"Hollow": "#3584c9", "Glass": "#5e5a54"}
    assert bar[4] == {"order": ["Hollow", "Glass"], "palette": palette, "control": None}
    assert bar[3][1] == "Area fraction (%)" and bar[1]["area_fraction"].max() > 1
    panel = next(c for c in calls if c[0] == "summary_panel")
    assert panel[4]["labels"]["largest_component_fraction"] == "In the largest piece (%)"
    # the tables and tests keep the measured fractions
    for name in ("per_file.csv", "per_condition.csv", "plots/pvalues.csv"):
        assert (tmp_path / "plain" / name).read_bytes() == (tmp_path / "look" / name).read_bytes()
    config = json.loads((tmp_path / "look" / "run_config.json").read_text())
    assert config["plot_order"] == "Hollow, nothing" and config["plot_percent"] is True
    bad = ["--plot-colors", "Hollow=blue", "--output", str(tmp_path / "x")]
    res = CliRunner().invoke(cli, [*args, *bad])
    assert res.exit_code == 2 and "'Hollow=blue' is not GROUP=#RRGGBB" in res.output


def test_plots_draw_a_given_order_palette_and_percent(tmp_path):
    pubfig.apply_style("house")
    df = pd.DataFrame(
        {"condition": ["A", "A", "B", "B"], "volume_fraction": [0.1, 0.2, 0.3, 0.4], "n": [1] * 4}
    )
    shown, labels = plots.as_percent(df, ["volume_fraction", "n", "area_fraction"])
    assert list(shown["volume_fraction"]) == pytest.approx([10, 20, 30, 40])
    assert labels == {"volume_fraction": "Volume fraction (%)"} and list(shown["n"]) == [1] * 4
    look = {"order": ["B", "A"], "palette": {"B": "#3584c9"}}
    plots.bar_mean_sem(shown, "volume_fraction", tmp_path / "b.png", **look)
    plots.summary_panel(shown, ["volume_fraction"], tmp_path / "s.png", labels=labels, **look)
    ax = plots.boxplot_by_condition(shown, "volume_fraction", **look).axes[0]
    assert [t.get_text() for t in ax.get_xticklabels()] == ["B", "A"]
    assert ax.get_xticklabels()[0].get_rotation() == 0
    angled = plots.boxplot_by_condition(shown, "volume_fraction", angled=True, **look).axes[0]
    assert angled.get_xticklabels()[0].get_rotation() == 0  # names that fit never lean (A14)
    assert to_hex(ax.collections[0].get_facecolor()[0]) == "#3584c9"  # two values: dots and a mean
    assert (tmp_path / "b.png").is_file() and (tmp_path / "s.png").is_file()

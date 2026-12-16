"""Tests for fluorostats.cli_figures: ``fluorostats figure`` and the output handling
the figure commands share."""

from __future__ import annotations

import json

import imageio.v3 as iio
import numpy as np
import pandas as pd
import pytest
from click.testing import CliRunner

from fluorostats import cli_figures, pubfig, stats_plots
from fluorostats.cli import cli
from fluorostats.colors import board_colors

MAGIC = {"png": b"\x89PNG", "pdf": b"%PDF", "svg": b"<?xml"}


def assert_figure(out, stem):
    """``<stem>.png/.pdf/.svg`` exist, are not empty and are in their format."""
    for ext, magic in MAGIC.items():
        path = out / f"{stem}.{ext}"
        assert path.read_bytes().startswith(magic), path


def run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


@pytest.fixture
def tables(tmp_path):
    d = tmp_path / "results"
    d.mkdir()
    rng = np.random.default_rng(0)
    pd.DataFrame(
        {
            "condition": np.repeat(["Hollow", "Glass", "Control"], 4),
            "volume_fraction": rng.random(12),
            "length_um": rng.random(12) * 100,
            "modality": ["live/dead", "immuno"] * 6,
            "note": ["x"] * 12,
        }
    ).to_csv(d / "per_file.csv", index=False)
    pd.DataFrame(
        {
            "metric": ["volume_fraction", "length_um"] * 2,
            "stratum": ["top", "top", "bottom", "bottom"],
            "cliffs_delta": [0.5, -0.8, 0.1, 0.9],
            "sig_q05": [True, False, False, True],
        }
    ).to_csv(d / "contrasts.csv", index=False)
    pd.DataFrame(
        {
            "label": ["volume_fraction", "length_um"],
            "fold_change_median": [2.0, 0.5],
            "ci_low": [1.2, 0.3],
            "ci_high": [3.0, 0.9],
        }
    ).to_csv(d / "ci.csv", index=False)
    return d


@pytest.mark.parametrize(
    "kind, table, extra, stems",
    [
        ("heatmap", "contrasts.csv", [], ["heatmap"]),
        ("forest", "ci.csv", [], ["forest"]),
        ("lollipop", "ci.csv", ["--style", "compact"], ["lollipop"]),
        (
            "strip",
            "per_file.csv",
            ["--metric", "volume_fraction", "--metric", "length_um"],
            ["strip_volume_fraction", "strip_length_um"],
        ),
        ("box", "per_file.csv", ["--metric", "volume_fraction"], ["box_volume_fraction"]),
        ("modality", "per_file.csv", ["--metric", "volume_fraction"], ["modality"]),
    ],
)
def test_each_kind_writes_its_figures_and_run_config(tmp_path, tables, kind, table, extra, stems):
    out = tmp_path / "fig"
    res = run("figure", kind, tables / table, "--output", out, "--title", "T", *extra)
    assert res.exit_code == 0, res.output
    for stem in stems:
        assert_figure(out, stem)
    written = [line.removeprefix("Wrote ") for line in res.output.splitlines()]
    assert written == [str(out / f"{s}.{e}") for s in stems for e in MAGIC] + [
        str(out / "run_config.json")
    ]
    record = json.loads((out / "run_config.json").read_text())
    assert record["tool"] == "figure" and record["kind"] == kind
    assert record["table"] == str((tables / table).resolve())
    # a strip or box states how many values each group drew, for the figure's Methods (r37 real-data N1)
    assert ("n_per_group" in record) == (kind in ("strip", "box"))


def test_a_strip_or_box_records_the_n_each_group_drew_by_measure(tmp_path):
    table = tmp_path / "t.csv"
    pd.DataFrame(
        {
            "g": ["B", "B", "A", "A", "A", "C"],
            "x": [1.0, 2.0, 3.0, np.nan, 5.0, 6.0],
            "y": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
        }
    ).to_csv(table, index=False)
    for kind in ("strip", "box"):
        out = tmp_path / kind
        args = ["--group", "g", "--order", "A,B", "--metric", "x", "--metric", "y"]
        res = run("figure", kind, table, "--output", out, *args)
        assert res.exit_code == 0, res.output
        n = json.loads((out / "run_config.json").read_text())["n_per_group"]
        # in the order drawn; a group's NaN is no dot, so the measures differ; C was not drawn
        assert n == {"x": {"A": 2, "B": 2}, "y": {"A": 3, "B": 2}}
        assert list(n["x"]) == ["A", "B"]


def test_size_and_compact_style_set_the_pixel_size(tmp_path, tables):
    # compact saves at the authored size, 600 dpi: 3 x 2 in -> 1800 x 1200 px
    out = tmp_path / "fig"
    res = run(
        "figure", "box", tables / "per_file.csv", "--output", out, "--metric", "volume_fraction",
        "--style", "compact", "--width", 3, "--height", 2,
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    assert iio.imread(out / "box_volume_fraction.png").shape[:2] == (1200, 1800)


def test_group_order_and_colours_reach_the_library(tmp_path, tables, monkeypatch):
    seen = {}
    real = stats_plots.condition_strip

    def spy(df, x_col, y_col, **kw):
        seen.update(kw, x_col=x_col, groups=set(df[x_col]))
        return real(df, x_col, y_col, **kw)

    monkeypatch.setattr(stats_plots, "condition_strip", spy)
    res = run(
        "figure", "strip", tables / "per_file.csv", "--output", tmp_path / "f",
        "--metric", "volume_fraction", "--order", "Hollow, Glass", "--width", 4, "--height", 3,
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    assert seen["order"] == ["Hollow", "Glass"] and seen["groups"] == {"Hollow", "Glass"}
    assert seen["palette"] == board_colors(["Hollow", "Glass"])

    res = run(
        "figure", "strip", tables / "per_file.csv", "--output", tmp_path / "g",
        "--metric", "volume_fraction", "--colors", "Glass=#5e5a54, Hollow=#3584C9,",
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    assert {k: seen["palette"][k] for k in ("Glass", "Hollow")} == {
        "Glass": "#5e5a54",
        "Hollow": "#3584C9",
    }


def test_options_left_out_take_the_library_defaults(tmp_path, tables, monkeypatch):
    seen = {}
    real = stats_plots.forest_plot
    monkeypatch.setattr(
        stats_plots, "forest_plot", lambda df, **kw: seen.update(kw) or real(df, **kw)
    )
    res = run("figure", "forest", tables / "ci.csv", "--output", tmp_path / "f")
    assert res.exit_code == 0, res.output
    assert seen["center_col"] == "fold_change_median" and seen["reference"] == 1.0
    assert seen["log_scale"] is True and seen["figsize"] is None

    res = run(
        "figure", "forest", tables / "ci.csv", "--output", tmp_path / "f", "--linear",
        "--reference", 0, "--value", "ci_low",
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    assert seen["log_scale"] is False and seen["reference"] == 0 and seen["center_col"] == "ci_low"


def test_lollipop_draws_whiskers_only_when_both_bounds_are_columns(tmp_path, tables, monkeypatch):
    seen = {}
    real = pubfig.lollipop
    monkeypatch.setattr(
        pubfig, "lollipop", lambda ax, *a, **kw: seen.update(kw) or real(ax, *a, **kw)
    )
    pd.read_csv(tables / "ci.csv").drop(columns="ci_high").to_csv(tables / "no_hi.csv")
    assert (
        run("figure", "lollipop", tables / "no_hi.csv", "--output", tmp_path / "a").exit_code == 0
    )
    assert seen["los"] is None and seen["his"] is None
    assert run("figure", "lollipop", tables / "ci.csv", "--output", tmp_path / "b").exit_code == 0
    assert seen["los"] == [1.2, 0.3] and seen["colors"] == list(
        board_colors(["volume_fraction", "length_um"]).values()
    )
    # the colours a caller passes (the interface passes the run's) are the lollipop's too
    given = ["--colors", "length_um=#112233", "--output", tmp_path / "c"]
    assert run("figure", "lollipop", tables / "ci.csv", *given).exit_code == 0
    assert seen["colors"] == list(
        board_colors(["volume_fraction", "length_um"], None, {"length_um": "#112233"}).values()
    )


def test_list_options_take_names_holding_a_comma_or_an_equals_sign_quoted():
    from fluorostats.cli_options import parse_colors, split_items

    assert split_items(None) == split_items("") == []
    assert split_items("A, B,, C ") == ["A", "B", "C"]
    assert split_items('"1,5 mM", Control, "say ""hi"""') == ["1,5 mM", "Control", 'say "hi"']
    assert split_items("A,\nB") == ["A", "B"]  # a wrapped line
    assert parse_colors('"1,5 mM"=#112233, a=b=#445566, B=#5e5a54') == {
        "1,5 mM": "#112233",
        "a=b": "#445566",
        "B": "#5e5a54",
    }


def test_a_quoted_order_and_colours_reach_the_library(tmp_path, monkeypatch):
    seen = {}
    real = stats_plots.condition_strip
    monkeypatch.setattr(
        stats_plots, "condition_strip", lambda *a, **kw: seen.update(kw) or real(*a, **kw)
    )
    t = tmp_path / "t.csv"
    pd.DataFrame({"group": ["1,5 mM", "x=y"] * 2, "v": [1.0, 2.0, 3.0, 4.0]}).to_csv(t, index=False)
    given = ["--order", '"1,5 mM", x=y', "--colors", '"1,5 mM"=#112233, x=y=#445566']
    r = run(
        "figure",
        "strip",
        t,
        "--metric",
        "v",
        "--group",
        "group",
        *given,
        "--output",
        tmp_path / "o",
    )
    assert r.exit_code == 0, r.output
    assert seen["order"] == ["1,5 mM", "x=y"]
    assert seen["palette"] == {"1,5 mM": "#112233", "x=y": "#445566"}


@pytest.mark.parametrize(
    "kind, table, extra, message",
    [
        ("strip", "per_file.csv", ["--metric", "nope"], "column(s) nope not in the table"),
        ("strip", "per_file.csv", ["--metric", "note"], "note must hold numbers"),
        ("strip", "per_file.csv", [], "--metric is required"),
        ("box", "per_file.csv", ["--metric", "length_um", "--order", "Glass,X"], "no group X"),
        ("box", "per_file.csv", ["--metric", "length_um", "--colors", "Glass=red"], "GROUP=#"),
        ("box", "per_file.csv", ["--metric", "length_um", "--colors", "=#000000"], "GROUP=#"),
        ("heatmap", "contrasts.csv", ["--metric", "cliffs_delta"], "does not take --metric"),
        ("heatmap", "ci.csv", [], "column(s) metric, cliffs_delta not in the table"),
        ("forest", "contrasts.csv", ["--label", "metric"], "fold_change_median"),
        ("strip", "per_file.csv", ["--group", "missing"], "missing not in the table"),
        ("forest", "per_file.csv", ["--group", "condition"], "does not take --group"),
        ("modality", "per_file.csv", ["--metric", "length_um", "--modality", "x"], "x not in"),
        ("box", "per_file.csv", ["--metric", "length_um", "--width", 3], "--width and --height"),
    ],
)
def test_bad_options_and_columns_are_refused_before_writing(
    tmp_path, tables, kind, table, extra, message
):
    out = tmp_path / "fig"
    res = run("figure", kind, tables / table, "--output", out, *extra)
    assert res.exit_code == 2 and message in res.output, res.output
    assert not out.exists()


def test_a_log_axis_with_values_at_or_below_zero_asks_for_linear(tmp_path, tables):
    pd.read_csv(tables / "ci.csv").assign(ci_low=[-1, 0.1]).to_csv(tables / "neg.csv")
    res = run("figure", "forest", tables / "neg.csv", "--output", tmp_path / "f")
    assert res.exit_code == 2 and "--linear" in res.output


def test_an_unreadable_table_is_an_error_not_a_traceback(tmp_path):
    (tmp_path / "empty.csv").write_text("")
    res = run("figure", "heatmap", tmp_path / "empty.csv", "--output", tmp_path / "f")
    assert res.exit_code == 1 and "cannot read" in res.output


def test_output_next_to_the_table_is_refused(tables):
    res = run("figure", "heatmap", tables / "contrasts.csv", "--output", tables)
    assert res.exit_code == 2 and "next to the input" in res.output


def test_the_output_folder_belongs_to_one_figure_run(tmp_path, tables):
    out = tmp_path / "fig"
    out.mkdir()
    (out / "heatmap.png").write_bytes(b"mine")
    res = run("figure", "heatmap", tables / "contrasts.csv", "--output", out)
    assert res.exit_code == 2 and "no run_config.json" in res.output
    assert (out / "heatmap.png").read_bytes() == b"mine"
    with pytest.warns(RuntimeWarning, match="replacing heatmap.png"):
        res = run("figure", "heatmap", tables / "contrasts.csv", "--output", out, "--overwrite")
    assert res.exit_code == 0, res.output
    # a later figure run replaces the earlier figure and says so
    res = run("figure", "forest", tables / "ci.csv", "--output", out)
    assert res.exit_code == 0, res.output
    assert not (out / "heatmap.png").exists() and "Removed stale" in res.output
    assert json.loads((out / "run_config.json").read_text())["kind"] == "forest"
    # a folder another command wrote is refused
    res = run("figure", "forest", tables / "ci.csv", "--output", tmp_path / "q")
    (tmp_path / "q" / "run_config.json").write_text(json.dumps({"tool": "quant3d"}))
    res = run("figure", "forest", tables / "ci.csv", "--output", tmp_path / "q")
    assert res.exit_code == 2 and "fluorostats quant3d" in res.output


def test_help_names_every_kind_and_the_library_defaults():
    res = run("figure", "--help")
    assert res.exit_code == 0
    for kind in cli_figures.KINDS:
        assert kind in res.output
    text = " ".join(res.output.split())
    assert "heatmap: default cliffs_delta; forest/lollipop: default fold_change_median" in text


def test_a_bad_stack_and_a_bad_channel_are_reported(tmp_path):
    (tmp_path / "x.tif").write_text("not a tiff")
    with pytest.raises(Exception, match="cannot read"):
        cli_figures.load_stack(tmp_path / "x.tif")
    with pytest.raises(Exception, match="--channel: Channel index 5"):
        cli_figures.channel_index({"channel_names": []}, 2, "5", "--channel")
    assert cli_figures.channel_index({"channel_names": ["DAPI", "GFP"]}, 2, "dapi", "--c") == 0


def test_a_strip_figure_names_crowded_conditions_apart_and_leaves_room_alone(tmp_path, monkeypatch):
    shown = {}
    real = cli_figures._strip

    def keep(df, o, title, figsize):
        out = real(df, o, title, figsize)
        shown[o["metric"][0]] = [
            (t.get_text(), t.get_rotation()) for t in out[0][1].axes[0].get_xticklabels()
        ]
        return out

    monkeypatch.setitem(cli_figures.KINDS, "strip", (keep, cli_figures.KINDS["strip"][1]))
    names = [f"Condition with a long name {i}" for i in range(8)]
    rng = np.random.default_rng(0)
    pd.DataFrame({"condition": np.repeat(names, 2), "v": rng.random(16)}).to_csv(
        tmp_path / "t.csv", index=False
    )
    res = run(
        "figure",
        "strip",
        tmp_path / "t.csv",
        "--output",
        tmp_path / "f",
        "--metric",
        "v",
        "--width",
        4,
        "--height",
        3,
    )
    assert res.exit_code == 0, res.output
    assert any("\n" in text or angle for text, angle in shown["v"])  # wrapped or angled
    pd.DataFrame({"condition": np.repeat(["A", "B"], 2), "w": rng.random(4)}).to_csv(
        tmp_path / "u.csv", index=False
    )
    res = run("figure", "strip", tmp_path / "u.csv", "--output", tmp_path / "g", "--metric", "w")
    assert res.exit_code == 0, res.output
    assert shown["w"] == [("A", 0.0), ("B", 0.0)]


def test_table_figures_look_like_the_board_titled_by_the_measure(tmp_path, tables, monkeypatch):
    # S14: the table figure is titled by its measure, names its group axis after the group
    # column and draws a --control group grey, as the board does
    from matplotlib.colors import to_hex

    from fluorostats.colors import CONTROL_SLOT, FIGURE_SERIES

    kept = []
    monkeypatch.setattr(cli_figures, "write_figure", lambda fig, out, stem: kept.append(fig))
    base = ["--metric", "length_um", "--group", "condition"]
    res = run("figure", "strip", tables / "per_file.csv", "--output", tmp_path / "s", *base)
    assert res.exit_code == 0, res.output
    ax = kept[-1].axes[0]
    assert ax.get_title() == "Length (µm)" and ax.get_xlabel() == "Condition"
    res = run(
        "figure", "box", tables / "per_file.csv", "--output", tmp_path / "b", *base,
        "--control", "Control",
    )  # fmt: skip
    assert res.exit_code == 0, res.output
    ax = kept[-1].axes[0]
    assert ax.get_xlabel() == "Condition"
    assert [t.get_text() for t in ax.get_xticklabels()][0] == "Control"
    dots = ax.collections[0]  # four values each: dots and a mean
    assert to_hex(dots.get_facecolor()[0]) == FIGURE_SERIES[CONTROL_SLOT]
    res = run(
        "figure", "box", tables / "per_file.csv", "--output", tmp_path / "x", *base,
        "--control", "Nope",
    )  # fmt: skip
    assert res.exit_code != 0 and "no group Nope" in res.output


def test_table_box_of_many_groups_names_the_rows(tmp_path, monkeypatch):
    kept = []
    monkeypatch.setattr(cli_figures, "write_figure", lambda fig, out, stem: kept.append(fig))
    names = [f"Formulation {i} with a long shared description, batch {i}" for i in range(12)]
    pd.DataFrame({"Formulation": np.repeat(names, 2), "v": np.arange(24.0)}).to_csv(
        tmp_path / "t.csv", index=False
    )
    res = run("figure", "box", tmp_path / "t.csv", "--output", tmp_path / "o",
              "--metric", "v", "--group", "Formulation")  # fmt: skip
    assert res.exit_code == 0, res.output
    ax = kept[-1].axes[0]
    assert ax.get_ylabel().startswith("Formulation: Formulation")  # name, then the shared words
    assert len({t.get_text() for t in ax.get_yticklabels()}) == 12

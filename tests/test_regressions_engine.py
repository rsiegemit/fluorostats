"""Regression guards for the engine and server defects that review rounds 9 to 11 found.

Each test fails if its defect comes back. Existing suites already guard some of the
findings; the tests here cover the ones they did not reach (or reach only through a
mocked seam), with synthetic stacks and neutral names.
"""

from __future__ import annotations

import json
import os

import matplotlib
import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
from cli_data import blob_2d  # noqa: E402
from depth_data import decay_stack, flat_stack  # noqa: E402
from fluorostats import depth_figures, figure_fit, io, stats_omnibus  # noqa: E402
from fluorostats.cli import cli  # noqa: E402
from fluorostats.depth import parse_window, window_label  # noqa: E402

# ---------------------------------------------------------------------------
# A9: a run of three or more conditions built its omnibus table with an empty
# ``.loc`` assignment that pandas 3.1 refuses
# ---------------------------------------------------------------------------


@pytest.fixture
def strict_empty_assignment(monkeypatch):
    """Make ``.loc`` refuse what pandas 3.1 refuses, whatever pandas is installed: an
    empty Series assigned through a mask that selects no row ("TypeError: Invalid value
    '[]' for dtype 'float64'")."""
    loc = type(pd.DataFrame().loc)
    real = loc.__setitem__

    def refuse(self, key, value):
        rows = key[0] if isinstance(key, tuple) else key
        mask = np.asarray(rows)
        if mask.dtype == bool and not mask.any() and isinstance(value, pd.Series):
            raise TypeError("Invalid value '[]' for dtype 'float64'")
        return real(self, key, value)

    monkeypatch.setattr(loc, "__setitem__", refuse)


@pytest.mark.parametrize("metrics", [["a"], ["a", "a_again"]])
def test_an_omnibus_table_of_three_conditions_assigns_nothing_through_an_empty_mask(
    strict_empty_assignment, metrics
):
    """``a_again`` holds the same values as ``a`` (a duplicate window): its row names
    ``a`` and is not tested, so there is no row to assign."""
    values = np.random.default_rng(0).normal(size=9)
    frame = pd.DataFrame({"group": np.repeat(["A", "B", "C"], 3), "a": values, "a_again": values})
    table = stats_omnibus.omnibus_table(frame, metrics, "group")
    assert list(table["metric"]) == metrics
    assert (
        table["q"].dtype == np.float64 and list(table["q"].notna()) == [True, False][: len(metrics)]
    )
    assert list(table["same_as"]) == ["", "a"][: len(metrics)]


def test_a_quant2d_run_of_three_conditions_finishes_and_writes_its_omnibus_table(
    strict_empty_assignment, tmp_path
):
    root = tmp_path / "in"
    for ci, condition in enumerate(("A", "B", "C")):
        (root / condition).mkdir(parents=True)
        for i in range(3):
            tifffile.imwrite(root / condition / f"s{i}.tif", blob_2d(10 * ci + i))
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(root), "--output", str(out), "--no-overlays"]
    result = CliRunner().invoke(cli, [*args, "--workers", "1"])
    assert result.exit_code == 0, result.output
    omnibus = pd.read_csv(out / "plots" / "omnibus.csv")
    assert omnibus["n_groups"].eq(3).all() and omnibus["q"].notna().any()


# ---------------------------------------------------------------------------
# A3 and A4: the duplicates the server reports are the ones a run refuses (links)
# or runs (copies), and a copy spanning conditions is reported whole, never resolved
# ---------------------------------------------------------------------------


def _duplicate_dataset(root):
    """Two condition folders: a file linked into the other condition, and a byte-identical
    copy of another file in the other condition."""
    for name in ("A", "B"):
        (root / name).mkdir(parents=True)
    tifffile.imwrite(root / "A" / "s0.tif", blob_2d(0))
    tifffile.imwrite(root / "A" / "s1.tif", blob_2d(1))
    tifffile.imwrite(root / "B" / "s2.tif", blob_2d(2))
    os.symlink(root / "A" / "s0.tif", root / "B" / "linked.tif")
    (root / "B" / "copy.tif").write_bytes((root / "A" / "s1.tif").read_bytes())
    return root


def _run_with_conditions(root, groups, out):
    """``quant2d`` over ``root`` with an experiment's ``groups`` as its conditions."""
    conditions = root.parent / "conditions.json"
    conditions.write_text(json.dumps({"groups": groups}), encoding="utf-8")
    args = ["quant2d", "--input", str(root), "--conditions", str(conditions), "--output", str(out)]
    return CliRunner().invoke(cli, [*args, "--no-overlays", "--no-plots", "--workers", "1"])


def test_the_duplicates_endpoint_calls_links_what_a_run_refuses_and_copies_what_it_runs(tmp_path):
    from gui_data import served

    env = served(tmp_path)
    root = _duplicate_dataset(env["root"] / "gel")
    paths = sorted(str(p) for p in root.rglob("*.tif"))
    found = env["client"].post("/api/files/duplicates", json={"paths": paths}).json()
    by_how = {d["how"]: d for d in found}
    assert sorted(by_how) == ["copy", "link"] and len(found) == 2
    assert by_how["link"]["real"] == str(root / "A" / "s0.tif")  # the file, not its link
    for how, duplicate in by_how.items():
        first, second = duplicate["paths"]
        # the stacks beside the pair, the other link of the file left out of the run
        rest = [p for p in paths if p not in duplicate["paths"] and not p.endswith("linked.tif")]
        groups = [
            {"name": "X", "stacks": [{"path": first}]},
            {"name": "Y", "stacks": [{"path": second}, *({"path": p} for p in rest)]},
        ]
        result = _run_with_conditions(root, groups, tmp_path / f"out {how}")
        if how == "link":  # a linked file is one stack: it cannot be a sample of two conditions
            assert result.exit_code == 2, result.output
            assert " is in both X and Y" in result.output
        else:  # a copy is a file of its own: the run counts it as a sample of its condition
            assert result.exit_code == 0, result.output
            assert len(pd.read_csv(tmp_path / f"out {how}" / "per_file.csv")) == 4


def test_copies_in_different_condition_folders_come_back_whole_with_no_file_chosen(tmp_path):
    from gui_data import served

    env = served(tmp_path)
    day1, day14 = env["root"] / "Day 1", env["root"] / "Day 14"
    day1.mkdir()
    day14.mkdir()
    (day1 / "top3.oib").write_bytes(b"stack-a" * 100)
    (day14 / "new4.oib").write_bytes(b"stack-a" * 100)  # the same bytes under another condition
    (day14 / "new5.oib").write_bytes(b"stack-b" * 100)  # same size, other bytes
    paths = [str(day1 / "top3.oib"), str(day14 / "new4.oib"), str(day14 / "new5.oib")]
    found = env["client"].post("/api/files/duplicates", json={"paths": paths}).json()
    assert found == [{"paths": paths[:2], "how": "copy", "real": None}]


def test_a_copy_group_never_names_a_file_to_keep_however_it_is_linked(tmp_path):
    """Neither file of a copy is more real than the other: the server leaves the choice
    of the condition a copy stays in to the user."""
    from gui_data import served

    env = served(tmp_path)
    root = env["root"] / "gel"
    (root / "A").mkdir(parents=True)
    (root / "B").mkdir()
    for path in (root / "A" / "s.tif", root / "B" / "s.tif"):
        path.write_bytes(b"same" * 50)
    os.symlink(root / "A", root / "C")  # a linked folder: one more way to reach the first copy
    paths = [str(root / "A" / "s.tif"), str(root / "B" / "s.tif"), str(root / "C" / "s.tif")]
    found = env["client"].post("/api/files/duplicates", json={"paths": paths}).json()
    copy = next(d for d in found if d["how"] == "copy")
    assert copy["real"] is None and set(copy["paths"]) == set(paths)


# ---------------------------------------------------------------------------
# A5: 2D coverage cropped the dark edges of a sparse image as if they were a border
# ---------------------------------------------------------------------------


def _cells_on_zero(seed):
    """Bright cells scattered over a background of exactly 0: its dark edges are sample."""
    rng = np.random.default_rng(seed)
    img = np.zeros((96, 96), np.uint16)
    for cy, cx in rng.integers(14, 82, (12, 2)):
        img[cy - 4 : cy + 5, cx - 4 : cx + 5] = rng.poisson(300, (9, 9))
    return img


def _padded(seed):
    """A noisy sample inside a frame of one constant grey value, as microscope software pads."""
    img = np.full((96, 96), 60, np.uint16)
    img[12:84, 16:80] = np.random.default_rng(seed).poisson(300, (72, 64))
    return img


def _quant2d_of(tmp_path, make):
    root = tmp_path / "in"
    for ci, condition in enumerate(("A", "B")):
        (root / condition).mkdir(parents=True)
        for i in range(3):
            tifffile.imwrite(root / condition / f"s{i}.tif", make(10 * ci + i))
    out = tmp_path / "out"
    args = ["quant2d", "--input", str(root), "--output", str(out), "--no-overlays", "--no-plots"]
    result = CliRunner().invoke(cli, [*args, "--workers", "1"])
    assert result.exit_code == 0, result.output
    record = json.loads((out / "run_config.json").read_text())
    return pd.read_csv(out / "per_file.csv"), [n["code"] for n in record.get("notes", [])]


def test_a_run_never_crops_the_dark_edges_of_a_sparse_image_and_says_nothing_was_cropped(tmp_path):
    per_file, codes = _quant2d_of(tmp_path, _cells_on_zero)
    assert per_file["auto_crop_box"].eq("[0:96, 0:96]").all()
    assert "cropped" not in codes


def test_a_run_records_the_crop_of_a_constant_padding_in_each_file_and_in_its_notes(tmp_path):
    per_file, codes = _quant2d_of(tmp_path, _padded)
    boxes = per_file["auto_crop_box"].str.extract(r"\[(\d+):(\d+), (\d+):(\d+)\]").astype(int)
    assert (boxes[0] >= 12).all() and (boxes[1] <= 84).all()  # rows of the sample only
    assert (boxes[2] >= 16).all() and (boxes[3] <= 80).all()  # columns of the sample only
    assert "cropped" in codes


# ---------------------------------------------------------------------------
# A6: depth figures say "µm" only for a calibrated run and "blank-subtracted" only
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
        assert any(t.startswith("Depth (px)") for t in said[name])
    assert "Mean signal intensity (a.u.)" in said["fig_depth_absolute"]
    assert {"0–5 px", "0–10 px"} <= set(said["fig_auc_retention_multiwindow"])


def test_depth_figures_of_a_calibrated_run_with_blanks_say_um_and_blank_subtracted(
    tmp_path, monkeypatch
):
    drawn = _depth_run(tmp_path, monkeypatch, groups=2, calibrated=True, blank=True)
    assert "Depth (µm)" in drawn["fig_depth_absolute"]["texts"]
    assert "Mean signal intensity (a.u., blank-subtracted)" in drawn["fig_depth_absolute"]["texts"]
    assert {"0–5 µm", "0–10 µm"} <= set(drawn["fig_auc_retention_multiwindow"]["texts"])


# ---------------------------------------------------------------------------
# A7: long condition names that differ only in their ends stay apart in the figures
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
# A8: values past a million take no "1e6" multiplier beside separated ticks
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


# ---------------------------------------------------------------------------
# A11: 2D coverage refuses a z-stack in the app's words, not a library call's
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("suffix", [".oib", ".czi"])
def test_a_z_stack_in_a_2d_analysis_is_refused_without_naming_a_function(
    tmp_path, monkeypatch, suffix
):
    def volume(path):
        meta = {
            "voxel_size_um": (2.0, 0.5, 0.25),
            "channel_names": ["a"],
            "_read_axes": {"z", "y", "x"},
        }
        return np.zeros((1, 5, 3, 4), np.uint16), meta

    monkeypatch.setitem(io.FORMATS, suffix, io.Format("vendor", volume, None))
    with pytest.raises(ValueError, match=r"z-stack of 5") as refused:
        io.load_image(tmp_path / f"stack{suffix}")
    said = str(refused.value)
    assert "load_volume" not in said and "quant3d" not in said and "quant2d" not in said
    assert "3D network and coverage" in said  # the analysis that does measure a z-stack

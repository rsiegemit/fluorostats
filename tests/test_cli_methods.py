"""Tests for the agreement and validate commands (fluorostats.cli_methods) and the
table they lay out (fluorostats.table_agreement): outputs, numbers against the
library and by hand, printed lines, refusals and determinism."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import agreement, cli_methods, table_agreement
from fluorostats.cli import cli


def _run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


@pytest.fixture
def pairs(tmp_path):
    rng = np.random.default_rng(1)
    truth = rng.normal(10, 2, 24)
    df = pd.DataFrame(
        {
            "condition": np.repeat(["A", "B", "C"], 8),
            "auto": truth + rng.normal(0, 0.5, 24),
            "manual": truth + 0.4 + rng.normal(0, 0.5, 24),
            "role": ["primary"] * 20 + ["reference"] * 4,
        }
    )
    df.loc[3, "manual"] = np.nan  # one sample counted by one method only
    path = tmp_path / "counts.csv"
    df.to_csv(path, index=False)
    return path


@pytest.mark.parametrize("cmd", ["agreement", "validate"])
def test_help(cmd):
    res = _run(cmd, "--help")
    assert res.exit_code == 0 and "--output" in res.output and "--overwrite" in res.output


def test_agreement_writes_tables_figure_lines_and_record(pairs, tmp_path):
    out = tmp_path / "out"
    res = _run(
        "agreement", pairs, "--a", "auto", "--b", "manual", "--by", "condition", "--output", out
    )
    assert res.exit_code == 0, res.output
    written = sorted(p.name for p in out.iterdir())
    assert written == sorted(
        [
            *cli_methods.AGREEMENT_TABLES,
            "bland_altman.png",
            "bland_altman.pdf",
            "bland_altman.svg",
            "run_config.json",
        ]
    )
    summary = pd.read_csv(out / "agreement.csv")
    assert list(summary.columns) == table_agreement.COLUMNS
    assert list(summary["subset"]) == ["all rows", "A", "B", "C"]
    df = pd.read_csv(pairs)
    whole = agreement.agreement_intervals(df.auto, df.manual)
    for k in ("n", "bias", "loa_upper_ci_high", "ccc_ci_low", "icc", "icc_ci_high"):
        assert summary.loc[0, k] == pytest.approx(whole[k], rel=1e-12)
    a = df[df.condition == "B"]
    assert summary.loc[2, "bias"] == pytest.approx((a.auto - a.manual).mean(), rel=1e-12)
    assert (summary.loc[0, "n"], summary.loc[1, "n"]) == (23, 7)  # the unpaired row is left out
    points = pd.read_csv(out / "agreement_points.csv")
    assert len(points) == 23 and list(points.columns) == ["subset", "a", "b", "mean", "difference"]
    assert points.difference.to_numpy() == pytest.approx((points.a - points.b).to_numpy())
    assert "  [all rows] auto vs manual, n=23: bias=" in res.output
    assert "  [C] auto vs manual, n=8:" in res.output
    config = json.loads((out / "run_config.json").read_text())
    assert config["tool"] == "agreement" and config["status"] == "complete"
    assert (config["a"], config["b"], config["by"], config["ci"]) == (
        "auto",
        "manual",
        "condition",
        0.95,
    )


def test_agreement_without_by_and_with_where(pairs, tmp_path):
    out = tmp_path / "o"
    res = _run(
        "agreement",
        pairs,
        "--a",
        "auto",
        "--b",
        "manual",
        "--where",
        "role=primary",
        "--output",
        out,
    )
    assert res.exit_code == 0, res.output
    summary = pd.read_csv(out / "agreement.csv")
    assert list(summary.subset) == ["all rows"] and summary.loc[0, "n"] == 19
    assert set(pd.read_csv(out / "agreement_points.csv").subset) == {"all rows"}
    again = tmp_path / "o2"
    _run(
        "agreement",
        pairs,
        "--a",
        "auto",
        "--b",
        "manual",
        "--where",
        "role=primary",
        "--output",
        again,
    )
    for name in cli_methods.AGREEMENT_TABLES:
        assert (out / name).read_bytes() == (again / name).read_bytes()


@pytest.mark.parametrize(
    "args, message",
    [
        (["--a", "nope", "--b", "manual"], "--metric nope: no such column"),
        (["--a", "condition", "--b", "manual"], "not numeric"),
        (["--a", "auto", "--b", "manual", "--by", "nope"], "--group nope: no such column"),
        (["--a", "auto", "--b", "manual", "--where", "role=x"], "no rows to analyse"),
    ],
)
def test_agreement_refusals(pairs, tmp_path, args, message):
    res = _run("agreement", pairs, *args, "--output", tmp_path / "o")
    assert res.exit_code != 0 and message in res.output
    assert not (tmp_path / "o").exists()


def test_agreement_refuses_its_own_output_as_input(pairs, tmp_path):
    table = tmp_path / "agreement.csv"
    table.write_bytes(pairs.read_bytes())
    res = _run("agreement", table, "--a", "auto", "--b", "manual", "--output", tmp_path)
    assert res.exit_code != 0 and "a file this command writes" in res.output


def test_subsets_keep_rows_without_a_value_in_the_whole_only():
    df = pd.DataFrame({"g": ["x", None, "y"], "a": [1.0, 2, 3]})
    names = [(n, len(s)) for n, s in table_agreement.subsets(df, "g")]
    assert names == [("all rows", 3), ("x", 1), ("y", 1)]


def _labels(tmp_path):
    truth = np.zeros((40, 40), np.uint16)
    truth[2:12, 2:12] = 1  # matched exactly
    truth[20:30, 20:30] = 2  # overlaps its prediction at IoU 60/140 = 0.43
    truth[30:36, 2:8] = 3  # missed
    pred = np.zeros_like(truth)
    pred[2:12, 2:12] = 7
    pred[20:30, 24:34] = 9
    pred[2:6, 30:34] = 4  # a false positive
    tifffile.imwrite(tmp_path / "truth.tif", truth)
    tifffile.imwrite(tmp_path / "pred.tif", pred)
    return tmp_path / "pred.tif", tmp_path / "truth.tif"


def test_validate_scores_by_hand(tmp_path):
    pred, truth = _labels(tmp_path)
    out = tmp_path / "v"
    res = _run("validate", pred, truth, "--output", out)
    assert res.exit_code == 0, res.output
    row = pd.read_csv(out / "validation.csv").iloc[0]
    # foreground: truth 100+100+36, pred 100+100+16, overlap 100+60
    assert row.dice == pytest.approx(2 * 160 / (236 + 216))
    assert (row.tp, row.fp, row.fn, row.n_pred, row.n_gt) == (1, 2, 2, 3, 3)
    assert (row.precision, row.recall, row.f1) == pytest.approx((1 / 3, 1 / 3, 1 / 3))
    assert row.mean_iou == pytest.approx(1.0)
    ap = pd.read_csv(out / "validation_ap.csv")
    assert list(ap.iou_threshold) == pytest.approx(
        [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9]
    )
    # IoU 60/140 = 0.43 is below every threshold: one match, TP / (TP + FP + FN) = 1/5
    assert list(ap.ap) == pytest.approx([0.2] * 9) and row.mAP == pytest.approx(0.2)
    assert "  [pred.tif] vs truth.tif: dice=" in res.output
    config = json.loads((out / "run_config.json").read_text())
    assert config["tool"] == "validate" and config["iou"] == 0.5
    lower = _run("validate", pred, truth, "--iou", 0.4, "--output", tmp_path / "v2")
    assert lower.exit_code == 0
    assert (
        pd.read_csv(tmp_path / "v2" / "validation.csv").loc[0, "tp"] == 2
    )  # IoU 0.43 matches at 0.4


def test_validate_reads_ilastiks_simple_segmentation_as_classes(tmp_path):
    """r16 G1: ilastik numbers its classes from 1 (cells 1, background 2), so a perfect
    segmentation scored Dice 0.066 against it: the whole field was one object."""
    labels = np.zeros((40, 40), np.uint8)
    labels[2:10, 2:10] = 1
    labels[20:30, 20:34] = 2
    classes = np.where(labels > 0, 1, 2).astype(np.uint8)
    tifffile.imwrite(tmp_path / "a2.tif", labels)
    tifffile.imwrite(tmp_path / "a2_Simple Segmentation.tif", classes)
    pred, truth = tmp_path / "a2.tif", tmp_path / "a2_Simple Segmentation.tif"
    res = _run("validate", pred, truth, "--output", tmp_path / "o")
    assert res.exit_code == 0, res.output
    assert "the most frequent class, 2, is taken as the background" in res.output
    row = pd.read_csv(tmp_path / "o" / "validation.csv").iloc[0]
    assert (row.dice, row.f1, row.n_pred) == (1.0, 1.0, 2)
    # a class map that is not ilastik's by name is read as it always was
    tifffile.imwrite(tmp_path / "t.tif", classes)
    row = _run("validate", pred, tmp_path / "t.tif", "--output", tmp_path / "o2")
    assert "class" not in row.output and row.exit_code == 0


def test_validate_numbers_a_mask_and_reads_stacks(tmp_path):
    truth = np.zeros((3, 20, 20), np.uint8)
    truth[:, 2:6, 2:6] = 1
    truth[:, 10:15, 10:15] = 2
    tifffile.imwrite(tmp_path / "t.tif", truth, metadata={"axes": "ZYX"})
    tifffile.imwrite(
        tmp_path / "m.tif", (truth > 0).astype(np.uint8) * 255, metadata={"axes": "ZYX"}
    )
    res = _run("validate", tmp_path / "m.tif", tmp_path / "t.tif", "--output", tmp_path / "o")
    assert res.exit_code == 0, res.output
    assert "m.tif is a mask: each connected object is labelled" in res.output
    row = pd.read_csv(tmp_path / "o" / "validation.csv").iloc[0]
    assert (row.f1, row.dice, row.n_pred) == (1.0, 1.0, 2)


def test_validate_refusals(tmp_path):
    pred, truth = _labels(tmp_path)
    tifffile.imwrite(tmp_path / "small.tif", np.zeros((8, 8), np.uint16))
    tifffile.imwrite(tmp_path / "float.tif", np.full((40, 40), 0.5, np.float32))
    tifffile.imwrite(
        tmp_path / "rgb.tif", np.zeros((2, 40, 40), np.uint8), metadata={"axes": "CYX"}
    )
    (tmp_path / "bad.tif").write_bytes(b"not a tiff")
    for other, message in (
        ("small.tif", "pred.tif is (40, 40) but small.tif is (8, 8)"),
        ("float.tif", "not a label image"),
        ("rgb.tif", "has 2 channels"),
        ("bad.tif", "cannot read"),
    ):
        res = _run("validate", pred, tmp_path / other, "--output", tmp_path / "o")
        assert res.exit_code != 0 and message in res.output, res.output
    res = _run("validate", pred, truth, "--output", tmp_path / "o", "--iou", 0)
    assert res.exit_code != 0
    assert not (tmp_path / "o").exists()


def test_join_puts_manual_counts_beside_a_runs_table_so_agreement_can_run(tmp_path):
    ours = tmp_path / "per_sample.csv"
    pd.DataFrame(
        {
            "group": ["A", "A", "B", "B"],
            "stack": ["s1", "s2", "s1", "s2"],
            "count": [10, 12, 20, 22],
        }
    ).to_csv(ours, index=False)
    manual = tmp_path / "manual.csv"
    pd.DataFrame(
        {"group": ["A", "B", "B"], "stack": ["s1", "s1", "s2"], "count": [11, 19, 21]}
    ).to_csv(manual, index=False)
    out = tmp_path / "joined"
    res = _run("join", ours, manual, "--on", "group", "--on", "stack", "--output", out)
    assert res.exit_code == 0, res.output
    assert "Matched 3 rows; 1 without a match left out" in res.output
    assert "manual.csv's column count is count_manual" in res.output
    joined = pd.read_csv(out / cli_methods.JOINED_TABLE)
    assert joined.to_dict("list") == {
        "group": ["A", "B", "B"],
        "stack": ["s1", "s1", "s2"],
        "count": [10, 20, 22],
        "count_manual": [11, 19, 21],
    }
    record = json.loads((out / "run_config.json").read_text())
    assert record["tool"] == "join" and record["rows_unmatched"] == 1
    agree = tmp_path / "agree"
    res = _run("agreement", out / "joined.csv", "--a", "count", "--b", "count_manual",
               "--output", agree)  # fmt: skip
    assert res.exit_code == 0, res.output
    # the bias is the mean of count - count_manual over the matched rows: (-1 + 1 + 1) / 3
    assert pd.read_csv(agree / "agreement.csv")["bias"].iloc[0] == pytest.approx(1 / 3)


def test_join_refuses_an_impossible_match(tmp_path):
    a = tmp_path / "a.csv"
    pd.DataFrame({"stack": ["s1"], "n": [1]}).to_csv(a, index=False)
    res = _run("join", a, a, "--on", "label", "--output", tmp_path / "o")
    assert res.exit_code != 0 and "no column label" in res.output

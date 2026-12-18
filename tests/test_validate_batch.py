"""``fluorostats validate --batch``: a folder of segmentations, or a quant run saved with
--save-labels, scored image by image against a folder of ground truths matched by name
(fluorostats.validate_batch), with each score's mean and bootstrap interval, and a paired
comparison of two segmentations."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

import matplotlib.pyplot as plt

from fluorostats import cli_methods, stats, validate, validate_batch
from fluorostats.cli import cli


def _run(*args):
    return CliRunner().invoke(cli, [str(a) for a in args])


def _discs(shape, centres, r):
    grid = np.indices(shape)
    labels = np.zeros(shape, np.uint16)
    for i, c in enumerate(centres, 1):
        labels[sum((g - ci) ** 2 for g, ci in zip(grid, c)) <= r * r] = i
    return labels


TRUTHS = {
    "img_01": [(10, 10), (10, 30), (30, 20)],
    "img_02": [(12, 12), (30, 30)],
    "img_03": [(20, 20), (32, 8)],
    "img_04": [(8, 8), (30, 8), (8, 30), (30, 30)],
}


def _dataset(tmp_path):
    """Truths (``<name>_mask.tif``), a perfect segmentation in two condition folders, and a
    worse one that misses each image's last object."""
    truth, good, worse = tmp_path / "truth", tmp_path / "good", tmp_path / "worse"
    for d in (truth, good / "A", good / "B", worse):
        d.mkdir(parents=True)
    for i, (name, centres) in enumerate(TRUTHS.items()):
        t = _discs((40, 40), centres, 5)
        tifffile.imwrite(truth / f"{name}_mask.tif", t)
        tifffile.imwrite(good / ("A" if i < 2 else "B") / f"{name}.tif", t)
        tifffile.imwrite(worse / f"{name}.tif", _discs((40, 40), centres[:-1], 5))
    return truth, good, worse


def test_batch_scores_every_matched_image_with_intervals(tmp_path):
    truth, good, worse = _dataset(tmp_path)
    out = tmp_path / "out"
    res = _run("validate", worse, truth, "--batch", "--output", out)
    assert res.exit_code == 0, res.output
    table = pd.read_csv(out / "validation.csv")
    assert list(table.pred) == [f"{n}.tif" for n in TRUTHS]
    assert list(table.truth) == [f"{n}_mask.tif" for n in TRUTHS]
    assert set(table.condition) == {"worse"}  # images directly in the folder
    # each image's progress line names its condition (r15 quant walk S11)
    name = next(iter(TRUTHS))
    assert f"  [worse] {name}.tif vs {name}_mask.tif: dice=" in res.output
    # each image's scores, by hand: its last object missed
    for row, centres in zip(table.itertuples(), TRUTHS.values()):
        n = len(centres)
        assert (row.tp, row.fn, row.fp) == (n - 1, 1, 0)
        assert row.f1 == pytest.approx(2 * (n - 1) / (2 * (n - 1) + 1))
        t = _discs((40, 40), centres, 5)
        assert row.dice == pytest.approx(validate.dice(_discs((40, 40), centres[:-1], 5), t))
    summary = pd.read_csv(out / "validation_summary.csv")
    f1 = summary[(summary.condition == "all") & (summary.measure == "f1")].iloc[0]
    # 4 images: below the bootstrap's minimum, no interval, and why
    assert f1["mean"] == pytest.approx(table.f1.mean())
    assert np.isnan(f1.ci_low) and np.isnan(f1.ci_high)
    assert f1.ci_note == "no interval: fewer than 5 images"
    assert "f1: " in res.output and "(no interval: fewer than 5 images) over 4 images" in res.output
    # from 5 images on, the percentile bootstrap interval
    six = pd.DataFrame(
        {"condition": ["c"] * 6, **{m: np.linspace(0.5, 1, 6) for m in validate_batch.MEASURES}}
    )
    got = validate_batch.summary(six).set_index("measure").loc["f1"]
    ref = stats.bootstrap_mean_ci(six.f1.to_numpy(), n_boot=5000, ci=0.95, seed=0)
    assert (got["mean"], got.ci_low, got.ci_high) == pytest.approx(
        (ref["mean"], ref["ci_low"], ref["ci_high"])
    )
    assert pd.isna(got.ci_note) or got.ci_note == ""
    assert f1.n_images == 4 and list(summary.measure.unique()) == list(validate_batch.MEASURES)
    ap = pd.read_csv(out / "validation_ap.csv")
    assert len(ap) == 4 * 9
    assert set(ap.columns) == {"condition", "pred", "truth", "iou_threshold", "ap"}
    assert "f1: " in res.output and "over 4 images" in res.output
    config = json.loads((out / "run_config.json").read_text())
    assert config["batch"] is True and config["images_scored"] == 4


def test_batch_scores_a_quant_run_per_condition_and_compares_two_segmentations(tmp_path):
    truth, good, worse = _dataset(tmp_path)
    (good / "run_config.json").write_text("{}")  # a run's folder: its labels/ are read
    (good / "labels").mkdir()
    for d in ("A", "B"):
        (good / d).rename(good / "labels" / d)
    tifffile.imwrite(good / "labels" / "B" / "extra.tif", np.zeros((40, 40), np.uint16))
    out = tmp_path / "out"
    res = _run("validate", good, truth, "--batch", "--against", worse, "--output", out)
    assert res.exit_code == 0, res.output
    assert "Left out 1 segmentation(s) without a ground truth: extra.tif" in res.output
    table = pd.read_csv(out / "validation.csv")
    assert list(table.condition) == ["A", "A", "B", "B"] and (table.f1 == 1).all()
    summary = pd.read_csv(out / "validation_summary.csv")
    assert list(summary.condition.unique()) == ["all", "A", "B"]
    paired = pd.read_csv(out / "validation_paired.csv").set_index("measure")
    other = pd.read_csv(out / "validation_against.csv")
    diff = table.f1.to_numpy() - other.f1.to_numpy()
    assert paired.loc["f1", "mean_difference"] == pytest.approx(diff.mean())
    assert paired.loc["f1", "mean"] == 1.0
    assert paired.loc["f1", "mean_other"] == pytest.approx(other.f1.mean())
    assert paired.loc["f1", "n_images"] == 4
    assert paired.loc["f1", "test"] == "Wilcoxon signed-rank"
    assert paired.loc["f1", "p_value"] == pytest.approx(0.125)  # 4 differences, all positive
    assert np.isnan(paired.loc["recall", "ci_low"])  # 4 images: no interval, and why
    assert paired.loc["recall", "ci_note"] == "no interval: fewer than 5 images"
    # a figure of the scores: each image's F1 per condition, and each condition's mean with its interval
    for ext in ("png", "pdf"):
        assert (out / f"{cli_methods.VALIDATE_FIGURE}.{ext}").is_file()
    assert f"{cli_methods.VALIDATE_FIGURE}.png" in res.output


def test_the_score_figure_draws_every_condition_in_order_with_its_interval():
    table = pd.DataFrame(
        {
            "condition": ["B", "B", "A", "A", "A", "A", "A"],
            "f1": [0.2, 0.4, 0.9, 0.8, 0.85, 0.95, 0.7],
        }
    )
    summary = validate_batch.summary(
        table.assign(dice=table.f1, precision=table.f1, recall=table.f1, mAP=table.f1)
    )
    fig = cli_methods.score_figure(table, summary)
    ax = fig.axes[0]
    assert [t.get_text() for t in ax.get_yticklabels()] == ["B", "A"]  # as the images were scored
    assert ax.get_xlim()[0] <= 0 and ax.get_xlim()[1] >= 1
    assert "F1" in ax.get_xlabel()
    # A has 5 images: an interval is drawn; B has 2: its mean alone
    assert len(ax.collections) >= 2
    assert "line: 95% CI" in ax.get_xlabel()
    plt.close(fig)
    # too few images anywhere for an interval: the axis names no line it does not draw (design r5 R5-3)
    few = table[table.condition == "B"]
    fig = cli_methods.score_figure(
        few,
        validate_batch.summary(
            few.assign(dice=few.f1, precision=few.f1, recall=few.f1, mAP=few.f1)
        ),
    )
    assert fig.axes[0].get_xlabel() == "F1 (objects found), per image; bar: mean"
    plt.close(fig)


def test_name_key_and_identical_segmentations():
    assert validate_batch.name_key(Path("a/x_01_labels.tif")) == "x_01"
    assert validate_batch.name_key(Path("_mask.png")) == "_mask"
    assert validate_batch.wilcoxon_p(np.zeros(3)) == 1.0


def _rename_all(folder: Path, prefix: str) -> None:
    for f in sorted(folder.rglob("*.tif")):
        f.rename(f.with_name(prefix + f.name))


@pytest.mark.parametrize(
    "case,message",
    [
        ("files", "--batch scores folders"),
        ("none", "has a ground truth of the same name"),
        ("twice", "have the same name"),
        ("against", "add --batch"),
        ("shape", "is (40, 40) but"),
        ("share", "share no scored ground truth"),
    ],
)
def test_batch_refusals(tmp_path, case, message):
    truth, good, worse = _dataset(tmp_path)
    args = [worse, truth, "--batch"]
    if case == "files":
        args = [worse / "img_01.tif", truth / "img_01_mask.tif", "--batch"]
    elif case == "none":
        _rename_all(worse, "z")
    elif case == "twice":
        tifffile.imwrite(truth / "img_01.tif", np.zeros((40, 40), np.uint16))
    elif case == "against":
        args = [worse / "img_01.tif", truth / "img_01_mask.tif", "--against", worse]
    elif case == "shape":
        tifffile.imwrite(truth / "img_01_mask.tif", np.zeros((8, 8), np.uint16))
    elif case == "share":
        other = tmp_path / "other"
        other.mkdir()
        tifffile.imwrite(other / "unrelated.tif", np.zeros((40, 40), np.uint16))
        tifffile.imwrite(truth / "unrelated_gt.tif", np.zeros((40, 40), np.uint16))
        _rename_all(worse, "z")
        tifffile.imwrite(worse / "img_01.tif", _discs((40, 40), TRUTHS["img_01"], 5))
        args = [worse, truth, "--batch", "--against", other]
    res = _run("validate", *args, "--output", tmp_path / "o")
    assert res.exit_code != 0 and message in res.output, res.output
    assert not (tmp_path / "o").exists()


def _nested(tmp_path):
    """The same image names in two condition folders, in the run and in the truth."""
    pred, truth = tmp_path / "run", tmp_path / "truth"
    for cond, centres in (("crowded", TRUTHS["img_01"]), ("separated", TRUTHS["img_02"])):
        for d in (pred / cond, truth / cond):
            d.mkdir(parents=True)
        tifffile.imwrite(truth / cond / "img_1_mask.tif", _discs((40, 40), centres, 5))
        tifffile.imwrite(pred / cond / "img_1.tif", _discs((40, 40), centres[:-1], 5))
    return pred, truth


def test_batch_matches_repeated_names_by_their_condition_folder(tmp_path):
    pred, truth = _nested(tmp_path)
    out = tmp_path / "out"
    res = _run("validate", pred, truth, "--batch", "--against", pred, "--output", out)
    assert res.exit_code == 0, res.output
    table = pd.read_csv(out / "validation.csv")
    assert list(table.condition) == ["crowded", "separated"]
    assert list(table.pred) == ["img_1.tif"] * 2 and list(table.truth) == ["img_1_mask.tif"] * 2
    assert list(table.tp) == [2, 1]  # each scored against its own condition's truth
    paired = pd.read_csv(out / "validation_paired.csv").set_index("measure")
    assert paired.loc["f1", "n_images"] == 2  # one row per truth image, not a cross join
    assert "truth_path" not in table.columns


def test_batch_repeated_names_need_matching_truth_folders(tmp_path):
    pred, truth = _nested(tmp_path)
    flat = tmp_path / "flat"
    flat.mkdir()
    tifffile.imwrite(flat / "img_1_mask.tif", _discs((40, 40), TRUTHS["img_01"], 5))
    res = _run("validate", pred, flat, "--batch", "--output", tmp_path / "o")
    assert res.exit_code != 0
    assert "img_1.tif is in both crowded and separated" in res.output, res.output
    assert "(flat/crowded, flat/separated)" in res.output
    assert str(tmp_path) not in res.output


def test_batch_errors_name_files_relative_to_the_chosen_folder(tmp_path):
    truth, _, worse = _dataset(tmp_path)
    tifffile.imwrite(truth / "img_01.tif", np.zeros((40, 40), np.uint16))
    res = _run("validate", worse, truth, "--batch", "--output", tmp_path / "o")
    assert res.exit_code != 0 and "have the same name" in res.output
    assert str(tmp_path) not in res.output
    _rename_all(worse, "z")
    (truth / "img_01.tif").unlink()
    res = _run("validate", worse, truth, "--batch", "--output", tmp_path / "o")
    assert "no label image in worse has a ground truth" in res.output
    assert str(tmp_path) not in res.output


def _labels(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = np.zeros((16, 16), np.uint16)
    img[2:8, 2:8] = 1
    tifffile.imwrite(path, img)
    return path


def _flat_run(root: Path, rows: list[tuple[str, str]]) -> Path:
    """A quant run of one folder of images: its labels saved straight into labels/."""
    run = root / "run"
    (run / "labels").mkdir(parents=True)
    (run / "run_config.json").write_text("{}")
    pd.DataFrame(rows, columns=["file", "condition"]).to_csv(run / "per_file.csv", index=False)
    return run


def test_a_flat_runs_images_take_their_condition_from_the_run_not_the_labels_folder(tmp_path):
    run = _flat_run(tmp_path, [("img_1.tif", "Gel A"), ("img_2.tif", "Gel A")])
    for n in (1, 2):
        _labels(run / "labels" / f"img_{n}.tif")
        _labels(tmp_path / "truth" / f"img_{n}_mask.tif")
    pairs, _, _ = validate_batch.match_pairs(
        validate_batch.prediction_root(run), tmp_path / "truth"
    )
    assert [c for c, *_ in pairs] == ["Gel A", "Gel A"]
    # paired by the names' shared part too
    _labels(tmp_path / "data" / "image-labels_1.tif")
    (run / "labels" / "img_2.tif").unlink()
    (run / "labels" / "img_1.tif").rename(run / "labels" / "image-final_1.tif")
    (run / "per_file.csv").write_text("file,condition\nimage-final_1.tif,Gel B\n")
    pairs, _, _ = validate_batch.match_pairs(run / "labels", tmp_path / "data", by="stem")
    assert [c for c, *_ in pairs] == ["Gel B"]


def test_a_condition_named_labels_keeps_its_name(tmp_path):
    # a run whose condition folder is called "labels": labels/labels/img_1.tif
    run = _flat_run(tmp_path, [("img_1.tif", "labels")])
    _labels(run / "labels" / "labels" / "img_1.tif")
    _labels(tmp_path / "truth" / "labels" / "img_1_mask.tif")
    pairs, _, _ = validate_batch.match_pairs(run / "labels", tmp_path / "truth")
    assert [c for c, *_ in pairs] == ["labels"]
    # a plain folder of segmentations called "labels", not a run's: its own name
    plain = tmp_path / "mine" / "labels"
    _labels(plain / "img_1.tif")
    pairs, _, _ = validate_batch.match_pairs(plain, tmp_path / "truth")
    assert [c for c, *_ in pairs] == ["labels"]


def test_a_runs_table_that_cannot_say_leaves_the_folder_name(tmp_path):
    run = _flat_run(
        tmp_path, [("img_1.tif", "A"), ("sub/img_1.tif", "B")]
    )  # one name, two conditions
    _labels(run / "labels" / "img_1.tif")
    _labels(tmp_path / "truth" / "img_1_mask.tif")
    assert validate_batch.run_conditions(run / "labels") == {}
    (run / "per_file.csv").write_text("no,columns\n")
    pairs, _, _ = validate_batch.match_pairs(run / "labels", tmp_path / "truth")
    assert [c for c, *_ in pairs] == ["labels"]


def test_a_one_folder_run_scored_against_the_folder_above_reads_its_own_condition(tmp_path):
    """A run of one condition folder, scored against the folder holding every condition's
    folder (each with truths of the same names): its truths are its own folder's."""
    run = _flat_run(tmp_path, [("image-final_1.tif", "Level 2")])
    _labels(run / "labels" / "image-final_1.tif")
    data = tmp_path / "data"
    for level in ("Level 1", "Level 2", "Level 3"):
        _labels(data / level / "image-labels_1.tif")
    pairs, _, lone_t = validate_batch.match_pairs(run / "labels", data, by="stem")
    assert [(c, t.parent.name) for c, _, t, _ in pairs] == [("Level 2", "Level 2")]
    assert lone_t == []
    # a truth folder with no sub-folder of that name is read whole, as before
    other = tmp_path / "flat"
    _labels(other / "image-labels_1.tif")
    pairs, _, _ = validate_batch.match_pairs(run / "labels", other, by="stem")
    assert [t.parent.name for _, _, t, _ in pairs] == ["flat"]


def _strict_pair():
    """Two true strips; one found exactly, one at IoU 0.6 (6 of its 10 pixels), and a
    third object found that is not there."""
    gt, pred = np.zeros((6, 10), np.uint16), np.zeros((6, 10), np.uint16)
    gt[0], gt[2] = 1, 2
    pred[0], pred[2, :6], pred[4] = 1, 2, 3
    return pred, gt


def test_the_strict_mean_f1_averages_the_f1_over_iou_0_5_to_0_9():
    pred, gt = _strict_pair()
    # 5 objects in all: 2 matches up to IoU 0.6 (3 thresholds), then 1 (6 thresholds)
    assert validate.mean_f1_over_iou(pred, gt) == pytest.approx((3 * 4 / 5 + 6 * 2 / 5) / 9)
    empty = np.zeros((3, 3), int)
    assert validate.mean_f1_over_iou(empty, empty) == 1.0
    assert validate.mean_f1_over_iou(gt, gt) == 1.0


def test_validate_strict_f1_adds_its_column_and_summary_row_only_when_asked(tmp_path):
    pred, gt = _strict_pair()
    tifffile.imwrite(tmp_path / "p.tif", pred)
    tifffile.imwrite(tmp_path / "t.tif", gt)
    plain, strict = tmp_path / "plain", tmp_path / "strict"
    assert (
        _run("validate", tmp_path / "p.tif", tmp_path / "t.tif", "--output", plain).exit_code == 0
    )
    res = _run(
        "validate", tmp_path / "p.tif", tmp_path / "t.tif", "--strict-f1", "--output", strict
    )
    assert res.exit_code == 0, res.output
    a, b = pd.read_csv(plain / "validation.csv"), pd.read_csv(strict / "validation.csv")
    assert validate_batch.STRICT_F1 not in a and b.columns[-1] == validate_batch.STRICT_F1
    assert b[a.columns].equals(a)
    assert b.loc[0, validate_batch.STRICT_F1] == pytest.approx(validate.mean_f1_over_iou(pred, gt))
    assert "strict_f1" not in json.loads((plain / "run_config.json").read_text())
    assert json.loads((strict / "run_config.json").read_text())["strict_f1"] is True


def test_batch_strict_f1_is_summarised_and_compared(tmp_path):
    truth, good, worse = _dataset(tmp_path)
    out = tmp_path / "out"
    res = _run(
        "validate", good, truth, "--batch", "--against", worse, "--strict-f1", "--output", out
    )
    assert res.exit_code == 0, res.output
    table = pd.read_csv(out / "validation.csv")
    assert (table[validate_batch.STRICT_F1] == 1.0).all()
    summary = pd.read_csv(out / "validation_summary.csv")
    assert validate_batch.STRICT_F1 in set(summary["measure"])
    paired = pd.read_csv(out / "validation_paired.csv")
    assert paired.loc[paired["measure"] == validate_batch.STRICT_F1, "mean_difference"].item() > 0
    plain = tmp_path / "plain"
    assert _run("validate", good, truth, "--batch", "--output", plain).exit_code == 0
    assert validate_batch.STRICT_F1 not in set(
        pd.read_csv(plain / "validation_summary.csv")["measure"]
    )

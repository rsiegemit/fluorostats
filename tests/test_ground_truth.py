"""Ground-truth label images: found by name or content, kept out of the samples, paired."""

from __future__ import annotations

import imageio.v3 as iio
import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import cli_paths, ground_truth, validate_batch
from fluorostats.cli import cli


def labels_stack(seed: int = 0, shape=(6, 48, 48)) -> np.ndarray:
    """Three cubes, each its own number, on 0."""
    out = np.zeros(shape, np.uint16)
    for i, (y, x) in enumerate([(4, 4), (20, 24), (34, 8)], start=1):
        out[:, y + seed : y + seed + 10, x : x + 10] = i
    return out


def intensity_stack(seed: int = 0, shape=(6, 48, 48)) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return (200 + 50 * rng.standard_normal(shape)).clip(1).astype(np.uint16)


@pytest.mark.parametrize(
    "name, named",
    [
        ("image-labels_3.tif", True),
        ("cells_mask.png", True),
        ("img_GT.tif", True),
        ("sample ground truth.tif", True),
        ("Annotations-01.tiff", True),
        ("image-final_3.tif", False),
        ("labelled cells.tif", False),
        ("truthful.tif", False),
        ("ground_level.tif", False),
        # Cellpose's and ilastik's own export names (gen-engine S21)
        ("a1_cp_masks.png", True),
        ("a1_Simple Segmentation.tif", True),
        ("a1_Object Identities.tif", True),
        ("simple gel.tif", False),
    ],
)
def test_a_label_image_is_known_by_a_whole_word_of_its_name(tmp_path, name, named):
    assert ground_truth.named_as_labels(tmp_path / name) is named


@pytest.mark.parametrize(
    "truth", ["a1_cp_masks.png", "a1_Simple Segmentation.tif", "a1_Object Identities.tif"]
)
def test_cellpose_and_ilastik_outputs_pair_with_their_image(tmp_path, truth):
    # gen-engine S21: a1.tif and a1_cp_masks.png were keys a1 and a1_cp, never paired
    image, label = tmp_path / "a1.tif", tmp_path / truth
    assert ground_truth.stem_key(label) == ground_truth.stem_key(image) == "a1"
    assert validate_batch.name_key(label) == validate_batch.name_key(image) == "a1"
    tifffile.imwrite(image, intensity_stack()[0])
    (tifffile.imwrite if truth.endswith(".tif") else iio.imwrite)(label, labels_stack()[0])
    assert ground_truth.label_partners([image, label]) == {label: image}


def test_a_truth_is_known_by_its_content_whatever_its_name(tmp_path):
    tifffile.imwrite(tmp_path / "a.tif", labels_stack())
    tifffile.imwrite(tmp_path / "b.tif", intensity_stack())
    tifffile.imwrite(tmp_path / "c.tif", intensity_stack().astype(np.float32))
    mask = (labels_stack()[3] > 0).astype(np.uint8) * 255
    iio.imwrite(tmp_path / "d.png", mask)
    iio.imwrite(tmp_path / "e.png", np.stack([mask] * 3, -1))  # RGB: not labels
    empty = np.zeros((6, 48, 48), np.uint16)
    tifffile.imwrite(tmp_path / "f.tif", empty)  # every plane empty: nothing says labels
    sparse = empty.copy()
    sparse[0] = labels_stack()[0]  # the probed planes are empty but a later one is not
    sparse[4] = labels_stack()[0]
    tifffile.imwrite(tmp_path / "g.tif", sparse)
    (tmp_path / "h.tif").write_bytes(b"not a tiff")
    (tmp_path / "i.oib").write_bytes(b"")  # a raw format is never looked inside
    (tmp_path / "j_mask.tif").write_bytes(b"not a tiff")  # unreadable: its name decides
    found = {p.name: ground_truth.holds_labels(p) for p in sorted(tmp_path.iterdir())}
    assert found == {
        "a.tif": True,
        "b.tif": False,
        "c.tif": False,
        "d.png": True,
        "e.png": False,
        "f.tif": False,
        "g.tif": True,
        "h.tif": False,
        "i.oib": False,
        "j_mask.tif": True,
    }
    # an image named like a sample is never left out of the samples, whatever it holds
    assert not any(ground_truth.is_label_image(p) for p in tmp_path.iterdir() if p.stem != "j_mask")


def test_a_label_word_is_ground_truth_unless_the_pixels_are_an_intensity_image(tmp_path):
    tifffile.imwrite(tmp_path / "image-labels_1.tif", labels_stack())
    tifffile.imwrite(tmp_path / "labels 1.tif", intensity_stack())  # a condition named "labels"
    tifffile.imwrite(tmp_path / "mask_2.tif", intensity_stack().astype(np.float32))
    (tmp_path / "labels 2.oib").write_bytes(b"")
    found = {p.name: ground_truth.is_label_image(p) for p in sorted(tmp_path.iterdir())}
    assert found == {
        "image-labels_1.tif": True,
        "labels 1.tif": False,
        "labels 2.oib": False,
        "mask_2.tif": True,  # not an integer image: its name decides
    }


def test_a_plane_reads_as_labels_only_when_every_rule_holds():
    labels = labels_stack()[0]
    assert ground_truth.reads_as_labels(labels)
    assert not ground_truth.reads_as_labels(labels.astype(np.int16) - 1)  # below 0
    assert not ground_truth.reads_as_labels(np.ones((8, 8), np.uint8))  # no background
    assert not ground_truth.reads_as_labels(np.arange(64, dtype=np.uint16).reshape(8, 8))
    speckle = np.zeros((8, 8), np.uint16)
    speckle[::2, ::2] = np.arange(1, 17).reshape(4, 4)  # one pixel per value
    assert not ground_truth.reads_as_labels(speckle)


def test_samples_leave_out_label_images_and_say_so(tmp_path, capsys):
    for i in range(2):
        tifffile.imwrite(tmp_path / f"image-final_{i}.tif", intensity_stack(i))
        tifffile.imwrite(tmp_path / f"image-labels_{i}.tif", labels_stack(i))
        tifffile.imwrite(tmp_path / f"labels_{i}.tif", intensity_stack(i))  # a condition
        tifffile.imwrite(tmp_path / f"thresholded_{i}.tif", labels_stack(i))  # measured as asked
    found, left, _ = cli_paths.find_samples(tmp_path, volumes=True)
    assert [p.name for p in left] == ["image-labels_0.tif", "image-labels_1.tif"]
    assert [p.name for p in found] == [
        "image-final_0.tif",
        "image-final_1.tif",
        "labels_0.tif",
        "labels_1.tif",
        "thresholded_0.tif",
        "thresholded_1.tif",
    ]
    out = capsys.readouterr().out
    assert "Left out 2 label image(s) or mask(s)" in out and "image-labels_1.tif" in out
    # labels_0/1 hold intensity images (a condition named "labels"): measured, and said so
    assert "Measured 2 file(s) named like a label image or mask" in out
    cli_paths.find_samples(tmp_path, volumes=True, echo=False)
    assert capsys.readouterr().out == ""


def test_a_lone_mask_is_a_sample_unless_every_label_image_is_left_out(tmp_path, capsys):
    """A binary mask with no image it labels beside it is measured by default, and said so;
    --label-images all leaves it out, none measures even a mask beside its image."""
    for cond in ("Control", "Treated"):
        (tmp_path / cond).mkdir()
        for i in (1, 2):
            tifffile.imwrite(tmp_path / cond / f"{cond} {i} mask.tif", labels_stack(i) > 0)
        tifffile.imwrite(tmp_path / cond / f"{cond} 3.tif", intensity_stack(3))
    tifffile.imwrite(tmp_path / "Control" / "Control 3 mask.tif", labels_stack(3))
    found, left, _ = cli_paths.find_samples(tmp_path, volumes=True)
    assert [p.name for p in left] == ["Control 3 mask.tif"]
    assert len(found) == 6
    out = capsys.readouterr().out
    assert "each beside the image it labels" in out
    assert "Measured 4 file(s) named like a label image or mask as samples" in out
    assert "--label-images all leaves them out" in out
    found, left, _ = cli_paths.find_samples(tmp_path, volumes=True, label_mode="all")
    assert len(left) == 5 and [p.name for p in found] == ["Control 3.tif", "Treated 3.tif"]
    assert "(--label-images all)" in capsys.readouterr().out
    found, left, _ = cli_paths.find_samples(tmp_path, volumes=True, label_mode="none")
    assert left == [] and len(found) == 7
    assert "(--label-images none)" in capsys.readouterr().out
    assert ground_truth.label_partners([tmp_path / "x.oib"]) == {}


def test_samples_without_label_images_are_found_as_before(tmp_path, capsys):
    for i in range(2):
        tifffile.imwrite(tmp_path / f"s{i}.tif", intensity_stack(i))
    assert len(cli_paths.find_samples(tmp_path, volumes=True)[0]) == 2
    assert "label" not in capsys.readouterr().out


@pytest.mark.parametrize(
    "name, key",
    [
        ("image-final_7.tif", "7"),
        ("image-labels_7.tif", "7"),
        ("cell_A1_mask.png", "cell_a1"),
        ("labels.tif", ""),
        ("x.ome.tif", "x"),
    ],
)
def test_the_stem_key_drops_the_words_an_image_and_its_truth_differ_by(tmp_path, name, key):
    assert ground_truth.stem_key(tmp_path / name) == key


def touch(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"")
    return path


def test_pairs_by_shared_name_within_a_folder_then_by_order(tmp_path):
    pred, truth = tmp_path / "pred", tmp_path / "truth"
    p = [touch(pred / "c00" / f"image-final_{i}.tif") for i in (1, 2, 10)]
    t = [touch(truth / "c00" / f"image-labels_{i}.tif") for i in (1, 2, 10)]
    q = [touch(pred / "c25" / n) for n in ("a.tif", "b.tif")]  # names that share nothing
    u = [touch(truth / "c25" / n) for n in ("labels.tif", "mask.tif")]
    lone = touch(pred / "c50" / "z.tif")
    extra = touch(truth / "c75" / "y.tif")
    pairs, lone_p, lone_t = ground_truth.propose_pairs([*p, *q, lone], pred, [*t, *u, extra], truth)
    assert [(c, a.name, b.name, how) for c, a, b, how in pairs] == [
        ("c00", "image-final_1.tif", "image-labels_1.tif", "stem"),
        ("c00", "image-final_2.tif", "image-labels_2.tif", "stem"),
        ("c00", "image-final_10.tif", "image-labels_10.tif", "stem"),
        ("c25", "a.tif", "labels.tif", "position"),
        ("c25", "b.tif", "mask.tif", "position"),
    ]
    assert lone_p == [lone] and lone_t == [extra]


def test_one_folder_each_pairs_whatever_the_folders_are_called(tmp_path):
    a = touch(tmp_path / "run" / "x_1.tif")
    b = touch(tmp_path / "data" / "labels" / "x_1_mask.tif")
    pairs, _, _ = ground_truth.propose_pairs([a], tmp_path / "run", [b], tmp_path / "data")
    assert pairs == [("run", a, b, "stem")]


@pytest.mark.parametrize(
    "preds, truths",
    [
        (("sample 1.tif", "sample 2.tif"), ("sample 2_labels.tif", "sample 3_labels.tif")),
        (("1.tif", "2.tif"), ("2_mask.tif", "3_mask.tif")),
    ],
)
def test_names_that_differ_are_never_paired_by_order(tmp_path, preds, truths):
    p = [touch(tmp_path / "p" / n) for n in preds]
    t = [touch(tmp_path / "t" / n) for n in truths]
    pairs, lone_p, lone_t = ground_truth.propose_pairs(p, tmp_path / "p", t, tmp_path / "t")
    assert [(a.name, b.name, how) for _, a, b, how in pairs] == [(preds[1], truths[0], "stem")]
    assert lone_p == [p[0]] and lone_t == [t[1]]


def test_validate_batch_names_how_each_pair_was_found(tmp_path):
    pred, truth = tmp_path / "pred", tmp_path / "truth"
    for d in (pred, truth):
        d.mkdir()
    tifffile.imwrite(pred / "sample 1.tif", labels_stack(0))
    tifffile.imwrite(pred / "a.tif", labels_stack(1))
    tifffile.imwrite(truth / "sample 1_labels.tif", labels_stack(0))
    tifffile.imwrite(truth / "mask.tif", labels_stack(1))
    out = tmp_path / "out"
    args = ["validate", str(pred), str(truth), "--batch", "--pair-by", "stem", "--output", str(out)]
    r = CliRunner().invoke(cli, args)
    assert r.exit_code == 0, r.output
    assert (
        "Paired 1 by order in the folder, as their names say nothing: a.tif with mask.tif"
        in r.output
    )
    table = pd.read_csv(out / "validation.csv")
    assert list(table.columns)[-1] == "paired_by"
    assert dict(zip(table["pred"], table["paired_by"])) == {
        "a.tif": "position",
        "sample 1.tif": "stem",
    }
    r = CliRunner().invoke(
        cli, ["validate", str(pred), str(truth), "--batch", "--output", str(tmp_path / "o2")]
    )
    assert set(pd.read_csv(tmp_path / "o2" / "validation.csv")["paired_by"]) == {"name"}


def test_condition_folders_pair_with_one_flat_folder_of_truths_by_name_only(tmp_path):
    # a run's labels/Long, labels/Round scored against one flat folder of truths
    p = [
        touch(tmp_path / "p" / c / f"{c.lower()}{i}.tif") for c in ("Long", "Round") for i in (1, 2)
    ]
    t = [touch(tmp_path / "t" / f"{c}{i}_mask.tif") for c in ("long", "round") for i in (1, 2)]
    extra = touch(tmp_path / "p" / "Round" / "a.tif")  # nothing in its name: never paired by order
    lone = touch(tmp_path / "t" / "mask.tif")
    pairs, lone_p, lone_t = ground_truth.propose_pairs(
        [*p, extra], tmp_path / "p", [*t, lone], tmp_path / "t"
    )
    assert [(c, a.name, b.name, how) for c, a, b, how in pairs] == [
        ("Long", "long1.tif", "long1_mask.tif", "stem"),
        ("Long", "long2.tif", "long2_mask.tif", "stem"),
        ("Round", "round1.tif", "round1_mask.tif", "stem"),
        ("Round", "round2.tif", "round2_mask.tif", "stem"),
    ]
    assert lone_p == [extra] and lone_t == [lone]


def test_unequal_leftovers_are_not_paired_by_order(tmp_path):
    a, b = touch(tmp_path / "p" / "a.tif"), touch(tmp_path / "p" / "b.tif")
    c = touch(tmp_path / "t" / "c_mask.tif")
    pairs, lone_p, lone_t = ground_truth.propose_pairs([a, b], tmp_path / "p", [c], tmp_path / "t")
    assert pairs == [] and lone_p == [a, b] and lone_t == [c]


def bbbc_like(root, n=2):
    """A crowding series' folder: images and their label images side by side."""
    for i in range(n):
        tifffile.imwrite(root / f"image-final_{i}.tif", intensity_stack(i))
        tifffile.imwrite(root / f"image-labels_{i}.tif", labels_stack(i))


def test_validate_batch_pairs_by_stem_with_the_data_folder_as_truth(tmp_path):
    data = tmp_path / "c75"
    data.mkdir()
    bbbc_like(data)
    pred = tmp_path / "pred"
    pred.mkdir()
    for i in range(2):  # a perfect segmentation of image i, under the image's own name
        tifffile.imwrite(pred / f"image-final_{i}.tif", labels_stack(i))
    pairs, _, lone_t = validate_batch.match_pairs(pred, data, by="stem")
    assert [(c, p.name, t.name, how) for c, p, t, how in pairs] == [
        ("pred", "image-final_0.tif", "image-labels_0.tif", "stem"),
        ("pred", "image-final_1.tif", "image-labels_1.tif", "stem"),
    ]
    assert lone_t == []
    out = tmp_path / "out"
    r = CliRunner().invoke(
        cli,
        ["validate", str(pred), str(data), "--batch", "--pair-by", "stem", "--output", str(out)],
    )
    assert r.exit_code == 0, r.output
    assert "f1: 1 (no interval: fewer than 5 images) over 2 images" in r.output
    assert '"pair_by": "stem"' in (out / "run_config.json").read_text()
    # by name, each image would be scored against itself: refused, and the way out named
    r = CliRunner().invoke(cli, ["validate", str(pred), str(data), "--batch", "--output", str(out)])
    assert r.exit_code != 0
    assert "image-final_0.tif, paired with image-final_0.tif, is an intensity image" in r.output
    assert "--pair-by stem" in r.output
    with pytest.raises(ValueError, match="could be paired"):
        validate_batch.match_pairs(pred, tmp_path / "out", by="stem")


def test_validate_batch_by_name_records_as_before(tmp_path):
    data, pred = tmp_path / "truth", tmp_path / "pred"
    data.mkdir()
    pred.mkdir()
    tifffile.imwrite(data / "a_mask.tif", labels_stack())
    tifffile.imwrite(pred / "a.tif", labels_stack())
    out = tmp_path / "out"
    r = CliRunner().invoke(cli, ["validate", str(pred), str(data), "--batch", "--output", str(out)])
    assert r.exit_code == 0, r.output
    assert "pair_by" not in (out / "run_config.json").read_text()


def test_a_folder_listing_marks_label_images(tmp_path):
    from fluorostats.gui import files

    bbbc_like(tmp_path)
    tifffile.imwrite(tmp_path / "labels 1.tif", intensity_stack())  # a condition's sample
    listing = {e.name: e.labels for e in files.list_folder(tmp_path, (tmp_path,)).entries}
    assert listing == {
        "image-final_0.tif": False,
        "image-final_1.tif": False,
        "image-labels_0.tif": True,
        "image-labels_1.tif": True,
        "labels 1.tif": False,
    }


def test_label_image_names_read_as_the_interface_reads_them():
    # gui features/library/labelNames.test.ts checks the interface against the same cases
    import json
    from pathlib import Path

    from fluorostats.ground_truth import named_as_labels

    cases = json.loads((Path(__file__).parent / "label_names_cases.json").read_text("utf-8"))
    for case in cases["names"]:
        assert named_as_labels(Path(case["name"])) == case["label"], case["name"]

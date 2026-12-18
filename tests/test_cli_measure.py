"""Tests for fluorostats.cli_measure: the quant commands' per-file loop (the
measurements themselves are tested end to end in test_cli.py)."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from cli_data import blob_2d, blob_3d, make_dataset
from fluorostats import cli_measure, cli_options, metrics_3d, notes, preprocess, report, spatial
from fluorostats import io as iq_io
from fluorostats.cli import cli

# quant3d's default segmentation, as cli_measure.segment_with_options takes it
SEG3D = {"threshold": "otsu", "threshold_scale": 0.9, "min_size": 64, "sigma": 1.0}
SEG3D |= {"bg_radius": 0, "opening": "ball"}
SEG2D = {"threshold": "li", "threshold_scale": 1.0, "min_size": 64, "sigma": 1.0}
SEG2D |= {"bg_radius": 0}


def _quant(tmp_path, cmd, maker, *extra):
    if not (tmp_path / "in").exists():
        make_dataset(tmp_path / "in", maker)
    out = tmp_path / f"out{len(list(tmp_path.glob('out*')))}"
    args = [cmd, "--input", str(tmp_path / "in"), "--output", str(out), "--workers", "1"]
    r = CliRunner().invoke(cli, [*args, "--no-plots", "--no-overlays", *extra])
    assert r.exit_code == 0, r.output
    return out


def test_quant3d_densities_are_the_library_densities(tmp_path):
    plain = _quant(tmp_path, "quant3d", blob_3d)
    dens = _quant(tmp_path, "quant3d", blob_3d, "--densities")
    base = pd.read_csv(plain / "per_file.csv")
    df = pd.read_csv(dens / "per_file.csv")
    added = report.DENSITY_METRICS["3d"]
    assert list(df.columns) == [*base.columns[:-1], *added, "path"]  # appended last, `path` after
    pd.testing.assert_frame_equal(df[base.columns], base)
    arr, meta = iq_io.load_volume(tmp_path / "in" / "Glass" / "s0.tif")
    metrics, _, mask, _, _ = cli_measure.measure_loaded_volume(
        arr, meta, ch_override=None, no_skeleton=False, prune=False, min_branch_length=5.0, **SEG3D
    )
    ref = metrics_3d.normalise_skeleton_metrics(metrics, mask.shape, meta["voxel_size_um"])
    row = df[(df["condition"] == "Glass") & (df["file"] == "s0.tif")].iloc[0]
    for c in added:
        assert row[c] == pytest.approx(ref[c], rel=1e-12)
    summary = pd.read_csv(dens / "per_condition.csv")
    assert "length_density_um_per_mm3_mean" in summary.columns
    assert "fov_volume_mm3_mean" not in pd.read_csv(plain / "per_condition.csv").columns
    assert json.loads((dens / "run_config.json").read_text())["densities"] is True


def test_quant3d_densities_are_nan_without_a_skeleton(tmp_path):
    df = pd.read_csv(
        _quant(tmp_path, "quant3d", blob_3d, "--densities", "--no-skeleton") / "per_file.csv"
    )
    assert df["length_density_um_per_mm3"].isna().all() and (df["fov_volume_mm3"] > 0).all()


@pytest.mark.parametrize(
    "cmd, maker, seg", [("quant2d", blob_2d, SEG2D), ("quant3d", blob_3d, SEG3D)]
)
def test_quant_tile_grid_and_reducer_are_the_library_tiling(tmp_path, cmd, maker, seg):
    out = _quant(tmp_path, cmd, maker, "--tile-grid", "3,4", "--tile-reducer", "median")
    df = pd.read_csv(out / "per_file.csv")
    path = tmp_path / "in" / "Hollow" / "s1.tif"
    load = iq_io.load_image if cmd == "quant2d" else iq_io.load_volume
    arr, meta = load(path)
    if cmd == "quant2d":  # quant2d crops the borders first (--auto-crop, its default)
        arr, _ = preprocess.auto_crop(arr)
    _, mask = cli_measure.segment_with_options(arr[0], **seg)  # the one channel
    ref = spatial.coverage_heterogeneity(mask, (3, 4), "median")
    row = df[(df["condition"] == "Hollow") & (df["file"] == "s1.tif")].iloc[0]
    for k, v in ref.items():
        assert row[k] == pytest.approx(v, rel=1e-12, nan_ok=True)
    cfg = json.loads((out / "run_config.json").read_text())
    assert (cfg["tile_grid"], cfg["tile_reducer"]) == ("3,4", "median")
    default = pd.read_csv(_quant(tmp_path, cmd, maker) / "per_file.csv")
    assert not np.allclose(default["coverage_tile_cv"], df["coverage_tile_cv"])


@pytest.mark.parametrize("value", ["0,5", "5", "a,b", "2,3,4"])
def test_quant_refuses_a_bad_tile_grid(tmp_path, value):
    make_dataset(tmp_path / "in", blob_2d)
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "o")]
    r = CliRunner().invoke(cli, [*args, "--tile-grid", value])
    assert r.exit_code == 2 and "must be ROWS,COLUMNS (two positive integers)" in r.output
    assert not (tmp_path / "o").exists()


def test_parse_tile_grid():
    assert cli_options.parse_tile_grid(" 3, 4") == (3, 4)
    with pytest.raises(ValueError, match="got '0,1'"):
        cli_options.parse_tile_grid("0,1")


def test_quantify_files_records_a_failed_file_and_measures_the_rest():
    # Regression (vendor report): one unreadable file aborted the whole batch.
    files = [Path("A/s1.tif"), Path("A/bad.lif"), Path("A/s2.tif"), Path("B/s1.tif")]

    def measure(path):
        if path.suffix == ".lif":
            raise ValueError("bad.lif: cannot read this LIF")
        return {"m": len(path.name)}

    rows, failures = cli_measure.quantify_files(files, "parent", "x", measure)
    assert [(r["file"], r["condition"], r["replicate"]) for r in rows] == [
        ("s1.tif", "A", 1),
        ("s2.tif", "A", 2),  # a failed file takes no replicate number
        ("s1.tif", "B", 1),
    ]
    # a read error is said in its own words, without its class or the file it repeats
    assert failures == [{"file": "bad.lif", "condition": "A", "error": "cannot read this LIF"}]


# the GUI's log (a pipe) counts a stack measured by its line: it comes when the stack is done, after what the stack itself said
# (a one-stack run read "1 of 1 stacks measured" from its start, with "background removed from 139 of 180 planes" after it)
def test_a_stack_line_on_a_pipe_comes_after_what_the_stack_said_as_it_was_measured(capsys):
    def measure(path):
        print("note: background removed from 139 of 180 planes")
        return {"m": 1}

    cli_measure.quantify_files([Path("A/s1.tif")], "parent", "x", measure)
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert lines.index("note: background removed from 139 of 180 planes") < lines.index(
        "  [A] s1.tif"
    )


def test_a_failure_that_is_no_read_error_is_named_by_its_type():
    # a bug has nothing but its class to say what went wrong
    def measure(path):
        raise KeyError("channel")

    _, failures = cli_measure.quantify_files([Path("A/s1.tif")], "parent", "x", measure)
    assert [f["error"] for f in failures] == ["KeyError: 'channel'"]


def test_quant3d_measures_blank_named_files_and_refuses_2d_images_with_a_reason(tmp_path):
    # a file is never left out for its name: a blank is left out only when --leave-out names it
    make_dataset(tmp_path / "in", blob_3d)
    # a no-dye stack: dim camera noise (one value everywhere would have no contrast to measure)
    blank = np.random.default_rng(0).integers(25, 35, (8, 48, 48)).astype(np.uint16)
    tifffile.imwrite(tmp_path / "in" / "Glass" / "blank.tif", blank)
    tifffile.imwrite(tmp_path / "in" / "Hollow" / "flat.tif", blob_2d(7))
    out = tmp_path / "out"
    args = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(out), "--workers", "1"]
    r = CliRunner().invoke(cli, [*args, "--no-plots", "--no-overlays"])
    assert r.exit_code == 1  # a file could not be measured
    assert "Left out" not in r.output
    df = pd.read_csv(out / "per_file.csv")
    assert "blank.tif" in set(df["file"])
    failures = pd.read_csv(out / "failures.csv")
    assert list(failures["file"]) == ["flat.tif"]
    assert "a single 2D plane, not a z-stack" in failures["error"][0]
    record = json.loads((out / "run_config.json").read_text())
    assert "blanks_left_out" not in record
    # measured, and said so: the name says it holds no dye, and --leave-out is the way out
    said = [n for n in record["notes"] if n["code"] == "blank_named"]
    assert len(said) == 1 and said[0]["text"].startswith("Glass/blank.tif: ")
    assert "--leave-out" in said[0]["text"]


@pytest.mark.parametrize("cmd, maker", [("quant3d", blob_3d), ("quant2d", blob_2d)])
def test_a_blank_named_file_the_conditions_leave_out_is_not_said_to_be_measured(
    tmp_path, cmd, maker
):
    # Regression (r17 synthetic S3): the interface's conditions file leaves a blank-named file out of
    # every condition, so the run does not measure it and its note must not say it did. A blank-named
    # file the conditions do name is measured, and still said.
    make_dataset(tmp_path / "in", maker)
    for condition in ("Glass", "Hollow"):
        tifffile.imwrite(tmp_path / "in" / condition / "blank 1.tif", maker(9))
    files = ("s0.tif", "s1.tif", "s2.tif")
    groups = [
        {"name": "Glass", "stacks": [{"path": f"in/Glass/{f}"} for f in files]},
        {"name": "Hollow", "stacks": [{"path": f"in/Hollow/{f}"} for f in (*files, "blank 1.tif")]},
    ]
    conditions = tmp_path / "conditions.json"
    conditions.write_text(json.dumps({"groups": groups}), encoding="utf-8")
    out = _quant(tmp_path, cmd, maker, "--conditions", str(conditions))
    record = json.loads((out / "run_config.json").read_text())
    said = [n["text"].split(":")[0] for n in record["notes"] if n["code"] == "blank_named"]
    assert said == ["Hollow/blank 1.tif"]


@pytest.mark.parametrize("cmd, maker", [("quant3d", blob_3d), ("quant2d", blob_2d)])
def test_leave_out_leaves_the_named_files_out_and_records_them(tmp_path, cmd, maker):
    make_dataset(tmp_path / "in", maker)
    blank = tmp_path / "in" / "Glass" / "blank.tif"
    tifffile.imwrite(blank, maker(9))
    out = _quant(tmp_path, cmd, maker, "--leave-out", str(blank))
    df = pd.read_csv(out / "per_file.csv")
    assert sorted(df["file"]) == [f"s{i}.tif" for i in range(3) for _ in (0, 1)]
    record = json.loads((out / "run_config.json").read_text())
    assert record["blanks_left_out"] == [str(blank.resolve())]
    assert str(blank.resolve()) not in record["files_read"]["files"]
    assert "blank_named" not in {n["code"] for n in record.get("notes", [])}  # none left to say


def test_a_one_slice_volume_is_refused_by_the_3d_measures():
    arr = np.zeros((1, 1, 32, 32), np.uint16)
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": []}
    with pytest.raises(ValueError, match="a single 2D plane, not a z-stack"):
        cli_measure.measure_loaded_volume(
            arr, meta, ch_override=None, no_skeleton=True, prune=False, min_branch_length=0, **SEG3D
        )


@pytest.mark.parametrize("cmd, maker", [("quant3d", blob_3d), ("quant2d", blob_2d)])
def test_a_label_image_beside_its_image_is_left_out_and_recorded(tmp_path, cmd, maker):
    make_dataset(tmp_path / "in", maker)
    mask = tmp_path / "in" / "Glass" / "s0_mask.tif"
    tifffile.imwrite(mask, (maker(0) > 0).astype(np.uint8))
    out = _quant(tmp_path, cmd, maker)
    record = json.loads((out / "run_config.json").read_text())
    assert record["label_images_left_out"] == [str(mask.resolve())]
    assert record["label_images"] == "beside"
    assert "s0_mask.tif" not in set(pd.read_csv(out / "per_file.csv")["file"])
    out = _quant(tmp_path, cmd, maker, "--label-images", "none", "--overwrite")
    record = json.loads((out / "run_config.json").read_text())
    assert "label_images_left_out" not in record
    assert "s0_mask.tif" in set(pd.read_csv(out / "per_file.csv")["file"])


# ---------------------------------------------------------------------------
# 2D coverage cropped the dark edges of a sparse image as if they were a border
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


def _spots(side: int) -> np.ndarray:
    """A 96 x 96 field of nine bright squares ``side`` pixels across, on a noisy floor (an image
    of two values only would be read as a mask)."""
    img = (50 + np.random.default_rng(0).standard_normal((96, 96))).astype(np.float32)
    for cy in (16, 48, 80):
        for cx in (16, 48, 80):
            img[cy : cy + side, cx : cx + side] = 2000.0
    return img


def test_a_pixel_size_limit_that_removes_most_of_the_signal_is_noted():
    """N6: at a low magnification a whole cell is a few pixels, under --min-size's 64, and
    the area went with no word; the note names the limit and what it removed."""
    seg = {**SEG2D, "sigma": 0.0}
    with notes.collecting() as got:
        _, mask = cli_measure.segment_with_options(_spots(4), **seg)
    said = [w.message for w in got if getattr(w.message, "code", "") == "size_limit"]
    assert not mask.any() and len(said) == 1
    assert said[0].fields["min_size_px"] == 64 and "removed 100% of the signal" in str(said[0])
    assert "--min-size counts pixels" in str(said[0]) and "size_um2" not in said[0].fields
    # a limit given in µm² is said as given, never as "counted in pixels"
    with notes.collecting() as got:
        cli_measure.segment_with_options(
            _spots(4), **{**seg, "min_size_um2": 40.0, "voxel_size_um": (1.0, 1.0)}
        )
    (in_um,) = [w.message for w in got if getattr(w.message, "code", "") == "size_limit"]
    assert in_um.fields == {"min_size_px": 40, "removed": 1.0, "size_um2": 40.0}
    assert "objects under 40 px (40 µm²) were dropped" in str(in_um)
    assert "counts pixels" not in str(in_um) and "--min-size-um2" in str(in_um)
    for img, size in ((_spots(4), 0), (_spots(10), 64)):  # nothing removed, or little
        with notes.collecting() as got:
            cli_measure.segment_with_options(img, **{**seg, "min_size": size})
        assert not [w for w in got if getattr(w.message, "code", "") == "size_limit"]

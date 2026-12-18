"""What a quant run says or refuses about the layout of its input folder and the files'
calibration (r17 re-checks, items NL1 to NL6 and S1 to S6): a layout that would be
measured as something else is named, and the fix with it."""

from __future__ import annotations

import json
from pathlib import Path

import click
import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from cli_data import blob_2d, blob_3d
from fluorostats import io, measures, plane_sequence
from fluorostats.cli import cli
from fluorostats.cli_paths import (
    find_files,
    find_samples,
    nothing_found,
    other_files,
    refuse_channel_files,
)


def _quant(tmp_path, command, *args, source="in"):
    out = tmp_path / "out"
    argv = [command, "--input", str(tmp_path / source), "--output", str(out)]
    res = CliRunner().invoke(cli, [*argv, "--no-overlays", "--workers", "1", *args])
    return res, out


def _notes(out: Path) -> list[dict]:
    return json.loads((out / "run_config.json").read_text())["notes"]


def _images(root: Path, layout: dict[str, list[str]], make=blob_2d, **kw) -> None:
    """``layout``: each folder (relative to ``root``) with the names of the images it holds."""
    for n, (folder, names) in enumerate(layout.items()):
        (root / folder).mkdir(parents=True, exist_ok=True)
        for i, name in enumerate(names):
            tifffile.imwrite(root / folder / name, make(10 * n + i), **kw)


def _touch(*paths: Path) -> list[Path]:
    for p in paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x")
    return list(paths)


# NL1 -------------------------------------------------------------------------------------


def _forks(root: Path) -> None:
    for cond in ("A", "B"):  # an AppleDouble header is no TIFF
        for fork in (root / cond / "._s1.tif", root / "__MACOSX" / cond / "._s1.tif"):
            fork.parent.mkdir(parents=True, exist_ok=True)
            fork.write_bytes(b"\x00\x05\x16\x07")


def test_macos_forks_and_the_macosx_folder_are_set_aside_and_said(tmp_path, capsys):
    _images(tmp_path, {"A": ["s1.tif"], "B": ["s1.tif"]})
    _forks(tmp_path)
    assert [f.name for f in find_files(tmp_path, {".tif"})] == ["s1.tif", "s1.tif"]
    samples, _, auto = find_samples(tmp_path, False)
    assert [f.parent.name for f in samples] == ["A", "B"] and auto == []
    said = capsys.readouterr().out
    assert "Left out 4 macOS metadata file(s)" in said and "__MACOSX/A/._s1.tif" in said
    assert other_files(tmp_path) == []


def test_a_macos_zip_is_measured_and_the_run_exits_zero(tmp_path):
    _images(tmp_path / "in", {"A": ["s1.tif", "s2.tif"], "B": ["s1.tif", "s2.tif"]})
    _forks(tmp_path / "in")
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    assert "Found 4 image file(s)" in res.output and "macOS metadata" in res.output
    assert len(pd.read_csv(out / "per_file.csv")) == 4


# NL2 -------------------------------------------------------------------------------------

NESTED = {f"{c}/{d}": ["s1.tif", "s2.tif"] for c in ("Ctrl", "Drug A") for d in ("day 1", "day 7")}


def test_a_condition_named_by_two_folders_is_said_pooled_with_its_fix(tmp_path):
    _images(tmp_path / "in", NESTED)
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    pooled = [n for n in _notes(out) if n["code"] == "conditions_pooled"]
    assert [n["condition"] for n in pooled] == ["day 1", "day 7"]
    assert "'day 1' pools the files of Ctrl/day 1, Drug A/day 1" in pooled[0]["text"]
    assert (
        "--conditions" in pooled[0]["text"] and "--condition-from grandparent" in pooled[0]["text"]
    )


def test_a_file_beside_the_condition_folders_is_said_with_its_way_out(tmp_path):
    # r37 newlab NL-V: a loose file became a third condition, named after the data folder, unsaid
    layout = {"Ctrl": ["s1.tif", "s2.tif"], "Drug": ["s1.tif", "s2.tif"], ".": ["scan_old.tif"]}
    _images(tmp_path / "in", layout)
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    (loose,) = [n for n in _notes(out) if n["code"] == "loose_file"]
    assert loose["text"].startswith("in/scan_old.tif: it lies beside the condition folders")
    assert "condition of its own named 'in'" in loose["text"] and loose["condition"] == "in"
    assert "Move it into a condition folder, or leave it out with --leave-out" in loose["text"]
    # folders alone, or one folder alone, have nothing lying beside them
    for source, layout in (("nested", NESTED), ("flat", {".": ["a.tif", "b.tif"]})):
        _images(tmp_path / source, layout)
        res, out = _quant(tmp_path, "quant2d", "--no-plots", source=source)
        assert res.exit_code == 0, res.output
        assert not [n for n in _notes(out) if n["code"] == "loose_file"]


def test_a_condition_named_by_one_folder_each_is_not_said_pooled(tmp_path):
    _images(tmp_path / "in", NESTED)
    res, out = _quant(tmp_path, "quant2d", "--no-plots", "--condition-from", "grandparent")
    assert res.exit_code == 0, res.output
    assert not [n for n in _notes(out) if n["code"] == "conditions_pooled"]
    # the same name under two grandparents is pooled by that mode, and says so
    _images(tmp_path / "deep", {f"{b}/X/d": ["s1.tif"] for b in ("b1", "b2")})
    res, out = _quant(
        tmp_path, "quant2d", "--no-plots", "--condition-from", "grandparent", source="deep"
    )
    (pooled,) = [n for n in _notes(out) if n["code"] == "conditions_pooled"]
    assert "'X' pools the files of b1/X, b2/X" in pooled["text"]
    assert "--condition-from parent" in pooled["text"]


# NL5 -------------------------------------------------------------------------------------


def _order(out: Path) -> list[str]:
    return list(pd.read_csv(out / "per_condition.csv", dtype=str)["condition"])


def test_the_per_condition_table_follows_the_order_the_plots_draw(tmp_path):
    doses = ["0", "5", "10", "50"]
    _images(tmp_path / "in", {d: ["1.tif", "2.tif", "3.tif"] for d in reversed(doses)})
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    assert _order(out) == doses  # not the string order 0, 10, 5, 50
    table = res.output.split("--- Per-condition summary ---")[1].splitlines()[2:]
    rows = [
        row for row in table if row.strip() and not row.startswith("note:")
    ]  # a hint may follow
    assert [row.split()[0] for row in rows][: len(doses)] == doses  # the console's too
    # --plot-order changes the plots only; --conditions' groups are the lab's order, in both
    res, out = _quant(tmp_path, "quant2d", "--no-plots", "--plot-order", "50,0,5,10", "--overwrite")
    assert _order(out) == doses
    groups = [
        {"name": d, "stacks": [{"path": f"in/{d}/{i}.tif"} for i in (1, 2, 3)]}
        for d in "50 5 0".split()
    ]
    conditions = tmp_path / "conditions.json"
    conditions.write_text(json.dumps({"groups": groups}))
    res, out = _quant(
        tmp_path, "quant2d", "--no-plots", "--conditions", str(conditions), "--overwrite"
    )
    assert res.exit_code == 0, res.output
    assert _order(out) == ["50", "5", "0"]


def test_the_per_condition_table_orders_doses_by_their_units(tmp_path):
    names = ["100 nM", "0,5 µM", "1 µM", "10 µM"]
    _images(tmp_path / "in", {n: ["a.tif", "b.tif"] for n in sorted(names)})
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    assert _order(out) == names


# NL4 -------------------------------------------------------------------------------------


def test_files_numbered_one_after_another_are_found_by_folder(tmp_path):
    seq = _touch(*(tmp_path / "A" / f"{i:03d}.tif" for i in range(1, 5)))
    gap = _touch(*(tmp_path / "B" / n for n in ("1.tif", "2.tif", "4.tif")))
    two = _touch(*(tmp_path / "C" / n for n in ("s_1.tif", "s_2.tif")))
    z = _touch(*(tmp_path / "D" / f"s_z0{i}.tif" for i in (1, 2, 3)))
    found = plane_sequence.numbered_planes([*seq, *gap, *two, *z])
    assert list(found.values()) == [seq]


def test_numbered_single_planes_under_quant3d_say_they_may_be_one_stack(tmp_path):
    _images(tmp_path / "in", {"A": [f"{i:03d}.tif" for i in range(1, 5)]})
    res, _ = _quant(tmp_path, "quant3d", "--no-plots")
    assert res.exit_code == 1
    assert "a single 2D plane, not a z-stack" in res.output
    assert "numbered one after another (001.tif … 004.tif)" in res.output
    assert "z in their names (stack_z001.tif)" in res.output


def test_failures_of_other_kinds_get_no_plane_hint(tmp_path):
    _images(tmp_path / "in", {"A": ["a.tif", "b.tif", "c.tif"]}, make=blob_3d)
    (tmp_path / "in" / "A" / "1.tif").write_bytes(b"not a tiff")
    res, _ = _quant(tmp_path, "quant3d", "--no-plots")
    assert res.exit_code == 1 and "numbered one after another" not in res.output


# NL6 -------------------------------------------------------------------------------------


def test_a_plain_tiff_with_an_inch_resolution_says_it_is_a_print_setting(tmp_path):
    p = tmp_path / "inch.tif"
    tifffile.imwrite(
        p, np.zeros((8, 8), np.uint8), resolution=(50800, 50800), resolutionunit="INCH"
    )
    with pytest.warns(
        RuntimeWarning,
        match=r"no y/x calibration found in the file \(its resolution is in inches, a print",
    ):
        _, imeta = io.load_image(p)
    assert imeta["voxel_size_um"] == (1.0, 1.0) and "_resolution_in_inches" not in imeta
    bare = tmp_path / "bare.tif"
    tifffile.imwrite(bare, np.zeros((8, 8), np.uint8))
    with pytest.warns(RuntimeWarning) as seen:
        io.load_image(bare)
    assert "inches" not in str(seen[0].message)


# S1 and S4 -------------------------------------------------------------------------------

CALIBRATED = {"imagej": True, "resolution": (2.0, 2.0), "metadata": {"unit": "um"}}
CALIBRATED_Z = {**CALIBRATED, "metadata": {"unit": "um", "spacing": 2.0, "axes": "ZYX"}}


def _mixed(root: Path) -> None:
    both = {"A": ["cal1.tif", "cal2.tif"], "B": ["cal1.tif", "cal2.tif"]}
    _images(root, both, make=blob_3d, **CALIBRATED_Z)
    _images(root, {"A": ["raw1.tif"], "B": ["raw1.tif"]}, make=blob_3d)


def test_files_in_um_and_files_in_pixels_in_one_run_say_the_unit_mix(tmp_path):
    _mixed(tmp_path / "in")
    res, out = _quant(tmp_path, "quant3d", "--no-plots")
    assert res.exit_code == 0, res.output
    (mix,) = [n for n in _notes(out) if n["code"] == "mixed_units"]
    assert mix["files_in_um"] == 4 and mix["files_in_pixels"] == 2
    assert "cannot be compared" in mix["text"] and "--pixel-size-um" in mix["text"]
    assert (
        "4 have a pixel size and z-step (their lengths" in mix["text"]
        and "2 do not (" in mix["text"]
    )


def test_one_file_of_each_unit_is_said_in_the_singular():
    # as v0.10.2 also said it: "1 have a pixel size ... and 1 do not"
    from fluorostats import report

    said = report._mixed_units((1, 1), [{"y", "x"}])
    assert "1 has a pixel size (its lengths" in said and "1 does not (" in said
    assert "so its lengths, areas and densities are in pixels" in said


@pytest.mark.parametrize(
    ("bare", "named", "flags", "absent", "units"),
    [
        (
            {**CALIBRATED, "metadata": {"unit": "um", "axes": "ZYX"}},
            "z-step",
            ["--z-step-um"],
            ["pixel size", "--pixel-size-um", "pixels"],
            "slices",
        ),
        (
            {
                "ome": True,
                "metadata": {"axes": "ZYX", "PhysicalSizeZ": 2.0, "PhysicalSizeZUnit": "µm"},
            },
            "pixel size",
            ["--pixel-size-um"],
            ["z-step", "--z-step-um", "slices"],
            "pixels",
        ),
        # r39 app-real L4: "so theirs are in pixel and slices"
        ({}, "pixel size and z-step", ["--pixel-size-um", "--z-step-um"], [], "pixels and slices"),
    ],
    ids=["no z-step", "no pixel size", "neither"],
)
def test_the_unit_mix_note_names_what_the_files_without_a_size_lack(
    tmp_path, bare, named, flags, absent, units
):  # r38 synthetic N2: a missing z-step was called a missing pixel size
    root = tmp_path / "in"
    both = {"A": ["cal1.tif", "cal2.tif"], "B": ["cal1.tif", "cal2.tif"]}
    _images(root, both, make=blob_3d, **CALIBRATED_Z)
    _images(root, {"A": ["raw1.tif"], "B": ["raw1.tif"]}, make=blob_3d, **bare)
    res, out = _quant(tmp_path, "quant3d", "--no-plots")
    assert res.exit_code == 0, res.output
    (mix,) = [n for n in _notes(out) if n["code"] == "mixed_units"]
    assert f"have a {named} (" in mix["text"] and all(f in mix["text"] for f in flags)
    assert not any(a in mix["text"] for a in absent)
    assert f"so theirs are in {units})" in mix["text"]


def test_a_run_of_one_unit_says_no_unit_mix(tmp_path):
    _images(tmp_path / "in", {"A": ["a.tif", "b.tif"], "B": ["a.tif", "b.tif"]}, make=blob_3d)
    res, out = _quant(tmp_path, "quant3d", "--no-plots")
    assert res.exit_code == 0, res.output
    assert not [n for n in _notes(out) if n["code"] == "mixed_units"]
    res, out = _quant(tmp_path, "quant3d", "--no-plots", "--pixel-size-um", "0.5", "--overwrite")
    assert not [n for n in _notes(out) if n["code"] == "mixed_units"]


def test_a_folder_run_writes_the_path_column_as_a_manifest_run_does(tmp_path):
    # r38 app-real N7: the interface's per_file.csv ended in `path`, the command line's folder run did not
    _images(tmp_path / "in", {"A": ["a.tif", "b.tif"], "B": ["a.tif", "b.tif"]})
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    per_file = pd.read_csv(out / "per_file.csv")
    assert per_file.columns[-1] == "path"
    assert list(per_file["path"]) == ["A/a.tif", "A/b.tif", "B/a.tif", "B/b.tif"]


def test_pixel_only_2d_data_has_no_um_area_columns(tmp_path):
    _images(tmp_path / "in", {"A": ["a.tif", "b.tif"], "B": ["a.tif", "b.tif"]})
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    for table in ("per_file.csv", "per_condition.csv"):
        columns = pd.read_csv(out / table).columns
        assert "mean_cluster_area_px" in " ".join(columns) and "_um2" not in " ".join(columns)


def test_calibrated_2d_data_keeps_its_um_area_columns(tmp_path):
    _images(tmp_path / "in", {"A": ["a.tif", "b.tif"], "B": ["a.tif", "b.tif"]}, **CALIBRATED)
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 0, res.output
    assert "mean_cluster_area_um2" in pd.read_csv(out / "per_file.csv").columns
    # one calibrated file keeps them for the run: its µm² are real
    _images(tmp_path / "mix", {"A": ["a.tif"], "B": ["a.tif"]}, **CALIBRATED)
    _images(tmp_path / "mix", {"A": ["b.tif"], "B": ["b.tif"]})
    res, out = _quant(tmp_path, "quant2d", "--no-plots", "--overwrite", source="mix")
    assert "mean_cluster_area_um2" in pd.read_csv(out / "per_file.csv").columns


# S2 --------------------------------------------------------------------------------------


def test_fields_saved_one_file_per_channel_are_found_when_two_fields_have_the_same_channels(
    tmp_path,
):
    both = _touch(
        *(tmp_path / n for n in ("Ctrl1_C0.tif", "Ctrl1_C1.tif", "Ctrl2_C0.tif", "Ctrl2_C1.tif"))
    )
    assert list(plane_sequence.channel_files(both).values()) == [both[:2], both[2:]]
    # one name with numbered tails is a series of replicates; names without a separator are no channels
    clones = _touch(*(tmp_path / "x" / f"Ctrl_C{i}.tif" for i in (1, 2, 3)))
    glued = _touch(*(tmp_path / "y" / n for n in ("SOC1.tif", "SOC2.tif", "ABC1.tif", "ABC2.tif")))
    one_field = _touch(*(tmp_path / "z" / n for n in ("Gel_ch00.tif", "Gel_ch01.tif")))
    assert plane_sequence.channel_files([*clones, *glued, *one_field]) == {}


def _channel_files(root: Path) -> None:
    _images(
        root,
        {c: [f"{c}{i}_C{ch}.tif" for i in (1, 2, 3) for ch in (0, 1)] for c in ("Ctrl", "Drug")},
    )


def test_one_file_per_channel_is_refused_naming_the_fix(tmp_path):
    _channel_files(tmp_path / "in")
    res, out = _quant(tmp_path, "quant2d", "--no-plots")
    assert res.exit_code == 2 and not (out / "per_file.csv").exists()
    assert "one file per channel" in res.output and "Ctrl1_C0.tif" in res.output
    assert "--leave-out" in res.output
    with pytest.raises(click.UsageError, match="one file per channel"):
        refuse_channel_files(sorted((tmp_path / "in").rglob("*.tif")), tmp_path / "in")


def test_leaving_out_the_other_channel_measures_the_run(tmp_path):
    _channel_files(tmp_path / "in")
    left = [a for f in (tmp_path / "in").rglob("*_C1.tif") for a in ("--leave-out", str(f))]
    res, out = _quant(tmp_path, "quant2d", "--no-plots", *left)
    assert res.exit_code == 0, res.output
    assert len(pd.read_csv(out / "per_file.csv")) == 6


# S6 --------------------------------------------------------------------------------------


def test_a_folder_of_notes_says_what_it_holds_in_its_refusal(tmp_path):
    (tmp_path / "notes.txt").write_text("hello")
    (tmp_path / "table.csv").write_text("a,b\n1,2\n")
    err = nothing_found(tmp_path, False, [])
    assert "holds 2 files that are no image or stack: notes.txt, table.csv" in err.message
    assert "no image or stack" not in nothing_found(tmp_path / "none", False, []).message


def test_files_that_mix_units_are_not_compared_in_um(tmp_path):
    """Measures in µm stay in per_file.csv; per_condition.csv, the plots and the tests read
    the ones with no unit (fractions, counts) only."""
    _mixed(tmp_path / "in")
    res, out = _quant(tmp_path, "quant3d")
    assert res.exit_code == 0, res.output
    assert "total_length_um" in pd.read_csv(out / "per_file.csv").columns
    summary = pd.read_csv(out / "per_condition.csv")
    assert "volume_fraction_mean" in summary.columns
    assert not [c for c in summary.columns if measures.depends_on_pixel_size(c)]
    tested = set(pd.read_csv(out / "plots" / "pvalues.csv")["metric"])
    assert "volume_fraction" in tested and not {m for m in tested if "_um" in m}
    assert not list((out / "plots").glob("*_um_*.png"))
    (mix,) = [n for n in _notes(out) if n["code"] == "mixed_units"]
    assert "total_length_um" in mix["left_out"] and "left out" in mix["text"]


def test_two_d_files_that_mix_units_leave_out_the_um_objects_measures(tmp_path):
    root = tmp_path / "in"
    both = {"A": ["c1.tif", "c2.tif"], "B": ["c1.tif", "c2.tif"]}
    _images(root, both, **CALIBRATED)
    _images(root, {"A": ["raw1.tif"], "B": ["raw1.tif"]})
    res, out = _quant(tmp_path, "quant2d", "--count-objects")
    assert res.exit_code == 0, res.output
    assert "median_eq_diameter_um" in pd.read_csv(out / "per_file.csv").columns
    summary = pd.read_csv(out / "per_condition.csv")
    assert "n_objects_mean" in summary.columns and "area_fraction_mean" in summary.columns
    assert not [c for c in summary.columns if measures.depends_on_pixel_size(c)]

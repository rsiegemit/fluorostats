"""The generator and the grid hold what the invariants take for granted: every axis value is
drawn, the grid is the same on every call, what is written is what the truth says, and the
harness's reading of a file name is the shipped words' own."""

from __future__ import annotations

import copy
from dataclasses import replace

import pytest

from . import grid, harness, invariants
from .generate import FORMATS, LAYOUTS, NAMINGS, PIXEL_UM, Spec, make


def _all_specs() -> list[tuple[str, Spec]]:
    return [(a, s) for a in harness.ANALYSES for s in grid.specs(a)]


def test_the_grid_is_the_same_on_every_call():
    assert [s.key for _, s in _all_specs()] == [s.key for _, s in _all_specs()]


def test_the_grid_draws_every_value_of_every_axis():
    specs = [s for _, s in _all_specs()]
    assert {s.fmt for s in specs} == set(FORMATS)
    assert {s.naming for s in specs} == set(NAMINGS)
    assert {s.layout for s in specs} == set(LAYOUTS)
    assert {s.pixel_um for s in specs} == set(PIXEL_UM)
    assert {s.aniso for s in specs} > {1.0}
    assert {s.chan.n for s in specs} == {1, 2, 3, 4}


def test_the_grid_is_a_few_dozen_runs():
    assert 50 <= len(_all_specs()) <= 80


@pytest.mark.parametrize("fmt", FORMATS)
def test_what_is_written_is_what_the_truth_says(tmp_path, fmt):
    spec = Spec(fmt=fmt, naming="de", layout="bad_files").repaired()
    ds = make(spec, tmp_path / "in", 3)
    assert ds.items and all(i.path.exists() for i in ds.items)
    kinds = {"sample", "blank", "empty", "corrupt"}
    if fmt == "planes_multi":
        kinds.remove("blank")  # its blank is one more stack of its folder, one of its images
    assert {i.kind for i in ds.items} >= kinds
    assert all(i.path.stat().st_size == 0 for i in ds.of_kind("empty") if i.path.is_file())
    assert all(p.is_file() for p in ds.others)


@pytest.mark.parametrize(
    "stem,kind",
    [
        ("blank 2", "yes"),
        ("no fluo 1", "yes"),
        ("Glass no fluoro (3)", "yes"),
        ("unstained", "yes"),
        ("dye-free 1", "yes"),
        ("空白 1", "yes"),
        ("leer 2", "maybe"),
        ("no-FITC 1", "maybe"),
        ("Control", "maybe"),
        ("Control 2", "no"),
        ("Blank-slate gel 3", "maybe"),
        ("s1", "no"),
        ("Kontrolle_1", "no"),
    ],
)
def test_the_harness_reads_a_file_name_as_the_shipped_words_say(lab, stem, kind):
    assert harness.blank_kind(stem, lab.vocab) == kind


# ---------------------------------------------------------------------------------------
# the invariants can fail: each is held to a run made to break it
# ---------------------------------------------------------------------------------------


def _case(analysis: str, **want) -> tuple[str, Spec]:
    return analysis, next(
        s for s in grid.specs(analysis) if all(getattr(s, k) == v for k, v in want.items())
    )


def test_plain_sees_an_exception_class_in_a_message(lab):
    run = lab.run(*_case("quant3d", layout="bad_files"))
    assert invariants.plain(replace(run, output="Error: KeyError: 'x'"))
    assert not invariants.plain(replace(run, output="Error: the file is damaged"))


def test_refusal_wants_a_fix(lab):
    run = replace(lab.run(*_case("quant3d", layout="folders")), exit_code=1, rows=None)
    assert invariants.refusal(replace(run, output="Error: no files found"))
    assert not invariants.refusal(replace(run, output="Error: no files found; use quant2d"))


def test_accounted_sees_a_file_dropped_from_the_record(lab):
    run = lab.run(*_case("quant2d", layout="bad_files"))
    assert not invariants.accounted(run)
    config = copy.deepcopy(run.config)
    config["files_read"]["files"] = config["files_read"]["files"][1:]
    assert invariants.accounted(replace(run, config=config))
    config = copy.deepcopy(run.config)
    config["left_out_auto"] = []
    assert invariants.accounted(replace(run, config=config))


def test_noted_sees_a_guess_with_no_note(lab):
    run = lab.run(*_case("depth", fmt="tiff_nores"))
    assert not invariants.noted(run)
    assert invariants.noted(replace(run, config={**run.config, "notes": []}))


def test_calibration_sees_a_wrong_pixel_size(lab):
    run = lab.run(*_case("quant3d", fmt="ome"))
    assert not invariants.calibration(run)
    rows = run.rows.copy()
    rows["voxel_size_um"] = "(1.0, 1.0, 1.0)"
    assert invariants.calibration(replace(run, rows=rows))


def test_series_sees_a_missing_image(lab):
    run = lab.run(*_case("quant3d", fmt="ome_multi"))
    assert not invariants.series(run)
    assert invariants.series(replace(run, rows=run.rows.iloc[:-1]))


def test_blank_sees_a_blank_measured_unsaid_and_is_met_by_leaving_it_out(lab):
    run = lab.run(*_case("quant3d", fmt="lsm", naming="plain_blank"))
    assert not invariants.blank(run)  # the run says so in a note
    notes = [n for n in run.notes if n["code"] != "blank_named"]
    unsaid = replace(run, output="", config={**run.config, "notes": notes})
    assert invariants.blank(unsaid)
    left = str(next(i.path for i in run.ds.of_kind("blank")))
    assert not invariants.blank(
        replace(unsaid, config={**unsaid.config, "blanks_left_out": [left]})
    )


def test_units_sees_um_on_a_run_with_no_z_step(lab):
    run = lab.run(*_case("depth", fmt="tiff_nores"))
    assert not invariants.units(run)  # its windows are said in slices
    assert invariants.units(replace(run, output=run.output.replace(" slices", " µm")))

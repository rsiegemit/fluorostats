"""The command line on the grid of new-lab datasets: every analysis on every sampled dataset,
each invariant (``invariants``) its own test, so a defect flips one test when it is fixed.

TST-4 exception: the ``xfail(strict=True)`` cases are tracked defects (``defects``)."""

from __future__ import annotations

import pytest

from . import defects, grid, harness, invariants

CASES = [(a, s) for a in harness.ANALYSES for s in grid.specs(a)]


def _cases(invariant: str):
    return [
        pytest.param(a, s, id=f"{a}-{s.key}", marks=defects.marks(f"cli:{invariant}", a, s))
        for a, s in CASES
    ]


def _holds(lab, invariant: str, analysis: str, spec) -> None:
    problems = invariants.INVARIANTS[invariant](lab.run(analysis, spec))
    assert not problems, "\n".join(problems[:12])


@pytest.mark.parametrize("analysis,spec", _cases("plain"))
def test_no_traceback_or_raw_exception_text(lab, analysis, spec):
    _holds(lab, "plain", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("refusal"))
def test_exit_zero_or_a_plain_refusal_naming_the_fix(lab, analysis, spec):
    _holds(lab, "refusal", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("accounted"))
def test_every_input_is_measured_or_left_out_with_a_reason(lab, analysis, spec):
    _holds(lab, "accounted", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("fill_accounts"))
def test_the_fill_leaves_no_file_unaccounted(lab, analysis, spec):
    _holds(lab, "fill_accounts", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("noted"))
def test_every_fallback_is_a_note_in_the_run_record(lab, analysis, spec):
    _holds(lab, "noted", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("calibration"))
def test_the_pixel_size_read_is_the_files_or_the_default_with_its_source(lab, analysis, spec):
    _holds(lab, "calibration", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("units"))
def test_units_are_um_when_calibrated_and_px_only_when_not(lab, analysis, spec):
    _holds(lab, "units", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("series"))
def test_a_multi_series_file_is_one_sample_per_series(lab, analysis, spec):
    _holds(lab, "series", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("blank"))
def test_a_blank_named_file_is_never_measured_as_a_sample_unsaid(lab, analysis, spec):
    _holds(lab, "blank", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("conditions"))
def test_conditions_are_named_as_the_folders_are(lab, analysis, spec):
    _holds(lab, "conditions", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("plane_files"))
def test_plane_files_of_several_stacks_are_not_measured_as_samples(lab, analysis, spec):
    _holds(lab, "plane_files", analysis, spec)


NOTHING = [
    pytest.param(a, kind, id=f"{a}-{kind}", marks=defects.marks("cli:nothing", a, kind))
    for a in ("quant2d", "quant3d")
    for kind in harness.NOTHING
]


@pytest.mark.parametrize("analysis,kind", NOTHING)
def test_a_folder_with_nothing_to_measure_is_a_plain_refusal_naming_the_fix(lab, analysis, kind):
    run = lab.nothing(analysis, kind)
    assert run.exit_code not in (0, None), run.output
    problems = invariants.plain(run) + invariants.refusal(run)
    assert not problems, "\n".join(problems)

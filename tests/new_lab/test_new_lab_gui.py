"""The interface's fill, read through the server's routes, on the same grid of datasets and
the same runs as ``test_new_lab_cli``: the counts match the command line's, blanks are asked
about by their served words, the analysis follows the dye names, and an unreadable file says why.

TST-4 exception: the ``xfail(strict=True)`` cases are tracked defects (``defects``)."""

from __future__ import annotations

import pytest

from . import defects, gui_invariants
from .test_new_lab_cli import CASES


def _cases(invariant: str):
    return [
        pytest.param(a, s, id=f"{a}-{s.key}", marks=defects.marks(f"gui:{invariant}", a, s))
        for a, s in CASES
    ]


def _holds(lab, invariant: str, analysis: str, spec) -> None:
    problems = gui_invariants.GUI[invariant](lab, lab.run(analysis, spec))
    assert not problems, "\n".join(problems[:12])


@pytest.mark.parametrize("analysis,spec", _cases("counts"))
def test_the_fill_offers_the_stacks_the_command_line_measures(lab, analysis, spec):
    _holds(lab, "counts", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("unreadable"))
def test_an_unreadable_file_is_listed_with_a_plain_reason(lab, analysis, spec):
    _holds(lab, "unreadable", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("images"))
def test_the_fill_can_count_the_images_of_a_container(lab, analysis, spec):
    _holds(lab, "images", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("calibration"))
def test_the_server_reads_the_files_pixel_size_and_warns_when_there_is_none(lab, analysis, spec):
    _holds(lab, "calibration", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("blanks"))
def test_a_blank_by_its_name_is_asked_about(lab, analysis, spec):
    _holds(lab, "blanks", analysis, spec)


@pytest.mark.parametrize("analysis,spec", _cases("dyes"))
def test_live_dead_is_chosen_by_the_dye_names(lab, analysis, spec):
    _holds(lab, "dyes", analysis, spec)


def test_the_catalog_has_the_analyses_the_dye_names_choose_between(lab):
    """The interface opens on Live/Dead when the names say live and dead dyes, and on the depth
    analysis for one dye beside blanks: both are found in the served catalog by what they do."""
    catalog = lab.client.get("/api/analyses").json()
    assert any({"live", "dead"} <= set(a.get("found_classes") or []) for a in catalog)
    assert any(a.get("fits_windows") for a in catalog)
    assert any(a.get("general") and a.get("planes") == "2d" for a in catalog)
    assert any(a.get("general") and a.get("planes") == "3d" for a in catalog)

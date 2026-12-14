"""The values a setting accepts are written once: by the driver's validator (manifest
analyses) or the click option (folder analyses). The GUI catalog and the live preview's
request models read them from there; these tests hold the three together."""

from __future__ import annotations

import math

import pytest
from annotated_types import Ge, Gt, Le, Lt

from fluorostats import domains_batch, viability_batch
from fluorostats.gui import preview
from fluorostats.gui.catalog import catalog, click_bounds
from fluorostats.manifest import DEPTH_BOUNDS, POSITIVE, UNIT_INTERVAL, Bound

DRIVER_BOUNDS = {
    "domains": domains_batch.BOUNDS,
    "depth": DEPTH_BOUNDS,
    "viability": viability_batch.BOUNDS,
}
PREVIEW_MODELS = {
    "domains": preview.DomainsIn,
    "depth": preview.DepthIn,
    "viability": preview.ViabilityIn,
    "quant3d": preview.Quant3DIn,
    "quant2d": preview.Quant2DIn,
}


def _source(analysis: str, name: str) -> Bound:
    """The one definition: the driver's bound, else the command's click option's."""
    driver = DRIVER_BOUNDS.get(analysis, {})
    return driver.get(name) or click_bounds(analysis).get(name) or Bound()


def _model_bound(model, name: str) -> Bound:
    """The bound a pydantic request model's field enforces."""
    lo = hi = None
    lo_open = hi_open = False
    for m in model.model_fields[name].metadata:
        if isinstance(m, (Ge, Gt)):
            lo, lo_open = (m.ge, False) if isinstance(m, Ge) else (m.gt, True)
        if isinstance(m, (Le, Lt)):
            hi, hi_open = (m.le, False) if isinstance(m, Le) else (m.lt, True)
    return Bound(lo, hi, lo_open, hi_open)


_PARAMS = [(a.id, p) for a in catalog() for p in a.params]


@pytest.mark.parametrize(("analysis", "param"), _PARAMS, ids=[f"{a}.{p.name}" for a, p in _PARAMS])
def test_catalog_and_preview_bounds_are_the_drivers_or_the_commands(analysis, param):
    source = _source(analysis, param.name)
    shown = Bound(param.lowest, param.highest, param.lowest_open, param.highest_open)
    assert shown == source
    model = PREVIEW_MODELS[analysis]
    if param.name in model.model_fields:
        assert _model_bound(model, param.name) == source


@pytest.mark.parametrize("analysis", sorted(DRIVER_BOUNDS))
def test_every_driver_bound_is_shown_by_the_catalog(analysis):
    names = {p.name for a in catalog() if a.id == analysis for p in a.params}
    assert set(DRIVER_BOUNDS[analysis]) - _PIXEL_ESCAPES <= names


# Manifest-only sizes in µm: the interface shows the size in pixels each stands in for.
_PIXEL_ESCAPES = {"min_diameter_um"}


def test_the_preview_accepts_what_the_run_accepts():
    """A pooling the run accepts (9 and up) is not refused by the live preview."""
    assert preview.DomainsIn(path="s.tif", downsample_xy=9).downsample_xy == 9
    assert preview.Quant3DIn(path="s.tif", downsample_xy=9).downsample_xy == 9
    assert domains_batch.BOUNDS["downsample_xy"].accepts(9)


def test_bound_accepts_numbers_within_it_only():
    assert POSITIVE.accepts(0.1) and not POSITIVE.accepts(0) and not POSITIVE.accepts(-1)
    assert UNIT_INTERVAL.accepts(0) and UNIT_INTERVAL.accepts(1) and not UNIT_INTERVAL.accepts(1.01)
    assert not Bound(highest=1, highest_open=True).accepts(1)
    assert not POSITIVE.accepts(math.nan) and not POSITIVE.accepts(True)
    assert not POSITIVE.accepts("1")
    assert Bound().accepts(-5) and Bound().field() == {}
    assert Bound(0, 1, True, True).field() == {"gt": 0, "lt": 1}
    assert UNIT_INTERVAL.param() == {
        "lowest": 0,
        "highest": 1,
        "lowest_open": False,
        "highest_open": False,
    }

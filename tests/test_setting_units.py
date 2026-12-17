"""The engine's rules the settings form restates (tests/setting_units_cases.json, which the form's
unitPairs and offAtZero tests read too): a size in pixels and in µm is refused together, or the
µm one replaces the pixel one; the settings a 0 switches off take 0 and say so."""

import json
from pathlib import Path

import numpy as np
import pytest

from fluorostats import cli_units, segment
from fluorostats.gui.routes import get_analyses

CASES = json.loads((Path(__file__).parent / "setting_units_cases.json").read_text("utf-8"))
PARAMS = {p.name: p for a in get_analyses() for p in a.params}


def _image():
    img = np.random.default_rng(0).uniform(0, 50, (24, 24)).astype(np.float32)
    img[8:16, 8:16] += 500
    return img


@pytest.mark.parametrize("pair", CASES["unit_pairs"], ids=lambda p: p["um"])
def test_a_size_in_pixels_and_in_um_is_refused_together_or_replaced(pair):
    assert pair["px"] in PARAMS and pair["um"] in PARAMS
    if pair["exclusive"]:  # the command refuses both
        with pytest.raises(ValueError, match="not both"):
            segment.segment_channel(
                _image(), **{pair["px"]: 3, pair["um"]: 2.0}, voxel_size_um=(1.0, 1.0)
            )
    else:  # the µm one, when set, replaces the pixel one
        vs = (1.0, 0.5, 0.5)
        assert cli_units.min_size_voxels(64, 0.0, vs) == 64
        assert cli_units.min_size_voxels(64, 2.0, vs) == segment.size_in_voxels(2.0, vs)


def test_every_setting_with_a_twin_in_um_is_a_pair():
    # a new µm setting beside a pixel one must say how the form reads the two
    paired = {(p["px"], p["um"]) for p in CASES["unit_pairs"]}
    for a in get_analyses():
        names = {p.name for p in a.params}
        for name in names:
            for suffix in ("_um", "_um2", "_um3"):
                if name.endswith(suffix) and (twin := name.removesuffix(suffix)) in names:
                    assert (twin, name) in paired, (a.id, name)


@pytest.mark.parametrize("name", CASES["zero_is_off"])
def test_a_setting_a_zero_switches_off_takes_zero(name):
    p = PARAMS[name]
    assert p.kind in ("number", "integer", "numbers")
    low = p.lowest if p.lowest is not None else p.min
    assert low is None or low <= 0, name

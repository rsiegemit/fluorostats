"""The engine's rules the settings form restates (tests/setting_units_cases.json, which the form's
unitPairs and offAtZero tests read too): a size in pixels and in µm is refused together, or the
µm one replaces the pixel one; the settings a 0 switches off take 0 and say so."""

import json
from pathlib import Path

import numpy as np
import pytest
from scipy import ndimage

from fluorostats import cli_objects, cli_units, preprocess, segment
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
    # what the µm one measures, as the form converts it: one pixel is µm to that power
    assert PARAMS[pair["um"]].unit == {"length": "µm", "area": "µm²", "volume": "µm³"}[pair["dims"]]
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


def _never(*a, **k):
    raise AssertionError("a step a 0 switches off ran")


def _stack():
    img = np.random.default_rng(0).uniform(0, 50, (4, 24, 24)).astype(np.float32)
    img[1:3, 6:12, 6:12] += 500
    img[1:3, 14:20, 14:20] += 500
    return img


def _segment(**kw):
    return segment.segment_channel(_stack(), method="otsu", voxel_size_um=(1.0, 1.0, 1.0), **kw)


def _zero_sigma(mp):
    img = _stack()
    np.testing.assert_array_equal(preprocess.denoise(img, sigma=0), img)


def _zero_background(name):
    def check(mp):
        mp.setattr(segment, "background_subtract", _never)
        _segment(**{name: 0})

    return check


def _zero_local_block(mp):
    mp.setattr(segment, "threshold_local", _never)
    _segment(local_block_um=0.0)


def _zero_split(mp):
    from fluorostats import cli_measure, objects

    mp.setattr(objects, "watershed_split", _never)
    assert not cli_objects.splits(0.0, objects.DEFAULT_SEEDS)
    mask = _segment()[1]
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "z:file,y:file,x:file"}
    cli_measure.object_labels(mask, meta, 0.0, 1, False)


def _zero_extent(mp):
    from fluorostats import split_refine

    mask = _segment()[1]
    labels = ndimage.label(mask)[0]
    out = split_refine.local_otsu_extent(mask, _stack(), labels, 0.0, (1.0, 1.0, 1.0))
    np.testing.assert_array_equal(out, mask)


def _zero_z_trim(mp):
    from fluorostats import split_refine

    mp.setattr(split_refine, "trim_z", _never)
    mask = _segment()[1]
    labels = ndimage.label(mask)[0]
    how = split_refine.Refine(z_trim=0.0)
    assert not how.active
    split_refine.refine(labels, mask, None, (1.0, 1.0, 1.0), how, 1)


def _zero_branch(mp):
    from fluorostats import skeleton

    skel = np.zeros((1, 20, 20), bool)
    skel[0, 10, 2:18] = True
    skel[0, 4:10, 10] = True  # a spur
    np.testing.assert_array_equal(skeleton.prune_skeleton(skel, 0.0), skel)


def _zero_smooth(mp):
    from fluorostats import domains

    raw = _stack()
    inside = np.ones(raw.shape, bool)
    np.testing.assert_allclose(domains._masked_smooth(raw, inside, (0.0, 0.0, 0.0)), raw)


# How each setting a 0 switches off is switched off in the engine: the step does not run, or
# changes nothing. A setting listed without one fails, so the list cannot claim more.
ZERO_CHECKS = {
    "sigma": _zero_sigma,
    "bg_radius": _zero_background("bg_radius"),
    "bg_radius_um": _zero_background("bg_radius_um"),
    "local_block_um": _zero_local_block,
    "split_min_distance_um": _zero_split,
    "extent_local_otsu_um": _zero_extent,
    "z_trim": _zero_z_trim,
    "min_branch_length": _zero_branch,
    "smooth_sigma_um": _zero_smooth,
}


@pytest.mark.parametrize("name", CASES["zero_is_off"])
def test_the_engine_at_zero_really_switches_the_setting_off(name, monkeypatch):
    assert name in ZERO_CHECKS, f"{name} is said Off at 0, but nothing shows the engine skips it"
    ZERO_CHECKS[name](monkeypatch)


@pytest.mark.parametrize("name", ["min_size_um3", "min_size_um2"])
def test_a_size_limit_in_um_at_zero_is_the_limit_in_voxels_not_off(name):
    # the engine falls back to --min-size: never said Off, nor "removes none"
    assert name not in CASES["zero_is_off"]
    assert cli_units.min_size_voxels(64, 0.0, (1.0, 0.5, 0.5)) == 64
    assert "removes none" not in PARAMS[name].help

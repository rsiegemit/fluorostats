"""The refinement of a split's objects (`fluorostats.split_refine`): each step on synthetic
data with a known answer, its wiring into the quant commands, and that it is off by default."""

import numpy as np
import pytest
from scipy import ndimage as ndi

from fluorostats import cli_units
from fluorostats import cli_measure, segment
from fluorostats.split_refine import (
    Refine,
    intensity_flood,
    local_otsu_extent,
    object_cores,
    open_in_plane,
    refine,
    trim_z,
)

ISO = (1.0, 1.0, 1.0)
V2 = Refine("intensity", 3.0, 0.3, "plane", 0.2)


def _two_balls():
    """Two touching blurred balls (the prototype's self-check): image and consensus mask."""
    z, y, x = np.mgrid[:24, :48, :72]
    balls = sum(((z - 12) ** 2 + (y - 24) ** 2 + (x - cx) ** 2) < 81 for cx in (24, 42))
    img = ndi.gaussian_filter((balls > 0).astype(np.float32), 1.5) + 0.01
    return img, segment.binarize(img, method="consensus", min_size=0, opening="none")


@pytest.mark.parametrize(
    "how", [Refine(), V2, Refine("intensity"), Refine(opening="plane"), Refine(z_trim=0.2)]
)
def test_two_touching_balls_stay_two_objects(how):
    img, mask = _two_balls()
    labels, n = cli_measure.object_labels(
        mask, {"voxel_size_um": ISO}, 1.0, 50, image=img, refine=how
    )
    assert n == 2 and set(np.unique(labels)) == {0, 1, 2}


def test_the_defaults_change_nothing():
    """Every new option at its disabling value: the labels of the split as before."""
    img, mask = _two_balls()
    meta = {"voxel_size_um": ISO}
    assert not Refine().active and V2.active
    before = cli_measure.object_labels(mask, meta, 1.0, 50, image=img)
    after = cli_measure.object_labels(mask, meta, 1.0, 50, image=img, refine=Refine())
    assert before[1] == after[1] and before[0].tobytes() == after[0].tobytes()
    assert cli_units.um_split_settings(1.0, "distance", Refine()) == {
        "split_min_distance_um": 1.0,
        "seed_sigma_um": 0,
    }
    assert cli_units.um_split_settings(0.0, "distance", V2)["extent_local_otsu_um"] == 3.0


def test_trim_z_drops_the_planes_under_the_fraction():
    """tune2.py's check: an object of 1 voxel on z0 and 4 on z1 loses z0 at 0.5."""
    lab = np.zeros((3, 4, 4), int)
    lab[0, 0, 0] = 1
    lab[1, :2, :2] = 1
    out = trim_z(lab, 0.5)
    assert out[0].sum() == 0 and out[1].sum() == 4
    assert trim_z(lab, 0.25).sum() == lab.sum()


def test_object_cores_keep_the_deepest_voxels():
    """A 1 x 7 x 7 square: its depth peaks at the centre; fraction 1 keeps the centre only,
    and an object with no inner voxel is its own core."""
    lab = np.zeros((1, 9, 9), int)
    lab[0, 1:8, 1:8] = 1
    core = object_cores(lab, ISO, 1.0)
    assert core.sum() == 1 and core[0, 4, 4] == 1
    assert object_cores(lab, ISO, 0.0).astype(bool).sum() == 25  # the boundary ring is not inner
    thin = np.zeros((1, 3, 5), int)
    thin[0, 1, :] = 2
    assert (object_cores(thin, ISO, 0.5) == thin).all()


def test_local_otsu_extent_adds_the_dim_edge_in_the_grown_box():
    """A bright object with a dim rim: the rim is above its box's Otsu threshold, so it joins;
    signal outside the grown box never does; a margin of 0 keeps the mask."""
    img = np.zeros((1, 20, 40))
    img[0, 4:16, 4:16] = 3.0  # the rim
    img[0, 5:15, 5:15] = 4.0  # the object
    img[0, 5:15, 30:35] = 3.0  # outside the object's grown box
    mask = img >= 4.0
    lab = np.where(mask, 1, 0)
    lab[0, :, 25:] = 0
    grown = local_otsu_extent(mask, img, lab, 2.0, ISO)
    assert grown[0, 4, 4] and grown[0, 15, 15] and not grown[0, 10, 32]
    assert local_otsu_extent(mask, img, lab, 0.0, ISO) is mask
    flat = local_otsu_extent(mask, np.ones_like(img), lab, 2.0, ISO)
    assert (flat == mask).all()
    gap = local_otsu_extent(mask, img, lab * 2, 2.0, ISO)  # label 1 absent: no box for it
    assert (gap == grown).all()


def test_the_intensity_flood_cuts_at_the_dark_gap_and_keeps_unseeded_parts():
    """Two cores either side of a dim valley: the cut is at the valley's floor, not at the
    labels' old border. A part of the mask no core reaches becomes its own object; a part of
    the grown extent only is dropped."""
    img = np.zeros((1, 9, 30))
    img[0, 1:8, 1:15] = [6, 7, 8, 9, 7, 4, 6, 7, 8, 8.5, 9, 8, 7, 6]  # peaks x 4, 11; valley x 6
    labels = np.zeros(img.shape, int)
    labels[0, 1:8, 1:8] = 1  # cores (fraction 1) at x 4 and 11; the old border at x 7/8
    labels[0, 1:8, 8:15] = 2
    mask = labels > 0
    island = np.zeros(img.shape, bool)
    island[0, 4, 25:28] = True
    img[0, 4, 25:28] = 5.0
    out = intensity_flood(labels, mask | island, img, ISO, 0.0, 1.0)
    row = out[0, 4]
    assert set(row[1:6]) == {1} and set(row[7:15]) == {2}  # x 7 moved to the far side
    assert out[0, 4, 26] not in (0, 1, 2)  # the island, one new object
    speck = np.zeros(img.shape, bool)
    speck[0, 4, 17] = True  # bright, apart, inside object 2's box grown by 3: extent only
    img[speck] = 9.0
    assert not intensity_flood(labels, mask, img, ISO, 3.0, 1.0)[speck].any()
    assert intensity_flood(labels, mask | speck, img, ISO, 3.0, 1.0)[speck] > 2


def test_open_in_plane_removes_spurs_within_a_plane_never_across_z():
    lab = np.zeros((3, 9, 9), int)
    lab[1, 2:7, 2:7] = 1
    lab[1, 4, 7:9] = 1  # a one-pixel spur
    lab[0, 4, 4] = 1  # a one-pixel speck of the same object in the plane above
    out = open_in_plane(lab)
    assert out[1, 3:6, 2:7].all() and not out[1, 4, 8]  # the spur's tip goes
    assert out[0, 4, 4] == 0  # opened away in its own plane, as the cross never reaches z
    slab = np.zeros((3, 5, 5), int)
    slab[1, 1:4, 2] = slab[1, 2, 1:4] = 4  # a plus, one plane thick: a 3D opening erases it
    assert (open_in_plane(slab) == slab).all()
    flat = np.zeros((5, 6), int)
    flat[1:4, 2] = flat[2, 1:4] = 2
    flat[2, 4:6] = 2  # a 2D image's spur
    assert (open_in_plane(flat) == np.where(np.arange(6) < 4, flat, 0)).all()


def test_refine_refuses_what_it_cannot_do():
    lab = np.ones((4, 4), int)
    with pytest.raises(ValueError, match="z-planes"):
        refine(lab, lab > 0, None, (1.0, 1.0), Refine(z_trim=0.2), 1)
    with pytest.raises(ValueError, match="image the mask was cut from"):
        refine(lab, lab > 0, None, (1.0, 1.0), Refine("intensity"), 1)
    with pytest.raises(ValueError, match="flood must be"):
        refine(lab, lab > 0, None, (1.0, 1.0), Refine("gradient"), 1)


def test_refine_drops_what_falls_under_the_size_limit():
    lab = np.zeros((3, 9, 9), int)
    lab[:, 2:7, 2:7] = 1
    lab[1, 0, 0] = 2  # a speck the opening removes
    out, n = refine(lab, lab > 0, None, ISO, Refine(opening="plane"), 10)
    assert n == 1 and set(np.unique(out)) == {0, 1}

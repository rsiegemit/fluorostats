"""Tests for fluorostats.skeleton — pruning and node counting."""

from __future__ import annotations

import warnings

import numpy as np
import pytest

from fluorostats.skeleton import (
    skeleton_metrics,
    prune_skeleton,
    n_junction_nodes,
)
from fluorostats import skeleton


def _plus(n=64, a=20):
    """2D plus/cross: 4 arms from a centre -> 1 junction node, 4 branches."""
    v = np.zeros((n, n), bool)
    c = n // 2
    v[c, c - a : c + a + 1] = True
    v[c - a : c + a + 1, c] = True
    return v


def _spurred_line(n=64, L=40, spur=3):
    """A straight line with a tiny spur — the spur adds a spurious junction
    that pruning should remove."""
    v = np.zeros((n, n), bool)
    c = n // 2
    v[c, c - L // 2 : c + L // 2] = True
    v[c : c + spur, c] = True  # short perpendicular spur
    return v


# ---------------------------------------------------------------------------
# Backward compatibility — prune=False must not change existing keys/values
# ---------------------------------------------------------------------------


def test_default_is_unpruned_and_keys_present():
    mask = _plus()
    m = skeleton_metrics(mask, voxel_size_um=(1, 1, 1))
    for key in ("total_length_um", "n_branches", "n_junctions", "mean_branch_length_um"):
        assert key in m
    # new additive key
    assert "n_junction_nodes" in m


def test_plus_has_one_junction_node_and_four_branches():
    m = skeleton_metrics(_plus(), voxel_size_um=(1, 1, 1))
    assert m["n_branches"] == 4
    assert m["n_junction_nodes"] == 1


# ---------------------------------------------------------------------------
# Pruning
# ---------------------------------------------------------------------------


def test_prune_removes_spur_junction():
    mask = _spurred_line(spur=3)
    raw = skeleton_metrics(mask, prune=False)
    pruned = skeleton_metrics(mask, prune=True, min_branch_length_um=10)
    # the raw skeleton sees the spur as a junction; pruning removes it
    assert raw["n_junction_nodes"] >= 1
    assert pruned["n_junction_nodes"] == 0


def test_prune_preserves_main_length_roughly():
    mask = _spurred_line(L=40, spur=3)
    pruned = skeleton_metrics(mask, prune=True, min_branch_length_um=10)
    # main line ~39 long; pruning a 3px spur keeps most length
    assert pruned["total_length_um"] > 30


def test_prune_skeleton_accepts_an_array_voxel_size():
    # Regression: `voxel_size_um or 1` raised "truth value ... is ambiguous" for an array.
    from skimage.morphology import skeletonize

    skel = skeletonize(_spurred_line())
    np.testing.assert_array_equal(
        prune_skeleton(skel, 10, voxel_size_um=np.array([1.0, 1.0])),
        prune_skeleton(skel, 10, voxel_size_um=(1.0, 1.0)),
    )


def test_prune_skeleton_returns_new_array():
    from skimage.morphology import skeletonize

    skel = skeletonize(_spurred_line())
    before = skel.copy()
    out = prune_skeleton(skel, min_branch_length=10)
    assert np.array_equal(skel, before)  # input not mutated
    assert out.dtype == bool


# ---------------------------------------------------------------------------
# Node counting
# ---------------------------------------------------------------------------


def test_n_junction_nodes_straight_line_is_zero():
    from skimage.morphology import skeletonize

    v = np.zeros((32, 32), bool)
    v[16, 4:28] = True
    assert n_junction_nodes(skeletonize(v)) == 0


def test_n_junction_nodes_plus_is_one():
    from skimage.morphology import skeletonize

    assert n_junction_nodes(skeletonize(_plus())) == 1


def test_empty_mask_returns_zeros():
    m = skeleton_metrics(np.zeros((16, 16), bool))
    assert m["total_length_um"] == 0.0
    assert m["n_junction_nodes"] == 0


def test_skeleton_metrics_prune_true_runs():
    """prune=True path with an explicit micrometre spur threshold."""
    mask = np.zeros((40, 40), dtype=bool)
    mask[20, 5:35] = True  # main line
    mask[15:21, 20] = True  # short spur
    out = skeleton.skeleton_metrics(
        mask, voxel_size_um=(1.0, 1.0), prune=True, min_branch_length_um=8.0
    )
    assert set(out) == {
        "total_length_um",
        "n_branches",
        "n_junctions",
        "n_junction_nodes",
        "mean_branch_length_um",
    }
    assert out["total_length_um"] > 0


def test_skeleton_metrics_empty_mask_returns_zeros():
    out = skeleton.skeleton_metrics(np.zeros((10, 10), dtype=bool))
    assert out["total_length_um"] == 0.0
    assert out["n_branches"] == 0


def test_skeleton_prune_spur_free_and_default_length():
    line = np.zeros((3, 30, 30), bool)
    line[1, 15, 5:25] = True  # a single straight branch, no spurs
    m = skeleton.skeleton_metrics(line, (1.0, 1.0, 1.0), prune=True)  # default min length
    assert "total_length_um" in m


# ---------------------------------------------------------------------------
# skeleton.py:65 — prune loop break when skeleton has < 3 voxels
# ---------------------------------------------------------------------------
def test_prune_skeleton_too_few_voxels():
    s = np.zeros((10, 10), dtype=bool)
    s[5, 5] = True
    s[5, 6] = True  # 2 voxels < 3 -> break immediately
    out = skeleton.prune_skeleton(s, min_branch_length=10.0)
    assert out.sum() == 2


# ---------------------------------------------------------------------------
# skeleton.py:78 — prune loop break when a skeleton has no short spurs
# ---------------------------------------------------------------------------
def test_prune_skeleton_no_spurs():
    line = np.zeros((3, 20), dtype=bool)
    line[1, :] = True  # a straight line: no type-1 spur branches
    out = skeleton.prune_skeleton(line, min_branch_length=100.0)
    assert out.sum() == 20


# ---------------------------------------------------------------------------
# Spur threshold is in micrometres along the branch, per axis (anisotropic)
# ---------------------------------------------------------------------------
def test_prune_threshold_is_micrometres_in_2d():
    """2D image with 0.5 µm pixels: an 8-px (4 µm) spur is below a 5 µm cutoff.
    The z size of a (z, y, x) voxel tuple must not enter the 2D threshold."""
    v = np.zeros((64, 64), bool)
    v[32, 10:54] = True
    v[33:41, 32] = True
    m = skeleton_metrics(v, (5.0, 0.5, 0.5), prune=True, min_branch_length_um=5)
    assert m["n_junction_nodes"] == 0
    assert m["n_branches"] == 1


def test_prune_keeps_long_z_spur_on_anisotropic_stack():
    """A 3-slice z spur at 5 µm steps is 15 µm long: a 5 µm cutoff must keep it."""
    w = np.zeros((8, 40, 40), bool)
    w[1, 20, 5:35] = True
    w[2:5, 20, 20] = True
    m = skeleton_metrics(w, (5.0, 0.5, 0.5), prune=True, min_branch_length_um=5)
    assert m["n_branches"] == 3
    assert m["n_junction_nodes"] == 1


# ---------------------------------------------------------------------------
# Failure is NaN (not measured), never zeros; isolated points are a real zero
# ---------------------------------------------------------------------------
def test_skeleton_failure_returns_nan_and_warns(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("simulated skan failure")

    monkeypatch.setattr(skeleton.skan, "summarize", boom)
    with pytest.warns(RuntimeWarning, match="simulated skan failure"):
        m = skeleton_metrics(_plus())
    assert set(m) == set(skeleton.EMPTY_METRICS)
    assert all(np.isnan(v) for v in m.values())


def _isolated_points():
    v = np.zeros((20, 20), bool)
    v[1, 1] = v[5, 5] = v[9, 9] = True
    return v


def test_isolated_points_measure_zero_without_warning():
    """A skeleton of isolated points has no branch: zero length, not a failure."""
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        m = skeleton_metrics(_isolated_points())
        pruned = prune_skeleton(_isolated_points())
    assert m.keys() == skeleton.EMPTY_METRICS.keys()
    assert m["total_length_um"] == 0.0
    assert m["n_branches"] == m["n_junctions"] == m["n_junction_nodes"] == 0
    assert np.isnan(m["mean_branch_length_um"])  # mean of zero branches
    assert pruned.sum() == 3


def test_diagonally_touching_junction_voxels_are_one_node():
    # Two degree-3 voxels that touch only at a corner are adjacent under the full
    # connectivity the neighbour count uses, so they merge into one node.
    s = np.zeros((9, 9), bool)
    for r, c in [
        (0, 0),
        (1, 1),
        (2, 2),
        (3, 3),
        (2, 4),
        (1, 5),
        (0, 6),  # junction (3, 3)
        (4, 4),
        (5, 3),
        (6, 2),
        (7, 1),
        (5, 5),
        (6, 6),
        (7, 7),
    ]:  # junction (4, 4)
        s[r, c] = True
    assert n_junction_nodes(s) == 1


def test_pruning_never_deletes_every_branch_of_a_junction():
    """A Y whose three arms are all shorter than the threshold keeps a path: only
    the shortest arm goes, so the structure is not reported as a measured zero."""
    y = np.zeros((30, 30), bool)
    y[15, 15:23] = True  # 7-px arm
    for i in range(8):
        y[15 - i, 15 - i] = y[15 + i, 15 - i] = True  # two 9.9-px diagonal arms
    pruned = skeleton_metrics(y, (1, 1), prune=True, min_branch_length_um=10)
    assert pruned["total_length_um"] == pytest.approx(2 * 7 * np.sqrt(2), abs=0.5)
    assert pruned["n_branches"] == 1


def test_pruning_keeps_a_through_path_at_a_junction():
    """A 5 um line (x spacing 0.1 um) with an 8 um side branch, pruned at 5 um: both
    line halves are short, but only one may go, leaving the 2.5 um + 8 um path."""
    t = np.zeros((41, 61), bool)
    t[20, 5:56] = True
    t[12:20, 30] = True
    r = skeleton_metrics(t, (1.0, 0.1), prune=True, min_branch_length_um=5)
    assert r["total_length_um"] == pytest.approx(10.5, abs=0.2)


@pytest.mark.parametrize("voxel", [(1.0, 1.0), 0.5])
def test_skeleton_metrics_rejects_a_voxel_size_with_too_few_axes(voxel):
    """A caller error is a ValueError, not an all-NaN 'could not be measured'."""
    mask = np.zeros((5, 20, 20), bool)
    mask[2, 10, 2:18] = True
    with pytest.raises(ValueError, match="voxel_size_um"):
        skeleton_metrics(mask, voxel)


def _uint8_skeletonize(monkeypatch, module):
    """scikit-image < 0.23 returns a uint8 0/255 skeleton for 3D input."""
    from skimage.morphology import skeletonize

    monkeypatch.setattr(module, "skeletonize", lambda m: skeletonize(m).astype(np.uint8) * 255)


def test_skeleton_metrics_with_a_uint8_0_255_skeleton(monkeypatch):
    import fluorostats.skeleton as sk

    mask = np.zeros((6, 30, 30), bool)
    mask[2:4, 14:16, 3:27] = True
    mask[2:4, 3:27, 14:16] = True
    ref = [skeleton_metrics(mask), skeleton_metrics(mask, prune=True, min_branch_length_um=8)]
    _uint8_skeletonize(monkeypatch, sk)
    with warnings.catch_warnings():
        # the failure fallback warns with RuntimeWarning; upstream deprecation
        # notices (e.g. scikit-image on numpy 2.5) are not failures
        warnings.simplefilter("error", RuntimeWarning)
        assert skeleton_metrics(mask) == ref[0]
        assert skeleton_metrics(mask, prune=True, min_branch_length_um=8) == ref[1]


def _line_with_spur(spur=7):
    t = np.zeros((40, 60), bool)
    t[20, 5:55] = True
    t[20 - spur : 20, 30] = True
    return t


def test_pruning_default_is_one_micrometre_constant_with_a_voxel_fallback():
    """With a voxel size the default spur threshold is DEFAULT_MIN_BRANCH_LENGTH_UM
    (the CLI's); without one, prune_skeleton falls back to 10 voxels."""
    from skimage.morphology import skeletonize

    from fluorostats import skeleton

    assert skeleton.DEFAULT_MIN_BRANCH_LENGTH_UM == 5.0
    m = _line_with_spur(7)  # a 7 um spur: kept at 5 um, removed at 10 voxels
    default = skeleton_metrics(m, (1.0, 1.0), prune=True)
    assert default == skeleton_metrics(m, (1.0, 1.0), prune=True, min_branch_length_um=5.0)
    assert default["n_branches"] == 3
    skel = skeletonize(m)
    np.testing.assert_array_equal(prune_skeleton(skel), prune_skeleton(skel, 10))
    np.testing.assert_array_equal(
        prune_skeleton(skel, voxel_size_um=(1.0, 1.0)),
        prune_skeleton(skel, 5.0, voxel_size_um=(1.0, 1.0)),
    )


def _warns_shape(fn):
    """`fn`, warning as scikit-image's map_array does under NumPy 2.5 (it sets .shape)."""

    def wrapped(*a, **kw):
        warnings.warn(
            "Setting the shape on a NumPy array has been deprecated in NumPy 2.5.",
            DeprecationWarning,
            stacklevel=2,
        )
        return fn(*a, **kw)

    return wrapped


def test_numpy_shape_deprecation_inside_skan_neither_fails_nor_shows(monkeypatch):
    """NumPy 2.5's warning from inside skan is not ours to show, and with warnings as
    errors (as a strict engine may run) the skeleton is still measured, unchanged."""
    want = skeleton_metrics(
        _spurred_line(), voxel_size_um=(1, 1), prune=True, min_branch_length_um=5
    )
    monkeypatch.setattr(skeleton.skan, "Skeleton", _warns_shape(skeleton.skan.Skeleton))
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        got = skeleton_metrics(
            _spurred_line(), voxel_size_um=(1, 1), prune=True, min_branch_length_um=5
        )
    assert got == want


def _warns_rename(fn):
    """`fn`, warning as skan's summarize does under pandas 3.1 (an in-place rename)."""

    def wrapped(*a, **kw):
        warnings.warn(
            "The inplace keyword in DataFrame.rename is deprecated and will be removed in a "
            "future version (PDEP-8).",
            DeprecationWarning,
            stacklevel=2,
        )
        return fn(*a, **kw)

    return wrapped


def test_pandas_rename_deprecation_inside_skan_neither_fails_nor_shows(monkeypatch):
    """pandas 3.1's warning from skan's summarize is not ours to show either: with
    warnings as errors the skeleton is still measured, unchanged."""
    want = skeleton_metrics(
        _spurred_line(), voxel_size_um=(1, 1), prune=True, min_branch_length_um=5
    )
    monkeypatch.setattr(skeleton.skan, "summarize", _warns_rename(skeleton.skan.summarize))
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        got = skeleton_metrics(
            _spurred_line(), voxel_size_um=(1, 1), prune=True, min_branch_length_um=5
        )
    assert got == want

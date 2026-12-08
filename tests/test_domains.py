"""Tests for fluorostats.domains and fluorostats.surface."""

from __future__ import annotations

import numpy as np
import pytest

from fluorostats import domains, surface
from fluorostats.objects import watershed_split

VS = (4.8, 2.5, 2.5)  # (z, y, x) µm
SHAPE = (30, 160, 160)
CENTRES = [(60, 80, 80), (60, 300, 100), (80, 120, 300), (50, 300, 300)]
R_UM = 30.0
ALL = np.ones(SHAPE, bool)


def _grid(shape):
    z, y, x = np.indices(shape).astype(np.float64)
    return z * VS[0], y * VS[1], x * VS[2]


def _sphere(shape, c_um, r_um):
    z, y, x = _grid(shape)
    return (z - c_um[0]) ** 2 + (y - c_um[1]) ** 2 + (x - c_um[2]) ** 2 <= r_um**2


def _matrix(shape, seed, noise=0.04):
    """Depth-attenuated matrix with a lateral gradient (tilt/illumination) and noise."""
    rng = np.random.default_rng(seed)
    z, y, x = _grid(shape)
    level = 1000.0 * np.exp(-z / 150.0) * (1.0 + 0.4 * x / x.max())
    return level * (1.0 + rng.normal(0.0, noise, shape))


def _with_spheres(factor, centres=CENTRES, r_um=R_UM, seed=0, shape=SHAPE):
    mult = np.ones(shape)
    for c in centres:
        mult[_sphere(shape, c, r_um)] = factor
    return _matrix(shape, seed) * mult


def _segment(vol, in_sample=ALL, **kw):
    kw = {"background_sigma_um": 100.0, **kw}
    return domains.segment_domains(vol, VS, in_sample, **kw)


@pytest.fixture(scope="module")
def enriched():
    vol = _with_spheres(2.5)
    return vol, _segment(vol)


@pytest.mark.parametrize("factor", [1.8, 2.5, 4.0])
def test_segment_domains_recovers_count_size_and_enrichment(factor, enriched):
    if factor == 2.5:
        vol, seg = enriched
    else:
        vol = _with_spheres(factor)
        seg = _segment(vol)
    tab = domains.domain_table(seg, vol)
    assert seg.labels.max() == len(CENTRES)
    # half-level edges: size within 8 % whatever the contrast; enrichment within 3 %
    assert np.allclose(tab["eq_diameter_um"], 2 * R_UM, rtol=0.08)
    assert np.allclose(tab["enrichment"], factor, rtol=0.03)
    assert np.all(tab["sphericity"] > 0.75)
    assert np.all(tab["elongation"] < 1.3)
    assert not tab["truncated"].any()


def test_contrast_rising_with_depth_keeps_one_whole_domain():
    """A domain of constant brightness in a matrix that dims with depth: contrast
    ~1.8x at its top, ~4x at its bottom (as near a gel surface). One domain, its
    true volume, not fragments."""
    shape = (40, 120, 120)
    z, y, x = _grid(shape)
    matrix = 1000.0 * np.exp(-z / 60.0)
    dom = ((z - 90.0) / 55.0) ** 2 + ((y - 150.0) / 45.0) ** 2 + ((x - 150.0) / 45.0) ** 2 <= 1
    vol = np.where(dom, 1.8 * 1000.0 * np.exp(-35.0 / 60.0), matrix)
    vol = vol * (1.0 + np.random.default_rng(10).normal(0.0, 0.04, shape))
    seg = _segment(vol, in_sample=np.ones(shape, bool), min_signal_fraction=0.05)
    tab = domains.domain_table(seg, vol)
    assert tab["label"].size == 1
    true_vol = dom.sum() * np.prod(VS)
    assert tab["volume_um3"][0] == pytest.approx(true_vol, rel=0.12)


def test_lateral_gel_edge_is_not_called_depleted():
    """Gel fills x < 300 µm of 400: no depleted band along its lateral edge."""
    vol = _matrix(SHAPE, 12)
    _, _, x = _grid(SHAPE)
    gel = x < 300.0
    vol = np.where(gel, vol, 0.0)
    smap = surface.surface_map(vol, block_px=16)
    seg = _segment(vol, in_sample=smap.gel_mask(SHAPE[0]) & gel)
    edge = seg.usable & (x > 270.0)
    assert seg.depleted[edge].mean() < 0.01
    assert seg.labels.max() == 0


def test_homogeneous_matrix_has_no_domains():
    vol = _matrix(SHAPE, 1)
    seg = _segment(vol)
    assert seg.labels.max() == 0
    assert seg.depleted.mean() < 0.001
    assert domains.domain_table(seg, vol)["label"].size == 0


def test_low_snr_depth_is_not_usable_and_yields_no_domains():
    """Deep, faint matrix (tracer barely penetrated) with heavy noise: no false domains."""
    z, _, _ = _grid(SHAPE)
    rng = np.random.default_rng(5)
    vol = 1000.0 * np.exp(-z / 20.0) + rng.normal(0.0, 30.0, SHAPE)
    seg = _segment(vol)
    assert seg.labels.max() == 0
    assert not seg.usable[-5:].any()


def test_dense_majority_bright_phase_still_found():
    """Bright droplets covering most of the field: the matrix is the minority phase."""
    centres = [(70, y, x) for y in (60, 180, 300) for x in (60, 180, 300)]
    vol = _with_spheres(2.5, centres, r_um=55.0, seed=2)
    truth = np.zeros(SHAPE, bool)
    for c in centres:
        truth |= _sphere(SHAPE, c, 55.0)
    seg = _segment(vol, background_sigma_um=150.0)
    found = seg.labels > 0
    assert found[seg.usable].mean() == pytest.approx(truth[seg.usable].mean(), rel=0.2)


def test_depleted_voids_are_not_domains():
    vol = _matrix(SHAPE, 3)
    void = _sphere(SHAPE, (60, 200, 200), 30.0)
    vol[void] *= 0.2
    seg = _segment(vol)
    assert seg.labels.max() == 0
    assert seg.depleted[void & seg.usable].mean() > 0.7


def test_small_enriched_blobs_are_rejected_not_matrix():
    vol = _with_spheres(2.5, [(60, 200, 200)], r_um=12.0, seed=4)
    seg = _segment(vol, min_diameter_um=40.0)
    assert seg.labels.max() == 0
    assert seg.rejected.any()
    assert not (seg.rejected & seg.matrix).any()


def test_tilted_gel_mask_integration_has_no_surface_artefact():
    """A homogeneous slab under a tilted surface: nothing enriched or depleted."""
    z, _, x = _grid(SHAPE)
    top = 10.0 + 40.0 * x / x.max()
    vol = np.where(z >= top, 1000.0 * np.exp(-(z - top) / 150.0), 0.0)
    vol = vol * (1.0 + np.random.default_rng(6).normal(0.0, 0.04, SHAPE))
    smap = surface.surface_map(vol, block_px=16)
    seg = _segment(vol, in_sample=smap.gel_mask(SHAPE[0]))
    assert seg.labels.max() == 0
    assert seg.depleted[seg.usable].mean() < 0.005


def test_truncated_flags_domains_cut_by_the_stack():
    vol = _with_spheres(2.5, [(0, 200, 200), (70, 200, 2)], seed=7)
    seg = _segment(vol)
    tab = domains.domain_table(seg, vol)
    assert tab["label"].size == 2 and tab["truncated"].all()


def test_domain_table_depth_follows_a_varying_surface(enriched):
    vol, seg = enriched
    surf = np.broadcast_to(np.linspace(0.0, 6.0, SHAPE[2])[None], SHAPE[1:])
    flat = domains.domain_table(seg, vol)
    reg = domains.domain_table(seg, vol, surface_z_index=surf)
    xi = np.round(flat["x_um"] / VS[2]).astype(int)
    assert np.allclose(reg["depth_um"], flat["depth_um"] - surf[0, xi] * VS[0])


def test_grid_shapes_are_validated(enriched):
    vol, seg = enriched
    with pytest.raises(ValueError, match="in_sample shape"):
        domains.segment_domains(vol, VS, ALL[:, :10])
    with pytest.raises(ValueError, match="surface_z_index shape"):
        domains.domain_table(seg, vol, surface_z_index=np.zeros((5, 5)))
    with pytest.raises(ValueError, match="intensity shape"):
        domains.depth_resolved_partition(seg, vol[:-1])
    bad = vol.copy()
    bad[0, 0, 0] = np.nan
    with pytest.raises(ValueError, match="NaN"):
        domains.segment_domains(bad, VS, ALL)


def test_depth_resolved_partition_ratio_and_surface_binning(enriched):
    vol, seg = enriched
    part = domains.depth_resolved_partition(seg, vol)
    ok = part["n_domain"] > 50
    ratio = part["mean_domain"][ok] / part["mean_matrix"][ok]
    assert np.all((ratio > 2.0) & (ratio < 3.0))
    shifted = domains.depth_resolved_partition(seg, vol, surface_z_index=np.full(SHAPE[1:], 3.0))
    assert np.array_equal(shifted["n_domain"][:-3], part["n_domain"][3:])


def test_watershed_split_sampling_splits_touching_spheres_and_keeps_corners():
    shape = (30, 100, 160)
    mask = _sphere(shape, (70, 125, 125), 40.0) | _sphere(shape, (70, 125, 200), 40.0)
    assert watershed_split(mask, min_distance=10.0, sampling=VS)[1] == 2
    block = np.zeros((12, 12, 12), bool)
    block[:6, :6, :6] = True
    block[6:8, 6:8, 6:8] = True  # touches only at a corner
    lab, n = watershed_split(block, min_distance=4.0, sampling=(1.0, 1.0, 1.0))
    assert n == 2 and (lab > 0).sum() == block.sum()


def test_downsample_xy_mean_pools():
    v = np.arange(2 * 4 * 6, dtype=float).reshape(2, 4, 6)
    d = domains.downsample_xy(v, 2)
    assert d.shape == (2, 2, 3)
    assert d[0, 0, 0] == pytest.approx(v[0, :2, :2].mean())
    assert domains.downsample_xy(v, 1) is v


def test_slice_noise_sigma_ignores_masked_out_zeros():
    rng = np.random.default_rng(8)
    raw = rng.normal(100.0, 10.0, (3, 64, 64)).astype(np.float32)
    raw[:, :50] = 0.0
    mask = np.zeros(raw.shape, bool)
    mask[:, 50:] = True
    mask[2] = False
    sig = domains.slice_noise_sigma(raw, np.full_like(raw, 100.0), (0, 0, 0), mask)
    assert sig[:2] == pytest.approx([10.0, 10.0], rel=0.1)
    assert np.isnan(sig[2])


# --- surface -------------------------------------------------------------


def _tilted_slab(shape=(60, 128, 128)):
    z = np.arange(shape[0])[:, None, None]
    x = np.arange(shape[2])[None, None, :]
    top = 5 + 20 * x / shape[2]  # surface slice rises 5 -> 25 across x
    vol = np.where(z >= top, 1000.0 * np.exp(-(z - top) / 30.0), 0.0)
    return np.broadcast_to(vol, shape).copy(), np.broadcast_to(top[0], shape[1:])


def test_surface_map_recovers_tilt():
    vol, top = _tilted_slab()
    smap = surface.surface_map(vol, block_px=16, frac=0.5)
    assert np.median(np.abs(smap.z_index - top)[:, 16:-16]) < 1.5
    assert smap.censored_fraction == 0.0 and not smap.no_sample.any()
    gel = smap.gel_mask(vol.shape[0])
    assert gel.shape == vol.shape and gel[-1].all() and not gel[0].any()


def test_surface_map_pads_partial_blocks_without_shift():
    vol, top = _tilted_slab((60, 120, 120))  # 120 is not a multiple of 16
    smap = surface.surface_map(vol, block_px=16)
    assert smap.z_index.shape == (120, 120)
    assert np.median(np.abs(smap.z_index - top)[:, 16:-16]) < 1.5


def test_surface_map_flags_empty_columns_as_no_sample():
    vol, _ = _tilted_slab()
    vol[:, :, 96:] = np.random.default_rng(9).normal(0.0, 1.0, (60, 128, 32))
    smap = surface.surface_map(vol, block_px=16)
    assert smap.no_sample[:, 100:].all() and not smap.no_sample[:, :90].any()
    assert not smap.gel_mask(60)[:, :, 100:].any()
    assert np.all(smap.z_index[:, 80:90] < 25)  # not dragged toward the noise columns


def test_surface_map_flags_censored_columns_and_validates():
    vol = np.ones((10, 64, 64))
    smap = surface.surface_map(vol, block_px=16)
    assert smap.censored.all()
    for kw in ({"frac": 1.0}, {"block_px": 128}, {"smooth_slices": 2}):
        with pytest.raises(ValueError):
            surface.surface_map(vol, **{"block_px": 16, **kw})
    with pytest.raises(ValueError):
        surface.surface_map(vol[0], block_px=16)
    empty = surface.SurfaceMap(smap.z_index, smap.censored, np.ones((64, 64), bool))
    assert np.isnan(empty.censored_fraction)


def test_surface_map_downsampled_matches_pooled_grid():
    vol, _ = _tilted_slab()
    smap = surface.surface_map(vol, block_px=16)
    small = smap.downsampled(2, (64, 64))
    assert small.z_index.shape == (64, 64)
    assert small.z_index[0, 10] == smap.z_index[1, 21]


def test_surface_registered_profile_undoes_tilt_and_excludes_columns():
    vol, _ = _tilted_slab()
    smap = surface.surface_map(vol, block_px=16)
    prof = surface.surface_registered_profile(vol, smap.z_index, z_um=2.0)
    expected = 1000.0 * np.exp(-(prof.depth_um / 2.0) / 30.0)
    assert np.allclose(prof.mean[:20], expected[:20], rtol=0.15)
    excl = np.zeros(vol.shape[1:], bool)
    excl[:, :64] = True
    half = surface.surface_registered_profile(vol, smap.z_index, z_um=2.0, exclude=excl)
    assert np.allclose(half.mean[:20], expected[:20], rtol=0.15)
    with pytest.raises(ValueError):
        surface.surface_registered_profile(vol, smap.z_index, z_um=0)
    with pytest.raises(ValueError):
        surface.surface_registered_profile(vol, smap.z_index[:5], z_um=1)
    with pytest.raises(ValueError, match="every column"):
        surface.surface_registered_profile(vol, smap.z_index, 1.0, exclude=np.ones_like(excl))

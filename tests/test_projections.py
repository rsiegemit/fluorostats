"""Tests for fluorostats.projections (2D MIP panels)."""

from __future__ import annotations

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex
import pytest

from fluorostats.projections import (
    mip_overlay,
    live_dead_mip,
    mip_grid,
    depth_coded_mip,
    layer_split_mip,
)
from fluorostats.pubfig import PALETTE


def test_mip_overlay_produces_rgb_image():
    intensity = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32) * 100
    mask = intensity[0] > 50
    mask3 = np.broadcast_to(mask, intensity.shape)
    fig, ax = plt.subplots()
    out = mip_overlay(intensity, mask=mask3, ax=ax)
    assert out is ax
    plt.close(fig)


def test_live_dead_mip_returns_axis():
    live = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32) * 100
    dead = np.random.RandomState(1).rand(4, 16, 16).astype(np.float32) * 50
    fig, ax = plt.subplots()
    out = live_dead_mip(live, dead, ax=ax)
    assert out is ax
    plt.close(fig)


def test_live_dead_mip_handles_zero_dead():
    live = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32)
    fig, ax = plt.subplots()
    live_dead_mip(live, dead=None, ax=ax)
    rgb = ax.images[0].get_array()
    assert rgb.shape == (16, 16, 3)
    # live only: every pixel is a shade of the live colour (40, 220, 60) on black
    np.testing.assert_allclose(rgb[..., 0] / (40 / 255), rgb[..., 1] / (220 / 255), atol=1e-6)
    assert rgb[..., 1].max() == pytest.approx(220 / 255)
    plt.close(fig)


def test_mip_grid_writes_cells(tmp_path):
    live = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32)
    cells = {
        ("D1", "top"): {"live": live},
        ("D1", "middle"): {"live": live * 0.5},
        ("D7", "top"): {"live": live * 0.8},
        ("D7", "middle"): {"live": live * 1.2},
    }
    fig = mip_grid(cells, rows=["D1", "D7"], cols=["top", "middle"], title="test grid")
    out = tmp_path / "grid.png"
    fig.savefig(out, dpi=100)
    plt.close(fig)
    assert out.exists() and out.stat().st_size > 1000


def test_depth_coded_mip_runs():
    vol = np.random.RandomState(0).rand(8, 16, 16).astype(np.float32)
    fig, ax = plt.subplots()
    depth_coded_mip(vol, ax=ax)
    rgb = ax.images[0].get_array()
    assert rgb.shape == (16, 16, 3) and rgb.min() >= 0 and rgb.max() <= 1
    assert len(ax.get_xticks()) == 0 and len(ax.get_yticks()) == 0
    plt.close(fig)


def test_layer_split_mip_runs():
    vol = np.random.RandomState(0).rand(10, 16, 16).astype(np.float32)
    fig, (a, b, ref_top, ref_bot) = plt.subplots(1, 4)
    layer_split_mip(vol, ax_top=a, ax_bot=b, split=0.5)
    live_dead_mip(vol[:5], ax=ref_top)  # the top half is slices 0-4
    live_dead_mip(vol[5:], ax=ref_bot)
    np.testing.assert_array_equal(a.images[0].get_array(), ref_top.images[0].get_array())
    np.testing.assert_array_equal(b.images[0].get_array(), ref_bot.images[0].get_array())
    plt.close(fig)


def test_mip_overlay_without_mask():
    intensity = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32) * 100
    fig, ax = plt.subplots()
    out = mip_overlay(intensity, mask=None, ax=ax)
    assert out is ax
    plt.close(fig)


def test_live_dead_mip_all_zero_live_no_border():
    """All-zero live hits the m.max()==0 early return in _to_norm; border=None."""
    live = np.zeros((4, 16, 16), dtype=np.float32)
    fig, ax = plt.subplots()
    default_edge = ax.spines["left"].get_edgecolor()
    live_dead_mip(live, dead=None, ax=ax, border=None)
    assert not ax.images[0].get_array().any()  # black: nothing to show
    assert ax.spines["left"].get_edgecolor() == default_edge
    plt.close(fig)


def test_depth_coded_mip_z_axis_last():
    vol = np.random.RandomState(0).rand(16, 16, 8).astype(np.float32)
    fig, ax = plt.subplots()
    depth_coded_mip(vol, ax=ax, z_axis=2)
    assert ax.images[0].get_array().shape == (16, 16, 3)  # projected along the last axis
    plt.close(fig)


def test_mip_grid_missing_cell_placeholder(tmp_path):
    live = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32)
    cells = {("D1", "top"): {"live": live}}  # ("D1","bot") missing -> placeholder
    fig = mip_grid(
        cells, rows=["D1"], cols=["top", "bot"], row_labels=["Day1"], col_labels=["Top", "Bottom"]
    )
    texts = [t.get_text() for ax in fig.axes for t in ax.texts]
    assert texts == ["Top", "Bottom", "Day1", "—"]
    rendered, placeholder = fig.axes[3], fig.axes[4]
    assert len(rendered.images) == 1 and len(placeholder.images) == 0
    assert to_hex(placeholder.get_facecolor()) == "#f0f0f0"
    plt.close(fig)


def test_layer_split_mip_only_top_axis():
    vol = np.random.RandomState(0).rand(10, 16, 16).astype(np.float32)
    fig, ax = plt.subplots()
    top, bot = layer_split_mip(vol, ax_top=ax, ax_bot=None, split=0.5)
    assert top is ax and bot is None
    plt.close(fig)


def test_mip_overlay_creates_own_axes_when_none():
    """ax=None → fig, ax = plt.subplots() fires (line 285)."""
    intensity = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32) * 100
    ax = mip_overlay(intensity)  # no ax passed
    assert tuple(ax.figure.get_size_inches()) == (4.0, 4.0)
    assert ax.images[0].get_array().shape == (16, 16, 3)
    plt.close(ax.figure)


def test_live_dead_mip_creates_own_axes_when_none():
    """ax=None → fig, ax = plt.subplots() fires (line 325)."""
    live = np.random.RandomState(0).rand(4, 16, 16).astype(np.float32)
    ax = live_dead_mip(live)  # no ax passed
    assert tuple(ax.figure.get_size_inches()) == (4.0, 4.0)
    assert len(ax.images) == 1
    assert to_hex(ax.spines["left"].get_edgecolor()) == PALETTE["ink"].lower()  # default border
    plt.close(ax.figure)


def test_depth_coded_mip_creates_own_axes_when_none():
    """ax=None → fig, ax = plt.subplots() fires (line 452)."""
    vol = np.random.RandomState(0).rand(8, 16, 16).astype(np.float32)
    ax = depth_coded_mip(vol)  # no ax passed
    assert tuple(ax.figure.get_size_inches()) == (4.0, 4.0)
    assert ax.images[0].get_array().shape == (16, 16, 3)
    plt.close(ax.figure)


def test_mip_overlay_composites_with_the_qc_rule():
    """One overlay rule: mip_overlay shows qc.overlay_rgb of the MIP (min-max stretch)."""
    from fluorostats import qc

    intensity = np.random.RandomState(1).rand(4, 16, 16) * 100 + 50  # min well above 0
    mask = intensity > 120
    fig, ax = plt.subplots()
    mip_overlay(intensity, mask=mask, ax=ax)
    expected = qc.overlay_rgb(intensity.max(0), mask.any(0), qc.MASK_OVERLAY_RGB, 0.6)
    np.testing.assert_array_equal(ax.images[0].get_array(), expected)
    plt.close(fig)


def test_live_dead_mip_is_the_pubfig_composite_of_the_projections():
    # M6 (SIN-1): live_dead_mip had its own percentile normalisation and composite.
    from fluorostats import pubfig

    rng = np.random.default_rng(5)
    live, dead = rng.random((2, 4, 12, 12))
    fig, ax = plt.subplots()
    live_dead_mip(live, dead, ax=ax, gamma=0.75)
    from fluorostats.projections import display_range

    expected = pubfig.composite2ch(
        live.max(0),
        dead.max(0),
        live_rgb=np.array([40, 220, 60]) / 255,
        dead_rgb=np.array([255, 0, 255]) / 255,
        gamma=0.75,
        levels=(display_range(live.max(0)), display_range(dead.max(0))),
    )
    np.testing.assert_array_equal(ax.images[0].get_array(), expected)
    plt.close(fig)


def test_depth_coded_mip_normalises_with_pubfig_imnorm(monkeypatch):
    from fluorostats import projections, pubfig

    seen = []
    monkeypatch.setattr(pubfig, "imnorm", lambda a, lo, hi: seen.append((lo, hi)) or a * 0 + 0.5)
    fig, ax = plt.subplots()
    projections.depth_coded_mip(np.ones((3, 4, 4)), ax=ax)
    assert seen == [(1, 99.5)]
    plt.close(fig)


def test_live_dead_mip_draws_the_dead_in_magenta():
    # gen-r6-b: green and red read alike to most colour-blind readers
    dead = np.random.RandomState(1).rand(4, 16, 16).astype(np.float32)
    fig, ax = plt.subplots()
    live_dead_mip(np.zeros_like(dead), dead=dead, ax=ax)
    rgb = ax.images[0].get_array()
    np.testing.assert_allclose(rgb[..., 0], rgb[..., 2], atol=1e-6)
    assert rgb[..., 1].max() == 0 and rgb[..., 0].max() == pytest.approx(1.0)
    plt.close(fig)


def _cells(n, shape=(8, 256, 256), bright=3000.0, seed=0):
    """A noisy stack (background 200 ± 30) with ``n`` bright round cells, and their mask."""
    rng = np.random.default_rng(seed)
    v = rng.normal(200, 30, shape).clip(0)
    yy, xx = np.indices(shape[1:])
    near = np.zeros(shape[1:], bool)
    for _ in range(n):
        y, x, z = (int(rng.integers(0, s)) for s in (shape[1], shape[2], shape[0]))
        v[z] += bright * np.exp(-((yy - y) ** 2 + (xx - x) ** 2) / (2 * 6.0**2))
        near |= (yy - y) ** 2 + (xx - x) ** 2 < 16**2
    return v, near


@pytest.mark.parametrize("n_live,n_dead", [(6, 2), (200, 40)])
def test_live_dead_mip_keeps_the_background_dark_on_a_sparse_or_a_dense_stack(n_live, n_dead):
    # aes A2: a percentile range per image stretched a sparse stack's noise to full
    # brightness, so the projection read as a purple haze instead of cells on black
    live, live_near = _cells(n_live, seed=1)
    dead, dead_near = _cells(n_dead, bright=1500.0, seed=2)
    fig, ax = plt.subplots()
    live_dead_mip(live, dead, ax=ax)
    rgb = np.asarray(ax.images[0].get_array())
    background = ~(live_near | dead_near)
    assert background.sum() > 1000
    assert rgb[background].mean() < 0.06, rgb[background].mean(axis=0)
    # the cells still reach the top of the range: green for live, magenta for dead
    assert rgb[..., 1].max() == pytest.approx(220 / 255, abs=0.02)
    assert rgb[..., 2].max() == pytest.approx(1.0, abs=0.02)
    plt.close(fig)


def test_display_range_anchors_the_floor_on_the_background_and_the_top_on_the_signal():
    from fluorostats.projections import display_range

    live, _ = _cells(6)
    mip = live.max(0)
    lo, hi = display_range(mip)
    # above the background's noise, below the cells' peaks
    assert lo > np.percentile(mip, 75) and hi > 2000
    # an image with no signal, or one value, keeps a usable range
    assert display_range(np.zeros((8, 8))) == (0.0, 0.0)
    flat_lo, flat_hi = display_range(np.full((8, 8), 7.0))
    assert flat_lo == flat_hi == 7.0


def test_max_mix_draws_each_pixel_in_its_stronger_channel_never_a_white_sum():
    # aes A2: a live cell seen faintly in the dead channel summed to white
    from fluorostats import pubfig

    live = np.array([[1.0, 0.0, 0.2]])
    dead = np.array([[0.6, 1.0, 0.0]])
    levels = ((0.0, 1.0), (0.0, 1.0))
    added = pubfig.composite2ch(live, dead, levels=levels)
    most = pubfig.composite2ch(live, dead, levels=levels, mix="max")
    assert added[0, 0].min() > 0.5  # the sum is near white
    assert most[0, 0] == pytest.approx([0.1, 1.0, 0.0])  # the live cell stays green
    assert most[0, 1] == pytest.approx([1.0, 0.0, 1.0])  # a dead cell magenta
    assert most[0, 2] == pytest.approx(added[0, 2])  # live alone as before


def test_pooled_range_gives_a_sparse_and_a_dense_image_one_range():
    from fluorostats.projections import display_range, pooled_range

    sparse, _ = _cells(6, seed=1)
    dense, _ = _cells(200, seed=2)
    images = [sparse.max(0), dense.max(0)]
    lo, hi = pooled_range(iter(images), 2)
    assert lo == pooled_range(iter(images[::-1]), 2)[0]
    # the sparse image alone stretches its own noise further than the pooled range does
    assert display_range(images[1])[0] < lo <= hi
    # one image is read whole: the pooled range of one is its own
    assert pooled_range(iter(images[:1]), 1) == display_range(images[0])

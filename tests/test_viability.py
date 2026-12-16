"""Tests for fluorostats.viability."""

from __future__ import annotations

import warnings

import numpy as np
import pytest

from fluorostats import viability, viability_batch
from fluorostats.viability import (
    live_dead_fractions,
    viability_depth_profile,
    viability_2d_vs_3d,
    attenuation_correct,
    live_dead_by_count,
)


def _two_channel_dots(n_live, n_dead, size=200, sep=9):
    """Synthetic 2-channel image: n_live green + n_dead red gaussian dots."""
    live = np.zeros((size, size), np.float32)
    dead = np.zeros((size, size), np.float32)

    def place(img, n):
        g = int(np.ceil(np.sqrt(n)))
        xs = np.linspace(sep, size - sep, g)
        pts = [(y, x) for y in xs for x in xs][:n]
        for y, x in pts:
            yy, xx = int(y), int(x)
            img[yy - 1 : yy + 2, xx - 1 : xx + 2] = 255.0

    place(live, n_live)
    place(dead, n_dead)
    return live, dead


def test_live_dead_by_count_maxima_recovers_true_viability():
    # 90 live / 10 dead -> true viability 0.9; peak counting should recover it
    live, dead = _two_channel_dots(90, 10)
    r = live_dead_by_count(live, dead, method="maxima", min_distance=3)
    assert r["n_live"] > r["n_dead"]
    assert r["viability"] == pytest.approx(0.9, abs=0.05)


def test_live_dead_by_count_bad_method_raises():
    live, dead = _two_channel_dots(5, 5)
    with pytest.raises(ValueError):
        live_dead_by_count(live, dead, method="nonsense")


def _stack_with_depth_gradient(nz=20, size=32):
    """Live signal present only in the top half — a depth-death gradient."""
    live = np.zeros((nz, size, size), np.float32)
    live[: nz // 2] = 100.0  # shallow slices bright, deep slices empty
    return live


def test_live_dead_fractions_basic():
    live = np.zeros((4, 10, 10), np.float32)
    live[:, :5, :] = 100
    dead = np.zeros((4, 10, 10), np.float32)
    dead[:, 5:, :] = 100
    r = live_dead_fractions(live, dead)
    assert r["live_fraction"] == pytest.approx(0.5, abs=0.01)
    assert r["viability"] == pytest.approx(0.5, abs=0.05)


def _planted_masks():
    """Live and dead blobs, each channel only 0 and 255 (a mask exported from another tool)."""
    yy, xx = np.mgrid[:64, :64]
    live = np.zeros((64, 64), bool)
    dead = np.zeros((64, 64), bool)
    for (cy, cx), r in (((16, 16), 7), ((40, 20), 6), ((48, 48), 8)):
        live |= (yy - cy) ** 2 + (xx - cx) ** 2 < r**2
    for cy, cx in ((14, 46), (30, 34)):
        dead |= (yy - cy) ** 2 + (xx - cx) ** 2 < 3**2
    return live, dead


def test_live_dead_fractions_read_two_valued_channels_as_the_masks_they_are():
    # Regression (r25 N20): a mask exported from another tool was blurred and thresholded
    # again, so the viability came out 1.0, NaN and 0.0 for 0.87, 0.25 and 0.18
    live_mask, dead_mask = _planted_masks()
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        r = live_dead_fractions(live_mask * np.uint8(255), dead_mask * np.uint8(255))
    assert r["live_fraction"] == pytest.approx(live_mask.mean(), abs=1e-12)
    assert r["dead_fraction"] == pytest.approx(dead_mask.mean(), abs=1e-12)
    assert r["viability"] == pytest.approx(
        live_mask.sum() / (live_mask.sum() + dead_mask.sum()), abs=1e-12
    )
    said = [str(w.message) for w in caught if getattr(w.message, "code", "") == "read_as_mask"]
    assert said and "read as a mask" in said[0]


LIVE_CELLS = ((15, 15), (15, 48), (15, 80), (48, 20), (48, 70), (80, 30), (80, 70))
DEAD_CELLS = ((30, 32), (64, 50), (64, 85), (85, 10))


def _label_channel(centres, radius=9, size=96) -> np.ndarray:
    """A segmenter's label channel (uint16): one disc per cell, ids 1..n."""
    yy, xx = np.mgrid[:size, :size]
    labels = np.zeros((size, size), np.uint16)
    for i, (cy, cx) in enumerate(centres, start=1):
        labels[(yy - cy) ** 2 + (xx - cx) ** 2 < radius**2] = i
    return labels


def test_a_label_channel_is_read_as_the_mask_it_is_by_the_run_and_the_preview(monkeypatch):
    # Regression (r27 N26): the batch cast every channel to float32 first, and a float was never
    # a label image: live 0.0 for a true 0.18, no note, the preview the same. Asked for now
    # (seg.live_is_labels, seg.dead_is_labels), never guessed (owner decision 2026-12-15)
    from fluorostats.notes import DataNote

    live, dead = _label_channel(LIVE_CELLS), _label_channel(DEAD_CELLS)
    vol = np.stack([live, dead])[:, None]  # (C, Z, Y, X), uint16
    meta = {
        "voxel_size_um": (1.0, 0.5, 0.5),
        "voxel_size_source": "z:file,y:file,x:file",
        "channel_names": ["Calcein", "PI"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    seg = {"method": "otsu", "min_size": 5}
    with warnings.catch_warnings(record=True) as caught:  # without the option: a picture, hinted
        warnings.simplefilter("always")
        viability_batch.analyse_stack(
            "labels.tif", {"live_channel": 0, "dead_channel": 1, "seg": seg, "count_method": "cc"}
        )
    codes = [w.message.code for w in caught if isinstance(w.message, DataNote)]
    assert "looks_like_labels" in codes and "read_as_mask" not in codes
    seg = {**seg, "live_is_labels": True, "dead_is_labels": True}
    cfg = {"live_channel": 0, "dead_channel": 1, "seg": seg, "count_method": "cc"}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        row = viability_batch.analyse_stack("labels.tif", cfg)
    n_live, n_dead = np.count_nonzero(live), np.count_nonzero(dead)
    assert row["live_cov_frac"] == pytest.approx(n_live / live.size, abs=1e-12)
    assert row["dead_cov_frac"] == pytest.approx(n_dead / dead.size, abs=1e-12)
    assert row["viability_area"] == pytest.approx(n_live / (n_live + n_dead), abs=1e-12)
    assert [w.message.code for w in caught if isinstance(w.message, DataNote)].count(
        "read_as_mask"
    ) >= 1

    pytest.importorskip("fastapi")  # the preview lives in the GUI server
    from fluorostats.gui.preview import _viability_found

    found, _, _ = _viability_found(
        vol,
        meta,
        {"live_channel": 0, "dead_channel": 1, "attenuation_correction": None, "seg": seg},
    )
    assert np.array_equal((found & 1) > 0, live > 0)
    assert np.array_equal((found & 2) > 0, dead > 0)


def _photograph(centres) -> np.ndarray:
    """A raw dye channel (uint16): discs at 1100 on a noise floor of 100 to 130."""
    noise = np.random.default_rng(7).integers(0, 30, (96, 96))
    return (np.where(_label_channel(centres) > 0, 1000, 0) + 100 + noise).astype(np.uint16)


def _measured(monkeypatch, live, dead, seg):
    """`analyse_stack` of a stack of ``live`` and ``dead`` with the label switches ``seg`` sets."""
    vol = np.stack([live, dead])[:, None]
    meta = {
        "voxel_size_um": (1.0, 0.5, 0.5),
        "voxel_size_source": "z:file,y:file,x:file",
        "channel_names": ["Calcein", "PI"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    cfg = {"live_channel": 0, "dead_channel": 1, "count_method": "cc"}
    return viability_batch.analyse_stack(
        "a.tif", {**cfg, "seg": {"method": "otsu", "min_size": 5, **seg}}
    )


@pytest.mark.parametrize("label_side", ["live", "dead"])
def test_a_label_channel_beside_a_photograph_is_measured_as_each_is(monkeypatch, label_side):
    # Regression (r31 synthetic N38): one switch read both channels as labels, so a label Live beside a
    # raw Dead photograph gave dead coverage 1.0 (its noise floor is above 0) and viability 0.097 for a true 0.84
    labels, photo = _label_channel(LIVE_CELLS), _photograph(DEAD_CELLS)
    live, dead = (
        (labels, photo)
        if label_side == "live"
        else (_photograph(LIVE_CELLS), _label_channel(DEAD_CELLS))
    )
    row = _measured(monkeypatch, live, dead, {f"{label_side}_is_labels": True})
    n_live, n_dead = (np.count_nonzero(_label_channel(c)) for c in (LIVE_CELLS, DEAD_CELLS))
    assert row["live_cov_frac"] == pytest.approx(n_live / live.size, rel=0.06)
    assert row["dead_cov_frac"] == pytest.approx(n_dead / dead.size, rel=0.06)
    assert row["viability_area"] == pytest.approx(n_live / (n_live + n_dead), abs=0.03)


def test_a_label_channel_counts_its_ids_and_a_mask_its_pieces():
    # Regression (r31 R31-2): touching labels are one connected piece, so 43 labels were counted as 30
    yy, xx = np.mgrid[:80, :80]
    squares = ((yy // 20) * 4 + xx // 20 + 1).astype(np.uint16)  # 16 squares, ids 1..16, no gap
    touching = np.pad(squares, 4)  # a 0 border: the background (no 0, the lowest id is it)
    some = np.where(touching <= 5, touching, 0).astype(np.uint16)  # ids 1..5: one piece
    mask = np.where(some > 0, 255, 0).astype(np.uint16)
    for method in ("cc", "watershed", "maxima", "auto"):
        got = live_dead_by_count(
            touching, some, method=method, live_is_labels=True, dead_is_labels=True
        )
        assert (got["n_live"], got["n_dead"]) == (16, 5)
        assert got["viability"] == pytest.approx(16 / 21)
    every = live_dead_by_count(
        touching, some, method="all", live_is_labels=True, dead_is_labels=True
    )
    assert [every[f"n_live_{m}"] for m in viability.COUNT_METHODS] == [16] * 3
    assert [every[f"n_dead_{m}"] for m in viability.COUNT_METHODS] == [5] * 3
    pieces = live_dead_by_count(
        touching, mask, method="cc", live_is_labels=True
    )  # Dead: a mask, a photograph
    assert pieces["n_live"] == 16 and pieces["n_dead"] == 1


def test_the_one_label_switch_of_the_library_is_refused():
    with pytest.raises(ValueError, match="live_is_labels and dead_is_labels"):
        live_dead_fractions(np.ones((8, 8)), np.ones((8, 8)), channel_is_labels=True)


def test_the_labels_switch_on_intensity_stacks_asks_whether_they_are_the_right_channels(
    monkeypatch,
):
    # Regression (r31 R31-3): intensity stacks read as labels gave dead coverage 1.0
    # and live 0.98 with only the generic note
    from fluorostats import notes

    rng = np.random.default_rng(4)
    live, dead = (rng.integers(40, 900, (96, 96)).astype(np.uint16) for _ in range(2))
    with notes.collecting() as caught:
        _measured(monkeypatch, live, dead, {"live_is_labels": True, "dead_is_labels": True})
    said = [str(w.message) for w in caught if getattr(w.message, "code", "") == "read_as_mask"]
    assert said and all("nearly every pixel is a labelled object" in s for s in said)


def test_a_label_looking_channel_is_hinted_with_its_own_switch(monkeypatch):
    # Regression (r31 N40): the hint named --channel-is-labels, which a Live/Dead run has not
    from fluorostats import notes

    with notes.collecting() as caught:
        _measured(monkeypatch, _label_channel(LIVE_CELLS), _label_channel(DEAD_CELLS), {})
    said = [str(w.message) for w in caught if getattr(w.message, "code", "") == "looks_like_labels"]
    assert any("(seg.live_is_labels)" in s for s in said)
    assert any("(seg.dead_is_labels)" in s for s in said)
    assert not any("--channel-is-labels" in s for s in said)
    # Regression (r33 synthetic N44): the board names the switch from the note's field, never its text
    switches = {w.message.fields["switch"] for w in caught if w.message.code == "looks_like_labels"}
    assert switches == {"seg.live_is_labels", "seg.dead_is_labels"}


def test_a_mask_note_names_the_file_it_is_about(monkeypatch):
    # Regression (r29 N36): the note named no file, so six files with one text counted as one
    from pathlib import Path

    from fluorostats import notes

    vol = np.stack([_label_channel(LIVE_CELLS), _label_channel(DEAD_CELLS)])[:, None]
    meta = {
        "voxel_size_um": (1.0, 0.5, 0.5),
        "voxel_size_source": "z:file,y:file,x:file",
        "channel_names": ["Calcein", "PI"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    cfg = {
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 5, "live_is_labels": True, "dead_is_labels": True},
        "count_method": "cc",
    }
    with notes.collecting() as caught:
        for name in ("Ctrl/a.tif", "Ctrl/b.tif"):
            viability_batch.analyse_stack(Path(name), cfg)
    said = [str(w.message) for w in caught if getattr(w.message, "code", "") == "read_as_mask"]
    assert {s.split(": ")[0] for s in said} == {"Ctrl/a.tif", "Ctrl/b.tif"}


def test_depth_profile_reveals_gradient():
    live = _stack_with_depth_gradient()
    prof = viability_depth_profile(live)["live_by_z"]
    assert prof[:10].mean() > 0.5  # shallow slices have signal
    assert prof[10:].mean() == pytest.approx(0.0, abs=1e-6)  # deep empty


def test_depth_profile_with_dead_channel_returns_viability_by_z():
    live = np.zeros((4, 10, 10), np.float32)
    live[:, :5, :] = 100
    dead = np.zeros((4, 10, 10), np.float32)
    dead[:, 5:, :] = 100
    out = viability_depth_profile(live, dead)
    assert "dead_by_z" in out and "viability_by_z" in out
    # Equal live/dead area per slice -> viability ~0.5 on every slice
    assert np.allclose(out["viability_by_z"], 0.5, atol=0.05)


def test_2d_overestimates_vs_3d():
    live = _stack_with_depth_gradient()
    r = viability_2d_vs_3d(live)
    # MIP collapses depth -> looks fully covered; 3D fraction is ~half
    assert r["live_fraction_mip"] > r["live_fraction_3d"]
    assert r["overestimate_mip"] > 1.5


def test_attenuation_correct_equalises_slice_means():
    vol = np.ones((5, 8, 8), np.float32)
    for z in range(5):
        vol[z] *= 1.0 - 0.15 * z  # simulated depth decay
    corr = attenuation_correct(vol)
    means = corr.reshape(5, -1).mean(axis=1)
    assert np.allclose(means, means[0], rtol=1e-4)  # all slices equalised
    assert not np.shares_memory(corr, vol)


def test_accepts_premasked_input():
    mask = np.zeros((4, 10, 10), bool)
    mask[:, :5, :] = True
    r = live_dead_fractions(None, live_mask=mask)
    assert r["live_fraction"] == pytest.approx(0.5, abs=0.01)


def _two_channel_stack():
    live = np.zeros((4, 40, 40), np.float32)
    dead = np.zeros((4, 40, 40), np.float32)
    # a handful of bright blobs per channel
    for y, x in [(10, 10), (10, 30), (30, 10)]:
        live[:, y - 3 : y + 3, x - 3 : x + 3] = 200.0
    dead[:, 30 - 3 : 30 + 3, 30 - 3 : 30 + 3] = 200.0
    return live, dead


def test_choose_count_method_returns_regime():
    live, _ = _two_channel_stack()
    out = viability.choose_count_method(live)
    assert out["method"] in {"cc", "maxima"}
    assert {"snr", "crowding", "n_cc", "smooth_sigma", "reason"} <= set(out)


def test_choose_count_method_no_cells():
    out = viability.choose_count_method(np.zeros((3, 20, 20), np.float32))
    assert out["method"] == "cc"
    assert out["n_cc"] == 0


def test_live_dead_by_count_method_all_reports_consensus():
    live, dead = _two_channel_stack()
    out = viability.live_dead_by_count(live, dead, method="all")
    per = [out[f"viability_{m}"] for m in viability.COUNT_METHODS]
    per = [v for v in per if v == v]  # methods that found cells
    assert out["consensus"] == np.median(per)
    assert out["spread"] == max(per) - min(per)
    assert out["viability"] == out["consensus"]
    assert out["method_live"] == out["method_dead"] == ""


def test_method_all_spread_is_nan_when_one_method_gives_a_viability(monkeypatch):
    # Regression: with one finite per-method viability the spread was 0.0 ("all
    # methods agree"), not NaN like the other modes' "one method ran".
    live, dead = _two_channel_stack()
    for m in viability.COUNT_METHODS[1:]:
        nothing = viability._Counter(lambda *args: 0, smoothed=False)  # finds nothing
        monkeypatch.setitem(viability._COUNTERS, m, nothing)
    out = viability.live_dead_by_count(live, dead, method="all")
    first = viability.COUNT_METHODS[0]
    assert out["consensus"] == out[f"viability_{first}"] and np.isnan(out["spread"])


def test_live_dead_by_count_auto_reports_reasoning():
    live, dead = _two_channel_stack()
    out = viability.live_dead_by_count(live, dead, method="auto")
    assert "method_live" in out and "reason_live" in out


def test_attenuation_correct_first_reference():
    vol = np.ones((4, 8, 8), np.float32)
    vol[0] *= 4.0  # bright top slice
    out = viability.attenuation_correct(vol, reference="first")
    # every slice scaled so its mean matches slice 0's mean
    means = out.mean(axis=(1, 2))
    assert np.allclose(means, means[0])


def test_attenuation_correct_mean_reference():
    vol = np.ones((3, 8, 8), np.float32)
    vol[1] *= 2.0
    out = viability.attenuation_correct(vol, reference="mean")
    assert out.shape == vol.shape


def test_viability_choose_count_method_regimes():
    size, z = 96, 3
    yy, xx = np.mgrid[0:size, 0:size]
    # clean + crowded -> maxima
    clean = np.full((z, size, size), 5.0, np.float32)
    for cy in range(12, size - 12, 8):
        for cx in range(12, size - 12, 8):
            clean[z // 2] += 5000 * np.exp(-((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * 2.0**2))
    assert viability.choose_count_method(clean, method="otsu", min_size=3)["method"] in {
        "maxima",
        "cc",
    }
    # low SNR -> cc
    noisy = np.random.default_rng(0).normal(100, 90, (z, size, size)).astype(np.float32)
    noisy[z // 2, 40:56, 40:56] += 120
    assert viability.choose_count_method(noisy, method="otsu", min_size=3)["method"] == "cc"
    # no cells -> cc
    assert (
        viability.choose_count_method(
            np.zeros((z, size, size), np.float32), method="otsu", min_size=3
        )["method"]
        == "cc"
    )


# ---------------------------------------------------------------------------
# viability.py:112 — choose_count_method "maxima" branch (clean + crowded)
# ---------------------------------------------------------------------------
def test_choose_count_method_maxima_branch():
    # Bright continuous bars on a near-zero, low-noise background: each bar is a
    # single connected component (CC merges the ridge) but carries periodic
    # bright bumps that the peak finder resolves separately -> high SNR and
    # peaks/CC > 1.5, which selects "maxima".
    h = w = 160
    img = np.zeros((h, w), dtype=float)
    yy, xx = np.mgrid[0:h, 0:w]
    rng = np.random.default_rng(2)
    for row in range(20, h - 20, 30):
        img += 3000.0 * np.exp(-((yy - row) ** 2) / (2 * 2.0**2))  # continuous bar
        for cx in range(15, w - 15, 12):
            img += 5000.0 * np.exp(-(((yy - row) ** 2 + (xx - cx) ** 2) / (2 * 1.2**2)))
    img += rng.normal(0, 0.5, size=img.shape)  # tiny noise -> high SNR
    img = np.clip(img, 0, None)
    out = viability.choose_count_method(img)
    assert out["method"] == "maxima"
    assert out["snr"] >= 8.0
    assert out["crowding"] > 1.5


@pytest.mark.parametrize("n_live,n_dead,expected", [(3, 1, 0.75), (0, 4, 0.0), (5, 0, 1.0)])
def test_live_ratio(n_live, n_dead, expected):
    assert viability.live_ratio(n_live, n_dead) == expected


def test_live_ratio_is_nan_with_nothing_to_count():
    assert np.isnan(viability.live_ratio(0, 0))


def test_attenuation_correct_rejects_unknown_reference():
    with pytest.raises(ValueError, match="'max', 'first', 'mean'"):
        attenuation_correct(np.ones((3, 4, 4)), reference="median")


def test_count_method_error_lists_the_registry():
    live = np.zeros((20, 20))
    with pytest.raises(ValueError, match="'cc', 'watershed', 'maxima'"):
        live_dead_by_count(live, live, method="bogus")
    assert viability.COUNT_METHODS == ("cc", "watershed", "maxima")


def test_count_threshold_method_is_passed_to_segmentation():
    """`threshold` picks the binarize method for counting; `method` stays the count mode."""
    from fluorostats.objects import label_3d
    from fluorostats.segment import binarize

    live, dead = _two_channel_dots(12, 5)
    out = live_dead_by_count(live, dead, method="cc", threshold="li")
    assert out["n_live"] == label_3d(binarize(live, method="li", min_size=5), min_size=5)[1]
    assert out["n_dead"] == label_3d(binarize(dead, method="li", min_size=5), min_size=5)[1]


def test_count_all_has_the_same_top_level_keys():
    """method="all" returns n_live/n_dead/viability like every other mode (NaN counts:
    there is no single count), plus its per-method detail."""
    live, dead = _two_channel_dots(12, 5)
    out = live_dead_by_count(live, dead, method="all")
    assert {"n_live", "n_dead", "viability"} <= set(out)
    assert np.isnan(out["n_live"]) and np.isnan(out["n_dead"])
    assert out["viability"] == out["consensus"]


def test_regime_without_cells_is_nan_not_zero():
    # Nothing segmented: SNR, crowding and radius were never measured -> NaN.
    out = viability.choose_count_method(np.zeros((16, 16), np.float32))
    assert out["n_cc"] == 0 and out["method"] == "cc"
    assert np.isnan(out["snr"]) and np.isnan(out["crowding"]) and np.isnan(out["radius"])


_FLAT_KEYS = {
    "n_live",
    "n_dead",
    "viability",
    "consensus",
    "spread",
    "method_live",
    "method_dead",
    "reason_live",
    "reason_dead",
    *(f"{k}_{m}" for m in viability.COUNT_METHODS for k in ("n_live", "n_dead", "viability")),
}


@pytest.mark.parametrize("method", ["all", "auto", *viability.COUNT_METHODS])
def test_live_dead_by_count_has_one_flat_contract(method):
    # Every mode returns the same flat keys of scalars/strings (MOD-5); what a mode
    # did not compute is NaN or "".
    live, dead = _two_channel_dots(12, 5)
    out = live_dead_by_count(live, dead, method=method)
    assert set(out) == _FLAT_KEYS  # no nested `by_method` (removed), even for "all"
    assert all(isinstance(v, (int, float, str, np.integer, np.floating)) for v in out.values())
    # every mode says why it counted as it did, so a run's Checks table never shows a blank
    assert out["reason_live"] and out["reason_dead"]
    if method in viability.COUNT_METHODS:
        assert out["reason_live"] == f"{viability.COUNT_METHOD_WORDS[method]}, as the run asked"
    if method in viability.COUNT_METHODS:
        assert (out["method_live"], out["method_dead"]) == (method, method)
        assert out[f"n_live_{method}"] == out["n_live"]
        assert out[f"viability_{method}"] == out["viability"] == out["consensus"]
        assert np.isnan(out["spread"])  # one method: no spread
        others = [m for m in viability.COUNT_METHODS if m != method]
        assert all(np.isnan(out[f"n_live_{m}"]) for m in others)


def test_live_dead_by_count_auto_fills_the_chosen_methods_columns():
    live, dead = _two_channel_dots(12, 5)
    out = live_dead_by_count(live, dead, method="auto")
    ml, md = out["method_live"], out["method_dead"]
    assert out[f"n_live_{ml}"] == out["n_live"] and out[f"n_dead_{md}"] == out["n_dead"]
    assert out["reason_live"] and out["reason_dead"]
    assert out["consensus"] == out["viability"] and np.isnan(out["spread"])


@pytest.mark.parametrize(
    "names,expected",
    [
        (["Calcein AM", "PI"], (0, 1)),
        (["Propidium iodide", "Alexa Fluor 488"], (1, 0)),
        (["DAPI", "FITC", "EthD-1"], (1, 2)),
        (["Ethidium homodimer", "Calcein"], (1, 0)),
        # how microscopes name channels by default: laser line, colour, the role itself
        (["488 nm", "561 nm"], (0, 1)),
        (["Ex561/Em610", "Ex488/Em520"], (1, 0)),
        (["Green", "Red"], (0, 1)),
        (["Live", "Dead"], (0, 1)),
        (["SYTOX Green", "DRAQ7", "Calcein-AM"], (2, 0)),  # a dye's name outranks its colour
        (["Calcein Red-Orange", "SYTOX Blue"], (0, 1)),
        (["FITC", "TRITC"], (0, 1)),
        (["Fluorescein", "Ethidium homodimer"], (0, 1)),
        (["Calcein", "SYTOX Orange"], (0, 1)),
        (["Calcein AM", "7-AAD"], (0, 1)),
        (["AF488", "DRAQ7"], (0, 1)),
        (["CF488A", "Texas Red"], (0, 1)),
        (["TO-PRO-3", "Calcein"], (1, 0)),
        (["Hoechst", "CellTracker Green", "640 nm"], (1, 2)),
    ],
)
def test_live_dead_channels_from_dye_names(names, expected):
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert viability.live_dead_channels(names) == expected


def test_live_dead_channels_explicit_and_fallback():
    assert viability.live_dead_channels(["PI", "Calcein"], live=0, dead=1) == (0, 1)
    with pytest.warns(RuntimeWarning, match="no channel name identifies the live"):
        assert viability.live_dead_channels(["Ch1", "AF647"], dead=1) == (0, 1)
    with pytest.warns(RuntimeWarning, match="dead channel"):
        assert viability.live_dead_channels(["Ch1", "Ch2"], live=0) == (0, 1)
    with pytest.raises(ValueError, match="both channel 1"):
        viability.live_dead_channels(["Ch1", "Calcein"], live=1, dead=1)
    with pytest.raises(ValueError, match="has 2 channels.*set live_channel and dead_channel"):
        viability.live_dead_channels(["a", "b"], live=0, dead=2)


@pytest.mark.parametrize("names", [["Ch1", "FITC"], ["PI", "Ch2"]])
def test_live_dead_channels_guess_takes_the_channel_left_over(names):
    """One dye recognised: the other role takes the remaining channel (with the
    positional-guess warning) instead of colliding with the recognised one."""
    with pytest.warns(RuntimeWarning, match="by position"):
        assert viability.live_dead_channels(names) == (1, 0)


@pytest.mark.parametrize(
    "names, expected",
    [
        # reporters mark cells whatever their state: by position, with a note
        (["GFP", "Ethidium homodimer"], (0, 1)),
        (["EGFP", "mCherry"], (0, 1)),
        # a nuclear stain or transmitted light is never guessed while a stain is free
        (["DAPI", "Alexa Fluor 488", "Cy3", "Cy5", "SiR-actin", "Brightfield"], (1, 2)),
        (["Brightfield", "Ch2", "Ch3"], (1, 2)),
    ],
)
def test_live_dead_channels_guess_by_role(names, expected):
    with pytest.warns(RuntimeWarning, match="by position"):
        assert viability.live_dead_channels(names) == expected
    assert viability.channel_note(names).startswith("no channel name shows a")


def test_live_dead_channels_one_channel_has_no_dead_channel():
    # Regression (r19 newlab NL9): it warned "using channel 1" and then failed on "1 channels"
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        with pytest.raises(
            ValueError,
            match=r"^the file has one channel \['Calcein'\]; Live/Dead needs a live and a dead channel: use a stack that holds both stains$",
        ):
            viability.live_dead_channels(["Calcein"])
        with pytest.raises(ValueError, match="has one channel"):
            viability.live_dead_channels(["Calcein"], live=0, dead=1)


@pytest.mark.parametrize(
    "names, expected",
    [
        # the dead guess skips the nuclear stain and lands on the next channel
        (["DAPI", "AF488", "Cy3", "Cy5", "SiR-actin", "Brightfield"], (1, 2)),
        (["Hoechst 33342", "Cy3", "GFP"], (1, 2)),  # GFP is a reporter, no live dye
        (["BF", "Ch2", "Ch3"], (1, 2)),
    ],
)
def test_live_dead_guesses_never_take_a_nuclear_stain_or_transmitted_light(names, expected):
    with pytest.warns(RuntimeWarning, match="by position"):
        assert viability.live_dead_channels(names) == expected


@pytest.mark.parametrize(
    "names, live, dead, role",
    [
        # correctness-r9 5.4: only a nuclear stain is left for the dead guess: asked, never taken
        (["DAPI", "Alexa Fluor 647"], None, None, "dead"),
        (["Hoechst 33342", "mCherry"], None, None, "dead"),
        (["DAPI", "FITC"], None, None, "dead"),
        (["DAPI", "AF647"], None, 1, "live"),
        (["Brightfield", "PI"], None, None, "live"),
        (["Phalloidin-488", "Ki-67 (561)"], None, None, "live"),  # fixed-cell stains
    ],
)
def test_live_dead_channels_asks_when_only_a_nuclear_stain_is_left(names, live, dead, role):
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        with pytest.raises(ValueError, match=f"set {role}_channel to choose it"):
            viability.live_dead_channels(names, live, dead)


@pytest.mark.parametrize(
    "names, live, dead, guessed",
    [
        (["488 nm", "561 nm"], None, None, {"live": "488 nm", "dead": "561 nm"}),
        (["Green", "Red"], None, None, {"live": "Green", "dead": "Red"}),
        (["Calcein", "561 nm"], None, None, {"dead": "561 nm"}),
        (["Calcein", "561 nm"], None, 1, {}),  # a given index is the user's word
        (["SYTOX Green", "Calcein-AM"], None, None, {}),  # dye names
        (["Alexa Fluor 488", "PI"], None, None, {}),
        (["DAPI", "Ch2"], None, None, {}),  # no name shows a role: channel_note's
        # P9: a fixed-cell stain is no live dye for its laser line; the next channel is
        (["Phalloidin-488", "488 nm", "PI"], None, None, {"live": "488 nm"}),
    ],
)
def test_a_role_named_only_by_a_laser_line_or_colour_is_a_guess(names, live, dead, guessed):
    assert viability.imaged_as_only(names, live, dead) == guessed


def test_live_dead_channels_rejects_negative_indices():
    with pytest.raises(ValueError, match="negative"):
        viability.live_dead_channels(["a", "b"], live=-1, dead=1)


def test_live_dead_channels_positional_dead_guess_stays_channel_1():
    with pytest.warns(RuntimeWarning, match="dead channel"):
        assert viability.live_dead_channels(["DAPI", "Ch2", "FITC"]) == (2, 1)


def _monolayer(thick=1):
    """8-slice stack with four bright cells spanning ``thick`` slices."""
    rng = np.random.default_rng(0)
    yy, xx = np.mgrid[:96, :96]
    v = rng.normal(10, 2, (8, 96, 96))
    for cy, cx in [(20, 20), (50, 60), (70, 30), (30, 75)]:
        v[2 : 2 + thick][:, (yy - cy) ** 2 + (xx - cx) ** 2 <= 36] += 100
    return v


def test_viability_2d_vs_3d_disk_opening_keeps_a_monolayer():
    """opening="disk" keeps cells thinner than 3 slices that "ball" erases."""
    r = viability.viability_2d_vs_3d(_monolayer(), opening="disk")
    assert r["live_fraction_3d"] > 0
    assert r["overestimate_mip"] == pytest.approx(8.0, rel=0.05)  # 1 of 8 slices


@pytest.mark.parametrize("thick", [1, 2])
def test_viability_2d_vs_3d_warns_when_the_ball_opening_erases_every_cell(thick):
    with pytest.warns(RuntimeWarning, match='opening="disk"'):
        r = viability.viability_2d_vs_3d(_monolayer(thick))
    assert r["live_fraction_3d"] == 0.0 and np.isnan(r["overestimate_mip"])


def test_viability_2d_vs_3d_no_warning_when_cells_survive():
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert viability.viability_2d_vs_3d(_monolayer(3))["live_fraction_3d"] > 0
        assert viability.viability_2d_vs_3d(np.zeros((4, 8, 8)))["live_fraction_3d"] == 0


def test_live_only_calls_return_the_same_keys_with_nan_dead_values():
    """One key set per function (MOD-5): without a dead channel the dead readouts
    are NaN, not missing."""
    live = _monolayer(3)
    dead = _monolayer(3)[::-1]
    frac = live_dead_fractions(live)
    assert frac.keys() == live_dead_fractions(live, dead).keys()
    assert np.isnan(frac["dead_fraction"]) and np.isnan(frac["viability"])
    prof = viability_depth_profile(live)
    assert prof.keys() == viability_depth_profile(live, dead).keys()
    assert prof["dead_by_z"].shape == prof["viability_by_z"].shape == (8,)
    assert np.isnan(prof["dead_by_z"]).all() and np.isnan(prof["viability_by_z"]).all()


@pytest.mark.parametrize(
    "names, live, dead, missing",
    [
        (["Alexa Fluor 488", "PI"], None, None, None),
        (["DAPI", "Alexa Fluor 647"], None, None, "live or dead"),
        (["Calcein-AM", "Alexa Fluor 647"], None, None, "dead"),
        (["DAPI", "PI"], None, None, "live"),
        (["DAPI", "Alexa Fluor 647"], 0, 1, None),  # given indices are the user's word
        ([], None, None, "live or dead"),
    ],
)
def test_channel_note_says_which_stain_no_name_shows(names, live, dead, missing):
    # H2: a DAPI / far-red stack among Live/Dead stacks gets its channels by position;
    # the note says so, and names the channels, so the run can flag it.
    note = viability.channel_note(names, live, dead)
    if missing is None:
        assert note == ""
    else:
        assert note.startswith(f"no channel name shows a {missing} dye")
        assert (", ".join(names) or "none") in note


@pytest.mark.parametrize(
    "names, refused",
    [
        (["DAPI", "Alexa Fluor 647"], "dead"),  # the nuclear stain is left for dead
        (["Alexa Fluor 647", "DAPI"], "dead"),
        (["Brightfield", "Hoechst 33342"], "live"),  # nothing but stains no role takes
        (["Ch1", "Ch2"], None),  # taken by position: measured, with a warning
    ],
)
def test_channel_note_says_what_the_run_will_do(names, refused):
    # the note before a run matches the run: a stack refused for its channels is said
    # not to be measurable, never "taken by position"
    note = viability.channel_note(names)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            viability.live_dead_channels(names)
            measured = True
        except ValueError:
            measured = False
    assert measured == (refused is None)
    if refused:
        assert f"the channel left for {refused} is a nuclear stain" in note
        assert "cannot be measured" in note and "taken by position" not in note
    else:
        assert note.endswith("taken by position, so it may be the wrong stain")


def test_channel_note_of_a_one_channel_stack_is_unchanged():
    # refused for having one channel, not for a nuclear stain: the note is as before
    # (the run says it has one channel)
    assert viability.channel_note(["Ch1"]).endswith(
        "taken by position, so it may be the wrong stain"
    )


def test_shortcut_viability_refuses_without_a_dead_channel_or_mask():
    # Regression (cycle engine #4): a bare AssertionError (and binarize(None) under -O).
    live = np.zeros((3, 8, 8))
    with pytest.raises(ValueError, match="needs the dead channel or dead_mask"):
        viability.shortcut_viability(live)
    with pytest.raises(ValueError, match="pass the channel or its mask"):
        viability._mask(None)


def _stacked_cells(centres_z, nz=12, size=40):
    """Gaussian cells at the centre of the field, at the slices ``centres_z``."""
    zz, yy, xx = np.mgrid[:nz, :size, :size]
    vol = np.zeros((nz, size, size))
    for cz in centres_z:
        r2 = ((yy - 20) ** 2 + (xx - 20) ** 2) / 50
        vol += 1000 * np.exp(-((zz - cz) ** 2) / (2 * 0.6**2) - r2)
    return vol + 10


def test_counting_uses_the_voxel_size_of_each_axis():
    """gen-engine S9: at 0.6 µm xy / 5 µm z, two cells 10 µm apart in z are 2 slices apart:
    a 3-voxel spacing on every axis (15 µm in z) merged them into one. (Each cell is one
    slice thick, so the masks are opened per slice.)"""
    live, dead = _stacked_cells([4, 6]), _stacked_cells([5])
    kw = {"method": "maxima", "min_distance": 3, "opening": "disk"}
    assert live_dead_by_count(live, dead, **kw)["n_live"] == 1
    got = live_dead_by_count(live, dead, sampling=(5.0, 0.6, 0.6), **kw)
    assert got["n_live"] == 2 and got["viability"] == pytest.approx(2 / 3)


def test_isotropic_sampling_counts_as_before():
    live, dead = _stacked_cells([3, 8]), _stacked_cells([5])
    for method in ("all", "auto"):
        plain = live_dead_by_count(live, dead, method=method)
        same = live_dead_by_count(live, dead, method=method, sampling=(0.4, 0.4, 0.4))
        assert {k: v for k, v in plain.items() if v == v} == {
            k: v for k, v in same.items() if v == v
        }


def test_a_mask_has_no_signal_to_noise_and_its_cells_are_counted_as_pieces():
    # a channel saved as a mask has no background noise: a ratio over zero noise is no measurement
    # (it was ~2.5e11 and could pick peak counting for a mask)
    mask = np.zeros((40, 40), np.uint8)
    for y in range(4, 36, 8):
        for x in range(4, 36, 8):
            mask[y : y + 5, x : x + 5] = 255
    out = viability.choose_count_method(mask)
    assert np.isnan(out["snr"])
    assert out["method"] == "cc" and "no background noise" in out["reason"]

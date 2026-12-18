"""The viability driver's opt-in figures and 2D-shortcut readouts: off by default (the
tables are unchanged), and when asked, a live/dead projection per stack and a box plot
per compared measure, and each stack's live fraction from a single slice beside its MIP
and 3D values."""

import json

import numpy as np
import pandas as pd
import pytest

from fluorostats import report, viability, viability_batch, viability_figures
from fluorostats.pubfig import scalebar_length
from viability_data import two_group_manifest as _manifest


def _with(tmp_path, **extra):
    mp = _manifest(tmp_path)
    m = json.loads(mp.read_text())
    m.update(extra, seg={"method": "otsu", "min_size": 5, "opening": "disk"})
    mp.write_text(json.dumps(m))
    return mp


def test_defaults_write_no_figures_and_no_new_columns(tmp_path):
    out = viability_batch.run(_with(tmp_path))
    assert not (out / "figures").exists()
    columns = pd.read_csv(out / "viability_per_stack.csv").columns
    assert "live_frac_midplane" not in columns and "live_frac_brightest" not in columns


def test_figures_draw_each_stack_and_each_compared_measure(tmp_path):
    out = viability_batch.run(_with(tmp_path, figures=True))
    names = sorted(p.name for p in (out / "figures").iterdir())
    stacks = [
        f"{g}_{s}_livedead.png"
        for g, seeds in (("dense", (4, 5, 6)), ("sparse", (1, 2, 3)))
        for s in seeds
    ]
    boxes = [f"{m}_box.png" for m in viability_batch.FIGURE_METRICS]
    assert names == sorted(stacks + boxes)
    config = json.loads((out / "run_config.json").read_text())
    assert len(config["figures"]) == len(names)
    # each stack figure's stem names the label it was drawn from, for the figures' captions
    assert config["figure_labels"]["dense_4_livedead"] == "dense #4"
    assert len(config["figure_labels"]) == len(stacks)
    # a rerun without figures removes them: an earlier run's figures never sit beside new tables
    viability_batch.run(_with(tmp_path))
    assert not any((out / "figures").glob("*.png"))


def test_box_plots_draw_each_condition_in_its_manifest_colour(tmp_path, monkeypatch):
    """A group's ``color`` (the interface gives every condition its own) colours its box;
    with none, the board's colours (no colour given)."""
    from fluorostats import plots

    seen = []
    real = plots.boxplot_by_condition
    monkeypatch.setattr(
        plots, "boxplot_by_condition", lambda *a, **kw: seen.append(kw["palette"]) or real(*a, **kw)
    )
    mp = _with(tmp_path, figures=True)
    m = json.loads(mp.read_text())
    m["groups"][0]["color"] = "#112233"
    mp.write_text(json.dumps(m))
    viability_batch.run(mp)
    assert seen[-1] == {m["groups"][0]["name"]: "#112233"}
    viability_batch.run(_with(tmp_path, figures=True))
    assert not seen[-1]
    m["groups"][0]["color"] = "not a colour"
    mp.write_text(json.dumps(m))
    with pytest.raises(ValueError, match="is not a matplotlib colour"):
        viability_batch.run(mp)


def test_2d_shortcuts_are_the_slices_of_the_3d_live_mask(tmp_path):
    out = viability_batch.run(_with(tmp_path, shortcuts_2d=True))
    rows = pd.read_csv(out / "viability_per_stack.csv")
    stack = np.load(tmp_path / "dense_4.npy")
    seg = {"method": "otsu", "min_size": 5, "opening": "disk"}
    ref = viability.shortcut_fractions(stack[0], **seg)
    row = rows[rows["stack"] == "dense #4"].iloc[0]
    assert row["live_frac_midplane"] == pytest.approx(ref["live_fraction_midplane"])
    assert row["live_frac_brightest"] == pytest.approx(ref["live_fraction_brightest"])
    # the blobs sit in the middle slice: it is both the mid-plane and the brightest slice
    assert ref["live_fraction_midplane"] == ref["live_fraction_brightest"] > 0


def test_shortcut_fractions_by_hand():
    live = np.zeros((3, 10, 10), np.float32)
    live[0, :5, :5] = 100  # the brightest slice: 25 of 100 pixels
    live[1, :2, :2] = 50  # the mid-plane: 4 of 100
    mask = live > 0
    got = viability.shortcut_fractions(live, live_mask=mask)
    assert got == {"live_fraction_midplane": 0.04, "live_fraction_brightest": 0.25}


def test_shortcut_viability_by_hand():
    """Viability, live / (live + dead), as each 2D reduction of the 3D masks reads it."""
    live = np.zeros((3, 10, 10), bool)
    dead = np.zeros((3, 10, 10), bool)
    live[0, :5, :5] = True  # 25 live; the brightest slice
    dead[0, 5:, 5:8] = True  # 15 dead
    live[1, :2, :2] = True  # the mid-plane: 4 live
    dead[1, 8:, :] = True  # 20 dead
    dead[2, :1, :] = True  # 10 dead, no live
    signal = live * np.array([100, 50, 1])[:, None, None]
    got = viability.shortcut_viability(signal, live_mask=live, dead_mask=dead)
    assert got["viability_3d"] == pytest.approx(29 / (29 + 45))
    # the projections: live 25 pixels (the 2x2 sits inside), dead 15 + 20 + 10 minus overlaps
    dead_mip = dead.max(0).sum()
    assert got["viability_mip"] == pytest.approx(25 / (25 + dead_mip))
    assert got["viability_midplane"] == pytest.approx(4 / 24)
    assert got["viability_brightest"] == pytest.approx(25 / 40)
    assert got["viability_mean_slices"] == pytest.approx((25 / 40 + 4 / 24 + 0) / 3)
    empty = viability.shortcut_viability(signal, live_mask=live & False, dead_mask=dead & False)
    assert all(np.isnan(v) for v in empty.values())


def test_2d_shortcuts_write_viability_by_each_reduction(tmp_path):
    out = viability_batch.run(_with(tmp_path, shortcuts_2d=True))
    rows = pd.read_csv(out / "viability_per_stack.csv")
    cols = [f"viability_{r}" for r in ("3d", "mip", "midplane", "brightest", "mean_slices")]
    assert set(cols) <= set(rows.columns)
    stack = np.load(tmp_path / "dense_4.npy")
    seg = {"method": "otsu", "min_size": 5, "opening": "disk"}
    ref = viability.shortcut_viability(stack[0], stack[1], **seg)
    row = rows[rows["stack"] == "dense #4"].iloc[0]
    for c in cols:
        assert row[c] == pytest.approx(ref[c], nan_ok=True)
    plain = pd.read_csv(viability_batch.run(_with(tmp_path)) / "viability_per_stack.csv")
    assert not set(cols) & set(plain.columns)


@pytest.mark.parametrize("key", ["figures", "shortcuts_2d"])
def test_the_options_must_be_true_or_false(tmp_path, key):
    with pytest.raises(ValueError, match=f"{key} must be true or false"):
        viability_batch.run(_with(tmp_path, **{key: "yes"}))


def test_a_stack_figure_is_the_image_alone_with_a_scale_bar(tmp_path):
    # aesthetic 11 / cells A6: no title, no frame, native pixels at the box plots' dpi, a scale bar
    import imageio.v3 as iio

    from fluorostats.pubfig import EXPORT_DPI
    from PIL import Image

    rng = np.random.default_rng(0)
    live, dead = rng.random((3, 64, 96)), rng.random((3, 64, 96))
    path = tmp_path / "s.png"
    viability_figures.livedead_figure(live, dead, str(path), 0.65)
    assert iio.imread(path).shape[:2] == (64, 96)
    assert round(Image.open(path).info["dpi"][0]) == EXPORT_DPI  # the box plots' too
    assert scalebar_length(96 * 0.65, 0.2) == 10.0
    assert scalebar_length(1024 * 1.24, 0.2) == 200.0
    assert scalebar_length(800.0, 0.2) == 100.0
    viability_figures.livedead_figure(live, dead, str(tmp_path / "u.png"), None)  # uncalibrated
    assert (tmp_path / "u.png").is_file()


def test_stack_figure_names_say_the_condition_once_and_never_collide():
    # P45: "Staurosporine_1_M_Staurosporine_1_M_1"; names in other scripts became one stem
    stems = report.figure_stems(
        [
            ("Staurosporine 1 µM", "Staurosporine 1 µM 1"),
            ("Day 1", "S1"),
            ("Day 2", "S1"),
            ("処理群", "処理群 1"),
            ("対照组", "対照组 1"),
        ],
        "_livedead",
    )
    assert stems == [
        "Staurosporine_1_uM_1_livedead",
        "Day_1_S1_livedead",
        "Day_2_S1_livedead",
        "1_livedead",
        "1_livedead_2",
    ]


def test_stack_figures_are_named_as_the_run_names_its_samples():
    # r15 Live/Dead A-a: "Day_1_Gel_1_day_1_livedead" for the sample the run calls "Gel 1 day (1)"
    stems = report.figure_stems(
        [("Day 1", "Gel 1 day (1)"), ("Day 5", "Gel 5 days (1)")], "_livedead"
    )
    assert stems == ["Gel_1_day_1_livedead", "Gel_5_days_1_livedead"]


def test_a_stack_figure_named_as_its_sample_carries_its_condition_once():
    # r31 real-data A-a: the sample "Gel 1 day (1)" of the condition "Gel 1 day" is
    # "Gel_1_day_1_livedead", the condition once, whether or not the labels are unique
    jobs = [("Gel 1 day", "Gel 1 day (1)"), ("Gel 5 days", "Gel 5 days (2)")]
    assert report.figure_stems(jobs, "_livedead") == [
        "Gel_1_day_1_livedead",
        "Gel_5_days_2_livedead",
    ]
    repeated = report.figure_stems([*jobs, ("Gel 1 day", "Gel 1 day (1)")], "_livedead")
    assert repeated == ["Gel_1_day_1_livedead", "Gel_5_days_2_livedead", "Gel_1_day_1_livedead_2"]


def test_a_runs_stack_figures_share_one_range_per_channel(tmp_path, monkeypatch):
    # aes A2: each figure over its own range washed a sparse stack out; one run, one range
    seen = []
    real = viability_figures.livedead_figure
    monkeypatch.setattr(
        viability_figures, "livedead_figure", lambda *a: seen.append(a[4]) or real(*a)
    )
    viability_batch.run(_with(tmp_path, figures=True))
    assert len(seen) == 6 and len(set(seen)) == 1
    (live_lo, live_hi), (dead_lo, dead_hi) = seen[0]
    assert live_lo <= live_hi and dead_lo <= dead_hi


def test_box_plots_are_of_the_compared_measures_and_the_switched_on_family_prints_apart(
    tmp_path, capsys
):
    # walk-4 N16/N17: an untested measure drawn, the tested dead coverage not; the dead
    # coverage printed under the main family's BH heading though tested on its own
    assert viability_batch.FIGURE_METRICS == (
        *viability_batch.CONTRAST_METRICS,
        *viability_batch.SECONDARY_METRICS,
    )
    viability_batch.run(_with(tmp_path))
    printed = capsys.readouterr().out
    # r15 paper N26: the built-in dead coverage is the secondary measure, never "switched on"
    assert "Switched-on" not in printed
    main, apart = printed.split("=== Secondary measure, tested separately; correction: ")
    assert "Mann–Whitney U" in main and "dead_cov_frac" not in main.split("===")[-1]
    assert apart.startswith("none (single test; q = p) ===") and "dead_cov_frac" in apart


def test_a_scale_bar_is_one_share_of_the_image_wide_whatever_its_pixels(monkeypatch, tmp_path):
    # aes N21: a 1024-pixel image's "100 µm" was smaller than an 800-pixel one's
    from fluorostats import pubfig

    sizes = []
    real = pubfig.scalebar
    monkeypatch.setattr(pubfig, "scalebar", lambda *a, **kw: sizes.append(kw) or real(*a, **kw))
    for n in (800, 1024):
        live = np.zeros((1, 8, n))
        viability_figures.livedead_figure(live, live, str(tmp_path / f"{n}.png"), 0.5)
    share = [kw["fontsize"] / (n / pubfig.EXPORT_DPI * 72) for kw, n in zip(sizes, (800, 1024))]
    assert share[0] == pytest.approx(share[1]) == viability_figures.BAR_LABEL_SHARE
    assert sizes[1]["lw"] > sizes[0]["lw"]

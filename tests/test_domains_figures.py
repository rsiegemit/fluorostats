"""Tests for fluorostats.domains_figures: the QC overlay reads at the size it is shown."""

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

from fluorostats import domains_figures  # noqa: E402
from fluorostats.domains import DomainSegmentation  # noqa: E402


def _seg(shape=(12, 40, 40)):
    labels = np.zeros(shape, int)
    labels[2:8, 10:20, 10:20] = 1
    depleted = np.zeros(shape, bool)
    depleted[:, 30:35, 30:35] = True
    usable = np.ones(shape, bool)
    zeros = np.zeros(shape)
    return DomainSegmentation(
        labels, depleted, ~usable, usable, usable, zeros, zeros, (2.0, 1.0, 1.0)
    )


def test_the_qc_overlay_names_its_marks_plainly_in_type_that_reads(tmp_path, monkeypatch):
    # "domains (magenta), depleted (cyan)" named one analysis three ways, in 9 pt
    # type on a 17-inch strip the Figures tab shows a third of its size
    kept = []
    monkeypatch.setattr(domains_figures, "save_figure", lambda fig, outs, **k: kept.append(fig))
    volume = np.random.default_rng(0).random((12, 40, 40))
    domains_figures._qc_figure("Sample A", volume, _seg(), tmp_path / "qc.png")
    fig = kept[0]
    assert fig._suptitle.get_text() == "Sample A: bright regions (magenta), darker regions (cyan)"
    panels = [ax for ax in fig.axes if ax.get_title()]
    assert len(panels) == 4
    # two panels a row, so the figure is no wider than two of them
    assert fig.get_figwidth() <= 2 * domains_figures._QC_PANEL_IN + 0.01
    assert min(ax.title.get_fontsize() for ax in panels) >= 12
    plt.close("all")


def test_a_long_name_in_the_qc_title_wraps_to_the_figure_and_a_short_one_is_left(
    tmp_path, monkeypatch
):
    # r16 figure sweep: the QC image is saved at the figure's size (no tight crop), so a long
    # condition name in its title was cut on both sides
    kept = []
    monkeypatch.setattr(domains_figures, "save_figure", lambda fig, outs, **k: kept.append(fig))
    volume = np.random.default_rng(0).random((12, 40, 40))
    long = "Tracer ⟨4⟩ in a very long condition name that keeps going past any label width"
    for label in ("Sample A", long):
        domains_figures._qc_figure(label, volume, _seg(), tmp_path / "qc.png")
    short, wrapped = kept
    assert "\n" not in short._suptitle.get_text()
    assert wrapped._suptitle.get_text().replace("\n", " ").startswith(long)
    wrapped.canvas.draw()
    box = wrapped._suptitle.get_window_extent(wrapped.canvas.get_renderer())
    assert wrapped.bbox.x0 <= box.x0 and box.x1 <= wrapped.bbox.x1 and box.y1 <= wrapped.bbox.y1
    plt.close("all")


def test_the_3d_render_takes_a_scale_bar_that_fits_the_volume(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(domains_figures, "render_isosurface", lambda *a, **k: seen.update(k))
    monkeypatch.setattr(domains_figures, "save_figure", lambda *a, **k: None)
    domains_figures._render_figure("Sample A", _seg(), tmp_path / "r.png")  # 40 µm across
    assert seen["scalebar_um"] == 10.0
    plt.close("all")

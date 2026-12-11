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
    # dex M2: "domains (magenta), depleted (cyan)" named one analysis three ways, in 9 pt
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

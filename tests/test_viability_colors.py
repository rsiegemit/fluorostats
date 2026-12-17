"""A viability manifest's group colours: its box plots draw each condition in it, as the
GUI's screens do; without colours the plots are as before."""

import json

from fluorostats import plots, viability_batch
from viability_data import two_group_manifest as _manifest


def _boxes(monkeypatch):
    calls = []
    real = plots.boxplot_by_condition
    monkeypatch.setattr(
        plots, "boxplot_by_condition", lambda *a, **k: calls.append(k) or real(*a, **k)
    )
    return calls


def test_box_plots_draw_each_condition_in_its_group_colour(tmp_path, monkeypatch):
    calls = _boxes(monkeypatch)
    mp = _manifest(tmp_path)
    man = json.loads(mp.read_text())
    man["figures"] = True
    man["groups"][0]["color"] = "#123456"
    man["groups"][0]["control"] = True
    man["groups"][1]["color"] = "#5e5a54"  # a colour Experiment wrote by default: the board's
    mp.write_text(json.dumps(man))
    viability_batch.run(mp)
    assert calls and all(k["palette"] == {"sparse": "#123456"} for k in calls)
    assert all(k["order"] == ["sparse", "dense"] for k in calls)


def test_box_plots_without_group_colours_are_as_before(tmp_path, monkeypatch):
    calls = _boxes(monkeypatch)
    mp = _manifest(tmp_path)
    man = json.loads(mp.read_text())
    man["figures"] = True
    mp.write_text(json.dumps(man))
    viability_batch.run(mp)
    assert calls and all(not k["palette"] for k in calls)
    # written at the export resolution, as every other saved figure (cells A-p)
    from fluorostats import pubfig

    assert all(k["dpi"] == pubfig.EXPORT_DPI for k in calls)
    assert viability_batch.OUTPUT_FILES["omnibus"] == "omnibus.csv"

"""The words measures.json gives a measure (fluorostats.measures)."""

import json
import re
from pathlib import Path

from fluorostats import measures, point_patterns


def test_the_object_diameter_says_it_is_a_median_per_sample_averaged_per_condition():
    for kind, sample in (("quant3d", "stack"), ("quant2d", "image")):
        assert (
            measures.label("median_eq_diameter_um", kind)
            == f"Typical object diameter ({sample} median)"
        )
        assert "mean of its" in measures._info("median_eq_diameter_um", kind)["help"]


def test_an_area_in_pixels_is_in_square_pixels():
    table = json.loads((Path(measures.__file__).parent / "measures.json").read_text("utf-8"))
    areas = {
        key: info.get("unit")
        for key, info in table["measures"].items()
        if key.split(":")[-1].endswith("_area_px")
    }
    assert areas
    assert all(unit == "px²" for unit in areas.values()), areas


def test_a_measure_missing_for_too_few_objects_names_the_engines_minimum():
    # hardcoded r14 R5: "fewer than N objects" is point_patterns.MIN_POINTS wherever it is said
    table = json.loads((Path(measures.__file__).parent / "measures.json").read_text("utf-8"))
    counts = [
        re.search(r"fewer than (\d+) objects", info.get("missingWhy", ""))
        for info in table["measures"].values()
    ]
    found = [int(c[1]) for c in counts if c]
    assert found
    assert set(found) == {point_patterns.MIN_POINTS}


def test_a_scripts_test_column_reads_as_words_with_the_names_it_joins_apart():
    """The same words as the interface's (`metrics.humanise`): MWU as the catalog writes it,
    the joined names spaced, a name with its own capitals or fewer than three letters first kept."""
    assert measures.humanise("mwu_allBeta_vs_AlphaXY_p") == "MWU all Beta vs AlphaXY p"
    assert measures.humanise("mwu_allXY_vs_AlphaXY_p") == "MWU all XY vs AlphaXY p"
    assert measures.humanise("spearman_q_BH") == "Spearman q BH"
    assert measures.humanise("meanIntensity_mRNA") == "Mean Intensity mRNA"

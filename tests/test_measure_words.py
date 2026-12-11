"""The words measures.json gives a measure (fluorostats.measures)."""

from fluorostats import measures


def test_the_object_diameter_says_it_is_a_median_per_sample_averaged_per_condition():
    for kind, sample in (("quant3d", "stack"), ("quant2d", "image")):
        assert (
            measures.label("median_eq_diameter_um", kind)
            == f"Typical object diameter ({sample} median)"
        )
        assert "mean of its" in measures._info("median_eq_diameter_um", kind)["help"]

def test_a_fit_of_no_use_prints_zero_never_negative_zero():
    # r35 extrusion W-2: the depth run log printed R²=-0.0000 where lambda_reason said 0.00
    from fluorostats.depth_fit import r2_text

    assert (r2_text(-4.0e-8), r2_text(-4.0e-8, 4), r2_text(-0.5), r2_text(0.8765, 4)) == (
        "0.00",
        "0.0000",
        "-0.50",
        "0.8765",
    )

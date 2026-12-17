"""Which settings given in µm a file without calibration measures in pixels (`cli_units.in_pixels`)."""

from fluorostats import cli_units


def test_in_pixels_names_the_settings_set_and_the_uncalibrated_axes_they_use():
    no_z = {"voxel_size_source": "z:default,y:file,x:file"}
    bare = {"voxel_size_source": "z:default,y:default,x:default"}
    # the background radius is in-plane: a missing z-step does not touch it
    assert cli_units.in_pixels(no_z, {"bg_radius_um": 20, "min_size_um3": 0}) == ([], [])
    assert cli_units.in_pixels(no_z, {"bg_radius_um": 20, "min_size_um3": 50}) == (
        ["min_size_um3"],
        ["z"],
    )
    assert cli_units.in_pixels(bare, {"bg_radius_um": 20, "local_block_um": None}) == (
        ["bg_radius_um"],
        ["y", "x"],
    )
    calibrated = {"voxel_size_source": "z:file,y:file,x:file"}
    assert cli_units.in_pixels(calibrated, {"bg_radius_um": 20}) == ([], [])

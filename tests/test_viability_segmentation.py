"""The Live/Dead driver's segmentation: pictures and single planes, pixel sizes, settings
given in µm (size limit, local block, background radius) and the notes they give."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from fluorostats import viability_batch
from viability_data import blob_stack, one_stack_manifest, stack_cfg


@pytest.mark.parametrize("suffix", [".png", ".bmp"])
def test_a_picture_is_a_single_plane_live_dead_image(tmp_path, suffix):
    """r15-4: a PNG, JPEG or BMP failed with the reader's "Unsupported volume format"; it
    is one plane, its red, green and blue channels named by their colour."""
    import imageio.v3 as iio

    from fluorostats import notes

    img = np.zeros((64, 64, 3), np.uint8)
    img[8:20, 8:20, 1] = 220  # live: green
    img[40:52, 40:52, 0] = 220  # dead: red
    path = tmp_path / f"live{suffix}"
    iio.imwrite(path, img)
    with notes.quiet():
        row = viability_batch.analyse_stack(path, stack_cfg(live_channel=None, dead_channel=None))
    assert (row["live_channel_name"], row["dead_channel_name"], row["n_z"]) == ("Green", "Red", 1)
    assert row["live_cov_frac"] > 0 and row["dead_cov_frac"] > 0
    assert np.isnan(row["overestimate_mip"])  # one plane: no 3D reading


def test_fov_area_uses_y_and_x_pixel_sizes(monkeypatch):
    """Non-square pixels: the field of view is (dx * nx) * (dy * ny)."""
    vol = blob_stack(5, 5)[:, :, :, :80]  # ny = 96, nx = 80
    meta = {
        "voxel_size_um": (2.0, 0.5, 1.0),
        "voxel_size_source": "file",
        "channel_names": ["Ch1", "Ch2"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    row = viability_batch.analyse_stack(Path("x.npy"), stack_cfg())
    assert row["fov_mm2"] == pytest.approx((1.0 * 80) * (0.5 * 96) / 1e6)


def _cells_at(px_um, monkeypatch, cell_um=10.0, size=128):
    """A two-plane Live/Dead stack of 10 µm live and dead cells imaged at ``px_um``."""
    r = cell_um / 2 / px_um
    yy, xx = np.mgrid[:size, :size]
    vol = np.full((2, 2, size, size), 50.0, np.float32)
    for ch, centres in enumerate(([(30, 30), (30, 90), (90, 30)], [(90, 90)])):
        for cy, cx in centres:
            vol[ch, :, (yy - cy) ** 2 + (xx - cx) ** 2 <= r**2] = 2000.0
    # noise: two clean values would be a mask, read as given (`qc.read_as_mask`), not segmented
    vol += np.random.default_rng(0).normal(0, 5, vol.shape).astype(np.float32)
    meta = {
        "voxel_size_um": (5.0, px_um, px_um),
        "voxel_size_source": "z:file,y:file,x:file",
        "channel_names": ["Calcein", "PI"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))


def test_live_dead_coverage_keeps_cells_at_low_magnification(monkeypatch):
    """gen-engine M5: at 4x (2.6 µm/px) a 10 µm cell is ~12 px, under the old 32 px default,
    so every cell left the area masks and nothing said why. The default is now a size in
    µm, converted per stack and recorded; a size in pixels that drops the cells is said."""
    from fluorostats import notes

    _cells_at(2.6, monkeypatch)
    with notes.collecting() as got:
        row = viability_batch.analyse_stack(
            Path("x.npy"), stack_cfg(seg=viability_batch.DEFAULT_SEG)
        )
    assert row["min_size_px"] == 5 and row["viability_area"] == pytest.approx(0.75, abs=0.05)
    assert not [w for w in got if getattr(w.message, "code", "") == "size_limit"]
    with notes.collecting() as got:
        row = viability_batch.analyse_stack(Path("x.npy"), stack_cfg(seg={"min_size": 32}))
    said = [w.message for w in got if getattr(w.message, "code", "") == "size_limit"]
    assert row["min_size_px"] == 32 and row["live_cov_frac"] == 0
    assert said and "removed most of the live and dead signal" in str(said[0])
    # r40 HV-B: its size in the sample, for the run's words, on a calibrated stack
    assert said[0].fields["across_um"] == pytest.approx(16.6, abs=0.1)


def test_the_um_default_is_the_old_pixel_default_at_the_pixel_size_it_was_set_on(monkeypatch):
    _cells_at(1.06, monkeypatch)
    row = viability_batch.analyse_stack(Path("x.npy"), stack_cfg(seg=viability_batch.DEFAULT_SEG))
    assert row["min_size_px"] == viability_batch.viab.AREA_MIN_SIZE


def test_a_size_in_um_is_the_same_cells_at_every_pixel_size(monkeypatch):
    for px_um in (0.5, 2.6):
        _cells_at(px_um, monkeypatch)
        row = viability_batch.analyse_stack(Path("x.npy"), stack_cfg(seg={"min_diameter_um": 5.0}))
        assert row["viability_area"] == pytest.approx(0.75, abs=0.05)


def test_a_pixel_min_size_still_counts_pixels_and_an_uncalibrated_stack_keeps_the_px_default(
    monkeypatch,
):
    _cells_at(2.6, monkeypatch)
    row = viability_batch.analyse_stack(Path("x.npy"), stack_cfg(seg={"min_size": 7}))
    assert row["min_size_px"] == 7
    seg = {"min_diameter_um": 6.8}
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "z:default,y:default,x:default"}
    assert viability_batch.resolved_seg(seg, meta) == {
        "min_size": viability_batch.viab.AREA_MIN_SIZE
    }


def test_a_local_block_in_um_on_an_uncalibrated_stack_is_noted_by_its_manifest_key(monkeypatch):
    """r40 HV case 2: Live/Dead's settings in µm on a stack with no calibration are noted."""
    from fluorostats import notes

    vol = blob_stack(5, 5)
    meta = {
        "voxel_size_um": (1.0, 1.0, 1.0),
        "voxel_size_source": "z:default,y:default,x:default",
        "channel_names": ["Ch1", "Ch2"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (vol, meta))
    with notes.collecting() as got:
        viability_batch.analyse_stack(Path("x.npy"), stack_cfg(seg={"local_block_um": 10.0}))
    (said,) = [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]
    assert said.fields == {"settings": ["local_block_um"], "axes": ["z", "y", "x"]}
    assert "seg.local_block_um was measured with 1 µm per pixel and per slice" in str(said)


def test_the_size_limit_in_um_on_an_uncalibrated_stack_is_noted_as_replaced(monkeypatch):
    """r41 HV-C: the note named the radius and block but not the 6.8 µm limit, which an
    uncalibrated stack replaces by the default pixels."""
    from fluorostats import notes

    meta = {
        "voxel_size_um": (1.0, 1.0, 1.0),
        "voxel_size_source": "z:default,y:default,x:default",
        "channel_names": ["Ch1", "Ch2"],
    }
    monkeypatch.setattr(viability_batch, "load_volume_or_image", lambda p: (blob_stack(5, 5), meta))
    with notes.collecting() as got:
        viability_batch.analyse_stack(Path("x.npy"), stack_cfg(seg=viability_batch.DEFAULT_SEG))
    (said,) = [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]
    size = viability_batch.viab.AREA_MIN_SIZE
    assert said.fields == {
        "settings": ["min_diameter_um"],
        "axes": ["y", "x"],
        "diameter_um": viability_batch.viab.AREA_MIN_DIAMETER_UM,
        "size_px": size,
    }
    assert str(said).endswith(
        f"no pixel size, so the 6.8 µm size limit (seg.min_diameter_um) was replaced by the "
        f"default of {size} px; give the pixel size to measure it in the sample."
    )
    # r42 HV-E: beside a setting measured at 1 µm per pixel, the replaced limit is said apart
    with notes.collecting() as got:
        viability_batch.analyse_stack(
            Path("x.npy"), stack_cfg(seg={**viability_batch.DEFAULT_SEG, "local_block_um": 10.0})
        )
    (both,) = [w.message for w in got if getattr(w.message, "code", "") == "um_in_pixels"]
    assert (
        "so seg.local_block_um was measured with 1 µm per pixel and per slice assumed, not in the "
        f"sample, and the 6.8 µm size limit (seg.min_diameter_um) was replaced by the default of "
        f"{size} px;" in str(both)
    )


def test_a_local_block_in_um_becomes_voxels_of_the_stack_and_0_is_off():
    meta = {"voxel_size_um": (2.0, 0.5, 0.5), "voxel_size_source": ""}
    seg = {"method": "otsu", "local_block_um": 10.0}
    assert viability_batch.resolved_seg(seg, meta) == {"method": "otsu", "local_block": (5, 21, 21)}
    assert viability_batch.resolved_seg({**seg, "local_block_um": 0}, meta) == {"method": "otsu"}


def test_a_local_threshold_changes_the_live_dead_readouts(tmp_path):
    plain = viability_batch.run(one_stack_manifest(tmp_path))
    plain_row = pd.read_csv(plain / "viability_per_stack.csv").iloc[0]
    local = one_stack_manifest(
        tmp_path, seg={"local_block_um": 3.0}, output_dir=str(tmp_path / "l")
    )
    row = pd.read_csv(viability_batch.run(local) / "viability_per_stack.csv").iloc[0]
    assert row["live_cov_frac"] < plain_row["live_cov_frac"]


def test_a_background_radius_in_um_becomes_pixels_of_the_stack_and_changes_the_readouts(tmp_path):
    meta = {"voxel_size_um": (2.0, 0.5, 0.25), "voxel_size_source": ""}
    assert viability_batch.resolved_seg({"bg_radius_um": 2.0}, meta) == {"bg_radius": (4, 8)}
    assert viability_batch.resolved_seg({"bg_radius_um": 0}, meta) == {}
    plain = viability_batch.run(one_stack_manifest(tmp_path))
    plain_row = pd.read_csv(plain / "viability_per_stack.csv").iloc[0]
    hat = one_stack_manifest(tmp_path, seg={"bg_radius_um": 1.0}, output_dir=str(tmp_path / "b"))
    row = pd.read_csv(viability_batch.run(hat) / "viability_per_stack.csv").iloc[0]
    assert row["live_cov_frac"] != plain_row["live_cov_frac"]


def test_manifest_refuses_a_size_in_both_pixels_and_um(tmp_path):
    seg = {"min_size": 5, "min_diameter_um": 4.0}
    with pytest.raises(ValueError, match="seg.min_size or seg.min_diameter_um, not both"):
        viability_batch.load_manifest(one_stack_manifest(tmp_path, seg=seg))
    with pytest.raises(ValueError, match="seg.min_diameter_um must be a non-negative number"):
        viability_batch.load_manifest(one_stack_manifest(tmp_path, seg={"min_diameter_um": -1}))

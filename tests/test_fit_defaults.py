"""Defaults fitted to the stacks at hand (`fit_defaults`): one rule for the command line and
the interface, which reads it from the server (`POST /api/fit`)."""

from __future__ import annotations

import json

import numpy as np
import pytest

from fluorostats import depth, depth_batch, domains_batch, fit_defaults, io

WINDOWS = [[0, 100], [0, 200], "full"]
# the domains analysis's defaults (`domains.segment_domains`, `domains_batch.DEFAULTS`)
SIZES = {
    "min_diameter_um": 20,
    "background_sigma_um": 150,
    "split_min_distance_um": 16,
    "large_diameter_um": 50,
    "smooth_sigma_um": [5, 7.5, 7.5],
    "downsample_xy": 2,
    "enrich": 1.5,
}


def stack(z: int, dz: float, px: int = 64, um: float = 1.0) -> fit_defaults.Layout:
    return ((1, z, px, px), (dz, um, um))


def geometry(px: int, um: float) -> tuple[float, int, float]:
    return px * um, px, um


class TestWindows:
    def test_kept_when_they_lie_within_the_shallowest_stack(self):
        assert fit_defaults.fit_windows(WINDOWS, 479) is WINDOWS
        assert fit_defaults.fit_windows(WINDOWS, None) is WINDOWS
        assert fit_defaults.fit_windows(["full"], 30) == ["full"]
        assert fit_defaults.fit_windows("0-50", 30) == "0-50"

    def test_taken_from_the_depth_of_a_thinner_stack_in_tidy_values(self):
        assert fit_defaults.fit_windows(WINDOWS, 143) == [[0, 70], [0, 140], "full"]
        assert fit_defaults.fit_windows(WINDOWS, 60) == [[0, 30], [0, 60], "full"]
        assert fit_defaults.fit_windows(WINDOWS, 7) == [[0, 4], [0, 5], "full"]
        # half the depth to the nearest tidy value, the whole down to one (never past the stack)
        assert fit_defaults.fit_windows(WINDOWS, 139.2) == [[0, 70], [0, 130], "full"]
        assert fit_defaults.fit_windows(WINDOWS, 1.5) == [[0, 1], "full"]
        assert fit_defaults.fit_windows(WINDOWS, 2.5) == [[0, 1], [0, 2], "full"]
        assert fit_defaults.fit_windows(WINDOWS, 2000) is WINDOWS
        assert fit_defaults.fit_windows([[0, 3000]], 2000) == [[0, 1000], [0, 2000], "full"]

    def test_never_end_inside_the_slices_each_profile_is_normalised_to(self):
        # five 1 µm slices: 4 µm deep, normalised to its first 3 (down to 2 µm)
        tiny = stack(5, 1)
        assert fit_defaults.reference_depth_um(tiny, 3) == 2
        assert fit_defaults.fit_windows(WINDOWS, fit_defaults.stack_depth_um(tiny), 2) == [
            [0, 4],
            "full",
        ]
        assert fit_defaults.fit_windows(WINDOWS, 2, 2) == ["full"]
        assert fit_defaults.reference_depth_um(stack(1, 2), 3) == 0
        assert fit_defaults.reference_depth_um(stack(2, 2), 3) == 0

    def test_follow_the_runs_own_surface_slices(self):
        # a new user's case: 10 surface slices on 5 µm steps reach 45 µm on 60 µm stacks, so
        # 0-30 µm (inside the reference: ~1 for every sample) is never proposed
        values = {"auc_windows_um": WINDOWS, "n_surface": 10}
        fitted = fit_defaults.fitted(values, [stack(13, 5)])
        assert fitted["auc_windows_um"] == [[0, 60], "full"]
        # the default 3 slices reach 10 µm: both windows stay
        default = fit_defaults.fitted({"auc_windows_um": WINDOWS}, [stack(13, 5)])
        assert default["auc_windows_um"] == [[0, 30], [0, 60], "full"]
        # a value still being typed counts as the default
        assert fit_defaults.n_surface({"n_surface": "1"}) == depth_batch.DEFAULTS["n_surface"]
        assert fit_defaults.n_surface({"n_surface": True}) == depth_batch.DEFAULTS["n_surface"]

    def test_fit_the_shallowest_of_several_stacks_and_keep_windows_the_user_set(self):
        values = {"auc_windows_um": WINDOWS, "channel": 0}
        layouts = [stack(41, 5), stack(11, 10)]  # 200 and 100 µm deep
        assert fit_defaults.fitted(values, layouts) == {
            "auc_windows_um": [[0, 50], [0, 100], "full"],
            "channel": 0,
        }
        assert fit_defaults.fitted(values, layouts, ["auc_windows_um"]) is values
        assert fit_defaults.fitted(values, []) is values
        assert fit_defaults.fitted({"channel": 0}, layouts) == {"channel": 0}

    def test_a_stack_with_no_depth_does_not_stop_the_others_from_being_fitted(self):
        # r38 app-real N1: one single-plane stack (depth 0) left the defaults for every stack
        values = {"auc_windows_um": WINDOWS}
        fitted = fit_defaults.fitted(values, [stack(1, 5), stack(21, 5)])
        assert fitted == fit_defaults.fitted(values, [stack(21, 5)])
        assert fitted["auc_windows_um"] != WINDOWS
        assert fit_defaults.fitted(values, [stack(1, 5)]) is values  # no stack has a depth


class TestSizes:
    def test_kept_where_they_fit(self):
        assert fit_defaults.fit_sizes(SIZES, *geometry(512, 2.48)) is SIZES
        assert fit_defaults.fit_sizes({"enrich": 1.5}, *geometry(8, 0.1)) == {"enrich": 1.5}

    def test_scaled_by_one_factor_on_a_small_field_of_fine_pixels(self):
        v = fit_defaults.fit_sizes(SIZES, *geometry(128, 0.1))  # 12.8 µm field
        assert v == {
            "min_diameter_um": 0.8,
            "background_sigma_um": 3.2,  # at most a quarter of the field
            "split_min_distance_um": 0.64,
            "large_diameter_um": 2.0,
            "smooth_sigma_um": [0.2, 0.3, 0.3],
            "downsample_xy": 1,
            "enrich": 1.5,
        }

    def test_scaled_up_for_coarse_pixels_never_below_a_few_pixels(self):
        v = fit_defaults.fit_sizes(SIZES, *geometry(128, 50))  # 6.4 mm of 50 µm pixels
        assert (v["min_diameter_um"], v["background_sigma_um"], v["downsample_xy"]) == (
            400,
            1600,
            1,
        )
        assert fit_defaults.fit_sizes(SIZES, *geometry(16, 0.5))["min_diameter_um"] == 1.5

    def test_only_the_surroundings_capped_on_a_narrow_field_the_structures_fit(self):
        v = fit_defaults.fit_sizes(SIZES, *geometry(800, 0.62))
        assert (v["min_diameter_um"], v["background_sigma_um"], v["downsample_xy"]) == (20, 120, 2)

    def test_several_stacks_by_the_narrowest_field_and_coarsest_pixel_and_set_sizes_kept(self):
        layouts = [stack(10, 2, 2048, 1), stack(10, 2, 512, 2), stack(10, 2, 0, 1)]
        assert fit_defaults.fitted(SIZES, layouts) is SIZES  # 1024 µm, 512 px, 2 µm
        small = [stack(10, 5, 128, 0.1)]
        assert fit_defaults.fitted(SIZES, small)["min_diameter_um"] == 0.8
        assert fit_defaults.fitted(SIZES, small, ["min_diameter_um"]) is SIZES
        assert fit_defaults.fitted(SIZES, small, ["downsample_xy"]) is SIZES
        assert fit_defaults.fitted(SIZES, [stack(10, 5, 0, 0.1)]) is SIZES


class TestStartsAboveTheSurface:
    def test_doubts_the_first_slice_when_its_peak_lies_well_below(self):
        # such a stack gave a full-depth AUC of 1021 against 312 with the surface detected
        assert depth.starts_above_surface([10, 12, 15, 30, 80, 120, 110, 90, 70, 50, 40, 30])

    def test_trusts_a_decay_an_early_peak_or_a_flat_profile(self):
        assert not depth.starts_above_surface([100, 90, 70, 50, 30, 20, 10])
        assert not depth.starts_above_surface([90, 100, 95, 80, 60, 40, 20])
        assert not depth.starts_above_surface([50, 50, 51, 52, 51, 50, 50])
        # a deep stack must peak further down before the first slice is doubted
        assert not depth.starts_above_surface([10, 10, 10, 10, 40, *[5] * 60])

    def test_says_nothing_without_a_first_value(self):
        assert not depth.starts_above_surface([])
        assert not depth.starts_above_surface([np.nan, 5, 50, 80, 90])


def _tiff(path, z: int, dz: float, px: int = 32, um: float = 1.0) -> str:
    import tifffile

    rng = np.random.default_rng(0)
    vol = (rng.random((z, px, px)) * 100 + np.linspace(500, 100, z)[:, None, None]).astype(
        np.uint16
    )
    meta = {"spacing": dz, "unit": "um", "axes": "ZYX"}
    tifffile.imwrite(path, vol, imagej=True, resolution=(1 / um, 1 / um), metadata=meta)
    return str(path)


def test_read_layouts_from_headers_pixels_and_never_an_unreadable_file(tmp_path, monkeypatch):
    good = _tiff(tmp_path / "a.tif", 6, 2.0)
    (tmp_path / "broken.tif").write_bytes(b"not a tiff")
    assert fit_defaults.read_layouts([good, str(tmp_path / "broken.tif")]) == [
        ((1, 6, 32, 32), (2.0, 1.0, 1.0))
    ]

    # a format read only with its pixels: its layout from them
    def header_only(_path):
        raise NotImplementedError

    monkeypatch.setattr(io, "read_volume_layout", header_only)
    [(shape, voxel)] = fit_defaults.read_layouts([good])
    assert (tuple(shape), tuple(voxel)) == ((1, 6, 32, 32), (2.0, 1.0, 1.0))


def _manifest(tmp_path, stacks: list[str], **fields) -> str:
    m = {
        "groups": [
            {"name": "A", "stacks": [{"label": f"a{i}", "path": p} for i, p in enumerate(stacks)]}
        ],
        **fields,
    }
    path = tmp_path / "m.json"
    path.write_text(json.dumps(m))
    return str(path)


def test_given_fields_are_the_manifests_own_and_its_params(tmp_path):
    path = _manifest(tmp_path, [], params={"min_diameter_um": 4}, channel=0)
    assert fit_defaults.given_fields(path) == {"groups", "params", "min_diameter_um", "channel"}
    path = _manifest(tmp_path, [], params="odd")
    assert fit_defaults.given_fields(path) == {"groups", "params"}


class TestCommandLine:
    def test_depth_fits_windows_a_manifest_leaves_out_as_the_interface_does(self, tmp_path, capsys):
        stacks = [_tiff(tmp_path / f"s{i}.tif", 13, 5.0) for i in range(2)]  # 60 µm deep
        path = _manifest(tmp_path, stacks)
        loaded = depth_batch.load_manifest(path)
        fitted = depth_batch._fitted_windows(loaded, path)
        # the driver's default 0-100 µm reaches past 60 µm stacks
        assert fitted["auc_windows_um"] == [[0, 30], [0, 60], "full"]
        assert fitted["windows"] == [(0.0, 30.0), (0.0, 60.0), ("full",)]
        assert "AUC windows fitted to the shallowest stack" in capsys.readouterr().out
        # windows the manifest names are kept
        named = _manifest(tmp_path, stacks, auc_windows_um=[[0, 100]])
        kept = depth_batch.load_manifest(named)
        assert depth_batch._fitted_windows(kept, named) is kept

    def test_stacks_with_no_z_step_or_pixel_size_are_fitted_in_slices_and_pixels(
        self, tmp_path, capsys
    ):
        # nothing said a pixel is a µm: the sizes the run says are counts of pixels
        import tifffile

        plain = tmp_path / "plain.tif"
        tifffile.imwrite(plain, np.random.default_rng(0).integers(1, 90, (13, 24, 24), np.uint16))
        path = _manifest(tmp_path, [str(plain)])
        depth_batch._fitted_windows(depth_batch.load_manifest(path), path)
        said = capsys.readouterr().out
        assert (
            "AUC windows fitted to the shallowest stack: 0–5 slices, 0–10 slices, full depth"
            in said
        )
        domains_batch._fitted_sizes(domains_batch.load_manifest(path), path)
        said = capsys.readouterr().out
        assert "smallest structure" in said and " px (set params.min_diameter_um" in said
        assert "µm" not in said

    def test_depth_keeps_default_windows_that_fit(self, tmp_path):
        stacks = [_tiff(tmp_path / "deep.tif", 30, 5.0)]  # 145 µm deep
        path = _manifest(tmp_path, stacks)
        loaded = depth_batch.load_manifest(path)
        assert depth_batch._fitted_windows(loaded, path) is loaded

    def test_domains_fits_sizes_a_manifest_leaves_out_as_the_interface_does(self, tmp_path, capsys):
        stacks = [_tiff(tmp_path / "s.tif", 4, 2.0, px=64, um=0.2)]  # a 12.8 µm field
        path = _manifest(tmp_path, stacks)
        loaded = domains_batch.load_manifest(path)
        fitted = domains_batch._fitted_sizes(loaded, path)
        assert fitted["params"]["min_diameter_um"] == pytest.approx(1.6)
        assert fitted["downsample_xy"] == 1
        assert fitted["params"]["smooth_sigma_um"] == [0.4, 0.6, 0.6]
        assert "Structure sizes fitted" in capsys.readouterr().out
        # a manifest naming any length keeps every size
        named = _manifest(tmp_path, stacks, params={"min_diameter_um": 20})
        kept = domains_batch.load_manifest(named)
        assert domains_batch._fitted_sizes(kept, named) is kept
        # sizes that fit are kept
        wide = [_tiff(tmp_path / "w.tif", 4, 2.0, px=512, um=2.0)]
        fits = _manifest(tmp_path, wide)
        loaded = domains_batch.load_manifest(fits)
        assert domains_batch._fitted_sizes(loaded, fits) is loaded

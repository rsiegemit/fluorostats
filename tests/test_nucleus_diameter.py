"""The nucleus diameter of the dense_nuclei preset: its values scaled to the sample's nuclei
(`presets.scaled`, --nucleus-diameter-um), the diameter estimated from an image
(`nucleus_size`, ``auto``), its record, the interface's estimate and a repeat at another
diameter."""

import json
import math

import click
import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner
from scipy import ndimage as ndi

from fluorostats import cli_diameter, nucleus_size, presets
from fluorostats.cli import cli

SPACING = (2.0, 0.5, 0.5)  # z, y, x µm
D0 = presets.DENSE_NUCLEUS_DIAMETER_UM


def _balls(shape, spacing, diameter, n, seed=0):
    """``n`` non-touching bright balls (disks) of ``diameter`` µm, blurred by one voxel and
    noisy: nuclei of a known size."""
    rng = np.random.default_rng(seed)
    grid = np.indices(shape).astype(float) * np.array(spacing).reshape(-1, *[1] * len(shape))
    extent = [s * sp for s, sp in zip(shape, spacing)]
    img, centres = np.zeros(shape, np.float32), []
    for _ in range(100 * n):
        c = [rng.uniform(diameter / 2, e - diameter / 2) for e in extent]
        if len(centres) == n:
            break
        if all(math.dist(c, o) > 1.1 * diameter for o in centres):
            centres.append(c)
            img[sum((g - ci) ** 2 for g, ci in zip(grid, c)) <= (diameter / 2) ** 2] = 1
    noise = rng.normal(0, 0.05, shape).astype(np.float32)
    return 400 + 1000 * (ndi.gaussian_filter(img, 1.0) + noise)


def _write(path, img, spacing=SPACING, calibrated=True):
    if calibrated:
        meta = (
            {"spacing": spacing[0], "unit": "um", "axes": "ZYX"}
            if img.ndim == 3
            else {"unit": "um"}
        )
        res = (1 / spacing[-1], 1 / spacing[-2])
        tifffile.imwrite(path, img.astype(np.float32), imagej=True, resolution=res, metadata=meta)
    else:
        tifffile.imwrite(
            path, img.astype(np.float32), metadata={"axes": "ZYX"} if img.ndim == 3 else None
        )


@pytest.fixture(scope="module")
def stacks(tmp_path_factory):
    """A folder of two calibrated stacks of 8 µm nuclei, and one of an uncalibrated stack."""
    root = tmp_path_factory.mktemp("nuclei")
    for i in range(2):
        (root / "in" / "A").mkdir(parents=True, exist_ok=True)
        _write(root / "in" / "A" / f"s{i}.tif", _balls((16, 96, 96), SPACING, 8.0, 12, seed=i))
    (root / "bare" / "A").mkdir(parents=True)
    _write(root / "bare" / "A" / "s.tif", _balls((16, 96, 96), SPACING, 8.0, 12), calibrated=False)
    return root


def _quant3d(root, out, *args, folder="in"):
    base = ["quant3d", "--input", str(root / folder), "--output", str(out), "--no-plots"]
    return CliRunner().invoke(
        cli, [*base, "--no-overlays", "--no-skeleton", "--workers", "1", *args]
    )


def _config(out):
    return json.loads((out / "run_config.json").read_text())


# --- the scaling --------------------------------------------------------------------------


@pytest.mark.parametrize("command", ["quant3d", "quant2d"])
def test_at_the_reference_diameter_the_preset_is_its_own_values_exactly(command):
    assert (
        presets.scaled("dense_nuclei", command, D0)
        == presets.PRESETS["dense_nuclei"].settings[command]
    )


def _at(command, ratio):
    """The preset's settings of ``command`` at ``ratio`` times its diameter, as presets.py
    declares them: each scaled one times the ratio to its power (exact for a power of 2)."""
    preset = presets.PRESETS["dense_nuclei"]
    own = preset.settings[command]
    return {k: v * ratio ** preset.scales[k] if k in preset.scales else v for k, v in own.items()}


def test_every_um_setting_scales_by_its_dimension():
    """A length (µm) with the diameter, an area (µm²) with its square, a volume (µm³) with its
    cube: a µm setting added to the preset is scaled by the rule its unit declares."""
    preset = presets.PRESETS["dense_nuclei"]
    power = {"_um": 1, "_um2": 2, "_um3": 3}
    for settings in preset.settings.values():
        for k in settings:
            unit = next((u for u in power if k.endswith(u)), None)
            assert preset.scales.get(k) == (power[unit] if unit else None), k


@pytest.mark.parametrize(("command", "ratio"), [("quant3d", 2.0), ("quant2d", 0.5)])
def test_lengths_scale_with_the_diameter_a_volume_with_its_cube_an_area_with_its_square(
    command, ratio
):
    assert presets.scaled("dense_nuclei", command, ratio * D0) == _at(command, ratio)


def test_a_diameter_needs_a_preset_chosen_at_a_size_and_a_positive_number(monkeypatch):
    with pytest.raises(ValueError, match="positive number"):
        presets.scaled("dense_nuclei", "quant3d", 0.0)
    with pytest.raises(ValueError, match="positive number"):
        presets.scaled("dense_nuclei", "quant3d", math.nan)
    sizeless = presets.PRESETS["dense_nuclei"]._replace(diameter_um=None)
    monkeypatch.setitem(presets.PRESETS, "dense_nuclei", sizeless)
    with pytest.raises(ValueError, match="not chosen at a nucleus size"):
        presets.scaled("dense_nuclei", "quant3d", 10.0)


# --- the estimate -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("shape", "spacing", "diameter"),
    [
        ((40, 160, 160), (2.0, 0.5, 0.5), 10.0),
        ((48, 96, 96), (1.0, 1.0, 1.0), 6.0),
        ((200, 200), (0.5, 0.5), 12.0),
    ],
)
def test_the_estimate_finds_the_diameter_of_balls_of_a_known_size(shape, spacing, diameter):
    """The blob scale of a uniform ball is its diameter (to 10 %, packed: its neighbours pull it
    down a little), in µm whatever the voxels;
    the estimate reports it times the factor chosen on the training volumes."""
    got = nucleus_size.estimate_diameter_um(_balls(shape, spacing, diameter, 25), spacing)
    assert got / nucleus_size.TRAINVAL_FACTOR == pytest.approx(diameter, rel=0.1)


def test_the_estimate_is_deterministic():
    img = _balls((60, 60), (1.0, 1.0), 8.0, 10)
    assert nucleus_size.estimate_diameter_um(img, (1, 1)) == nucleus_size.estimate_diameter_um(
        img, (1, 1)
    )


def test_the_estimate_refuses_what_it_cannot_measure():
    with pytest.raises(ValueError, match=nucleus_size.NO_BLOBS):
        nucleus_size.estimate_diameter_um(np.full((40, 40), 7.0), (1.0, 1.0))
    with pytest.raises(ValueError, match="too small"):
        nucleus_size.estimate_diameter_um(np.zeros((4, 4)), (1.0, 1.0))
    with pytest.raises(ValueError, match="2D or 3D"):
        nucleus_size.estimate_diameter_um(np.zeros(10), (1.0,))


def test_one_peak_alone_is_no_estimate():
    """A single blob has nothing to set it against (no threshold between blobs and noise)."""
    one = np.zeros((41, 41))
    one[20, 20] = 1
    with pytest.raises(ValueError, match=nucleus_size.NO_BLOBS):
        nucleus_size.estimate_diameter_um(ndi.gaussian_filter(one, 3), (1.0, 1.0))


# --- the command line ---------------------------------------------------------------------


def test_at_the_reference_diameter_the_labels_are_the_presets_bit_for_bit(stacks, tmp_path):
    fixed = _quant3d(stacks, tmp_path / "fixed", "--preset", "dense_nuclei", "--save-labels")
    at_d0 = _quant3d(stacks, tmp_path / "d0", "--preset", "dense_nuclei", "--save-labels", "--nucleus-diameter-um", str(D0))  # fmt: skip
    assert fixed.exit_code == 0 and at_d0.exit_code == 0, fixed.output + at_d0.output
    for name in ("s0", "s1"):
        a = tifffile.imread(tmp_path / "fixed" / "labels" / "A" / f"{name}.tif")
        b = tifffile.imread(tmp_path / "d0" / "labels" / "A" / f"{name}.tif")
        assert a.max() > 0 and a.dtype == b.dtype and np.array_equal(a, b)
    assert _config(tmp_path / "fixed").get("nucleus_diameter") is None
    record = _config(tmp_path / "d0")["nucleus_diameter"]
    assert (
        record["diameter_um"] == D0 and record["source"] == "given" and record["reference_um"] == D0
    )


def test_a_given_diameter_scales_the_preset_and_an_option_given_as_well_wins(stacks, tmp_path):
    res = _quant3d(stacks, tmp_path / "d", "--preset", "dense_nuclei", "--nucleus-diameter-um", str(2 * D0), "--split-min-distance-um", "0.5")  # fmt: skip
    assert res.exit_code == 0, res.output
    config = _config(tmp_path / "d")
    scaled = _at("quant3d", 2.0)
    assert config["bg_radius_um"] == scaled["bg_radius_um"] and config["min_size_um3"] == scaled["min_size_um3"]  # fmt: skip
    assert config["split_min_distance_um"] == 0.5  # given: not the scaled value
    assert config["nucleus_diameter_um"] == 2 * D0
    sizes = presets.PRESETS["dense_nuclei"].scales
    assert config["nucleus_diameter"]["settings"] == {k: v for k, v in scaled.items() if k in sizes}


def test_auto_estimates_the_diameter_from_the_files(stacks, tmp_path):
    res = _quant3d(stacks, tmp_path / "auto", "--preset", "dense_nuclei", "--nucleus-diameter-um", "auto")  # fmt: skip
    assert res.exit_code == 0, res.output
    record = _config(tmp_path / "auto")["nucleus_diameter"]
    assert record["source"] == "estimated" and len(record["estimates_um"]) == 2
    assert record["diameter_um"] == float(np.median(list(record["estimates_um"].values())))
    assert record["diameter_um"] / nucleus_size.TRAINVAL_FACTOR == pytest.approx(8.0, rel=0.1)
    assert _config(tmp_path / "auto")["bg_radius_um"] == pytest.approx(
        8.0 * record["diameter_um"] / D0
    )
    assert "Nucleus diameter:" in res.output


def test_auto_refuses_an_uncalibrated_stack_unless_its_size_is_given(stacks, tmp_path):
    args = ["--preset", "dense_nuclei", "--nucleus-diameter-um", "auto"]
    res = _quant3d(stacks, tmp_path / "bare", *args, folder="bare")
    assert res.exit_code == 2 and "does not say its pixel size and z-step" in res.output
    assert "1 to work in pixels" in res.output
    ok = _quant3d(stacks, tmp_path / "px", *args, "--pixel-size-um", "1", "--z-step-um", "1", folder="bare")  # fmt: skip
    assert ok.exit_code == 0, ok.output
    assert _config(tmp_path / "px")["nucleus_diameter"]["source"] == "estimated"


def test_auto_says_which_file_has_no_nuclei(tmp_path):
    (tmp_path / "in" / "A").mkdir(parents=True)
    _write(tmp_path / "in" / "A" / "flat.tif", np.full((16, 64, 64), 5.0))
    res = _quant3d(tmp_path, tmp_path / "o", "--preset", "dense_nuclei", "--nucleus-diameter-um", "auto")  # fmt: skip
    assert res.exit_code == 2 and "flat.tif" in res.output and nucleus_size.NO_BLOBS in res.output


@pytest.mark.parametrize(
    ("value", "words"), [("x", "a number of µm"), ("-1", "above 0"), ("nan", "above 0")]
)
def test_a_diameter_is_a_positive_number_or_auto(stacks, tmp_path, value, words):
    res = _quant3d(
        stacks, tmp_path / "o", "--preset", "dense_nuclei", "--nucleus-diameter-um", value
    )
    assert res.exit_code == 2 and words in res.output


def test_a_diameter_without_the_preset_is_refused(stacks, tmp_path):
    res = _quant3d(stacks, tmp_path / "o", "--nucleus-diameter-um", "10")
    assert res.exit_code == 2 and "--preset dense_nuclei" in res.output


def test_the_option_type_takes_a_number_as_it_is():
    assert cli_diameter._Diameter().convert(9.5, None, None) == 9.5


def _plane_folder(root, calibrated=True):
    (root / "A").mkdir(parents=True)
    _write(root / "A" / "p.tif", _balls((160, 160), (0.5, 0.5), 10.0, 30), (0.5, 0.5), calibrated)


def test_quant2d_scales_areas_with_the_square_and_estimates_in_2d(tmp_path):
    _plane_folder(tmp_path / "in")
    base = ["quant2d", "--input", str(tmp_path / "in"), "--no-plots", "--no-overlays", "--workers", "1", "--preset", "dense_nuclei"]  # fmt: skip
    res = CliRunner().invoke(
        cli, [*base, "--output", str(tmp_path / "g"), "--nucleus-diameter-um", str(2 * D0)]
    )
    assert res.exit_code == 0, res.output
    assert _config(tmp_path / "g")["min_size_um2"] == _at("quant2d", 2.0)["min_size_um2"]
    res = CliRunner().invoke(
        cli, [*base, "--output", str(tmp_path / "a"), "--nucleus-diameter-um", "auto"]
    )
    assert res.exit_code == 0, res.output
    d = _config(tmp_path / "a")["nucleus_diameter"]["diameter_um"]
    assert d / nucleus_size.TRAINVAL_FACTOR == pytest.approx(10.0, rel=0.1)
    per_file = pd.read_csv(tmp_path / "a" / "per_file.csv")
    assert len(per_file) == 1


def test_quant2d_auto_needs_only_the_pixel_size(tmp_path):
    _plane_folder(tmp_path / "in", calibrated=False)
    res = CliRunner().invoke(
        cli,
        [
            "quant2d",
            "--input",
            str(tmp_path / "in"),
            "--output",
            str(tmp_path / "o"),
            "--preset",
            "dense_nuclei",
        ]
        + ["--nucleus-diameter-um", "auto", "--workers", "1"],
    )
    assert res.exit_code == 2 and "does not say its pixel size," in res.output and "z-step" not in res.output.split("µm;")[0]  # fmt: skip


def test_help_says_what_the_diameter_scales():
    text = " ".join(CliRunner().invoke(cli, ["quant2d", "--help"]).output.split())
    assert "--nucleus-diameter-um" in text and f"{D0:g} µm, the nuclei it was chosen on" in text


# --- the interface ------------------------------------------------------------------------


@pytest.fixture(scope="module")
def env(tmp_path_factory, stacks):
    pytest.importorskip("fastapi")
    from gui_data import served

    env = served(tmp_path_factory.mktemp("gui"))
    root = env["root"]
    _write(root / "cal.tif", _balls((16, 96, 96), SPACING, 8.0, 12))
    _write(root / "bare.tif", _balls((16, 96, 96), SPACING, 8.0, 12), calibrated=False)
    _write(root / "plane.tif", _balls((160, 160), (0.5, 0.5), 10.0, 30), (0.5, 0.5))
    _write(root / "flat.tif", np.full((16, 64, 64), 5.0))
    return env


def _estimate(env, name, **body):
    return env["client"].post(
        "/api/preview/nucleus-diameter", json={"path": str(env["root"] / name), **body}
    )


def test_the_interface_estimates_the_previewed_stack(env):
    r = _estimate(env, "cal.tif", kind="quant3d")
    assert r.status_code == 200, r.text
    assert r.json()["in_pixels"] is False
    assert r.json()["diameter_um"] / nucleus_size.TRAINVAL_FACTOR == pytest.approx(8.0, rel=0.1)
    plane = _estimate(env, "plane.tif", kind="quant2d", auto_crop=False).json()
    assert plane["diameter_um"] / nucleus_size.TRAINVAL_FACTOR == pytest.approx(10.0, rel=0.1)


def test_the_interface_refuses_an_uncalibrated_stack_unless_pixels_are_chosen(env):
    r = _estimate(env, "bare.tif", kind="quant3d")
    assert r.status_code == 422 and "give the pixel size and z-step" in r.json()["detail"]
    px = _estimate(env, "bare.tif", kind="quant3d", in_pixels=True)
    assert px.status_code == 200 and px.json()["in_pixels"] is True
    given = _estimate(env, "bare.tif", kind="quant3d", pixel_size_um=0.5, z_step_um=2.0).json()
    assert given["in_pixels"] is False
    assert given["diameter_um"] == pytest.approx(
        _estimate(env, "cal.tif", kind="quant3d").json()["diameter_um"]
    )


def test_the_interface_says_why_it_cannot_estimate(env):
    flat = _estimate(env, "flat.tif", kind="quant3d")
    assert flat.status_code == 422 and nucleus_size.NO_BLOBS in flat.json()["detail"]
    stack = _estimate(env, "cal.tif", kind="quant2d")
    assert stack.status_code == 422 and "measures 2D images" in stack.json()["detail"]


def test_the_catalog_offers_the_diameter_with_the_preset_it_scales():
    from fluorostats.gui.catalog import analysis

    for kind in ("quant3d", "quant2d"):
        a = analysis(kind)
        field = next(p for p in a.params if p.name == "nucleus_diameter_um")
        assert (
            field.kind == "number" and field.unit == "µm" and field.needs == "preset=dense_nuclei"
        )
        assert field.lowest == 0 and field.lowest_open and field.default is None
        entry = a.presets["dense_nuclei"]
        assert entry.diameter_um == D0 and set(entry.scales) <= set(entry.settings)


def test_a_repeat_at_another_diameter_carries_the_scaled_values():
    from fluorostats.gui.sweep_start import with_diameter, with_preset

    params = {"preset": "dense_nuclei", **presets.PRESETS["dense_nuclei"].settings["quant3d"]}
    at = with_diameter("quant3d", params, 2 * D0)
    assert at == {"preset": "dense_nuclei", **_at("quant3d", 2.0)}
    assert with_diameter("quant3d", {"preset": "none", "bg_radius_um": 3.0}, 20.0) == {"preset": "none", "bg_radius_um": 3.0}  # fmt: skip
    off = with_preset("quant3d", {**at, "nucleus_diameter_um": 2 * D0}, "none")
    assert off["nucleus_diameter_um"] is None and off["bg_radius_um"] == 0.0


def test_the_option_is_a_number_field_for_the_interface():
    t = cli_diameter._Diameter()
    assert (t.min, t.min_open) == (0.0, True)
    with pytest.raises(click.BadParameter):
        t.convert("inf", None, None)

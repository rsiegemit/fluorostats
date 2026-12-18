"""quant2d / quant3d --count-objects and --split-min-distance-um: the object count the
GUI runs (its settings through `gui.jobs.option_args`) is the benchmarks' count.

The reference is the composition the benchmark producers use (EXP-3):
`common.raw_otsu_cc` (Otsu on the raw image, objects below MIN_SIZE dropped,
connected components; b_nuclei_size, b_clustering_curve) and the watershed of
b_clustering_curve / b2_nuclei_methods_perimage (`objects.watershed_split` of that
mask, ``min_size=MIN_SIZE``), with sizes from `objects.equivalent_diameters_um`.
"""

import warnings

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner
from skimage.filters import threshold_otsu

from fluorostats import metrics_3d, objects, report
from fluorostats.cli import cli
from fluorostats.segment import remove_small

MIN_SIZE = 30


def _balls(shape, centres, r):
    """A float image of bright balls (2D discs or 3D spheres) of radius ``r`` on a dim ramp."""
    grid = np.indices(shape)
    img = 10.0 + grid[-1] * 0.1  # an uneven background, so Otsu is not trivial
    for c in centres:
        inside = sum((g - ci) ** 2 for g, ci in zip(grid, c)) <= r * r
        img[inside] = 200.0 + 3 * len(c)
    return img.astype(np.float32)


def _benchmark_labels(img, split):
    """The producers' labels: raw Otsu + min-size + CC, or its watershed split."""
    mask = remove_small(img > threshold_otsu(img), MIN_SIZE)
    if split:
        return objects.watershed_split(mask, min_size=MIN_SIZE, min_distance=split)
    return objects.label_3d(mask)


def _gui_args(kind):
    """The CLI arguments of a GUI job with the benchmarks' raw Otsu segmentation."""
    pytest.importorskip("fastapi")
    from fluorostats.gui.jobs import option_args

    settings = {"threshold": "otsu", "threshold_scale": 1.0, "sigma": 0.0, "bg_radius": 0}
    settings |= {"min_size": MIN_SIZE, "no_overlays": False, "no_plots": False}
    settings |= {"opening": "none", "no_skeleton": False} if kind == "quant3d" else {}
    settings |= {"auto_crop": False} if kind == "quant2d" else {}
    return option_args(kind, settings)


@pytest.mark.parametrize(
    "kind,shape,centres,r,split",
    [
        # two touching spheres and one apart (b_clustering_curve's min_distance 6)
        ("quant3d", (20, 40, 56), [(10, 20, 12), (10, 20, 25), (10, 20, 44)], 7, 6.0),
        # two touching discs and one apart (b2_nuclei_methods_perimage's min_distance 4)
        ("quant2d", (48, 64), [(24, 14), (24, 29), (24, 50)], 8, 4.0),
    ],
)
def test_gui_object_counts_equal_the_benchmark_producers(tmp_path, kind, shape, centres, r, split):
    (tmp_path / "in" / "A").mkdir(parents=True)
    img = _balls(shape, centres, r)
    tifffile.imwrite(tmp_path / "in" / "A" / "s.tif", img)
    base = [kind, "--input", str(tmp_path / "in"), *_gui_args(kind)]
    for name, extra, ref_split in (
        ("cc", ["--count-objects"], None),
        ("split", ["--split-min-distance-um", str(split)], split),  # implies counting
    ):
        out = tmp_path / name
        res = CliRunner().invoke(cli, [*base, *extra, "--output", str(out)])
        assert res.exit_code == 0, res.output
        row = pd.read_csv(out / "per_file.csv").iloc[0]
        labels, n = _benchmark_labels(img, ref_split)
        assert row["n_objects"] == n == (2 if ref_split is None else 3)
        diameters = objects.equivalent_diameters_um(labels, (1.0,) * img.ndim)
        table = pd.read_csv(out / "objects.csv")
        assert list(table["object"]) == list(range(1, n + 1))
        assert np.allclose(table["eq_diameter_um"], diameters, rtol=1e-12)
        # each object's size and centre, as the viewer's hover gives them (design r3 R3-14)
        size = "volume_um3" if img.ndim == 3 else "area_um2"
        assert np.allclose(table[size], objects.object_volumes_voxels(labels), rtol=1e-12)
        axes = ["centroid_z_um", "centroid_y_um", "centroid_x_um"][-img.ndim :]
        assert np.allclose(table[axes], objects.object_centroids(labels), rtol=1e-12)
        assert row["median_eq_diameter_um"] == pytest.approx(np.median(diameters))
        unit = "mm3" if img.ndim == 3 else "mm2"
        density = getattr(metrics_3d, f"density_per_{unit}")(n, img.shape, (1.0,) * img.ndim)
        assert row[f"object_density_per_{unit}"] == pytest.approx(density)
        # the object columns follow every other column, and are summarised per condition
        assert (
            list(row.index[-4:-1]) == report.OBJECT_METRICS[kind[-2:]] and row.index[-1] == "path"
        )
        assert "n_objects_mean" in pd.read_csv(out / "per_condition.csv").columns


def test_without_counting_no_object_columns_and_a_stale_objects_csv_is_removed(tmp_path):
    (tmp_path / "in" / "A").mkdir(parents=True)
    tifffile.imwrite(tmp_path / "in" / "A" / "s.tif", _balls((48, 64), [(24, 20)], 8))
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "out")]
    r0 = CliRunner().invoke(cli, [*args, "--count-objects"])
    assert r0.exit_code == 0, r0.output
    assert (tmp_path / "out" / "objects.csv").exists()
    res = CliRunner().invoke(cli, args)
    assert res.exit_code == 0, res.output
    assert not (tmp_path / "out" / "objects.csv").exists()
    columns = pd.read_csv(tmp_path / "out" / "per_file.csv").columns
    assert "n_objects" not in columns and "median_eq_diameter_um" not in columns


def test_help_says_the_object_options_change_counts():
    for kind in ("quant2d", "quant3d"):
        text = " ".join(CliRunner().invoke(cli, [kind, "--help"]).output.split())
        assert "--count-objects Count the segmented objects" in text
        assert report.CHANGES_RESULTS in text.split("--split-min-distance-um", 1)[1]


def test_object_metrics_of_an_empty_mask():
    from fluorostats import cli_measure

    mask, meta = np.zeros((4, 5), bool), {"voxel_size_um": (0.5, 0.5)}
    out = cli_measure.object_metrics(mask, meta, *cli_measure.object_labels(mask, meta, 0, 0))
    assert out["n_objects"] == 0 and np.isnan(out["median_eq_diameter_um"])
    assert out["object_density_per_mm2"] == 0.0 and out[report.OBJECT_DIAMETERS].size == 0


@pytest.mark.parametrize(
    "kind,shape,centres,r,split",
    [
        ("quant3d", (20, 40, 56), [(10, 20, 12), (10, 20, 25), (10, 20, 44)], 7, 6.0),
        ("quant2d", (48, 64), [(24, 14), (24, 29), (24, 50)], 8, 4.0),
    ],
)
def test_save_labels_writes_the_counted_objects_and_changes_no_result(
    tmp_path, kind, shape, centres, r, split
):
    (tmp_path / "in" / "A").mkdir(parents=True)
    img = _balls(shape, centres, r)
    tifffile.imwrite(tmp_path / "in" / "A" / "s.tif", img)
    base = [kind, "--input", str(tmp_path / "in"), *_gui_args(kind)]
    plain, saved = tmp_path / "plain", tmp_path / "saved"
    split_args = ["--split-min-distance-um", str(split)]
    assert CliRunner().invoke(cli, [*base, *split_args, "--output", str(plain)]).exit_code == 0
    res = CliRunner().invoke(cli, [*base, *split_args, "--save-labels", "--output", str(saved)])
    assert res.exit_code == 0, res.output
    a = pd.read_csv(plain / "per_file.csv")
    assert a.equals(pd.read_csv(saved / "per_file.csv"))  # results do not change
    written = tifffile.imread(saved / "labels" / "A" / "s.tif")
    labels, n = _benchmark_labels(img, split)
    assert written.shape == img.shape and np.array_equal(written, labels) and n == 3
    # without counting: the mask's connected objects; a rerun without it removes them
    out = tmp_path / "cc"
    assert CliRunner().invoke(cli, [*base, "--save-labels", "--output", str(out)]).exit_code == 0
    assert np.array_equal(
        tifffile.imread(out / "labels" / "A" / "s.tif"), _benchmark_labels(img, None)[0]
    )
    assert CliRunner().invoke(cli, [*base, "--output", str(out)]).exit_code == 0
    assert not (out / "labels" / "A" / "s.tif").exists()


def test_save_labels_keeps_the_full_image_size_after_auto_crop(tmp_path):
    (tmp_path / "in" / "A").mkdir(parents=True)
    img = np.full((80, 90), 128, np.uint8)  # a flat grey border, which auto-crop removes
    img[12:-12, 12:-12] = np.random.default_rng(0).integers(0, 40, (56, 66))
    img[35:45, 40:50] = 220
    tifffile.imwrite(tmp_path / "in" / "A" / "s.tif", img)
    out = tmp_path / "o"
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out), "--save-labels"]
    res = CliRunner().invoke(cli, args)
    assert res.exit_code == 0, res.output
    assert pd.read_csv(out / "per_file.csv").loc[0, "auto_crop_box"] != "[0:80, 0:90]"
    labels = tifffile.imread(out / "labels" / "A" / "s.tif")
    assert labels.shape == img.shape and labels[40, 45] > 0 and labels[:, :10].max() == 0


def _dense_nuclei(shape, sep=12.0, sigma=4.0):
    """Two touching nuclei (Gaussian, so their union cut low has no neck) on a dim floor,
    fading with depth in 3D: the case the dense-nuclei options are for."""
    grid = np.indices(shape).astype(float)
    centre = [s / 2 for s in shape]
    img = np.zeros(shape)
    for dx in (-sep / 2, sep / 2):
        c = [*centre[:-1], centre[-1] + dx]
        img += np.exp(-sum((g - ci) ** 2 for g, ci in zip(grid, c)) / (2 * sigma**2))
    if len(shape) == 3:
        img *= np.linspace(1.0, 0.6, shape[0])[:, None, None]
    return (1000 * img + 20).astype(np.float32)


# The dense-nuclei options on (quant2d has no attenuation correction: no z to fade along).
DENSE = {
    "quant3d": {"attenuation_correction": "max", "local_block_um": 15.0},
    "quant2d": {"local_block_um": 15.0},
}
SHAPES = {"quant3d": (13, 40, 56), "quant2d": (48, 64)}


def _dense_run(tmp_path, kind, extra):
    """per_file.csv's row and run_config.json of a GUI job (`_gui_args`) on `_dense_nuclei`."""
    import json

    folder = tmp_path / "in" / "A"
    if not folder.exists():
        folder.mkdir(parents=True)
        tifffile.imwrite(folder / "s.tif", _dense_nuclei(SHAPES[kind]))
    out = tmp_path / f"out{len(list(tmp_path.glob('out*')))}"
    pytest.importorskip("fastapi")
    from fluorostats.gui.jobs import option_args

    args = [*_gui_args(kind), *option_args(kind, extra)]
    res = CliRunner().invoke(
        cli, [kind, "--input", str(tmp_path / "in"), "--output", str(out), *args]
    )
    assert res.exit_code == 0, res.output
    config = json.loads((out / "run_config.json").read_text())
    return pd.read_csv(out / "per_file.csv").iloc[0], config


@pytest.mark.parametrize("kind", ["quant3d", "quant2d"])
@pytest.mark.parametrize(
    "seeds", [{"split_seeds": "log", "seed_sigma_um": 4.0}, {"split_seeds": "hmax", "seed_h": 0.05}]
)
def test_intensity_seeds_split_dense_nuclei_and_count_them(tmp_path, kind, seeds):
    """A distance split cannot part two nuclei whose union has no neck; the intensity
    seeds can, and imply counting. The run records what it was asked."""
    shape = _dense_run(tmp_path, kind, {"split_min_distance_um": 6.0})[0]
    seeded, config = _dense_run(tmp_path, kind, seeds)
    assert shape["n_objects"] == 1 and seeded["n_objects"] == 2
    recorded = config.get("params", config)
    assert all(recorded[k] == v for k, v in seeds.items())


@pytest.mark.parametrize("kind", ["quant3d", "quant2d"])
def test_the_dense_nuclei_options_change_the_mask_and_are_recorded(tmp_path, kind):
    plain = _dense_run(tmp_path, kind, {})[0]
    dense, config = _dense_run(tmp_path, kind, DENSE[kind])
    fraction = "volume_fraction" if kind == "quant3d" else "area_fraction"
    assert dense[fraction] != plain[fraction]
    recorded = config.get("params", config)
    assert all(recorded[k] == v for k, v in DENSE[kind].items())


def test_the_app_preview_counts_the_dense_nuclei_options_as_the_command_line(tmp_path):
    """Twin: the app's quant3d preview of a stack with every dense-nuclei option on gives
    the command line's numbers for it (both run `cli_measure`'s code path)."""
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from fluorostats.gui import create_app
    from fluorostats.gui.security import TOKEN_HEADER
    from fluorostats.gui.settings import GuiSettings

    options = {**DENSE["quant3d"], "split_seeds": "log", "seed_sigma_um": 4.0}
    row = _dense_run(tmp_path, "quant3d", options)[0]
    settings = GuiSettings.create([tmp_path / "in"], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    seg = {
        "threshold": "otsu",
        "threshold_scale": 1.0,
        "sigma": 0.0,
        "bg_radius": 0,
        "min_size": MIN_SIZE,
    }
    body = {"path": str(tmp_path / "in" / "A" / "s.tif"), "opening": "none", **seg, **options}
    out = client.post("/api/preview/quant3d", json=body)
    assert out.status_code == 200, out.text
    summary = out.json()["summary"]
    assert summary["n_objects"] == row["n_objects"] == 2
    assert summary["volume_fraction"] == pytest.approx(row["volume_fraction"], rel=1e-12)


@pytest.mark.parametrize("planes", [3, 4])
def test_a_label_stack_of_three_or_four_slices_reads_back_as_slices(tmp_path, planes):
    """tifffile would store a (3 | 4, Y, X) stack as one RGB(A) image unless told the
    planes are grey levels (and newer tifffile warns that its default will change)."""
    from fluorostats.cli_labels import save_labels

    labels = np.zeros((planes, 8, 8), np.uint16)
    labels[1, 2:4, 2:4] = 1
    path = tmp_path / "l.tif"
    with warnings.catch_warnings():
        warnings.simplefilter("error", DeprecationWarning)
        save_labels(labels, labels.shape, (slice(None),) * 3, path)
    with tifffile.TiffFile(path) as tif:
        assert tif.series[0].axes == "ZYX" and len(tif.pages) == planes
        assert tif.pages[0].photometric == tifffile.PHOTOMETRIC.MINISBLACK
        np.testing.assert_array_equal(tif.asarray(), labels)


def test_counts_objects_takes_the_refinements_own_rule(monkeypatch):
    # one source: whether a refinement redraws the objects is `Refine.active`'s to say
    import json
    from pathlib import Path

    from fluorostats import cli_objects, split_refine

    config = json.loads((Path(__file__).parent / "counts_objects_cases.json").read_text())["base"]
    assert not cli_objects.counts_objects(config)
    monkeypatch.setattr(split_refine.Refine, "active", property(lambda self: True))
    assert cli_objects.counts_objects(config)


def test_counts_objects_reads_the_shared_cases():
    # the Record's countsObjects (gui/src/lib/recordCompute.test.ts) reads these alike
    import json
    from pathlib import Path

    from fluorostats import cli_objects

    shared = json.loads((Path(__file__).parent / "counts_objects_cases.json").read_text("utf-8"))
    assert set(shared["base"]) >= set(cli_objects.OPTION_NAMES)  # every measure that counts
    for case in shared["cases"]:
        config = {**shared["base"], **case["set"]}
        assert (case["set"], cli_objects.counts_objects(config)) == (case["set"], case["counts"])


def test_the_blob_size_is_a_nucleus_radius_over_the_root_of_the_dimensions():
    # a LoG blob's scale is its radius / √ndim: / 1.7 in a stack, / 1.4 in an image
    from fluorostats.cli import cli
    from fluorostats.gui import catalog

    (flag,) = [p for p in cli.commands["quant2d"].params if p.name == "seed_sigma_um"]
    assert "/ 1.7 in 3D (/ 1.4 in 2D)" in " ".join(flag.help.split())
    assert "divided by 1.7" in catalog.QUANT_TEXT["seed_sigma_um"].help
    assert "divided by 1.4" in catalog.QUANT2D_TEXT["seed_sigma_um"].help

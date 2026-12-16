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


@pytest.mark.parametrize("planes", [3, 4])
def test_a_label_stack_of_three_or_four_slices_reads_back_as_slices(tmp_path, planes):
    """tifffile would store a (3 | 4, Y, X) stack as one RGB(A) image unless told the
    planes are grey levels (and newer tifffile warns that its default will change)."""
    from fluorostats.cli_measure import save_labels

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

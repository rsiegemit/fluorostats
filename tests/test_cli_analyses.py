"""quant2d / quant3d's opt-in analyses (`cli_objects`, `cli_field`): each column equals
the library function it reports, called on the same synthetic image; runs that do not
ask for them are unchanged."""

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner
from cli_data import blob_2d, make_dataset

from fluorostats import cli_measure, cli_objects, morphometry, objects, report, ring, texture
from fluorostats.cli import cli

COLS = report.OPTIONAL_METRICS
SEG = {"threshold": "otsu", "threshold_scale": 1.0, "min_size": 20, "sigma": 0.0, "bg_radius": 0}
SEG_ARGS = ["--threshold", "otsu", "--threshold-scale", "1", "--min-size", "20"]
SEG_ARGS += ["--sigma", "0", "--bg-radius", "0", "--channel", "1", "--workers", "1"]


def _ellipses(shape, specs):
    """An image of bright ellipses ``(cy, cx, ry, rx)`` on a dim ramp."""
    yy, xx = np.indices(shape)
    img = 10.0 + xx * 0.05
    for cy, cx, ry, rx in specs:
        img[((yy - cy) / ry) ** 2 + ((xx - cx) / rx) ** 2 <= 1] = 200.0
    return img.astype(np.float32)


def _image_2d():
    """Channel 0: a horizontal band (the 'network'); channel 1: nuclei, one cut by
    the left border."""
    nuclei = _ellipses((80, 96), [(20, 20, 5, 9), (22, 60, 8, 4), (55, 40, 6, 6), (60, 75, 4, 10)])
    nuclei[40:50, 0:6] = 200.0  # touches the border
    band = np.full((80, 96), 10.0, np.float32)
    band[50:56, :] = 200.0
    return np.stack([band, nuclei])


def _write(path, arr, axes, spacing=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    meta = {"axes": axes, "unit": "um", **({"spacing": spacing} if spacing else {})}
    tifffile.imwrite(path, arr, imagej=True, resolution=(2.0, 2.0), metadata=meta)


def _run(tmp_path, kind, *args):
    out = tmp_path / "out"
    res = CliRunner().invoke(
        cli, [kind, "--input", str(tmp_path / "in"), "--output", str(out), *args]
    )
    assert res.exit_code == 0, res.output
    return out


def _close(row, columns, expected):
    got = [float(row[c]) for c in columns]
    np.testing.assert_allclose(got, [float(e) for e in expected], rtol=1e-12, equal_nan=True)


def test_quant2d_object_and_texture_columns_equal_the_library(tmp_path):
    arr = _image_2d()
    _write(tmp_path / "in" / "A" / "s.tif", arr, "CYX")
    out = _run(
        tmp_path,
        "quant2d",
        *SEG_ARGS,
        "--no-auto-crop",
        "--object-shape",
        "--object-spacing",
        "--object-homogeneity",
        "--radial-centre",
        "image",
        "--exclude-border-objects",
        "--associate-channel",
        "0",
        "--texture",
    )
    row = pd.read_csv(out / "per_file.csv").iloc[0]
    vs = (0.5, 0.5)
    image, mask = cli_measure.segment_with_options(arr[1], **SEG)
    labels, n = objects.clear_border_labels(mask)
    assert row["n_objects"] == n == 4  # the border nucleus is left out
    centroids = objects.object_centroids(labels)

    shape = objects.object_shape_metrics(labels, vs)
    order = texture.orientation_order(shape["orientation_deg"])
    medians = [np.median(shape[k]) for k in ("elongation", "solidity", "major_axis", "minor_axis")]
    _close(row, COLS["object_shape"], [*medians, order["order"], order["mean_orientation_deg"]])
    table = pd.read_csv(out / "objects.csv")
    for column, key in [("elongation", "elongation"), ("orientation_deg", "orientation_deg")]:
        np.testing.assert_allclose(table[column], shape[key], rtol=1e-12)
    for column, key in [("solidity", "solidity"), ("major_axis_um", "major_axis")]:
        np.testing.assert_allclose(table[column], shape[key], rtol=1e-12)
    np.testing.assert_allclose(table["minor_axis_um"], shape["minor_axis"], rtol=1e-12)

    nn = objects.nearest_neighbor_stats(centroids, vs)
    expected = [nn["mean_nn_dist"], nn["median_nn_dist"], nn["clark_evans_R"]]
    _close(row, COLS["object_spacing"], expected)

    h = objects.centroid_homogeneity(centroids, labels.shape, tiles=8)
    _close(row, COLS["object_homogeneity"], [h["centroid_gini"], h["centroid_cv"]])
    # by hand: 4 objects in 4 of the 64 tiles (8 x 8 over 80 x 96 px)
    tiles = np.zeros((8, 8))
    for cy, cx in centroids:
        tiles[min(int(cy / 10), 7), min(int(cx / 12), 7)] += 1
    counts = np.sort(tiles.ravel())
    n = counts.size
    gini = (2 * np.arange(1, n + 1) - n - 1) @ counts / (n * counts.sum())
    assert row["object_centroid_gini"] == pytest.approx(gini, rel=1e-12)
    assert row["object_centroid_cv"] == pytest.approx(counts.std() / counts.mean(), rel=1e-12)

    points = centroids * 0.5
    centre = ((80 - 1) / 2 * 0.5, (96 - 1) / 2 * 0.5)
    radial = objects.radial_distribution(points, centre)
    angular = objects.angular_homogeneity(points, centre)
    expected = [radial["mean_norm_radius"], radial["r_max"], *radial["fractions"]]
    expected += [angular[k] for k in ("angular_gini", "resultant_length", "dominant_angle_deg")]
    _close(row, COLS["radial_centre"], expected)

    band = cli_measure.segment_with_options(arr[0], **SEG)[1]
    a = objects.object_mask_association(centroids, band, vs)
    expected = [a["median_distance"], a["mean_distance"], a["frac_within"]]
    _close(row, COLS["associate_channel"], expected)
    assert 0 < row["assoc_fraction_within_voxel"] < 1  # one nucleus sits on the band

    t = texture.orientation_anisotropy(image)
    expected = [t["coherence"], t["dominant_orientation_deg"], texture.mesh_size(mask, vs)]
    _close(row, COLS["texture"], expected)


def test_quant3d_object_texture_and_intensity_columns_equal_the_library(tmp_path):
    zz, yy, xx = np.indices((10, 40, 48))
    nuclei = np.full((10, 40, 48), 10.0, np.float32)
    for cz, cy, cx in [(5, 12, 12), (5, 14, 34), (4, 28, 22)]:
        nuclei[(zz - cz) ** 2 + (yy - cy) ** 2 + (xx - cx) ** 2 <= 16] = 200.0
    network = np.full_like(nuclei, 10.0)
    network[2:8, 26:30, :] = 200.0
    arr = np.stack([network, nuclei], axis=1)  # (Z, C, Y, X)
    _write(tmp_path / "in" / "A" / "s.tif", arr, "ZCYX", spacing=1.5)
    out = _run(
        tmp_path,
        "quant3d",
        *SEG_ARGS,
        "--opening",
        "none",
        "--no-skeleton",
        "--object-spacing",
        "--object-homogeneity",
        "--radial-centre",
        "objects",
        "--associate-channel",
        "0",
        "--texture",
        "--intensity-morphometry",
    )
    row = pd.read_csv(out / "per_file.csv").iloc[0]
    vs = (1.5, 0.5, 0.5)
    seg = {**SEG, "opening": "none"}
    vol, mask = cli_measure.segment_with_options(arr[:, 1], **seg)
    labels, n = objects.label_3d(mask)
    assert row["n_objects"] == n == 3
    centroids = objects.object_centroids(labels)

    nn = objects.nearest_neighbor_stats(centroids, vs)
    expected = [nn["mean_nn_dist"], nn["median_nn_dist"], nn["clark_evans_R"]]
    _close(row, COLS["object_spacing"], expected)
    h = objects.centroid_homogeneity(centroids, labels.shape, tiles=8)
    _close(row, COLS["object_homogeneity"], [h["centroid_gini"], h["centroid_cv"]])

    points = centroids[:, 1:] * 0.5
    centre = tuple(points.mean(axis=0))
    radial = objects.radial_distribution(points, centre)
    angular = objects.angular_homogeneity(points, centre)
    expected = [radial["mean_norm_radius"], radial["r_max"], *radial["fractions"]]
    expected += [angular[k] for k in ("angular_gini", "resultant_length", "dominant_angle_deg")]
    _close(row, COLS["radial_centre"], expected)

    network_mask = cli_measure.segment_with_options(arr[:, 0], **seg)[1]
    a = objects.object_mask_association(centroids, network_mask, vs)
    expected = [a["median_distance"], a["mean_distance"], a["frac_within"]]
    _close(row, COLS["associate_channel"], expected)

    t = texture.orientation_anisotropy(vol.max(axis=0))
    expected = [t["coherence"], t["dominant_orientation_deg"], texture.mesh_size(mask, vs)]
    _close(row, COLS["texture"], expected)

    lateral = morphometry.lateral_homogeneity(vol)
    span = morphometry.depth_span(vol, vs)
    depth = morphometry.depth_centroid(vol, vs)
    expected = [lateral["lateral_gini"], lateral["lateral_cv"], span["span_um"]]
    expected += [depth[k] for k in ("z_centroid_um", "z_p25_um", "z_p50_um", "z_p75_um")]
    _close(row, COLS["intensity_morphometry"], expected)
    assert row["depth_span_um"] == span["span_slices"] * 1.5  # µm, from the z spacing


def test_quant2d_ring_columns_equal_the_library(tmp_path):
    yy, xx = np.indices((64, 64))
    r = np.hypot(yy - 30, xx - 33)
    tube = np.where((r >= 10) & (r <= 20), 200.0, 10.0).astype(np.float32)
    _write(tmp_path / "in" / "A" / "s.tif", np.stack([tube, tube]), "CYX")
    out = _run(tmp_path, "quant2d", *SEG_ARGS, "--no-auto-crop", "--ring")
    row = pd.read_csv(out / "per_file.csv").iloc[0]
    mask = cli_measure.segment_with_options(tube, **SEG)[1]
    m = ring.ring_morphometry(mask, (0.5, 0.5))
    keys = ["outer_area", "lumen_area", "wall_area", "wall_coverage_frac", "outer_diam"]
    keys += ["inner_diam", "wall_thickness_mean", "wall_thickness_cv", "lumen_circularity"]
    keys += ["concentricity", "lumen_present"]
    _close(row, COLS["ring"], [m[k] for k in keys])
    assert row["ring_lumen_present"] == 1
    assert row["ring_inner_diameter_um"] == pytest.approx(10, rel=0.1)  # 2 x 10 px x 0.5 µm


def test_defaults_are_unchanged_and_options_only_add_columns(tmp_path):
    """Without the options no new column or objects.csv column appears; with them the
    existing columns keep their values, and pvalues.csv tests the same metrics."""
    make_dataset(tmp_path / "in", blob_2d)
    base = _run(tmp_path, "quant2d", "--workers", "1", "--count-objects")
    base_file = pd.read_csv(base / "per_file.csv")
    base_objects = pd.read_csv(base / "objects.csv")
    base_p = pd.read_csv(base / "plots" / "pvalues.csv")
    assert not set(report._OPTIONAL) & set(base_file.columns)
    # a count gives each object its diameter, size and centre (design r3 R3-14); the options only add after them
    assert list(base_objects.columns)[4:] == [
        "eq_diameter_um",
        "area_um2",
        "centroid_y_um",
        "centroid_x_um",
    ]
    added = ["--object-shape", "--object-spacing", "--object-homogeneity", "--texture", "--ring"]
    more = _run(tmp_path, "quant2d", "--workers", "1", "--overwrite", *added)
    more_file = pd.read_csv(more / "per_file.csv")
    pd.testing.assert_frame_equal(more_file[base_file.columns], base_file)
    pd.testing.assert_frame_equal(
        pd.read_csv(more / "objects.csv")[base_objects.columns], base_objects
    )
    # the switched-on measures are tested in a family of their own: the main family's
    # rows (and q) are those of a run without them
    more_p = pd.read_csv(more / "plots" / "pvalues.csv")

    def main(p):
        return p[p["family"] == "main"].drop(columns="family").reset_index(drop=True)

    pd.testing.assert_frame_equal(main(more_p), main(base_p))
    secondary = set(more_p.loc[more_p["family"] == "secondary", "metric"])
    assert {"texture_coherence", "median_solidity"} <= secondary
    assert not secondary & {"texture_orientation_deg", "object_mean_orientation_deg"}
    assert set(base_p.loc[base_p["family"] == "secondary", "metric"]) <= set(
        report.OBJECT_METRICS["2d"]
    )
    summary = pd.read_csv(more / "per_condition.csv")
    assert {"texture_coherence_mean", "ring_lumen_present_mean"} <= set(summary.columns)


def test_two_workers_measure_as_one(tmp_path):
    make_dataset(tmp_path / "in", blob_2d)
    added = ["--object-shape", "--radial-centre", "objects", "--texture"]
    one = _run(tmp_path, "quant2d", "--workers", "1", *added)
    (tmp_path / "one.csv").write_bytes((one / "per_file.csv").read_bytes())
    two = _run(tmp_path, "quant2d", "--workers", "2", "--overwrite", *added)
    assert (two / "per_file.csv").read_bytes() == (tmp_path / "one.csv").read_bytes()


def test_no_objects_leave_the_object_analyses_unmeasured():
    opts = {"object_shape": True, "object_spacing": True, "radial_centre": "objects"}
    meta = {"voxel_size_um": (0.5, 0.5)}
    out = cli_objects.object_analyses(np.zeros((8, 9), int), meta, np.ones((8, 9), bool), opts)
    measured = COLS["object_shape"] + COLS["object_spacing"] + COLS["radial_centre"]
    measured += COLS["associate_channel"]
    assert [c for c in out if c != report.OBJECT_COLUMNS] == measured
    assert all(np.isnan(out[c]) for c in measured)
    assert out[report.OBJECT_COLUMNS]["elongation"].size == 0


def test_object_analyses_imply_counting_and_help_says_what_changes():
    config = {"count_objects": False, "split_min_distance_um": 0.0, "split_seeds": "distance"}
    off = {"object_spacing": False, "radial_centre": "off", "exclude_border_objects": False}
    off |= {"associate_channel": None}
    assert not cli_objects.counts_objects({**config, **off})
    asked = [{"object_spacing": True}, {"radial_centre": "image"}, {"associate_channel": 0}]
    asked += [{"object_homogeneity": True}, {"split_seeds": "log"}, {"split_min_distance_um": 2.0}]
    for one in [*asked, {"exclude_border_objects": True}, {"object_shape": True}]:
        assert cli_objects.counts_objects({**config, **off, **one})
    adds = ["object_spacing", "object_homogeneity", "radial_centre", "associate_channel", "texture"]
    for kind, own in {
        "quant2d": ["object_shape", "ring"],
        "quant3d": ["intensity_morphometry"],
    }.items():
        params = {p.name: p for p in cli.commands[kind].params}
        assert all(params[name].help.endswith(report.ADDS_COLUMNS) for name in adds + own)
        assert params["exclude_border_objects"].help.endswith(report.CHANGES_RESULTS)

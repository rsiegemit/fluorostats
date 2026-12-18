"""quant3d --spheroid-geometry (`spheroid`) on synthetic spheres with known answers, and
the calibrated label images of --save-labels (`cli_labels.write_label_tiff`)."""

import io
import json

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import cli_labels
from fluorostats import report, spheroid
from fluorostats.cli import cli

CALIBRATED = "z:file,y:file,x:file"
SHELL_MIDS = (0.1, 0.3, 0.5, 0.7, 0.9)  # normalised radius in the middle of each shell


def _meta(vs=(1.0, 1.0, 1.0), source=CALIBRATED):
    return {"voxel_size_um": vs, "voxel_size_source": source}


def _ball(shape, centre_um, radius_um, vs=(1.0, 1.0, 1.0)):
    """A solid ball (µm) on a grid of voxel size ``vs``."""
    grid = np.indices(shape).astype(float)
    return sum(((g * v) - c) ** 2 for g, v, c in zip(grid, vs, centre_um)) <= radius_um**2


def _cubes(shape, points):
    """3 x 3 x 3 objects labelled 1..n at the voxel ``points``."""
    labels = np.zeros(shape, np.int32)
    for i, (z, y, x) in enumerate(points, 1):
        labels[z - 1 : z + 2, y - 1 : y + 2, x - 1 : x + 2] = i
    return labels


def _ring_points(centre, radius, counts=(1, 2, 3, 4, 5), fractions=SHELL_MIDS, vs=(1, 1, 1)):
    """``counts[k]`` points at ``fractions[k]`` of ``radius`` (µm) from ``centre`` (voxels),
    spread around in the z-y plane: shell k + 1 holds counts[k] of them."""
    points = []
    for n, frac in zip(counts, fractions):
        for j in range(n):
            a = 2 * np.pi * j / n + 0.3
            dz, dy = frac * radius * np.cos(a) / vs[0], frac * radius * np.sin(a) / vs[1]
            points.append((centre[0] + round(dz), centre[1] + round(dy), centre[2]))
    return points


def test_nuclei_count_by_shell_on_a_ball():
    shape, c, R = (100, 100, 100), (50, 50, 50), 40.0
    mask = _ball(shape, c, R)
    labels = _cubes(shape, _ring_points(c, R))
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    shells = [p for p in out[spheroid.PROFILE] if p["profile"] == "shell"]
    assert [p["n_objects"] for p in shells] == [1, 2, 3, 4, 5]
    ball = 4 / 3 * np.pi * R**3
    assert out["spheroid_volume_um3"] == pytest.approx(ball, rel=0.01)
    assert out["spheroid_eq_diameter_um"] == pytest.approx(2 * R, rel=0.01)
    # shell k's volume: the ball between normalised radii (k-1)/5 and k/5
    for p in shells:
        expected = ball * ((p["to"]) ** 3 - (p["from"]) ** 3)
        assert p["volume_um3"] == pytest.approx(expected, rel=0.06)
        assert p["density_per_mm3"] == pytest.approx(p["n_objects"] / p["volume_um3"] * 1e9)
    assert out["spheroid_core_density_per_mm3"] == shells[0]["density_per_mm3"]
    assert out["spheroid_rim_density_per_mm3"] == shells[-1]["density_per_mm3"]
    cols = out[spheroid.OBJECTS]
    assert list(cols) == list(spheroid.PER_OBJECT)
    assert list(cols["shell"]) == [1, 2, 2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5]
    assert np.all(cols["volume_um3"] == 27.0)
    assert np.allclose(cols["mean_intensity"], 1.0)
    # distance in from the outline and from the centre: R (1 - f) and R f
    fracs = np.repeat(SHELL_MIDS, [1, 2, 3, 4, 5])
    assert np.allclose(cols["rim_distance_um"], R * (1 - fracs), atol=1.5)
    assert np.allclose(cols["centre_distance_um"], R * fracs, atol=1.0)


def test_depth_bands_below_the_top_surface():
    shape, c, R = (100, 60, 60), (50, 30, 30), 25.0
    mask = _ball(shape, c, R)
    # down the centre column, where the top is at z = c - R and the deepest point 2R below
    depths = [5.0, 7.0, 15.0, 25.0, 35.0, 45.0]
    labels = _cubes(shape, [(int(c[0] - R + d), 30, 30 + 3 * (d == 7.0)) for d in depths])
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    assert np.allclose(out[spheroid.OBJECTS]["depth_um"], depths, atol=1.0)
    bands = [p for p in out[spheroid.PROFILE] if p["profile"] == "depth"]
    assert [p["n_objects"] for p in bands] == [2, 1, 1, 1, 1]
    assert bands[-1]["to"] == pytest.approx(2 * R, abs=1.0)
    assert sum(p["volume_um3"] for p in bands) == out["spheroid_volume_um3"]


def test_rim_nuclei_leave_the_core_empty():
    shape, c, R = (90, 90, 90), (45, 45, 45), 35.0
    mask = _ball(shape, c, R)
    labels = _cubes(shape, _ring_points(c, R, counts=(6,), fractions=(0.95,)))
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    assert out["spheroid_core_density_per_mm3"] == 0.0
    assert out["spheroid_rim_density_per_mm3"] > 0


def test_anisotropic_voxels_measure_in_um():
    vs = (2.0, 1.0, 1.0)
    shape, R = (50, 100, 100), 40.0
    c_um = (50.0, 50.0, 50.0)
    mask = _ball(shape, c_um, R, vs)
    labels = _cubes(shape, _ring_points((25, 50, 50), R, vs=vs))
    out = spheroid.geometry(labels, mask, _meta(vs), mask.astype(float))
    assert out["spheroid_volume_um3"] == pytest.approx(4 / 3 * np.pi * R**3, rel=0.02)
    shells = [p["n_objects"] for p in out[spheroid.PROFILE] if p["profile"] == "shell"]
    assert shells == [1, 2, 3, 4, 5]
    assert np.all(out[spheroid.OBJECTS]["volume_um3"] == 54.0)


def test_a_hull_closes_the_gaps_between_nuclei():
    """The outline of a sphere packed with nuclei is the sphere, not the nuclei: a
    lattice of small balls inside radius 30 gives one filled hull of about that size."""
    shape, c = (80, 80, 80), np.array([40, 40, 40])
    grid = np.indices(shape)
    mask = np.zeros(shape, bool)
    labels = np.zeros(shape, np.int32)
    n = 0
    for p in np.ndindex(7, 7, 7):
        centre = c + (np.array(p) - 3) * 9
        if np.linalg.norm(centre - c) <= 27:
            n += 1
            ball = sum((g - ci) ** 2 for g, ci in zip(grid, centre)) <= 9
            mask |= ball
            labels[ball] = n
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    hull_r = (out["spheroid_volume_um3"] * 3 / (4 * np.pi)) ** (1 / 3)
    assert 22 <= hull_r <= 30  # inside the lattice's reach (27) plus a nucleus radius
    assert out["spheroid_volume_um3"] > 3 * mask.sum()  # the gaps between nuclei closed
    assert not np.isnan(out[spheroid.OBJECTS]["shell"]).any()
    assert out["spheroid_core_density_per_mm3"] > 0  # the core is filled, not a hole


def test_large_nuclei_pool_the_hull_grid():
    """Nuclei 20 voxels across: the hull is built on a grid pooled 5 x 5 x 5 (a shape
    that is no multiple of it padded), and still measures the ball."""
    shape, c, R = (101, 103, 107), (50, 51, 53), 45.0
    mask = _ball(shape, c, R)
    labels = np.zeros(shape, np.int32)
    labels[_ball(shape, c, 10)] = 1
    h, f = spheroid.hull(mask, (1.0, 1.0, 1.0), 20.0)
    assert f == (5, 5, 5) and h.shape == (21, 21, 22)
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    assert out["spheroid_volume_um3"] == pytest.approx(4 / 3 * np.pi * R**3, rel=0.1)
    assert out[spheroid.OBJECTS]["shell"][0] == 1


def test_only_the_largest_piece_is_the_spheroid():
    shape = (60, 60, 120)
    mask = _ball(shape, (30, 30, 30), 25) | _ball(shape, (30, 30, 100), 8)
    # nuclei packed 8 apart in each: the spacing closes the gaps, never the gap between them
    big = [
        (30 + 8 * (i - 2), 30 + 8 * (j - 2), 30 + 8 * (k - 2)) for i, j, k in np.ndindex(5, 5, 5)
    ]
    big = [p for p in big if np.linalg.norm(np.subtract(p, 30)) <= 20]
    small = [(30, 30, 96), (30, 30, 104)]
    labels = _cubes(shape, big + small)
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    assert out["spheroid_volume_um3"] == pytest.approx(4 / 3 * np.pi * 25**3, rel=0.02)
    cols = out[spheroid.OBJECTS]
    assert not np.isnan(cols["shell"][: len(big)]).any()
    assert np.isnan(cols["shell"][len(big) :]).all()
    assert np.isnan(cols["depth_um"][-1]) and np.isnan(cols["rim_distance_um"][-1])


def test_a_hull_filling_the_stack_measures_in_from_its_edges(recwarn):
    mask = np.ones((9, 9, 9), bool)
    labels = _cubes(mask.shape, [(4, 4, 4)])
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    assert out["spheroid_volume_um3"] == 729.0
    assert out[spheroid.OBJECTS]["rim_distance_um"][0] == 5.0
    texts = [str(w.message) for w in recwarn]
    assert any("first slice" in t for t in texts) and any("last slice" in t for t in texts)


def test_no_objects_no_spheroid():
    out = spheroid.geometry(np.zeros((5, 5, 5), int), np.zeros((5, 5, 5), bool), _meta(), None)
    assert all(np.isnan(out[c]) for c in report.OPTIONAL_METRICS["spheroid_geometry"])
    assert out[spheroid.PROFILE] == []
    assert all(v.size == 0 for v in out[spheroid.OBJECTS].values())


def test_objects_with_no_outline_to_draw_measure_no_spheroid():
    # objects whose foreground pools to nothing left an empty hull: max() of no voxels raised
    labels = _cubes((8, 30, 30), [(4, 15, 15)])
    out = spheroid.geometry(labels, np.zeros(labels.shape, bool), _meta(), labels * 1.0)
    assert all(np.isnan(out[c]) for c in report.OPTIONAL_METRICS["spheroid_geometry"])
    assert out[spheroid.PROFILE] == []


def test_uncalibrated_axes_are_said_plainly():
    shape, c = (40, 40, 40), (20, 20, 20)
    mask = _ball(shape, c, 12)
    labels = _cubes(shape, [c])
    with pytest.warns(RuntimeWarning, match=r"no size for z, y, x.*in pixels, not µm"):
        spheroid.geometry(labels, mask, _meta(source="z:default,y:default,x:default"), mask)


def test_a_spheroid_cut_by_the_top_slice_is_said():
    shape = (30, 40, 40)
    mask = _ball(shape, (5, 20, 20), 12)
    labels = _cubes(shape, [(5, 20, 20)])
    with pytest.warns(RuntimeWarning, match="first slice") as said:
        spheroid.geometry(labels, mask, _meta(), mask)
    assert not any("last slice" in str(w.message) for w in said)


# ---- the command line -------------------------------------------------------------------


def _spheroid_stack(folder, vs=(2.0, 1.0, 1.0)):
    """A calibrated stack of bright nuclei packed in a sphere, as ImageJ writes one."""
    shape = (30, 64, 64)
    grid = np.indices(shape).astype(float) * np.asarray(vs)[:, None, None, None]
    img = np.full(shape, 10.0, np.float32)
    for p in np.ndindex(5, 5, 5):
        centre = 30.0 + (np.array(p) - 2) * 9.0
        if np.linalg.norm(centre - 30.0) <= 20:
            img[sum((g - ci) ** 2 for g, ci in zip(grid, centre)) <= 9] = 200.0
    folder.mkdir(parents=True)
    tifffile.imwrite(
        folder / "s.tif",
        img,
        imagej=True,
        resolution=(1 / vs[2], 1 / vs[1]),
        metadata={"axes": "ZYX", "spacing": vs[0], "unit": "um"},
    )


def _run(tmp_path, name, *extra):
    args = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / name)]
    args += ["--threshold", "otsu", "--sigma", "0", "--bg-radius", "0", "--min-size", "5"]
    res = CliRunner().invoke(cli, [*args, "--no-skeleton", "--no-overlays", *extra])
    assert res.exit_code == 0, res.output
    return tmp_path / name


def test_quant3d_spheroid_geometry_adds_its_columns_and_file(tmp_path):
    _spheroid_stack(tmp_path / "in" / "A")
    counted = _run(tmp_path, "counted", "--count-objects")
    out = _run(tmp_path, "sph", "--spheroid-geometry", "--save-labels")
    assert not (counted / "spheroid_profile.csv").exists()
    a, b = pd.read_csv(counted / "per_file.csv"), pd.read_csv(out / "per_file.csv")
    added = report.OPTIONAL_METRICS["spheroid_geometry"]
    assert list(b.columns[-len(added) - 1 : -1]) == added and not set(added) & set(a.columns)
    assert b[a.columns].equals(a)  # every other measure unchanged
    assert b.loc[0, "spheroid_volume_um3"] > 0
    objs = pd.read_csv(out / "objects.csv")
    assert list(objs.columns[5:]) == list(spheroid.PER_OBJECT)
    # a count alone gives each object its size and centre (design r3 R3-14): the geometry adds the rest, the same values
    assert pd.read_csv(counted / "objects.csv").equals(objs.iloc[:, :9])
    profile = pd.read_csv(out / "spheroid_profile.csv")
    assert list(profile.columns) == [
        "file",
        "condition",
        "replicate",
        "profile",
        "bin",
        "from",
        "to",
        "n_objects",
        "volume_um3",
        "density_per_mm3",
    ]
    assert len(profile) == spheroid.SHELLS + spheroid.DEPTH_BANDS
    per = profile.groupby("profile")["n_objects"].sum()
    assert per["shell"] == per["depth"] == b.loc[0, "n_objects"]
    assert json.loads((out / "run_config.json").read_text())["spheroid_geometry"]
    # the run's labels carry the stack's calibration, and score against themselves
    with tifffile.TiffFile(out / "labels" / "A" / "s.tif") as tif:
        assert tif.imagej_metadata["spacing"] == 2.0 and tif.imagej_metadata["unit"] == "um"
    res = CliRunner().invoke(
        cli,
        ["validate", str(out), str(out / "labels"), "--batch", "--output", str(tmp_path / "v")],
    )
    assert res.exit_code == 0, res.output
    assert pd.read_csv(tmp_path / "v" / "validation.csv")["f1"].tolist() == [1.0]


def test_help_says_what_spheroid_geometry_adds():
    text = " ".join(CliRunner().invoke(cli, ["quant3d", "--help"]).output.split())
    said = text.split("--spheroid-geometry", 1)[1]
    assert "spheroid_profile.csv" in said and report.ADDS_COLUMNS in said
    assert "--spheroid-geometry" not in CliRunner().invoke(cli, ["quant2d", "--help"]).output


# ---- calibrated label images ------------------------------------------------------------


@pytest.mark.parametrize("shape", [(4, 6, 8), (6, 8)])
def test_label_tiff_round_trips_with_its_calibration(tmp_path, shape):
    labels = np.arange(np.prod(shape), dtype=np.int64).reshape(shape) % 7
    vs = (2.5, 0.5, 0.25)[-len(shape) :]
    buffer = io.BytesIO()
    cli_labels.write_label_tiff(buffer, labels, vs)
    with tifffile.TiffFile(io.BytesIO(buffer.getvalue())) as tif:
        assert tif.asarray().dtype == np.uint16
        np.testing.assert_array_equal(tif.asarray(), labels)
        assert tif.imagej_metadata["unit"] == "um"
        x = tif.pages[0].tags["XResolution"].value
        assert x[0] / x[1] == pytest.approx(4.0)
        if len(shape) == 3:
            assert tif.imagej_metadata["spacing"] == 2.5


def test_a_label_tiff_of_more_than_65535_objects_keeps_its_calibration(tmp_path):
    labels = np.arange(1, 300 * 300 + 1, dtype=np.int64).reshape(1, 300, 300)
    cli_labels.write_label_tiff(tmp_path / "l.tif", labels, (3.0, 2.0, 2.0))
    with tifffile.TiffFile(tmp_path / "l.tif") as tif:
        np.testing.assert_array_equal(tif.asarray().reshape(labels.shape), labels)
        assert tif.asarray().dtype == np.uint32
    # every axis's size reads back, the z-step too (OME-TIFF: ImageJ's format holds no 32-bit
    # integers, and a TIFF's resolution has no z)
    from fluorostats import io as iq_io

    _, meta = iq_io.load_volume(tmp_path / "l.tif")
    assert tuple(meta["voxel_size_um"]) == pytest.approx((3.0, 2.0, 2.0))
    assert not report.missing_axes(meta["voxel_size_source"])


def test_the_save_labels_help_says_what_each_label_image_is():
    (flag,) = [p for p in cli.commands["quant3d"].params if p.name == "save_labels"]
    words = " ".join(flag.help.split())
    assert (
        "16-bit TIFF with the pixel size as its resolution and the z-step as ImageJ's spacing"
        in words
    )
    assert (
        "32-bit OME-TIFF with PhysicalSizeX, PhysicalSizeY and PhysicalSizeZ past 65,535" in words
    )
    assert "as ImageJ reads them" not in words


def test_uncalibrated_labels_carry_no_calibration(tmp_path):
    labels = np.zeros((3, 5, 5), np.uint16)
    labels[1, 2, 2] = 1
    meta = _meta(source="z:file,y:default,x:default")
    assert cli_labels.label_calibration(meta) is None and cli_labels.label_calibration(None) is None
    assert cli_labels.label_calibration(_meta((2, 1, 1))) == (2.0, 1.0, 1.0)
    cli_labels.save_labels(labels, labels.shape, (slice(None),) * 3, tmp_path / "l.tif", meta)
    with tifffile.TiffFile(tmp_path / "l.tif") as tif:
        assert tif.imagej_metadata is None
        np.testing.assert_array_equal(tif.asarray(), labels)


def _lattice(shape, centre, reach, step):
    """3 x 3 x 3 nuclei every ``step`` voxels within ``reach`` of ``centre``: a mask of them
    and their labels."""
    k = int(reach // step)
    points = [
        tuple(int(c + step * (i - k)) for c, i in zip(centre, idx))
        for idx in np.ndindex(2 * k + 1, 2 * k + 1, 2 * k + 1)
    ]
    points = [p for p in points if np.linalg.norm(np.subtract(p, centre)) <= reach]
    labels = _cubes(shape, points)
    return labels > 0, labels


def test_sparse_nuclei_are_outlined_by_their_spacing():
    """Nuclei 3 µm across but 10 µm apart: a closing one diameter wide would leave a sponge;
    the hull closes by their spacing, so it is the ball they fill."""
    shape, c = (80, 80, 80), (40, 40, 40)
    mask, labels = _lattice(shape, c, 30, 10)
    assert spheroid.closing_radius_um(np.argwhere(labels)[:1].astype(float), np.ones(1)) == 1.0
    out = spheroid.geometry(labels, mask, _meta(), mask.astype(float))
    hull_r = (out["spheroid_volume_um3"] * 3 / (4 * np.pi)) ** (1 / 3)
    assert 24 <= hull_r <= 32  # the lattice reaches 30, its outer nuclei facetted
    assert out["spheroid_volume_um3"] > 10 * mask.sum()  # filled, not a sponge of nuclei
    assert not np.isnan(out[spheroid.OBJECTS]["shell"]).any()


def test_an_outline_round_part_of_the_nuclei_says_so(recwarn):
    shape = (40, 40, 160)
    a, la = _lattice(shape, (20, 20, 30), 12, 6)
    b, lb = _lattice(shape, (20, 20, 130), 12, 6)
    labels = np.where(lb > 0, lb + la.max(), la)
    spheroid.geometry(labels, a | b, _meta(), (a | b).astype(float))
    texts = [str(w.message) for w in recwarn]
    assert any("encloses" in t and "too far apart" in t for t in texts)

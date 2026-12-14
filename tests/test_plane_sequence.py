"""A z-stack saved plane by plane (`plane_sequence`): one stack, never many samples
(gen-engine M3)."""

from __future__ import annotations

import json
from pathlib import Path

import imageio.v3 as iio
import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import io as fio
from fluorostats import plane_sequence
from fluorostats.depth_manifest import load_manifest
from fluorostats.cli import cli
from fluorostats.gui import files as gui_files


def _plane(c: int, z: int, offset: int = 0) -> np.ndarray:
    img = np.full((32, 32), 10 * c + z + offset, np.uint16)
    img[8:20, 8:20] += 1000  # one bright object in every plane
    return img


def lasx(
    folder: Path, name: str = "Series001", n_z: int = 4, n_c: int = 2, offset: int = 0
) -> Path:
    """LAS X's "Export TIFF": Series001_z00_ch00.tif … one file per plane."""
    folder.mkdir(parents=True, exist_ok=True)
    for z in range(n_z):
        for c in range(n_c):
            tifffile.imwrite(
                folder / f"{name}_z{z:02d}_ch{c:02d}.tif",
                _plane(c, z, offset),
                resolution=(2.0, 2.0),
                imagej=True,
                metadata={"unit": "um"},
            )
    return folder


@pytest.mark.parametrize(
    "name, index",
    [
        ("Series001_z03_ch01.tif", ("Series001", {"z": 3, "c": 1})),
        ("Image_z01c1.tif", ("Image", {"z": 1, "c": 1})),
        ("s_t0_z2.ome.tif", ("s", {"t": 0, "z": 2})),
        ("gel_ch1.tif", None),  # no z: not a plane of a stack
        ("gel_z1_z2.tif", None),
        ("Series001_z03.czi", None),
    ],
)
def test_a_plane_is_known_by_its_z_index(name, index):
    assert plane_sequence.plane_index(Path(name)) == index


def test_a_folder_of_one_stacks_planes_is_that_stack(tmp_path):
    folder = lasx(tmp_path / "Series001")
    assert plane_sequence.is_plane_folder(folder)
    arr, meta = fio.load_volume(folder)
    assert arr.shape == (2, 4, 32, 32)
    assert arr[1, 3, 0, 0] == 13 and arr[0, 2, 0, 0] == 2  # channel, then z
    assert meta["format"] == "plane_sequence"
    assert meta["voxel_size_um"][1:] == (0.5, 0.5)
    assert meta["voxel_size_source"] == "z:default,y:file,x:file"
    assert gui_files.classify(folder)[0] == "volume"


def test_png_planes_of_zen_names_read_uncalibrated(tmp_path):
    folder = tmp_path / "Image"
    folder.mkdir()
    for z in (1, 2, 3):
        iio.imwrite(folder / f"Image_z{z:02d}c1.png", _plane(0, z).astype(np.uint8))
    arr, meta = fio.load_volume(folder)
    assert arr.shape == (1, 3, 32, 32) and meta["voxel_size_um"] == (1.0, 1.0, 1.0)


def test_a_folder_is_no_plane_stack_beside_other_images(tmp_path):
    folder = lasx(tmp_path / "f", n_z=2, n_c=1)
    tifffile.imwrite(folder / "overview.tif", _plane(0, 0))
    assert not plane_sequence.is_plane_folder(folder)
    assert not plane_sequence.is_plane_folder(folder / "overview.tif")


@pytest.mark.parametrize(
    "drop, extra, why",
    [
        ("Series001_z01_ch01.tif", None, "no plane for z 1, channel 1"),
        (None, ("Series001_t1_z00_ch00.tif", _plane(0, 0)), "planes of 2 time points"),
        (None, ("Series001_z04_ch00.tif", np.zeros((3, 8, 8), np.uint16)), "not a single plane"),
        (None, ("Series001_z04_ch00.tif", np.zeros((8, 8), np.uint16)), "not all the same size"),
    ],
)
def test_a_plane_stack_that_cannot_be_put_together_is_refused(tmp_path, drop, extra, why):
    folder = lasx(tmp_path / "Series001", n_z=4, n_c=2 if drop else 1)
    if drop:
        (folder / drop).unlink()
    if extra:
        tifffile.imwrite(folder / extra[0], extra[1])
    with pytest.raises(ValueError, match=why):
        plane_sequence.load_plane_sequence(folder)


def _quant(kind: str, root: Path, out: Path):
    args = [kind, "--input", str(root), "--output", str(out), "--no-plots"]
    return CliRunner().invoke(cli, args + (["--no-skeleton"] if kind == "quant3d" else []))


def test_quant3d_measures_a_plane_folder_as_one_stack(tmp_path):
    for cond in ("A", "B"):
        lasx(tmp_path / "in" / cond / "Series001")
    res = _quant("quant3d", tmp_path / "in", tmp_path / "out")
    assert res.exit_code == 0, res.output
    assert len(pd.read_csv(tmp_path / "out" / "per_file.csv")) == 2


@pytest.mark.parametrize("kind", ["quant2d", "quant3d"])
def test_planes_are_never_measured_as_many_samples(tmp_path, kind):
    # a stack's 8 planes in quant2d (or beside another image in quant3d): 8 "samples"
    root = lasx(tmp_path / "in")
    if kind == "quant3d":
        tifffile.imwrite(root / "overview.tif", _plane(0, 0))
    res = _quant(kind, root, tmp_path / "out")
    assert res.exit_code == 2
    assert "look like z-stacks saved plane by plane" in res.output
    assert "8 files like Series001_z00_ch00.tif" in res.output


def test_several_stacks_in_one_folder_are_each_read(tmp_path):
    folder = lasx(tmp_path / "f", "Series001", n_z=3, n_c=1)
    lasx(folder, "Series002", n_z=5, n_c=1, offset=100)
    assert plane_sequence.is_plane_folder(folder)
    assert fio.series_names(folder) == ["Series001", "Series002"]
    first, second = (fio.load_volume(fio.frame_of(folder, None, i))[0] for i in (0, 1))
    assert first.shape == (1, 3, 32, 32) and second.shape == (1, 5, 32, 32)
    assert second[0, 4, 0, 0] == 104
    with pytest.warns(RuntimeWarning, match="reading the first of 2 stacks only"):
        assert fio.load_volume(folder)[0].shape == (1, 3, 32, 32)
    with pytest.raises(ValueError, match="image .series. 3 was asked for; the file has 2"):
        fio.load_volume(fio.Frame(folder, frame=None, series=2))


def test_quant3d_measures_each_stack_of_a_folder_as_a_sample(tmp_path):
    root = lasx(tmp_path / "in", n_z=3, n_c=1)
    lasx(root, "Series002", n_z=3, n_c=1)
    res = _quant("quant3d", root, tmp_path / "out")
    assert res.exit_code == 0, res.output
    rows = pd.read_csv(tmp_path / "out" / "per_file.csv")
    assert rows["file"].tolist() == ["in [Series001]", "in [Series002]"]


def test_a_depth_manifest_names_the_folder_once_for_every_stack_in_it(tmp_path):
    folder = lasx(tmp_path / "f", "Series001", n_z=3, n_c=1)
    lasx(folder, "Series002", n_z=3, n_c=1)
    spec = tmp_path / "manifest.json"
    stacks = [{"label": "gel", "path": str(folder)}]
    spec.write_text(json.dumps({"groups": [{"name": "A", "stacks": stacks}]}))
    got = load_manifest(spec)["groups"][0]["stacks"]
    assert [(st["label"], st["series"]) for st in got] == [("gel [Series001]", 0), ("gel [Series002]", 1)]  # fmt: skip

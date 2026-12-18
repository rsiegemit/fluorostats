"""A container's every image (OME-TIFF series, LIF images, CZI scenes, ND2 positions) is
an input of its own (`io.Frame`), never only the first (gen-engine M2)."""

from __future__ import annotations

import importlib
import json
import pickle
import sys
import types
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner
from cli_data import blob_3d

from fluorostats import cli_conditions
from fluorostats import cli_measure, cli_paths, io, io_vendors, manifest, notes
from fluorostats.cli import cli
from fluorostats.io import Frame
from fluorostats.io_canonical import series, series_at

NAMES = ["GelA_1", "GelA_2", "GelB_1", "GelB_2"]


def container(path: Path, names=NAMES) -> Path:
    """An OME-TIFF of one z-stack per name, the i-th at pixel size 0.5 * (i + 1) µm."""
    with tifffile.TiffWriter(path, ome=True) as w:
        for i, name in enumerate(names):
            size = 0.5 * (i + 1)
            meta = {"axes": "ZYX", "Name": name, "PhysicalSizeX": size, "PhysicalSizeY": size}
            w.write(blob_3d(i) + i, metadata={**meta, "PhysicalSizeZ": 2.0})
    return path


def test_each_series_of_an_ome_tiff_is_read_on_its_own(tmp_path):
    path = container(tmp_path / "Experiment.ome.tif")
    assert io.series_names(path) == NAMES
    image = io.frame_of(path, None, 2)
    assert image.label == "Experiment.ome.tif [GelB_1]"
    arr, meta = io.load_volume(image)
    assert np.array_equal(arr[0], blob_3d(2) + 2) and meta["voxel_size_um"] == (2.0, 1.5, 1.5)
    with pytest.warns(RuntimeWarning, match="reading the first of 4 series only"):
        assert np.array_equal(io.load_volume(path)[0][0], blob_3d(0))
    with pytest.raises(ValueError, match="has 4 images .series.; series 4 is not one"):
        io.frame_of(path, None, 4)
    # a header-only read takes the chosen series too
    with series(3):
        assert io.read_volume_layout(path)[1]["voxel_size_um"][1] == 2.0
        assert io.read_voxel_size(path)[0][1] == 2.0


def test_a_2d_series_is_read_as_an_image(tmp_path):
    path = tmp_path / "fields.ome.tif"
    with tifffile.TiffWriter(path, ome=True) as w:
        for i in range(2):
            w.write(np.full((8, 8), i + 1, np.uint16), metadata={"axes": "YX"})
    assert io.series_names(path) == ["Image0", "Image1"]  # tifffile names them
    assert io.load_image(io.frame_of(path, None, 1))[0].max() == 2


def test_a_series_is_an_input_like_a_time_point():
    image = Frame("/d/x.lif", frame=None, series=1, series_name="")
    assert image.label == "x.lif [series 2]" and repr(image).endswith("series=1)")
    both = pickle.loads(pickle.dumps(Frame("/d/x.lif", frame=2, series=0, series_name="A")))
    assert (both.frame, both.series, both.series_name, both.label) == (2, 0, "A", "x.lif [A, t 3]")
    assert cli_paths.sample_stem(both) == "x_s1_t3" and cli_paths.sample_name(both) == both.label
    assert io.series_names(Path("/d")) == ["d"] and io.series_names(Path("/d/a.png")) == ["a.png"]
    with (
        series(5),
        pytest.raises(ValueError, match="image .series. 6 was asked for; the file has 2"),
    ):
        series_at(2)


def test_quant_measures_every_series_grouped_by_its_name(tmp_path):
    folder = tmp_path / "in"
    folder.mkdir()
    container(folder / "Experiment.ome.tif")
    out = tmp_path / "out"
    args = ["quant3d", "--input", str(folder), "--output", str(out), "--no-plots", "--no-skeleton"]
    res = CliRunner().invoke(cli, [*args, "--condition-from", "filename"])
    assert res.exit_code == 0, res.output
    rows = pd.read_csv(out / "per_file.csv")
    assert rows["condition"].tolist() == ["GelA", "GelA", "GelB", "GelB"]
    assert rows["file"].tolist() == [f"Experiment.ome.tif [{n}]" for n in NAMES]
    record = json.loads((out / "run_config.json").read_text("utf-8"))
    assert "series_as_samples" in {n["code"] for n in record["notes"]}


def test_conditions_name_a_series_or_take_every_one(tmp_path):
    folder = tmp_path / "in"
    folder.mkdir()
    path = container(folder / "Experiment.ome.tif")
    files = [path]

    def groups(*stacks):
        spec = tmp_path / "conditions.json"
        spec.write_text(json.dumps({"groups": [{"name": "A", "stacks": list(stacks)}]}))
        return spec

    whole = cli_conditions.condition_groups(groups({"path": "in/Experiment.ome.tif"}), files)
    assert [f.series for f in whole[0]] == [0, 1, 2, 3]
    assert [st["series"] for st in whole[2][0]["stacks"]] == [0, 1, 2, 3]
    one, of, _ = cli_conditions.condition_groups(groups({"path": "in/Experiment.ome.tif", "series": 1}), files)  # fmt: skip
    assert [f.label for f in one] == ["Experiment.ome.tif [GelA_2]"]
    # every time point of the series (--time-points each) takes its condition
    assert cli_conditions.get_condition(Frame(path, frame=3, series=1), of) == "A"
    for bad, why in ((7, "has 4 series; series 7 is not one"), (-1, "series -1 of")):
        with pytest.raises(Exception, match=why):
            cli_conditions.condition_groups(groups({"path": "in/Experiment.ome.tif", "series": bad}), files)  # fmt: skip
    with pytest.raises(Exception, match="has 1 time points; time_point 2 is not one"):
        cli_conditions.condition_groups(groups({"path": "in/Experiment.ome.tif", "series": 0, "time_point": 2}), files)  # fmt: skip


def test_a_manifest_stack_names_its_series(tmp_path):
    st = {"path": str(tmp_path), "label": "a", "series": -2}
    problems = manifest._stack_problems("g", st, None, None)
    assert any("series must be a whole number from 0, got -2" in p for p in problems)


def test_each_series_leaves_a_single_image_and_a_chosen_series_alone(tmp_path):
    single = tmp_path / "s.tif"
    tifffile.imwrite(single, blob_3d(0))
    chosen = Frame(container(tmp_path / "c.ome.tif"), frame=None, series=1)
    assert cli_measure.each_series([single, chosen]) == [single, chosen]


# --- the vendor containers, with fake readers (as tests/test_io_vendors*.py) ---


def _stack(value: int) -> np.ndarray:
    return np.full((3, 8, 8), value, np.uint16)  # (Z, Y, X)


def test_a_lif_image_is_chosen_by_its_series(monkeypatch, tmp_path):
    reader = types.ModuleType("readlif.reader")

    class Image:
        def __init__(self, i):
            self.channels, self.scale, self.i = 1, None, i
            self.dims = types.SimpleNamespace(z=3, t=1, m=1)

        def get_frame(self, z, t, c):
            return _stack(self.i + 1)[z]

    class LifFile:
        def __init__(self, path):
            self.image_list = [{"name": "Gel 1"}, {"name": ""}]

        def get_image(self, i):
            return Image(i)

    reader.LifFile = LifFile
    package = types.ModuleType("readlif")
    package.reader = reader
    monkeypatch.setitem(sys.modules, "readlif", package)
    monkeypatch.setitem(sys.modules, "readlif.reader", reader)
    path = tmp_path / "x.lif"
    path.write_bytes(b"")
    assert io.series_names(path) == ["Gel 1", "Series 2"]
    assert io.load_volume(Frame(path, frame=None, series=1))[0].max() == 2


def test_a_czi_scene_is_chosen_by_its_series(monkeypatch, tmp_path):
    fake = types.ModuleType("czifile")

    class CziFile:
        scenes = {0: types.SimpleNamespace(axes="ZYX"), 5: types.SimpleNamespace(axes="ZYX")}

        def __init__(self, path):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def asarray(self, scene):
            return _stack(scene + 1)

        def metadata(self):
            return ""

    fake.CziFile = CziFile
    monkeypatch.setitem(sys.modules, "czifile", fake)
    path = tmp_path / "x.czi"
    path.write_bytes(b"")
    assert io.series_names(path) == ["Scene 1", "Scene 2"]
    assert io.load_volume(Frame(path, frame=None, series=1))[0].max() == 6
    assert io_vendors._czi_axes(types.SimpleNamespace(axes=None)) is None


def test_an_nd2_position_is_chosen_by_its_series(monkeypatch, tmp_path):
    fake = types.ModuleType("nd2")
    arr = np.stack([_stack(1), _stack(2), _stack(3)])  # (P, Z, Y, X)

    class ND2File:
        sizes = {"P": 3, "Z": 3, "Y": 8, "X": 8}
        metadata = types.SimpleNamespace(channels=[])

        def __init__(self, path):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def asarray(self):
            return arr

        def voxel_size(self):
            return types.SimpleNamespace(x=1.0, y=1.0, z=1.0)

    fake.ND2File = ND2File
    monkeypatch.setitem(sys.modules, "nd2", fake)
    path = tmp_path / "x.nd2"
    path.write_bytes(b"")
    assert io.series_names(path) == ["Position 1", "Position 2", "Position 3"]
    assert io.load_volume(Frame(path, frame=None, series=2))[0].max() == 3


# --- a container named in a depth, domains or Live/Dead manifest without a series ---


@pytest.mark.parametrize("driver", ["depth_manifest", "domains_batch", "viability_manifest"])
def test_a_manifest_container_without_series_is_each_of_its_images(driver, tmp_path):
    path = container(tmp_path / "Experiment.ome.tif")
    single = tmp_path / "single.tif"
    tifffile.imwrite(single, blob_3d(0))
    stacks = [
        {"label": "Exp", "path": str(path)},
        {"label": "one", "path": str(path), "series": 2},
        {"label": "plain", "path": str(single)},
    ]
    spec = tmp_path / "manifest.json"
    spec.write_text(json.dumps({"groups": [{"name": "A", "stacks": stacks}]}))
    load = importlib.import_module(f"fluorostats.{driver}").load_manifest
    with notes.collecting() as caught:
        loaded = load(spec)
    got = loaded["groups"][0]["stacks"]
    assert [(st["label"], st.get("series")) for st in got] == [
        *((f"Exp [{n}]", i) for i, n in enumerate(NAMES)),
        ("one", 2),
        ("plain", None),
    ]
    said = [w.message for w in caught if getattr(w.message, "code", "") == "series_as_samples"]
    assert len(said) == 1 and "Experiment.ome.tif: its 4 images (series)" in str(said[0])


def test_a_depth_run_measures_every_series_and_says_so(tmp_path):
    path = container(tmp_path / "Experiment.ome.tif")
    out = tmp_path / "out"
    stacks = [{"label": "Exp", "path": str(path)}]
    spec = {"output_dir": str(out), "groups": [{"name": "A", "stacks": stacks}]}
    (tmp_path / "manifest.json").write_text(json.dumps(spec))
    res = CliRunner().invoke(cli, ["depth", str(tmp_path / "manifest.json")])
    assert res.exit_code == 0, res.output
    stacks = pd.read_csv(out / "auc_per_stack.csv")["stack"].tolist()
    assert stacks == [f"Exp [{n}]" for n in NAMES]
    record = json.loads((out / "run_config.json").read_text("utf-8"))
    assert "series_as_samples" in {n["code"] for n in record["notes"]}

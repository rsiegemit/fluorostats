"""Tests for fluorostats.backend and the steps it sends to the GPU.

Without a GPU the GPU steps run here on a stand-in whose modules are the CPU libraries
themselves (NumPy, scipy.ndimage, scikit-image, which CuPy and cuCIM mirror): each step's
result must then be exactly the CPU path's, which checks the routing and every line of the
GPU code. tests/test_backend_gpu.py compares the real GPU with the CPU where there is one.
"""

from __future__ import annotations

import json
import sys
from types import SimpleNamespace

import numpy as np
import pytest
import scipy.ndimage
import skimage
import skimage.feature
import skimage.filters
import skimage.measure
import skimage.morphology
from click.testing import CliRunner

from fluorostats import (
    backend,
    distance,
    domains,
    metrics_3d,
    objects,
    preprocess,
    segment,
    skeleton,
)
from fluorostats.cli import cli
from fluorostats.cli_options import device_option


class FakeOutOfMemory(Exception):
    pass


def stand_in(freed: list | None = None) -> SimpleNamespace:
    """A GPU namespace made of the CPU libraries (`backend.gpu`'s fields)."""
    return SimpleNamespace(
        xp=np,
        ndi=scipy.ndimage,
        ski=skimage,
        name="Stand-in GPU",
        oom=FakeOutOfMemory,
        free=lambda: (freed if freed is not None else []).append(True),
    )


@pytest.fixture
def no_gpu(monkeypatch):
    monkeypatch.setattr(backend, "gpu", lambda: None)
    monkeypatch.delenv(backend.DEVICE_ENV, raising=False)


@pytest.fixture
def fake_gpu(monkeypatch):
    g = stand_in()
    monkeypatch.setattr(backend, "gpu", lambda: g)
    monkeypatch.setenv(backend.DEVICE_ENV, backend.GPU)
    return g


def both(fn, monkeypatch, *args, **kw):
    """``fn(*args, **kw)`` on the CPU, then on the stand-in GPU."""
    monkeypatch.setenv(backend.DEVICE_ENV, backend.CPU)
    cpu = fn(*args, **kw)
    monkeypatch.setenv(backend.DEVICE_ENV, backend.GPU)
    return cpu, fn(*args, **kw)


def same(a, b):
    a, b = np.asarray(a), np.asarray(b)
    assert a.dtype == b.dtype and a.shape == b.shape
    assert np.array_equal(a, b, equal_nan=a.dtype.kind == "f")


# --- choosing a device ----------------------------------------------------------------


def test_resolve_takes_the_gpu_only_when_there_is_one(no_gpu, monkeypatch):
    assert backend.resolve("cpu") == "cpu"
    assert backend.resolve("auto") == "cpu"
    with pytest.raises(ValueError, match=backend.NO_GPU):
        backend.resolve("gpu")
    with pytest.raises(ValueError, match="device must be one of auto, cpu, gpu"):
        backend.resolve("tpu")
    monkeypatch.setattr(backend, "gpu", stand_in)
    assert backend.resolve("auto") == backend.resolve("gpu") == "gpu"
    assert backend.resolve("cpu") == "cpu"


def test_using_sets_the_device_for_the_block_and_its_workers(no_gpu, monkeypatch):
    with backend.using("auto") as device:
        assert device == "cpu" and not backend.on_gpu()
    assert backend.DEVICE_ENV not in __import__("os").environ
    monkeypatch.setattr(backend, "gpu", stand_in)
    monkeypatch.setenv(backend.DEVICE_ENV, "cpu")
    with backend.using("gpu"):
        assert backend.on_gpu()
    assert not backend.on_gpu()  # the earlier value is back


def test_record_names_the_gpu_and_its_libraries(no_gpu, monkeypatch):
    assert backend.record() == {"device": "cpu"}
    assert backend.status() == {"gpu": None, "message": backend.NO_GPU}
    monkeypatch.setattr(backend, "gpu", stand_in)
    monkeypatch.setitem(sys.modules, "cupy", SimpleNamespace(__version__="14.0"))
    monkeypatch.setitem(sys.modules, "cucim", None)  # not installed: no version
    with backend.using("gpu"):
        assert backend.record() == {
            "device": "gpu",
            "gpu_name": "Stand-in GPU",
            "cupy": "14.0",
            "cucim": None,
        }
    assert backend.status() == {"gpu": "Stand-in GPU", "message": "Stand-in GPU"}


def test_gpu_imports_cupy_and_cucim_once_and_none_without_them(monkeypatch):
    backend.gpu.cache_clear()
    monkeypatch.setattr(backend.importlib, "import_module", _no_module)
    assert backend.gpu() is None
    backend.gpu.cache_clear()
    pool = SimpleNamespace(free_all_blocks=lambda: None)
    cupy = SimpleNamespace(
        cuda=SimpleNamespace(
            runtime=SimpleNamespace(getDeviceProperties=lambda i: {"name": b"Some GPU"}),
            memory=SimpleNamespace(OutOfMemoryError=MemoryError),
        ),
        get_default_memory_pool=lambda: pool,
    )
    modules = {"cupy": cupy, "cupyx.scipy.ndimage": "ndi", "cucim.skimage": "ski"}
    monkeypatch.setattr(backend.importlib, "import_module", lambda n: modules.get(n, n))
    g = backend.gpu()
    assert (g.xp, g.ndi, g.ski, g.name, g.oom) == (cupy, "ndi", "ski", "Some GPU", MemoryError)
    assert g.free is pool.free_all_blocks
    assert backend._text("str name") == "str name"
    backend.gpu.cache_clear()


def _no_module(name):
    raise ImportError(name)


def test_offload_runs_on_the_cpu_unless_the_gpu_can(no_gpu, monkeypatch):
    def step(g, x):
        if x == "big":
            raise FakeOutOfMemory()
        return (g.name, x)

    assert backend.offload(step, 1) is None  # not on the GPU
    monkeypatch.setenv(backend.DEVICE_ENV, "gpu")
    assert backend.offload(step, 1) is None  # on the GPU, but none here
    freed: list = []
    monkeypatch.setattr(backend, "gpu", lambda: stand_in(freed))
    assert backend.offload(step, 1) == ("Stand-in GPU", 1)
    with pytest.warns(RuntimeWarning, match="too little memory for step; it ran on the CPU"):
        assert backend.offload(step, "big") is None
    assert freed == [True]


# --- each GPU step computes what the CPU computes -------------------------------------


def _stack(dtype=np.float64, shape=(6, 40, 48), seed=0):
    rng = np.random.default_rng(seed)
    vol = rng.normal(100, 20, shape)
    vol[:, 10:20, 10:30] += 200
    return vol.astype(dtype)


def _valid(shape):
    v = np.ones(shape, bool)
    v[..., :5] = False
    return v


@pytest.mark.parametrize("dtype", [np.float64, np.float32, np.uint16])
def test_denoise_and_background(monkeypatch, fake_gpu, dtype):
    vol = _stack(dtype)
    for arr in (vol, vol[0]):
        for valid in (None, _valid(arr.shape)):
            same(*both(preprocess.denoise, monkeypatch, arr, 1.5, valid))
            same(*both(preprocess.background_subtract, monkeypatch, arr, 4, valid))


def test_binarize_and_labels(monkeypatch, fake_gpu):
    vol = _stack()
    for arr in (vol, vol[0]):
        for opening in segment.OPENINGS:
            for valid in (None, _valid(arr.shape)):
                same(*both(segment.binarize, monkeypatch, arr, "otsu", 8, 1.0, opening, valid))
        mask = arr > 130
        cpu, gpu = both(segment.label_compact, monkeypatch, mask)
        same(cpu[0], gpu[0])
        assert cpu[1] == gpu[1] > 1
        for min_size in (0, 5):
            cpu, gpu = both(objects.label_3d, monkeypatch, mask, min_size)
            same(cpu[0], gpu[0])
            assert cpu[1] == gpu[1]
        labels = objects.label_3d(mask)[0]
        labels[labels == 2] = 0  # a label missing: no row for it
        same(*both(objects.object_centroids, monkeypatch, labels))
        same(*both(objects.object_centroids, monkeypatch, np.zeros_like(labels)))


def test_large_label_counts_take_int32(fake_gpu, monkeypatch):
    mask = np.zeros((3, 256, 520), bool)
    mask[::2, ::2, ::2] = True  # 2 x 128 x 260 = 66,560 isolated voxels
    labels, n = segment.label_compact(mask)
    assert n == 66_560 and labels.dtype == np.int32


def test_topology_and_distance(monkeypatch, fake_gpu):
    mask = _stack() > 130
    for fn in (metrics_3d.euler_number_3d, skeleton._neighbour_counts):
        same(*both(fn, monkeypatch, mask))
    assert both(metrics_3d.connectivity_metrics, monkeypatch, mask)[1]["euler_number"] != 0
    for sampling in (None, (2.0, 0.5, 0.5)):
        same(*both(distance.distance_transform, monkeypatch, mask, sampling))
        cpu, gpu = both(distance.distance_transform, monkeypatch, mask, sampling, True)
        same(cpu[0], gpu[0])
        same(cpu[1], gpu[1])


def test_domains(monkeypatch, fake_gpu):
    from test_domains import ALL, VS, _with_spheres

    vol = _with_spheres(2.5)

    def segment():
        seg = domains.segment_domains(vol, VS, ALL, background_sigma_um=100.0)
        return seg, domains.domain_table(seg, vol)

    (cpu, cpu_table), (gpu, gpu_table) = both(segment, monkeypatch)
    assert cpu.labels.max() >= 3
    for field in ("labels", "depleted", "rejected", "matrix", "usable", "smoothed", "background"):
        same(getattr(cpu, field), getattr(gpu, field))
    for column, values in cpu_table.items():
        same(values, gpu_table[column])


# --- the command line -----------------------------------------------------------------


def test_a_manifest_device_must_be_a_device():
    from fluorostats.manifest import reading_of, reading_problems

    assert reading_problems({"device": "tpu"}) == [
        "device must be one of ('auto', 'cpu', 'gpu'), got 'tpu'"
    ]
    assert reading_of({"device": "tpu"}) == {}
    assert reading_of({"device": "gpu"}) == {"device": "gpu"}


def _blobs(root):
    import tifffile

    for cond in ("a", "b"):
        (root / cond).mkdir(parents=True)
        tifffile.imwrite(root / cond / f"{cond}.tif", _stack(np.uint16, seed=ord(cond)))
    return root


def test_device_is_chosen_recorded_and_refused_without_a_gpu(tmp_path, no_gpu, monkeypatch):
    data = _blobs(tmp_path / "data")
    base = ["quant3d", "--input", str(data), "--no-plots", "--no-overlays", "--workers", "1"]
    out = tmp_path / "gpu"
    r = CliRunner().invoke(cli, [*base, "--output", str(out), "--device", "gpu"])
    assert r.exit_code == 2 and backend.NO_GPU in r.output
    out = tmp_path / "auto"
    r = CliRunner().invoke(cli, [*base, "--output", str(out)])
    assert r.exit_code == 0, r.output
    record = json.loads((out / "run_config.json").read_text())
    assert record["device"] == "cpu"
    monkeypatch.setattr(backend, "gpu", stand_in)
    out = tmp_path / "fake"
    r = CliRunner().invoke(cli, [*base, "--output", str(out)], env={backend.DEVICE_ENV: "auto"})
    assert r.exit_code == 0, r.output
    record = json.loads((out / "run_config.json").read_text())
    assert record["device"] == "gpu" and record["gpu_name"] == "Stand-in GPU"
    cpu_rows = (tmp_path / "auto" / "per_file.csv").read_text()
    assert (out / "per_file.csv").read_text() == cpu_rows  # the stand-in computes the CPU's


def test_a_manifest_names_its_device(tmp_path, no_gpu, monkeypatch):
    import click

    seen = []

    @click.command()
    @click.argument("manifest")
    @device_option
    def probe(manifest):
        seen.append(backend.on_gpu())

    monkeypatch.setattr(backend, "gpu", stand_in)
    path = tmp_path / "m.json"
    for device, on in (("cpu", False), ("gpu", True)):
        path.write_text(json.dumps({"device": device}))
        assert CliRunner().invoke(probe, [str(path)]).exit_code == 0
        assert seen.pop() is on
    path.write_text(json.dumps({"device": "gpu"}))
    assert CliRunner().invoke(probe, [str(path), "--device", "cpu"]).exit_code == 0
    assert seen.pop() is False  # the option over the manifest
    env = {backend.DEVICE_ENV: "cpu"}  # the interface's setting
    assert CliRunner().invoke(probe, [str(path)], env=env).exit_code == 0
    assert seen.pop() is True  # the manifest over the environment
    path.write_text("{}")
    assert CliRunner().invoke(probe, [str(path)], env=env).exit_code == 0
    assert seen.pop() is False  # the environment when the manifest says nothing

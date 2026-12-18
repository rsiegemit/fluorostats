"""Tests for fluorostats.backend and the steps it sends to the GPU.

Without a GPU the GPU steps run here on a stand-in whose modules are the CPU libraries
themselves (NumPy, scipy.ndimage, scikit-image, which CuPy and cuCIM mirror): each step's
result must then be exactly the CPU path's, which checks the routing and every line of the
GPU code. tests/test_backend_gpu.py compares the real GPU with the CPU where there is one.
"""

from __future__ import annotations

import json
import re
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


def test_a_gpu_named_in_the_environment_is_used_only_when_there_is_one(no_gpu, monkeypatch):
    # render and project read FLUOROSTATS_DEVICE without --device: "gpu" there switched the GPU
    # path on with no GPU to run it
    monkeypatch.setenv(backend.DEVICE_ENV, backend.GPU)
    assert not backend.on_gpu()
    img = np.random.default_rng(0).random((16, 16))
    assert backend.offload(lambda g, a: pytest.fail("offloaded with no GPU"), img) is None
    monkeypatch.setattr(backend, "gpu", stand_in)
    assert backend.on_gpu()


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


def test_an_installed_gpu_stack_that_fails_says_why_never_to_install_it(monkeypatch, caplog):
    # engineering review M2: a CUDA driver mismatch was said as "no supported GPU found; it needs pip install ..."
    def no_device(i):
        raise RuntimeError("cudaErrorInsufficientDriver: CUDA driver version is insufficient")

    cupy = SimpleNamespace(
        cuda=SimpleNamespace(runtime=SimpleNamespace(getDeviceProperties=no_device))
    )
    modules = {"cupy": cupy}
    backend.gpu.cache_clear()
    monkeypatch.setattr(backend, "_unusable", None)
    monkeypatch.setattr(backend.importlib, "import_module", lambda n: modules.get(n, n))
    with caplog.at_level("WARNING", logger="fluorostats.backend"):
        assert backend.gpu() is None
    assert "CUDA driver version is insufficient" in caplog.text
    with pytest.raises(
        ValueError, match="installed but failed: RuntimeError: cudaErrorInsufficientDriver"
    ):
        backend.resolve("gpu")
    assert backend.resolve("auto") == "cpu"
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


# --- the dense-nuclei steps run on the CPU, whatever device the run is on -------------


class DeviceArray(np.ndarray):
    """What the stand-in's GPU makes of an array: like a CuPy array, it is NumPy's only
    once `get` has brought it back, so one handed to a CPU library has leaked."""

    def get(self):
        return self.view(np.ndarray)


class _DeviceNumpy:
    """NumPy as a stand-in's ``xp``, its ``asarray`` making `DeviceArray`s (counted)."""

    made = 0

    def __getattr__(self, name):
        return getattr(np, name)

    def asarray(self, a, dtype=None):
        self.made += 1
        return np.array(a, dtype=dtype).view(DeviceArray)


@pytest.fixture
def device_arrays(monkeypatch):
    """The stand-in GPU with `DeviceArray`s, and the CPU calls of the dense-nuclei steps
    (the local threshold, the LoG and h-maxima seedings, the watershed) refusing them."""
    g = stand_in()
    g.xp = _DeviceNumpy()
    monkeypatch.setattr(backend, "gpu", lambda: g)

    def refuse_device_arrays(module, name):
        real = getattr(module, name)

        def checked(*args, **kw):
            assert not any(isinstance(a, DeviceArray) for a in (*args, *kw.values())), name
            return real(*args, **kw)

        monkeypatch.setattr(module, name, checked)

    for module, name in [
        (segment, "attenuation_correct"),
        (segment, "threshold_local"),
        (scipy.ndimage, "gaussian_laplace"),
        (scipy.ndimage, "maximum_filter"),
        (objects, "h_maxima"),
        (objects, "watershed"),
    ]:
        refuse_device_arrays(module, name)
    return g


def _nuclei(shape=(8, 40, 64), seed=0):
    """Two touching Gaussian nuclei, dimmer with depth, on a noisy floor (a uint16 stack)."""
    z, y, x = np.indices(shape).astype(float)
    nuclei = sum(
        np.exp(-((z - shape[0] / 2) ** 2 + (y - 20) ** 2 + (x - cx) ** 2) / (2 * 3.5**2))
        for cx in (26, 38)
    )
    fade = np.linspace(1.0, 0.4, shape[0])[:, None, None]
    noise = np.random.default_rng(seed).normal(0, 2, shape)
    return (500 + 3000 * nuclei * fade + noise).astype(np.uint16)


def test_dense_nuclei_steps_agree_under_the_gpu_and_take_host_arrays(monkeypatch, device_arrays):
    vol = _nuclei()
    kw = dict(
        method="otsu",
        min_size=0,
        sigma=1.0,
        bg_radius=6,
        opening="none",
        attenuation_correction="max",
        local_block_um=9.0,
        voxel_size_um=(1.0, 1.0, 1.0),
    )
    (cpu_img, cpu_mask), (gpu_img, gpu_mask) = both(segment.segment_channel, monkeypatch, vol, **kw)
    assert device_arrays.xp.made and cpu_mask.any()  # the GPU steps around them did run
    for a in (gpu_img, gpu_mask):
        assert type(a) is np.ndarray
    same(cpu_img, gpu_img)
    same(cpu_mask, gpu_mask)
    for seeds in ("log:3", "hmax:0.1"):
        cpu, gpu = both(
            objects.watershed_split,
            monkeypatch,
            cpu_mask,
            0,
            5,
            sampling=(1.0, 1.0, 1.0),
            seeds=seeds,
            image=cpu_img,
        )
        assert type(gpu[0]) is np.ndarray
        same(cpu[0], gpu[0])
        assert cpu[1] == gpu[1] == 2


@pytest.mark.parametrize(
    "command,extra",
    [
        (
            "quant3d",
            ["--attenuation-correction", "max", "--split-seeds", "log", "--seed-sigma-um", "3"],
        ),
        ("quant2d", ["--split-seeds", "hmax", "--seed-h", "0.1"]),
    ],
)
def test_dense_nuclei_options_run_the_same_on_a_gpu(tmp_path, device_arrays, command, extra):
    import tifffile

    data = tmp_path / "data" / "a"
    data.mkdir(parents=True)
    vol = _nuclei()
    tifffile.imwrite(data / "a.tif", vol if command == "quant3d" else vol[4])
    base = [command, "--input", str(data.parent), "--no-plots", "--no-overlays", "--workers", "1"]
    base += ["--threshold", "otsu", "--sigma", "1", "--count-objects", "--local-block-um", "9"]
    base += [*extra]
    if command == "quant2d":
        base += ["--no-auto-crop"]
    rows = {}
    for device in ("cpu", "gpu"):
        out = tmp_path / device
        r = CliRunner().invoke(cli, [*base, "--output", str(out), "--device", device])
        assert r.exit_code == 0, r.output
        assert json.loads((out / "run_config.json").read_text())["device"] == device
        rows[device] = (out / "per_file.csv").read_text()
    assert rows["cpu"] == rows["gpu"]
    assert device_arrays.xp.made


def test_install_hints_install_as_the_readme_does():
    """fluorostats is not on PyPI: every hint installs an extra from the source the README
    names, never a bare ``pip install "fluorostats[...]"``."""
    from pathlib import Path

    readme = (Path(__file__).parents[1] / "README.md").read_text()
    assert backend.install_extra("all") in readme and backend.install_extra("gui") in readme
    assert backend.GPU_EXTRA.startswith(backend.install_extra("gpu"))
    src = Path(backend.__file__).parent  # no hint names the extra without its source
    bare = re.compile(r"fluorostats\[\w+\]\"")
    assert not [p.name for p in src.rglob("*.py") if bare.search(p.read_text())]

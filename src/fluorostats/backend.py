"""Where the heavy array steps run: the CPU (NumPy, SciPy, scikit-image), always there,
or an NVIDIA GPU (CuPy and cuCIM, the optional ``gpu`` extra) when one is present.

A run chooses a device by name (`DEVICES`): ``"cpu"``; ``"gpu"``, refused with
`NO_GPU` when no supported GPU is found; or ``"auto"``, the GPU when there is one, else
the CPU. `using` resolves the choice for a block (and the worker processes it starts,
through the environment, as `io.reading` passes its reading choices) and `on_gpu` says
which device the block runs on. `record` is what a run keeps of it in run_config.json.

A step that can run on the GPU is a function of `gpu`'s modules, which mirror the CPU
libraries: ``xp`` NumPy's API (CuPy), ``ndi`` ``scipy.ndimage``'s (``cupyx.scipy.ndimage``)
and ``ski`` scikit-image's (``cucim.skimage``); it returns NumPy arrays (`to_host`). Its
module runs it with `offload`, which returns None on the CPU, so the module's CPU code runs
exactly as before this module existed; `ndimage` does so for one ``scipy.ndimage`` call.
Steps whose GPU result could differ from the CPU's beyond rounding stay on the CPU (README,
GPU acceleration).
"""

from __future__ import annotations

import contextlib
import functools
import importlib
import logging
import os
from collections.abc import Callable, Iterator
from types import SimpleNamespace
from typing import Any

import numpy as np
from scipy import ndimage as ndi

from . import notes

_LOG = logging.getLogger(__name__)

AUTO, CPU, GPU = "auto", "cpu", "gpu"
DEVICES = (AUTO, CPU, GPU)
# The device a run asks for when --device is not given (the interface sets it to its
# Settings choice), and within a run the device it resolved to, for its worker processes.
DEVICE_ENV = "FLUOROSTATS_DEVICE"
# What a machine without a usable GPU is told (the interface shows it too).
NO_GPU = "no supported GPU found"
# Where fluorostats is installed from: it is not on PyPI (README, Install).
SOURCE = "git+https://github.com/rsiegemit/fluorostats.git"


def install_extra(extra: str) -> str:
    """The command that installs fluorostats with ``extra``, as the README installs it."""
    return f'pip install "fluorostats[{extra}] @ {SOURCE}"'


# What the GPU needs, as pip installs it.
GPU_EXTRA = f"{install_extra('gpu')} (an NVIDIA GPU with CUDA 12)"


# Why the GPU stack, installed, could not be used (`gpu`): the error it raised, for `resolve`'s
# message; None when it was not installed, or worked.
_unusable: str | None = None


@functools.cache
def gpu() -> SimpleNamespace | None:
    """The GPU's array modules (``xp``, ``ndi``, ``ski``), its ``name``, the error it
    raises when out of memory (``oom``) and how to give its cached memory back (``free``);
    None when CuPy or cuCIM is not installed, or when installed but unusable (no CUDA
    device, a driver or runtime mismatch, a broken wheel: why is logged and kept for
    `resolve`). Imported once, on first use."""
    global _unusable
    try:
        cp = importlib.import_module("cupy")
        ndi = importlib.import_module("cupyx.scipy.ndimage")
        ski = importlib.import_module("cucim.skimage")
        for part in ("feature", "filters", "measure", "morphology"):
            importlib.import_module(f"cucim.skimage.{part}")
    except ImportError:  # no GPU stack installed: NO_GPU, said by `resolve`
        return None
    try:
        name = cp.cuda.runtime.getDeviceProperties(0)["name"]
    except Exception as e:  # exception ERR-2: CuPy's CUDA errors share no base class; kept, said
        _unusable = f"{type(e).__name__}: {e}"
        _LOG.warning("the GPU stack is installed but cannot be used: %s", _unusable)
        return None
    pool = cp.get_default_memory_pool()
    return SimpleNamespace(
        xp=cp,
        ndi=ndi,
        ski=ski,
        name=_text(name),
        oom=cp.cuda.memory.OutOfMemoryError,
        free=pool.free_all_blocks,
    )


def _text(name: bytes | str) -> str:
    return name.decode() if isinstance(name, bytes) else str(name)


def resolve(device: str) -> str:
    """``"cpu"`` or ``"gpu"``, the device ``device`` (one of `DEVICES`) runs on.
    ValueError for another name, or for ``"gpu"`` when `gpu` finds none."""
    if device not in DEVICES:
        raise ValueError(f"device must be one of {', '.join(DEVICES)}, got {device!r}")
    if device == CPU:
        return CPU
    if gpu() is not None:
        return GPU
    if device == GPU:
        if _unusable:  # installed, yet unusable: never send the user to install what they have
            raise ValueError(
                f"--device gpu: {NO_GPU}; CuPy and cuCIM are installed but failed: {_unusable}"
            )
        raise ValueError(f"--device gpu: {NO_GPU}; it needs {GPU_EXTRA}")
    return CPU


@contextlib.contextmanager
def using(device: str) -> Iterator[str]:
    """Run the block (and the worker processes it starts) on ``device``, resolved by
    `resolve`; yields the resolved device. The device is the process's (its environment, which
    the workers inherit): one run per process, as the commands run, not one per thread."""
    resolved = resolve(device)
    # exception CFG-3: worker processes inherit the run's device through the environment
    before = os.environ.get(DEVICE_ENV)
    os.environ[DEVICE_ENV] = resolved
    try:
        yield resolved
    finally:
        if before is None:
            os.environ.pop(DEVICE_ENV, None)
        else:
            os.environ[DEVICE_ENV] = before


def on_gpu() -> bool:
    """Whether this block runs on the GPU (`using`): the device it was given is the GPU and
    there is one (`gpu`), so ``gpu`` set by hand where no command resolved it (render, project)
    never switches on a GPU that is not there."""
    # exception CFG-3: worker processes inherit the run's device through the environment
    return os.environ.get(DEVICE_ENV) == GPU and gpu() is not None


def to_host(a: Any) -> Any:
    """A GPU array (or a scalar) as NumPy's."""
    return a.get() if hasattr(a, "get") else a


def offload(step: Callable[..., Any], *args: Any) -> Any:
    """``step(gpu(), *args)`` when this block runs on the GPU; None on the CPU, or when the
    GPU has too little memory for it (a warning says so), and the caller then computes it
    on the CPU."""
    if not on_gpu():
        return None
    g = gpu()
    if g is None:  # a worker process on a machine whose GPU went away: the CPU
        return None
    try:
        return step(g, *args)
    except g.oom:
        g.free()
        notes.warn(
            f"the GPU ({g.name}) has too little memory for {step.__name__.strip('_')}; "
            "it ran on the CPU",
            RuntimeWarning,
            stacklevel=3,
        )
        return None


def ndimage(name: str, *args: Any, **kw: Any) -> Any:
    """``scipy.ndimage.<name>(*args, **kw)``; on the GPU (`offload`) the same function of
    ``cupyx.scipy.ndimage``, its array arguments moved there and its result back. Only for
    functions whose GPU result is the CPU's exactly: binary morphology, rank filters and
    labels (numbered in scipy's order)."""
    out = offload(_ndimage, name, args, kw)
    return getattr(ndi, name)(*args, **kw) if out is None else out


def _ndimage(g: SimpleNamespace, name: str, args: tuple, kw: dict) -> Any:
    def there(a: Any) -> Any:
        return g.xp.asarray(a) if isinstance(a, np.ndarray) else a

    out = getattr(g.ndi, name)(*map(there, args), **{k: there(v) for k, v in kw.items()})
    return tuple(map(to_host, out)) if isinstance(out, tuple) else to_host(out)


def _version(module: str) -> str | None:
    try:
        return importlib.import_module(module).__version__
    except ImportError:
        return None


def record() -> dict:
    """What a run keeps of its device: ``{"device": "cpu"}``, or on the GPU its name and
    the versions of CuPy and cuCIM."""
    if not on_gpu():
        return {"device": CPU}
    g = gpu()
    return {
        "device": GPU,
        "gpu_name": g.name if g else None,
        "cupy": _version("cupy"),
        "cucim": _version("cucim"),
    }


def status() -> dict:
    """What the interface shows: the GPU found (its name) or None, and `NO_GPU`'s words."""
    g = gpu()
    return {"gpu": g.name if g else None, "message": g.name if g else NO_GPU}


__all__ = [
    "AUTO",
    "CPU",
    "DEVICES",
    "DEVICE_ENV",
    "GPU",
    "GPU_EXTRA",
    "NO_GPU",
    "SOURCE",
    "gpu",
    "install_extra",
    "ndimage",
    "offload",
    "on_gpu",
    "record",
    "resolve",
    "status",
    "to_host",
    "using",
]

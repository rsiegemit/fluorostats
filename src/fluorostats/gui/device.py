"""The device the interface's analyses compute on (`backend.DEVICES`): chosen in Settings,
kept in the work folder's ``prefs.json`` as the engine's own value, and handed to each job
through the environment its ``--device`` reads (`jobs`). The server never looks for the GPU
itself (that would hold GPU memory while it runs): a short-lived process does
(`gpu_status`)."""

from __future__ import annotations

import functools
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import backend
from . import prefs
from .job_spec import job_env

DEVICE_KEY = "engine.device"

router = APIRouter(prefix="/api", tags=["device"])


class Device(BaseModel):
    """The choice, the GPU found (its name; None without one) in words (`backend.status`), and
    what a GPU needs, which the page says where there is none."""

    choice: Literal[*backend.DEVICES]  # type: ignore[valid-type]
    gpu: str | None = None
    message: str = ""
    install: str = backend.GPU_EXTRA


def chosen_device(workdir: Path) -> str:
    """The device chosen in Settings; auto when none is."""
    value = prefs.read_prefs(workdir / prefs.PREFS_FILE).get(DEVICE_KEY, backend.AUTO)
    return value if value in backend.DEVICES else backend.AUTO


# What `backend.status` says on a machine without a usable GPU.
NO_GPU_STATUS = {"gpu": None, "message": backend.NO_GPU}
STATUS_CODE = "import json; from fluorostats import backend; print(json.dumps(backend.status()))"
# How long the process that asks may take: importing CuPy and cuCIM the first time is slow.
GPU_PROBE_SECONDS = 120


@functools.cache
def _asked() -> dict:
    """`backend.status`, from a process that exits (CUDA is never initialised in the server);
    remembered once it answers, never when it fails (functools.cache keeps no exception)."""
    done = subprocess.run(
        [sys.executable, "-c", STATUS_CODE],
        env=job_env(os.environ),
        capture_output=True,
        text=True,
        timeout=GPU_PROBE_SECONDS,
        check=True,
    )
    return json.loads(done.stdout.strip().splitlines()[-1])


def gpu_status() -> dict:
    """`backend.status`, asked once of a process of its own (`_asked`); none found when that
    process fails, which is asked again next time (after installing the GPU stack, say), or
    when the engine is frozen (the desktop app's engine carries no CUDA)."""
    if getattr(sys, "frozen", False):
        return NO_GPU_STATUS
    try:
        return _asked()
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        return NO_GPU_STATUS  # exception ERR-2: no answer is no GPU, as the page says


@router.get("/device", response_model=Device)
def get_device(request: Request) -> Device:
    """The device chosen in Settings and the GPU this machine has, if any (`gpu_status`)."""
    workdir = request.app.state.settings.workdir
    return Device.model_validate({"choice": chosen_device(workdir), **gpu_status()})


@router.post("/device", response_model=Device)
def set_device(request: Request, body: Device) -> Device:
    """Keep ``body.choice``; HTTP 422 for the GPU on a machine without one."""
    if body.choice == backend.GPU and gpu_status()["gpu"] is None:
        raise HTTPException(422, f"{backend.NO_GPU}; analyses run on the CPU")
    path = request.app.state.settings.workdir / prefs.PREFS_FILE
    with prefs.LOCK:
        prefs.write_prefs(path, {**prefs.read_prefs(path), DEVICE_KEY: body.choice})
    return get_device(request)


__all__ = ["DEVICE_KEY", "NO_GPU_STATUS", "Device", "chosen_device", "gpu_status", "router"]

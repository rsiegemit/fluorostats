"""Tests for fluorostats.gui.device: the Settings choice of device and the jobs it reaches."""

from __future__ import annotations

import subprocess
import sys

import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats import backend  # noqa: E402
from fluorostats.gui import create_app, device, prefs  # noqa: E402
from fluorostats.gui.device import DEVICE_KEY, NO_GPU_STATUS, chosen_device  # noqa: E402
from fluorostats.gui.jobs import JobManager  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402

FOUND = {"gpu": "Some GPU", "message": "Some GPU"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(device, "gpu_status", lambda: NO_GPU_STATUS)
    settings = GuiSettings.create([tmp_path], tmp_path / "work")
    c = TestClient(create_app(settings), base_url="http://localhost")
    c.headers[TOKEN_HEADER] = settings.token
    return c


def test_the_choice_is_kept_and_the_gpu_refused_without_one(client, tmp_path, monkeypatch):
    # what a GPU needs is the engine's own words, for the page to say where there is none
    no_gpu = {
        "choice": "auto",
        "gpu": None,
        "message": backend.NO_GPU,
        "install": backend.GPU_EXTRA,
    }
    assert client.get("/api/device").json() == no_gpu
    assert client.post("/api/device", json={"choice": "cpu"}).json()["choice"] == "cpu"
    assert chosen_device(tmp_path / "work") == "cpu"
    refused = client.post("/api/device", json={"choice": "gpu"})
    assert refused.status_code == 422 and backend.NO_GPU in refused.json()["detail"]
    assert client.post("/api/device", json={"choice": "tpu"}).status_code == 422
    monkeypatch.setattr(device, "gpu_status", lambda: FOUND)
    got = client.post("/api/device", json={"choice": "gpu"}).json()
    assert got == {"choice": "gpu", **FOUND, "install": backend.GPU_EXTRA}
    assert client.get("/api/prefs").json() == {}  # the engine's own value, not the page's


def test_an_unknown_value_is_auto(tmp_path):
    prefs.write_prefs(tmp_path / prefs.PREFS_FILE, {DEVICE_KEY: "tpu"})
    assert chosen_device(tmp_path) == "auto"


def test_the_server_asks_a_process_of_its_own_once(monkeypatch):
    calls = []

    def run(cmd, **kw):
        calls.append(cmd)
        return subprocess.CompletedProcess(
            cmd, 0, 'a line\n{"gpu": "Some GPU", "message": "Some GPU"}\n'
        )

    monkeypatch.setattr(device.subprocess, "run", run)
    device._asked.cache_clear()
    assert device.gpu_status() == FOUND
    assert device.gpu_status() == FOUND
    assert len(calls) == 1 and calls[0][:2] == [sys.executable, "-c"]
    device._asked.cache_clear()
    failed = []

    def fails(cmd, **kw):
        failed.append(kw["timeout"])
        raise subprocess.TimeoutExpired(cmd, kw["timeout"])

    monkeypatch.setattr(device.subprocess, "run", fails)
    assert device.gpu_status() == NO_GPU_STATUS
    # a failure is not remembered: installing the GPU stack needs no restart
    monkeypatch.setattr(device.subprocess, "run", run)
    assert device.gpu_status() == FOUND
    assert failed == [device.GPU_PROBE_SECONDS]
    device._asked.cache_clear()
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert device.gpu_status() == NO_GPU_STATUS  # the desktop app's engine has no CUDA
    device._asked.cache_clear()


def test_the_real_check_runs_and_answers(monkeypatch):
    device._asked.cache_clear()
    got = device.gpu_status()
    assert set(got) == {"gpu", "message"}
    device._asked.cache_clear()


def test_a_job_runs_on_the_device_chosen(tmp_path, monkeypatch):
    import fluorostats.gui.jobs as jobs

    jm = JobManager(tmp_path / "w", max_jobs=0)
    prefs.write_prefs(tmp_path / "w" / prefs.PREFS_FILE, {DEVICE_KEY: "cpu"})
    job = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "a")
    envs = []
    real = jobs.subprocess.Popen

    def popen(cmd, **kw):
        envs.append(kw["env"])
        return real([sys.executable, "-c", "pass"], **kw)

    monkeypatch.setattr(jobs.subprocess, "Popen", popen)
    jm.max_jobs = 1
    jm._schedule()
    jm.wait(job.id, timeout=20)
    assert envs[0][backend.DEVICE_ENV] == "cpu"

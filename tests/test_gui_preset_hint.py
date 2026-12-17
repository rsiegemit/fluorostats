"""The interface's preset suggestion (fluorostats.gui.preset_hint)."""

from __future__ import annotations

import numpy as np
import pytest
import tifffile

pytest.importorskip("fastapi")

from fluorostats import dense_hint  # noqa: E402
from gui_data import served  # noqa: E402
from test_dense_hint import PX, nuclei, vessels  # noqa: E402


def _write(path, vol: np.ndarray, channels: int = 1) -> str:
    """A calibrated ImageJ stack of ``vol`` (Z, Y, X), ``channels`` copies, at `PX` µm pixels."""
    data = np.repeat(vol[:, None], channels, axis=1).astype(np.float32)
    tifffile.imwrite(
        path,
        data,
        imagej=True,
        resolution=(1 / PX, 1 / PX),
        metadata={"spacing": 2.0, "unit": "um", "axes": "ZCYX"},
    )
    return str(path)


@pytest.fixture
def env(tmp_path):
    env = served(tmp_path)
    env["dense"] = _write(env["root"] / "dense.tif", nuclei(0, planes=6), channels=2)
    env["vessels"] = _write(env["root"] / "vessels.tif", vessels(0, planes=6))
    return env


def test_dense_nuclei_suggest_the_preset_and_vessels_do_not(env):
    c = env["client"]
    dense = c.post("/api/preview/preset-hint", json={"path": env["dense"], "channel": 0})
    assert dense.status_code == 200, dense.text
    assert dense.json()["preset"] == "dense_nuclei"
    plain = c.post("/api/preview/preset-hint", json={"path": env["vessels"]}).json()
    assert plain["preset"] is None


def test_the_check_runs_once_per_stack_channel_and_size(env, monkeypatch):
    calls = []
    measure = dense_hint.measure
    monkeypatch.setattr(dense_hint, "measure", lambda *a: calls.append(a) or measure(*a))
    c, path = env["client"], env["dense"]
    for body in (
        {"channel": 0},
        {"channel": 0},
        {"channel": 1},
        {"channel": 1, "pixel_size_um": 1.0},
    ):
        r = c.post("/api/preview/preset-hint", json={"path": path, **body})
        assert r.status_code == 200, r.text
    # the repeat is remembered; another channel is checked anew; a size the file has already is the same check
    assert len(calls) == 2


def test_a_stack_the_check_cannot_read_is_refused_as_a_preview_is(env):
    r = env["client"].post("/api/preview/preset-hint", json={"path": env["dense"], "channel": 5})
    assert r.status_code == 422

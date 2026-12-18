"""Synthetic data and a client for the GUI tests."""

from __future__ import annotations

import io
import json
from pathlib import Path

import imageio.v3 as iio
import numpy as np
import tifffile

Z_UM, XY_UM = 4.8, 2.5
SHAPE = (24, 96, 96)


def write_stack(path: Path, vol: np.ndarray, channels: int = 1) -> str:
    """A calibrated ImageJ stack, (Z, C, Y, X) on disk."""
    data = np.repeat(vol[:, None], channels, axis=1).astype(np.float32)
    tifffile.imwrite(
        path,
        np.ascontiguousarray(data),
        imagej=True,
        resolution=(1 / XY_UM, 1 / XY_UM),
        metadata={"spacing": Z_UM, "unit": "um", "axes": "ZCYX"},
    )
    return str(path)


def droplets(seed: int = 0, factor: float = 2.5, offset: float = 100.0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    z, y, x = np.indices(SHAPE).astype(float)
    z, y, x = z * Z_UM, y * XY_UM, x * XY_UM
    vol = 1000.0 * np.exp(-z / 150.0) * (1.0 + 0.04 * rng.standard_normal(SHAPE))
    for c in [(50, 70, 70), (55, 170, 160)]:
        vol[(z - c[0]) ** 2 + (y - c[1]) ** 2 + (x - c[2]) ** 2 <= 30.0**2] *= factor
    return vol + offset


def make_tree(root: Path) -> dict[str, str]:
    """A small project: two conditions of stacks, a blank, a 2D image, a manifest, a run."""
    (root / "A").mkdir()
    (root / "B").mkdir()
    paths = {
        "blank": write_stack(root / "blank.tif", np.full(SHAPE, 100.0)),
        "a1": write_stack(root / "A" / "a1.tif", droplets(0, factor=1.0)),
        "b1": write_stack(root / "B" / "b1.tif", droplets(1)),
        "b2": write_stack(root / "B" / "b2.tif", droplets(2), channels=2),
    }
    img = (np.indices((64, 64)).sum(0) % 32 * 8).astype(np.uint8)
    iio.imwrite(root / "image.png", np.stack([img] * 3, -1))
    paths["image"] = str(root / "image.png")
    manifest = {"groups": [{"name": "B", "stacks": [{"label": "b1", "path": "B/b1.tif"}]}]}
    (root / "experiment.json").write_text(json.dumps(manifest))
    paths["manifest"] = str(root / "experiment.json")
    run = root / "run1"
    run.mkdir()
    (run / "run_config.json").write_text(json.dumps({"tool": "domains", "x": 1}))
    (run / "table.csv").write_text("a,b,c\n1,nan,x\n2,3.5,y\n")
    iio.imwrite(run / "fig.png", np.zeros((8, 8), np.uint8))
    paths["run"] = str(run)
    return paths


def domains_manifest(paths: dict[str, str], figures: bool = False) -> dict:
    return {
        "figures": figures,
        "params": {"background_sigma_um": 100.0},
        "groups": [
            {
                "name": "A",
                "background": paths["blank"],
                "stacks": [{"label": "a1", "path": paths["a1"]}],
            },
            {
                "name": "B",
                "background": paths["blank"],
                "stacks": [{"label": "b1", "path": paths["b1"]}],
            },
        ],
    }


def served(tmp: Path) -> dict:
    """A GUI launch over a fresh `make_tree` folder under ``tmp``: the tree's paths,
    an authenticated test client and the data root."""
    # imported here: fastapi is the optional `gui` extra, and other tests use this module
    from fastapi.testclient import TestClient

    from fluorostats.gui import create_app
    from fluorostats.gui.security import TOKEN_HEADER
    from fluorostats.gui.settings import GuiSettings

    root = tmp / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"paths": paths, "client": client, "root": root}


def png_array(resp) -> np.ndarray:
    """The pixels of a successful PNG response."""
    from PIL import Image

    assert resp.status_code == 200 and resp.headers["content-type"] == "image/png"
    return np.asarray(Image.open(io.BytesIO(resp.content)))


def jobs_env(tmp_path, monkeypatch):
    """A served interface whose jobs run this checkout's fluorostats, with a dataset and a
    run folder (test_gui_jobs.py and test_gui_results_files.py)."""
    import os

    from fastapi.testclient import TestClient

    from fluorostats.gui import create_app
    from fluorostats.gui.security import TOKEN_HEADER
    from fluorostats.gui.settings import GuiSettings

    src = os.path.join(os.path.dirname(__file__), os.pardir, "src")
    monkeypatch.setenv("PYTHONPATH", os.path.abspath(src))  # subprocesses import this checkout
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp_path / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"root": root, "paths": paths, "client": client, "settings": settings}

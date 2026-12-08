"""GUI packaging: the built interface ships in the package and the app serves it."""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.settings import STATIC_DIR, GuiSettings  # noqa: E402

REPO = Path(__file__).resolve().parents[1]


def _package_data() -> list[str]:
    """``[tool.setuptools.package-data] fluorostats`` from pyproject.toml (no TOML
    reader needed: Python 3.10 has none in the standard library)."""
    text = (REPO / "pyproject.toml").read_text()
    section = text.split("[tool.setuptools.package-data]", 1)[1].split("\n[", 1)[0]
    match = re.search(r"^fluorostats\s*=\s*(\[.*?\])", section, re.M | re.S)
    assert match, "no package-data entry for fluorostats"
    return ast.literal_eval(match.group(1))


def test_wheel_and_sdist_include_the_built_interface():
    assert "gui/static/**/*" in _package_data()
    assert STATIC_DIR == REPO / "src" / "fluorostats" / "gui" / "static"
    manifest = (REPO / "MANIFEST.in").read_text().splitlines()
    assert "recursive-include src/fluorostats/gui/static *" in manifest


@pytest.fixture
def client(tmp_path):
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text('<!doctype html><div id="root"></div>')
    (static / "assets" / "index-abc.js").write_text("console.log('built')")
    (static / "favicon.svg").write_text("<svg/>")
    root = tmp_path / "data"
    root.mkdir()
    settings = GuiSettings.create([root], tmp_path / "work", static_dir=static)
    return TestClient(create_app(settings), base_url="http://localhost")


def test_serves_the_built_index_for_every_client_route(client):
    for path in ("/", "/experiment", "/results/run1/table"):
        r = client.get(path)
        assert r.status_code == 200
        assert r.text == '<!doctype html><div id="root"></div>'
        assert r.headers["cache-control"] == "no-store"


def test_serves_built_assets_and_top_level_files(client):
    js = client.get("/assets/index-abc.js")
    assert js.status_code == 200 and js.text == "console.log('built')"
    assert "javascript" in js.headers["content-type"]
    assert client.get("/assets/missing.js").status_code == 404
    svg = client.get("/favicon.svg")
    assert svg.status_code == 200 and svg.headers["content-type"].startswith("image/svg")

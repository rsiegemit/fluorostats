"""The desktop build's scripts import the package by name (desktop/scripts, desktop/sidecar):
every name they import still exists, so a move inside the package cannot break the build
unseen (r35 prep: `RECORDED_PACKAGES` moved and the sidecar build stopped)."""

from __future__ import annotations

import importlib
import re
from pathlib import Path

import pytest

DESKTOP = Path(__file__).parents[1] / "desktop"
IMPORT = re.compile(r"^\s*from (fluorostats(?:\.\w+)*) import ([\w, ]+)", re.M)


def _imports() -> list[tuple[str, str]]:
    files = [
        *DESKTOP.glob("scripts/*.sh"),
        *DESKTOP.glob("scripts/*.py"),
        *DESKTOP.glob("sidecar/*.py"),
    ]
    return sorted(
        {
            (module, name.strip())
            for f in files
            for module, names in IMPORT.findall(f.read_text())
            for name in names.split(",")
            if name.strip()
        }
    )


def test_the_desktop_scripts_import_something():
    assert ("fluorostats.run_record", "RECORDED_PACKAGES") in _imports()


@pytest.mark.parametrize("module, name", _imports())
def test_every_name_the_desktop_scripts_import_exists(module, name):
    assert hasattr(importlib.import_module(module), name), f"{module}.{name}"

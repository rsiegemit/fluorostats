"""The desktop build's scripts import the package by name (desktop/scripts, desktop/sidecar):
every name they import still exists, so a move inside the package cannot break the build
unseen (r35 prep: `RECORDED_PACKAGES` moved and the sidecar build stopped). And the
updater's manifest, which the release and the updater round trip write with
desktop/scripts/updater-manifest.py, lists every platform signed or is refused."""

from __future__ import annotations

import importlib
import importlib.util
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


def _updater_manifest():
    spec = importlib.util.spec_from_file_location(
        "updater_manifest", DESKTOP / "scripts" / "updater-manifest.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_updater_manifest_lists_every_platform_signed(tmp_path):
    names = [
        "FluoroStats_1.2.0_aarch64.app.tar.gz",
        "FluoroStats_1.2.0_x64.app.tar.gz",
        "FluoroStats_1.2.0_x64-setup.exe",
    ]
    for name in names:
        (tmp_path / name).write_bytes(b"bundle")
        (tmp_path / f"{name}.sig").write_text(f"sig of {name}\n")
    # an older version's artifact beside them is not this version's
    (tmp_path / "FluoroStats_1.1.0_x64-setup.exe").write_bytes(b"old")
    up = _updater_manifest()
    base = "https://example.org/v1.2.0/"
    out = up.manifest("1.2.0", "Faster.", base, tmp_path, list(up.PLATFORMS))
    assert out["version"] == "1.2.0" and out["notes"] == "Faster."
    assert out["pub_date"].endswith("Z")
    assert out["platforms"] == {
        key: {"signature": f"sig of {name}", "url": f"{base}{name}"}
        for key, name in zip(up.PLATFORMS, names)
    }


def test_the_updater_manifest_names_only_the_platforms_asked_and_quotes_names(tmp_path):
    (tmp_path / "App Two_1.2.0_aarch64.app.tar.gz").write_bytes(b"bundle")
    (tmp_path / "App Two_1.2.0_aarch64.app.tar.gz.sig").write_text("sig")
    up = _updater_manifest()
    out = up.manifest("1.2.0", "", "http://127.0.0.1:1", tmp_path, ["darwin-aarch64"])
    assert out["platforms"] == {
        "darwin-aarch64": {
            "signature": "sig",
            "url": "http://127.0.0.1:1/App%20Two_1.2.0_aarch64.app.tar.gz",
        }
    }


def test_the_updater_manifest_refuses_a_missing_or_unsigned_platform(tmp_path):
    up = _updater_manifest()
    with pytest.raises(SystemExit, match="darwin-x86_64 needs one"):
        up.manifest("1.2.0", "", "https://example.org", tmp_path, ["darwin-x86_64"])
    (tmp_path / "FluoroStats_1.2.0_x64.app.tar.gz").write_bytes(b"bundle")
    with pytest.raises(SystemExit, match="is not signed"):
        up.manifest("1.2.0", "", "https://example.org", tmp_path, ["darwin-x86_64"])

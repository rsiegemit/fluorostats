"""The desktop engine's lock file: every library the engine needs, pinned, and used by its build."""

from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

tomllib = pytest.importorskip("tomllib")

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "desktop" / "engine-requirements.txt"


def _pins() -> dict[str, str]:
    pins: dict[str, str] = {}
    for line in LOCK.read_text().splitlines():
        text = line.split("#", 1)[0].strip()
        if not text:
            continue
        req = Requirement(text)
        (spec,) = req.specifier
        assert spec.operator == "==", f"{text} is not pinned"
        pins[canonicalize_name(req.name)] = spec.version
    return pins


def _needed() -> list[Requirement]:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]
    extras = project["optional-dependencies"]
    tools = (ROOT / "desktop" / "scripts" / "engine-tools.in").read_text().splitlines()
    named = [*project["dependencies"], *extras["gui"], *extras["all"]]
    named += [t for t in tools if t.strip() and not t.startswith("#")]
    return [Requirement(r) for r in named]


def test_every_engine_library_and_the_freezer_is_pinned_within_its_range():
    pins = _pins()
    for req in _needed():
        name = canonicalize_name(req.name)
        assert name in pins, f"{req.name} is not in the engine's lock file"
        assert req.specifier.contains(pins[name]), (
            f"{req.name}=={pins[name]} is outside {req.specifier}"
        )


def test_the_build_and_its_test_run_install_the_lock():
    env = (ROOT / "desktop" / "scripts" / "engine-env.sh").read_text()
    assert "--with-requirements" in env and "engine-requirements.txt" in env
    for script in ("build-sidecar.sh", "test-engine-deps.sh"):
        assert "engine-env.sh" in (ROOT / "desktop" / "scripts" / script).read_text()

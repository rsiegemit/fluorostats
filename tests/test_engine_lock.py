"""The desktop engine's lock file: every library the engine needs, pinned, and used by its build."""

import shutil
import subprocess
from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

tomllib = pytest.importorskip("tomllib")

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "desktop" / "engine-requirements.txt"


# the platforms the installers are built on (.github/workflows/desktop.yml)
PLATFORMS = {
    "macos-arm64": {"sys_platform": "darwin", "platform_machine": "arm64"},
    "macos-x64": {"sys_platform": "darwin", "platform_machine": "x86_64"},
    "windows-x64": {"sys_platform": "win32", "platform_machine": "AMD64"},
}


def _applies(req: Requirement, platform: dict[str, str]) -> bool:
    return req.marker is None or req.marker.evaluate(platform)


def _pins(platform: dict[str, str]) -> dict[str, str]:
    pins: dict[str, str] = {}
    for line in LOCK.read_text().splitlines():
        text = line.split("#", 1)[0].strip()
        if not text:
            continue
        req = Requirement(text)
        (spec,) = req.specifier
        assert spec.operator == "==", f"{text} is not pinned"
        if _applies(req, platform):
            name = canonicalize_name(req.name)
            assert name not in pins, f"{req.name} is pinned twice on one platform"
            pins[name] = spec.version
    return pins


def _needed() -> list[Requirement]:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]
    extras = project["optional-dependencies"]
    tools = (ROOT / "desktop" / "scripts" / "engine-tools.in").read_text().splitlines()
    named = [*project["dependencies"], *extras["gui"], *extras["all"]]
    named += [t for t in tools if t.strip() and not t.startswith("#")]
    return [Requirement(r) for r in named]


@pytest.mark.parametrize("platform", PLATFORMS.values(), ids=PLATFORMS.keys())
def test_every_engine_library_and_the_freezer_is_pinned_within_its_range(platform):
    pins = _pins(platform)
    for req in filter(lambda r: _applies(r, platform), _needed()):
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


def test_the_build_and_its_test_run_check_that_the_environment_holds_this_checkout():
    scripts = ROOT / "desktop" / "scripts"
    assert "check_engine_env()" in (scripts / "engine-env.sh").read_text()
    for script in ("build-sidecar.sh", "test-engine-deps.sh"):
        assert 'check_engine_env "${build_env[@]}"' in (scripts / script).read_text()


@pytest.mark.parametrize("shell", ["bash", "zsh"])
def test_the_environment_names_this_checkout_with_its_extras_in_any_shell(shell):
    """zsh reads "$repo[gui,all]" as a subscript and drops it: the checkout never installs."""
    if shutil.which(shell) is None:
        pytest.skip(f"{shell} is not installed")
    script = (
        'repo="$1"; source "$1/desktop/scripts/engine-env.sh"; printf "%s\\n" "${build_env[@]}"'
    )
    out = subprocess.run(
        [shell, "-c", script, shell, str(ROOT)], capture_output=True, text=True, check=True
    ).stdout.splitlines()
    assert f"{ROOT}[gui,all]" in out

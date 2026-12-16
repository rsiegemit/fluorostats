#!/usr/bin/env bash
# Run the test suite against the library versions the engine is about to be frozen with.
#
#   desktop/scripts/test-engine-deps.sh            # the whole suite
#   desktop/scripts/test-engine-deps.sh -x tests/test_stats_omnibus.py   # pytest args
#
# The engine's dependencies are the versions its lock file pins (engine-env.sh,
# lock-engine.sh), which can be newer than any development install: a pandas release
# once made every run of three or more conditions fail in the app while the suite passed
# on the developer's pandas. build-sidecar.sh runs this before freezing (SKIP_ENGINE_TESTS=1
# skips it). The suite's own tools are in the lock too (engine-tools.in), so it runs in the
# build environment itself: every library at the very version the build freezes.
set -euo pipefail

desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(dirname "$desktop")"
source "$desktop/scripts/engine-env.sh"
check_engine_env "${build_env[@]}"

# the libraries the project names itself (the lock's "via fluorostats (pyproject.toml)"), at the versions under test
echo "testing against:"
awk '/^[a-z0-9]/ {pin = $1} /fluorostats \(pyproject\.toml\)/ {print pin}' "$lock" | tr '\n' ' '
echo

cd "$repo"
uvx "${build_env[@]}" --from pyinstaller python -m pytest -q -p no:cacheprovider "$@"

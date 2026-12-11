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
# skips it). It first checks that the test environment holds every library at the very
# version the build environment resolves, then runs pytest there.
set -euo pipefail

desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(dirname "$desktop")"
source "$desktop/scripts/engine-env.sh"
test_env=("${build_env[@]}" --with pytest --with httpx)
check_engine_env "${build_env[@]}"
check_engine_env "${test_env[@]}"

versions='from importlib.metadata import distributions as d
print("\n".join(sorted({x.metadata["Name"].lower() + "==" + x.version for x in d()})))'
built="$(uvx "${build_env[@]}" --from pyinstaller python -c "$versions")"
tested="$(uvx "${test_env[@]}" --from pyinstaller python -c "$versions")"
differ="$(comm -23 <(echo "$built") <(echo "$tested"))"
if [[ -n "$differ" ]]; then
  echo "the test environment resolves these differently from the build's:" >&2
  echo "$differ" >&2
  exit 1
fi
echo "testing against:"
grep -E '^(numpy|scipy|scikit-image|pandas|matplotlib|tifffile|imageio|imagecodecs|skan|click|fastapi|uvicorn|pydantic|starlette|pillow)==' <<<"$built" | tr '\n' ' '
echo

cd "$repo"
uvx "${test_env[@]}" --from pyinstaller python -m pytest -q -p no:cacheprovider "$@"

#!/usr/bin/env bash
# The real-data smoke (scripts/release_smoke.py) against the library versions the desktop
# engine is frozen with: the build environment of desktop/scripts/engine-env.sh, at the
# versions desktop/engine-requirements.txt pins. A dependency release that breaks a run (a
# pandas release once failed every run of three or more conditions in the app while the
# suite passed on the developer's pandas) fails here before it reaches a build.
#
#   scripts/release_engine_smoke.sh              # every configured run
#   scripts/release_engine_smoke.sh --only NAME  # release_smoke.py options
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
source "$repo/desktop/scripts/engine-env.sh"
# the build environment itself (pyinstaller included), so nothing can resolve differently
unset PYTHONPATH
exec uvx "${build_env[@]}" --from pyinstaller python "$repo/scripts/release_smoke.py" \
  --label engine "$@"

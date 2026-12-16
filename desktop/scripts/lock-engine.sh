#!/usr/bin/env bash
# Pin every library the engine is frozen with (desktop/engine-requirements.txt), so two
# builds of the same checkout freeze the same versions (engine-env.sh installs exactly
# these). Run it to move the engine to newer libraries on purpose, then let
# build-sidecar.sh run the suite on them (test-engine-deps.sh) before shipping.
#
#   desktop/scripts/lock-engine.sh
#
# Needs: uv. The lock is universal (every platform's markers kept), for the engine's Python
# (shell.env ENGINE_PYTHON).
set -euo pipefail

desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(dirname "$desktop")"
source "$desktop/shell.env"
cd "$repo"
# the freezer is pinned with the libraries it freezes
uv pip compile pyproject.toml desktop/scripts/engine-tools.in \
  --extra gui --extra all \
  --python-version "$ENGINE_PYTHON" --universal --quiet \
  --custom-compile-command "desktop/scripts/lock-engine.sh" \
  -o desktop/engine-requirements.txt
echo "wrote $desktop/engine-requirements.txt"

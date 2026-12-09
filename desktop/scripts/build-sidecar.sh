#!/usr/bin/env bash
# Freeze the FluoroStats engine (the GUI server and every analysis) into
# desktop/src-tauri/engine/ — a folder holding the `fluorostats-server` executable and
# its libraries — which the Tauri build bundles as a resource (tauri.conf.json:
# bundle.resources) and the shell starts (src-tauri/src/engine.rs).
#
#   desktop/scripts/build-sidecar.sh            # builds the interface first
#   SKIP_UI=1 desktop/scripts/build-sidecar.sh  # reuse src/fluorostats/gui/static
#
# A folder, not one self-extracting file (Tauri's externalBin): a one-file engine
# unpacks ~400 MB to a new temporary folder on every launch, which macOS scans afresh
# and matplotlib re-indexes fonts for, so it took ~40 s to start against ~2 s here.
#
# Needs: uv (uvx), Node/npm. Python 3.13 is fetched by uv.
set -euo pipefail

desktop="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(dirname "$desktop")"
work="$desktop/sidecar"
# ENGINE_DIR and ENGINE_NAME, shared with engine.rs and tauri.conf.json
source "$desktop/shell.env"

if [[ -z "${SKIP_UI:-}" ]]; then
  (cd "$repo/gui" && npm ci && npm run build)
fi
[[ -f "$repo/src/fluorostats/gui/static/index.html" ]] || {
  echo "the interface is not built (run npm run build in gui/)" >&2
  exit 1
}

# This checkout (editable: a cached wheel could hold an older interface build) with
# every optional file reader, frozen with its dependencies. Analyses start this same
# executable (as `-c …`), so the whole package and its readers are collected, not only
# what the server imports.
uvx --python 3.13 --with-editable "$repo[gui,all]" pyinstaller \
  --noconfirm --clean --onedir --log-level WARN \
  --name "$ENGINE_NAME" \
  --distpath "$work/dist" --workpath "$work/build" --specpath "$work/build" \
  --collect-submodules fluorostats --collect-data fluorostats \
  --collect-submodules uvicorn \
  --hidden-import tifffile --hidden-import oiffile --hidden-import czifile \
  --hidden-import nd2 --hidden-import readlif \
  --exclude-module tkinter --exclude-module pytest --exclude-module IPython \
  "$work/fluorostats_server.py"

# the frozen interface must be this checkout's build, not a cached wheel's
cmp -s "$repo/src/fluorostats/gui/static/index.html" \
  "$work/dist/$ENGINE_NAME/_internal/fluorostats/gui/static/index.html" || {
  echo "the frozen engine holds a different interface build" >&2
  exit 1
}
rm -rf "$desktop/src-tauri/$ENGINE_DIR"
cp -R "$work/dist/$ENGINE_NAME" "$desktop/src-tauri/$ENGINE_DIR"
echo "built $desktop/src-tauri/$ENGINE_DIR"

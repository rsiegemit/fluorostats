#!/usr/bin/env bash
# Freeze the FluoroStats engine (the GUI server and every analysis) into
# desktop/src-tauri/engine/ — a folder holding the `fluorostats-server` executable and
# its libraries — which the Tauri build bundles as a resource (tauri.conf.json:
# bundle.resources) and the shell starts (src-tauri/src/engine.rs).
#
#   desktop/scripts/build-sidecar.sh            # builds the interface first
#   SKIP_UI=1 desktop/scripts/build-sidecar.sh  # reuse src/fluorostats/gui/static
#   SKIP_ENGINE_TESTS=1 …                       # skip the suite on the engine's versions
#
# A folder, not one self-extracting file (Tauri's externalBin): a one-file engine
# unpacks ~400 MB to a new temporary folder on every launch, which macOS scans afresh
# and matplotlib re-indexes fonts for, so it took ~40 s to start against ~2 s here.
#
# Needs: uv (uvx), Node/npm; on Windows, Git Bash. Python 3.13 is fetched by uv.
set -euo pipefail

# (Git Bash on Windows: as C:/… with pwd -W, which every Windows program reads as it is,
# where /c/… would be rewritten in some arguments and not in others)
desktop="$(cd "$(dirname "$0")/.." && { pwd -W 2>/dev/null || pwd; })"
repo="$(dirname "$desktop")"
work="$desktop/sidecar"
# ENGINE_DIR and ENGINE_NAME, shared with engine.rs and tauri.conf.json
source "$desktop/shell.env"
# build_env, the environment the engine is frozen in
source "$desktop/scripts/engine-env.sh"
check_engine_env "${build_env[@]}"

if [[ -z "${SKIP_UI:-}" ]]; then
  (cd "$repo/gui" && npm ci && npm run build)
fi
[[ -f "$repo/src/fluorostats/gui/static/index.html" ]] || {
  echo "the interface is not built (run npm run build in gui/)" >&2
  exit 1
}

# the suite must pass on the library versions the engine is frozen with, which can be
# newer than a development install's (test-engine-deps.sh)
if [[ -z "${SKIP_ENGINE_TESTS:-}" ]]; then
  "$desktop/scripts/test-engine-deps.sh"
fi

# A run records the versions of the libraries run_record.RECORDED_PACKAGES names, read from
# their installed metadata, which the freezer leaves out unless asked: without it the
# desktop app's records said "null" for each. The list comes from that code, so a library
# added there is copied here too.
copy_metadata="$(uvx "${build_env[@]}" --from pyinstaller python -c '
from fluorostats.run_record import RECORDED_PACKAGES
print(" ".join("--copy-metadata=" + p for p in RECORDED_PACKAGES))')"
read -ra copy_metadata <<<"$copy_metadata"

# A run records the commit of the code that made it, which it asks git for; the frozen
# engine has no checkout, so the commit is written beside the package
# (report._build_commit), with "-dirty" when tracked files differ from it.
build_commit="$(git -C "$repo" rev-parse --short HEAD)" || {
  echo "the engine is built from a git checkout, so its runs can name their commit" >&2
  exit 1
}
[[ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ]] || build_commit+="-dirty"
commit_file="$(uvx "${build_env[@]}" --from pyinstaller python -c '
from fluorostats.report import BUILD_COMMIT_FILE
print(BUILD_COMMIT_FILE)')"
mkdir -p "$work/build"
printf '%s\n' "$build_commit" >"$work/build/$commit_file"

# This checkout with every optional file reader (engine-env.sh), frozen with its
# dependencies. Analyses start this same
# executable (as `-c …`), so the whole package and its readers are collected, not only
# what the server imports. What libraries load by name at run time is named here, as
# the freezer cannot see it: imagecodecs' compiled codecs (LZW, JPEG, zstd… in TIFF and
# Olympus files), the readers' submodules, and matplotlib's PDF/SVG/PS writers.
uvx "${build_env[@]}" pyinstaller \
  --noconfirm --clean --onedir --log-level WARN \
  --name "$ENGINE_NAME" \
  --distpath "$work/dist" --workpath "$work/build" --specpath "$work/build" \
  --collect-submodules fluorostats --collect-data fluorostats \
  --collect-submodules uvicorn \
  --collect-all imagecodecs \
  --collect-submodules tifffile --collect-submodules oiffile --collect-submodules czifile \
  --collect-submodules nd2 --collect-submodules readlif \
  --hidden-import matplotlib.backends.backend_pdf --hidden-import matplotlib.backends.backend_svg \
  --hidden-import matplotlib.backends.backend_ps --hidden-import matplotlib.backends.backend_pgf \
  --exclude-module tkinter --exclude-module pytest --exclude-module IPython \
  --add-data "$work/build/$commit_file:fluorostats" \
  "${copy_metadata[@]}" \
  "$work/fluorostats_server.py"

# the frozen interface must be this checkout's build, not a cached wheel's
cmp -s "$repo/src/fluorostats/gui/static/index.html" \
  "$work/dist/$ENGINE_NAME/_internal/fluorostats/gui/static/index.html" || {
  echo "the frozen engine holds a different interface build" >&2
  exit 1
}
# the frozen engine must read and draw what the source install does (smoke-engine.py)
smoke="$work/smoke"
rm -rf "$smoke"
# (the freezer's own environment, so the same versions of every library)
uvx "${build_env[@]}" --from pyinstaller python "$desktop/scripts/smoke-engine.py" expect "$smoke"
# (with the app's lasting cache named, as the shell names it, so a worker's is checked)
env "$CACHE_ENV=$smoke/cache" \
  "$work/dist/$ENGINE_NAME/$ENGINE_NAME" -c "$(cat "$desktop/scripts/smoke-engine.py")" check "$smoke"
rm -rf "$desktop/src-tauri/$ENGINE_DIR"
cp -R "$work/dist/$ENGINE_NAME" "$desktop/src-tauri/$ENGINE_DIR"
echo "built $desktop/src-tauri/$ENGINE_DIR"

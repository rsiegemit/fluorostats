#!/usr/bin/env bash
# macOS: sign every executable and library of the frozen engine (src-tauri/engine/, made
# by build-sidecar.sh) before `tauri build` bundles it. Tauri signs the app and its own
# binaries but not code among its resources, and macOS kills unsigned code on Apple
# Silicon; notarization refuses it. The identity is APPLE_SIGNING_IDENTITY (a Developer
# ID in a keychain on the search list), else "-": ad hoc, as tauri.conf.json's.
set -euo pipefail

desktop="$(cd "$(dirname "$0")/.." && pwd)"
source "$desktop/shell.env"
engine="$desktop/src-tauri/$ENGINE_DIR"
identity="${APPLE_SIGNING_IDENTITY:--}"
flags=(--force --sign "$identity")
if [[ "$identity" != "-" ]]; then
  # notarization needs the hardened runtime and a secure timestamp on every binary
  flags+=(--options runtime --timestamp --entitlements "$desktop/src-tauri/engine.entitlements")
fi

# inside out: the libraries, then the executable that loads them
while IFS= read -r -d '' f; do
  if [[ "$f" != "$engine/$ENGINE_NAME" ]] && file -b "$f" | grep -q Mach-O; then
    codesign "${flags[@]}" "$f"
  fi
done < <(find "$engine" -type f -print0)
codesign "${flags[@]}" "$engine/$ENGINE_NAME"
codesign --verify --strict "$engine/$ENGINE_NAME"
echo "signed the engine as \"$identity\""

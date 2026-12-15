#!/usr/bin/env bash
# macOS: take the volume icon out of the DMG, so a Finder that shows hidden files
# (AppleShowAllFiles) shows only the app and the Applications link. Tauri's bundler
# writes .VolumeIcon.icns into the window and cannot place it elsewhere; marking it
# invisible (SetFile -a V) does not help, as that setting shows invisible files too.
# The mounted disk then has the system's own disk icon.
#
#   desktop/scripts/hide-dmg-files.sh path/to/FluoroStats_<version>_<arch>.dmg
#
# The DMG is rewritten in place; the updater's .app.tar.gz is a separate file, untouched.
set -euo pipefail

dmg="$1"
work="$(mktemp -d)"
trap 'hdiutil detach -quiet "$work/mnt" 2>/dev/null || true; rm -rf "$work"' EXIT

hdiutil convert -quiet "$dmg" -format UDRW -o "$work/rw.dmg"
hdiutil attach -quiet -nobrowse -noautoopen -mountpoint "$work/mnt" "$work/rw.dmg"
rm -f "$work/mnt/.VolumeIcon.icns"
SetFile -a c "$work/mnt" # the volume no longer has a custom icon to look for
hdiutil detach -quiet "$work/mnt"
hdiutil convert -quiet "$work/rw.dmg" -format UDZO -imagekey zlib-level=9 -ov -o "$dmg"
echo "took the volume icon out of $dmg"

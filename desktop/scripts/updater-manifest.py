"""Write the updater's latest.json (tauri-plugin-updater's static manifest) for one version.

  updater-manifest.py VERSION NOTES_FILE BASE_URL DIR [PLATFORM …] > latest.json

DIR holds each platform's updater artifact beside its .sig, named as
.github/workflows/desktop.yml names them: FluoroStats_<version>_aarch64.app.tar.gz,
…_x64.app.tar.gz and …_x64-setup.exe. BASE_URL is where they are downloaded from (the
release's assets; a local server in the workflow's updater round trip, which names only
its own PLATFORM). Every platform named must be there and signed: the plugin rejects a
whole manifest over one incomplete entry, so it is refused here, before anything is published.
"""

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

# the updater's platform keys, by how their artifact's name ends
PLATFORMS = {
    "darwin-aarch64": "_aarch64.app.tar.gz",
    "darwin-x86_64": "_x64.app.tar.gz",
    "windows-x86_64": "_x64-setup.exe",
}


def manifest(version: str, notes: str, base_url: str, folder: Path, platforms: list[str]) -> dict:
    entries = {}
    for key in platforms:
        found = sorted(folder.glob(f"*_{version}{PLATFORMS[key]}"))
        if len(found) != 1:
            sys.exit(f"updater-manifest: {key} needs one *_{version}{PLATFORMS[key]} in {folder}")
        signature = found[0].with_name(found[0].name + ".sig")
        if not signature.is_file():
            sys.exit(f"updater-manifest: {found[0].name} is not signed (no {signature.name})")
        entries[key] = {
            "signature": signature.read_text().strip(),
            "url": f"{base_url.rstrip('/')}/{quote(found[0].name)}",
        }
    return {
        "version": version,
        "notes": notes,
        "pub_date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": entries,
    }


if __name__ == "__main__":
    version, notes, base_url, folder, *only = sys.argv[1:]
    out = manifest(
        version, Path(notes).read_text(), base_url, Path(folder), only or list(PLATFORMS)
    )
    print(json.dumps(out, indent=2))

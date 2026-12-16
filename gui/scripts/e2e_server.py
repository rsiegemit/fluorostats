"""The backend the end-to-end tests run against (started by playwright.config.ts).

    python gui/scripts/e2e_server.py BASE [PORT]

Recreates BASE with fresh fixtures in BASE/data (the only readable root) and a
job workdir in BASE/work, then serves the built interface on 127.0.0.1:PORT
(default 8776) with the fixed token ``e2e-token``.
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

from make_fixtures import make_fixtures

from fluorostats.gui import GuiSettings, serve

TOKEN = "e2e-token"


def main(base: Path, port: int) -> None:
    shutil.rmtree(base, ignore_errors=True)
    make_fixtures(base / "data")
    # four browsers at once share this server: keep enough previews that none evicts another's
    settings = GuiSettings.create([base / "data"], workdir=base / "work", token=TOKEN, previews=64)
    if not (settings.static_dir / "index.html").is_file():
        raise SystemExit(
            f"no built interface in {settings.static_dir}: run `npm run build` in gui/"
        )
    serve(settings, port=port, open_browser=False)


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) == 3 else 8776)

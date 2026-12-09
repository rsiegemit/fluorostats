"""Entry point of the bundled engine (``fluorostats-server``), frozen by
desktop/scripts/build-sidecar.sh. Everything it does lives in fluorostats.gui.desktop."""

import multiprocessing
import os
import sys

if __name__ == "__main__":
    # analyses use worker processes, which start this same executable
    multiprocessing.freeze_support()
    # The freezer points matplotlib at a new temporary folder each start, so it would
    # index the system's fonts every time (seconds); the app names a lasting cache.
    cache = os.environ.get("FLUOROSTATS_CACHE")
    if cache:
        os.environ["MPLCONFIGDIR"] = os.path.join(cache, "matplotlib")
    from fluorostats.gui.desktop import run

    sys.exit(run(sys.argv[1:]))

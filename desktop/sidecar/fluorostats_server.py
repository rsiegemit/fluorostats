"""Entry point of the bundled engine (``fluorostats-server``), frozen by
desktop/scripts/build-sidecar.sh. Everything it does lives in fluorostats.gui.desktop."""

import multiprocessing
import os
import sys

if __name__ == "__main__":
    # The freezer points matplotlib at a new temporary folder at every start, worker
    # processes' too, so it would index the system's fonts every time (seconds); the app
    # names a lasting cache. Before freeze_support, which runs a worker and exits.
    from fluorostats.gui_defaults import CACHE_ENV  # the shell's name for it (shell.env)

    cache = os.environ.get(CACHE_ENV)
    if cache:
        os.environ["MPLCONFIGDIR"] = os.path.join(cache, "matplotlib")
    # analyses use worker processes, which start this same executable
    multiprocessing.freeze_support()
    from fluorostats.gui.desktop import run

    sys.exit(run(sys.argv[1:]))

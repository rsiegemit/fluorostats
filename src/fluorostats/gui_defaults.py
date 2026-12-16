"""The interface's defaults that ``fluorostats gui --help`` states: kept apart from the
`gui` package, so that the command line reads them without the gui extra installed."""

from __future__ import annotations

from pathlib import Path

# The app's name, as its messages, window and menus say it (desktop/shell.env APP_NAME and
# gui/src/lib/appName.ts, held equal by tests/test_gui_desktop.py and tests/test_literals.py).
APP_NAME = "FluoroStats"
# Where jobs keep their manifests, logs and default outputs: this folder of the home folder.
WORKDIR_IN_HOME = ".fluorostats/gui"
DEFAULT_WORKDIR = Path.home() / WORKDIR_IN_HOME
# Analyses that run at once; others wait in the queue.
DEFAULT_MAX_JOBS = 1
# Live previews kept in memory for their overlays and 3D meshes.
DEFAULT_PREVIEWS = 4

# The desktop app's environment (desktop/shell.env, held equal by tests/test_gui_desktop.py):
# the variable naming the engine's lasting cache folder, read by its entry point before
# anything else loads, and the one naming its data folder in debug builds.
CACHE_ENV = "FLUOROSTATS_CACHE"
DATA_DIR_ENV = "FLUOROSTATS_DATA_DIR"

__all__ = [
    "APP_NAME",
    "CACHE_ENV",
    "DATA_DIR_ENV",
    "DEFAULT_MAX_JOBS",
    "DEFAULT_PREVIEWS",
    "DEFAULT_WORKDIR",
    "WORKDIR_IN_HOME",
]

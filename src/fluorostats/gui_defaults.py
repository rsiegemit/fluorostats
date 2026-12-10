"""The interface's defaults that ``fluorostats gui --help`` states: kept apart from the
`gui` package, so that the command line reads them without the gui extra installed."""

from __future__ import annotations

from pathlib import Path

# Where jobs keep their manifests, logs and default outputs: this folder of the home folder.
WORKDIR_IN_HOME = ".fluorostats/gui"
DEFAULT_WORKDIR = Path.home() / WORKDIR_IN_HOME
# Analyses that run at once; others wait in the queue.
DEFAULT_MAX_JOBS = 1

__all__ = ["DEFAULT_MAX_JOBS", "DEFAULT_WORKDIR", "WORKDIR_IN_HOME"]

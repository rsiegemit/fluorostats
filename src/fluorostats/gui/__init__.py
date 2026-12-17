"""FluoroStats GUI: a local web interface over the fluorostats library.

``fluorostats gui`` starts a FastAPI server on 127.0.0.1 and opens the interface in
the browser. The interface never reimplements an analysis: previews call the same
per-stack functions the batch commands run, and batch runs execute the command line
itself in a subprocess, so every GUI result matches a command-line run and carries
the same ``run_config.json``.

Needs the ``gui`` extra (`backend.install_extra`, as the README installs it): FastAPI,
uvicorn and Pillow. Modules: `settings` (roots, workdir, token), `security` (local-only
middleware, path confinement), `files` (folder browsing), `stacks` (viewer data),
`preview` (live previews), `jobs` (background CLI runs), `catalog` (analyses and
their settings), `routes` (jobs, manifests, results API), `app` (application and
launcher).
"""

from __future__ import annotations

from .app import create_app, serve
from .settings import GuiSettings

__all__ = ["GuiSettings", "create_app", "serve"]

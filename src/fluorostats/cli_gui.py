"""``fluorostats gui``: the local interface in a browser (the gui extra, imported only here)."""

from __future__ import annotations

import click

from . import backend
from .gui_defaults import DEFAULT_MAX_JOBS, DEFAULT_PREVIEWS, WORKDIR_IN_HOME


@click.command("gui", short_help="Open the local interface in a browser")
@click.option(
    "--root",
    "roots",
    multiple=True,
    type=click.Path(exists=True, file_okay=False),
    help="A folder the interface may open files from (repeatable); default: your home folder",
)
@click.option(
    "--port", type=click.IntRange(0, 65535), default=0, help="Port; default: any free port"
)
@click.option("--no-browser", is_flag=True, help="Do not open the interface in a browser")
@click.option(
    "--workdir",
    type=click.Path(file_okay=False),
    default=None,
    help=f"Where jobs keep their logs and default outputs; default: ~/{WORKDIR_IN_HOME}",
)
@click.option(
    "--max-jobs",
    type=click.IntRange(min=1),
    default=DEFAULT_MAX_JOBS,
    show_default=True,
    help="Analyses that run at once; the others wait in the queue",
)
@click.option(
    "--previews",
    type=click.IntRange(min=1),
    default=DEFAULT_PREVIEWS,
    show_default=True,
    help="Live previews kept in memory for their overlays and 3D views (more for a server "
    "that several browsers share)",
)
def gui_cmd(roots, port, no_browser, workdir, max_jobs, previews):
    """Open the FluoroStats interface in your browser (runs locally only)."""
    try:
        # exception MOD-3: the gui extra (fastapi, uvicorn) is optional, so the interface
        # is imported only when this command runs and a missing extra is reported here,
        # not raised by every command; it also points up to gui, whose catalog reads
        # this module's click options (the one source of the quant settings).
        from .gui import GuiSettings, serve
    except ImportError as e:
        raise click.ClickException(
            f"the interface needs the gui extra ({e.name} is missing): "
            f"{backend.install_extra('gui')}"
        ) from e
    settings = GuiSettings.create(
        list(roots) or None, workdir, max_jobs=max_jobs, previews=previews
    )
    serve(settings, port=port, open_browser=not no_browser)

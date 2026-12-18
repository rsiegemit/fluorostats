"""The GUI's FastAPI application and the launcher behind ``fluorostats gui``."""

from __future__ import annotations

import socket
import threading
import webbrowser
from importlib import metadata

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

from .. import __version__
from ..gui_defaults import APP_NAME
from . import (
    datasets,
    device,
    duplicates,
    files,
    manifests,
    omnibus,
    pooled,
    prefs,
    preset_hint,
    preview,
    preview_depth,
    preview_objects,
    preview_store,
    repeats,
    results,
    routes,
    stack_headers,
    stacks,
    sweep_start,
    sweeps,
)
from .jobs import JobManager
from .security import LocalOnlyMiddleware, without_cli_remedy
from .settings import LOOPBACK, GuiSettings

NOT_BUILT = f"""<!doctype html><meta charset="utf-8"><title>{APP_NAME}</title>
<body style="font:16px system-ui;background:#15171a;color:#e7eaee;padding:48px;max-width:640px">
<h1 style="font-size:22px">The {APP_NAME} interface is not built</h1>
<p>The server is running, but this copy of fluorostats has no built interface.
In a source checkout run <code>npm ci && npm run build</code> in <code>gui/</code>,
then restart <code>fluorostats gui</code>.</p></body>"""

# The desktop app's pages may load only from the engine itself, plus Tauri's IPC
# (``ipc:`` / ``http://ipc.localhost``): no remote scripts, fonts or connections.
DESKTOP_CSP = "; ".join(
    (
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "connect-src 'self' ipc: http://ipc.localhost",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
    )
)


# the modules whose routes make the API, each with its own router
API_MODULES = (
    files, datasets, duplicates, stacks, stack_headers, preview, preview_depth, preview_store, preview_objects, preset_hint, prefs,
    routes, manifests, results,
    sweep_start, sweeps, repeats, omnibus, pooled, device,
)  # fmt: skip


def help_url() -> str:
    """Where Help › FluoroStats Help goes: the package's home page (its README), as its
    metadata names it; empty when the metadata names none."""
    try:
        urls = metadata.metadata("fluorostats").get_all("Project-URL") or []
    except metadata.PackageNotFoundError:
        return ""
    pages = dict(u.split(", ", 1) for u in urls if ", " in u)
    return pages.get("Homepage", "")


def create_app(settings: GuiSettings) -> FastAPI:
    """The app for one launch: state (settings, stack cache, previews, jobs), the
    local-only middleware, the API routers and the built interface."""
    app = FastAPI(title=APP_NAME, version=__version__, docs_url=None, redoc_url=None)
    app.state.settings = settings
    files.load_granted(settings)  # the desktop app's folders chosen at earlier launches
    app.state.stacks = stacks.StackCache()
    app.state.previews = preview.PreviewStore(settings.previews)
    app.state.blanks = preview.Memo()
    app.state.hints = preview.Memo(64)  # `preset_hint`'s checks, by stack, channel and size
    app.state.jobs = JobManager(settings.workdir, settings.max_jobs)
    app.add_middleware(LocalOnlyMiddleware, token=settings.token)
    if settings.desktop:  # its refusals name the app's menu, never a command-line flag

        @app.exception_handler(HTTPException)
        async def desktop_words(request: Request, exc: HTTPException) -> Response:
            words = HTTPException(exc.status_code, without_cli_remedy(exc.detail), exc.headers)
            return await http_exception_handler(request, words)

    for module in API_MODULES:
        app.include_router(module.router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__, "help": help_url()}

    static = settings.static_dir.resolve()  # compared resolved: site-packages may be a symlink
    index = static / "index.html"
    if (static / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")

    @app.get("/{rest:path}", include_in_schema=False)
    def spa(rest: str):
        """The single-page interface for every non-API path (client-side routes)."""
        if rest.startswith("api/"):
            return HTMLResponse("not found", status_code=404)
        try:
            target = (static / rest).resolve()
            found = bool(rest) and static in target.parents and target.is_file()
        except (OSError, ValueError):  # e.g. a NUL byte in the path
            found = False
        if found:
            return FileResponse(target)
        if index.is_file():
            headers = {"Cache-Control": "no-store"}
            if settings.desktop:
                headers["Content-Security-Policy"] = DESKTOP_CSP
            return FileResponse(index, headers=headers)
        return HTMLResponse(NOT_BUILT)

    return app


def free_port(host: str = LOOPBACK) -> int:
    with socket.socket() as s:
        s.bind((host, 0))
        return s.getsockname()[1]


def serve(settings: GuiSettings, port: int = 0, open_browser: bool = True) -> None:
    """Run the server on 127.0.0.1 and open the interface with this launch's token."""
    import uvicorn

    port = port or free_port()
    url = f"http://{LOOPBACK}:{port}/?token={settings.token}"
    print(f"{APP_NAME} is running at {url}\nPress Ctrl+C to stop.", flush=True)
    if open_browser:
        threading.Timer(0.8, webbrowser.open, args=(url,)).start()
    uvicorn.run(create_app(settings), host=LOOPBACK, port=port, log_level="warning")


__all__ = ["create_app", "free_port", "help_url", "serve"]

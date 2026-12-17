"""The desktop app's engine: the GUI server run as the sidecar of the FluoroStats window.

The app's shell (``desktop/`` in the repository) starts the bundled engine and reads
one line from its stdout, ``{"port": …, "token": …}``; it then opens the interface at
``http://127.0.0.1:<port>/?token=…``. The engine listens on 127.0.0.1 only, keeps its
jobs and remembered state in the platform's app-data folder, and may read the user's
home folder. A line ``stop`` on stdin, or stdin closing (the app quit or died), cancels
running analyses and stops the server; so do SIGTERM, SIGINT and SIGHUP, at once (open
connections get `SHUTDOWN_GRACE` seconds; the process then ends at once, `leave`).
``FLUOROSTATS_DATA_DIR`` names another
folder for its jobs and state (the app's debug builds and tests use their own).

``fluorostats gui`` is unchanged; this is a second entry point for the bundled binary,
which also stands in for ``python -c`` so that analyses (run as ``<python> -c …`` by
`jobs.JobManager`) work when there is no Python beside it.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import signal
import socket
import sys
import threading
from collections.abc import Callable, Iterable, Mapping
from pathlib import Path
from types import FrameType
from typing import TYPE_CHECKING, TextIO

from .app import create_app
from .jobs import FINAL, JobManager
from ..gui_defaults import APP_NAME, CACHE_ENV, DATA_DIR_ENV
from .settings import LOOPBACK, GuiSettings

if TYPE_CHECKING:
    import uvicorn
    from fastapi import FastAPI

STOP_LINE = "stop"
# (CACHE_ENV and DATA_DIR_ENV: gui_defaults, which the engine reads before this package)
# Connections the listening socket queues before the server accepts them: the window
# opens several at once as it loads (128 is macOS's socket.SOMAXCONN).
BACKLOG = 128
SHUTDOWN_GRACE = 1  # seconds open connections (a run's progress stream) get once stopping
# interpreter options a launcher may put before ``-c`` (multiprocessing does): ignored
_INTERPRETER_FLAG = re.compile(r"^-([BsEIOqu]+|W.+|X.+)$")


def app_data_dir(
    platform: str = sys.platform, env: Mapping[str, str] = os.environ, home: Path | None = None
) -> Path:
    """Where the app keeps its jobs and remembered state: ``$FLUOROSTATS_DATA_DIR`` when
    set, else ``~/Library/Application Support/FluoroStats`` on macOS,
    ``%APPDATA%\\FluoroStats`` on Windows, else ``$XDG_DATA_HOME/FluoroStats``
    (``~/.local/share`` by default)."""
    if env.get(DATA_DIR_ENV):
        return Path(env[DATA_DIR_ENV]).expanduser()
    home = home if home is not None else Path.home()
    if platform == "darwin":
        return home / "Library" / "Application Support" / APP_NAME
    if platform.startswith("win"):
        return Path(env.get("APPDATA") or home / "AppData" / "Roaming") / APP_NAME
    return Path(env.get("XDG_DATA_HOME") or home / ".local" / "share") / APP_NAME


def ready_line(port: int, token: str) -> str:
    """The one line the shell waits for."""
    return json.dumps({"port": port, "token": token})


def stop_jobs(jobs: JobManager) -> None:
    """Stop every queued or running analysis as the app closes: each is ``interrupted``,
    which the run says after a restart (never "you stopped this run")."""
    for job in jobs.list():
        if job.status not in FINAL:
            jobs.cancel(job.id, closing=True)


def watch_stdin(stream: Iterable[str], on_stop: Callable[[], None]) -> threading.Thread:
    """Call ``on_stop`` once ``stream`` says ``stop`` or ends."""

    def follow() -> None:
        for line in stream:
            if line.strip() == STOP_LINE:
                break
        on_stop()

    thread = threading.Thread(target=follow, name="fluorostats-stdin", daemon=True)
    thread.start()
    return thread


def listening_socket() -> socket.socket:
    """A socket on 127.0.0.1 at a free port, already listening, so the interface can
    connect as soon as the port is announced."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind((LOOPBACK, 0))
    sock.listen(BACKLOG)
    return sock


class _CancelledByShutdown(logging.Filter):
    """Drops the traceback uvicorn logs for a request it cancelled itself once the stop's
    grace ran out (a run's progress stream, a slow listing): that is how a quit with a
    request running ends, not a fault. Only that: another exception, or a cancellation
    while the server is still serving, is logged."""

    def __init__(self, server: uvicorn.Server) -> None:
        super().__init__()
        self.server = server

    def filter(self, record: logging.LogRecord) -> bool:
        error = record.exc_info[1] if record.exc_info else None
        return not (self.server.should_exit and isinstance(error, asyncio.CancelledError))


def engine_server(app: FastAPI) -> uvicorn.Server:
    """The engine's server: a terminating signal (SIGTERM, SIGINT, which it catches
    while serving; SIGHUP, see `serve_desktop`) cancels the analyses and stops it,
    giving open connections `SHUTDOWN_GRACE` seconds, and quietly ends a request still
    running then (`_CancelledByShutdown`)."""
    import uvicorn

    class Server(uvicorn.Server):
        def handle_exit(self, sig: int, frame: FrameType | None) -> None:
            stop_jobs(app.state.jobs)
            super().handle_exit(sig, frame)

    config = uvicorn.Config(
        app, log_level="warning", ws="none", timeout_graceful_shutdown=SHUTDOWN_GRACE
    )
    server = Server(config)
    errors = logging.getLogger("uvicorn.error")
    for old in [f for f in errors.filters if isinstance(f, _CancelledByShutdown)]:
        errors.removeFilter(old)  # one engine per process; a second (a test's) replaces the first
    errors.addFilter(_CancelledByShutdown(server))
    return server


def serve_desktop(settings: GuiSettings, out: TextIO, stdin: Iterable[str]) -> None:
    """Serve the interface until stdin says stop or a signal ends it; announce the port
    and token on ``out``."""
    app = create_app(settings)
    server = engine_server(app)

    def stop() -> None:
        stop_jobs(app.state.jobs)
        server.should_exit = True

    hangup = getattr(signal, "SIGHUP", None)  # none on Windows
    if hangup is not None and threading.current_thread() is threading.main_thread():
        signal.signal(hangup, server.handle_exit)
    sock = listening_socket()
    watch_stdin(stdin, stop)
    print(ready_line(sock.getsockname()[1], settings.token), file=out, flush=True)
    server.run(sockets=[sock])


def leave(code: int) -> None:
    """End the process now, once the server has stopped. A request blocked in a worker
    thread (a folder listing macOS has not yet allowed) would hold the interpreter's
    exit for as long as it waits, and the app kills a quit that takes too long (r37
    desktop-window N1); the analyses are already cancelled and the streams flushed."""
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)


def python_c(argv: list[str]) -> list[str] | None:
    """``[code, *args]`` when ``argv`` asks for ``python -c code args…`` (after any
    interpreter options); else None."""
    i = 0
    while i < len(argv) and _INTERPRETER_FLAG.match(argv[i]):
        i += 1
    if i + 1 < len(argv) and argv[i] == "-c":
        return argv[i + 1 :]
    return None


def run(argv: list[str]) -> int:
    """The bundled binary: ``-c code …`` runs code as Python would; anything else serves
    the interface for the app."""
    code = python_c(argv)
    if code is not None:
        sys.argv = ["-c", *code[1:]]
        exec(compile(code[0], "<string>", "exec"), {"__name__": "__main__"})
        return 0
    settings = GuiSettings.create(None, app_data_dir(), desktop=True)
    serve_desktop(settings, sys.stdout, sys.stdin)
    leave(0)
    return 0


__all__ = [
    "APP_NAME",
    "CACHE_ENV",
    "DATA_DIR_ENV",
    "SHUTDOWN_GRACE",
    "STOP_LINE",
    "app_data_dir",
    "engine_server",
    "leave",
    "python_c",
    "ready_line",
    "run",
    "serve_desktop",
    "stop_jobs",
    "watch_stdin",
]

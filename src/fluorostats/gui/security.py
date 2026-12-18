"""Local-only protection for the GUI server.

The server reads microscopy files and starts analyses, so any web page open in
the same browser must not be able to drive it. Four layers:

- **Host allowlist** — requests must name ``localhost`` / ``127.0.0.1`` / ``[::1]``,
  which defeats DNS rebinding (a hostile name resolving to 127.0.0.1).
- **Token** — every ``/api`` request carries the per-launch token, in the
  ``X-Fluorostats-Token`` header or the ``fs_token_<port>`` cookie. Opening the
  launch URL (``/?token=…``) sets the cookie (``SameSite=Strict``, so cross-site
  requests never carry it). Browsers share cookies across the ports of one host,
  so the name carries the port: two GUIs at once keep their own tokens.
- **Origin** — a request that changes something (POST, PUT, PATCH, DELETE) is
  refused when the browser says it comes from another site (``Sec-Fetch-Site``) or
  names an ``Origin`` other than a local host on this server's port.
- **Path confinement** — `confine` resolves a requested path (symlinks too) and
  refuses anything outside the allowed folders.
"""

from __future__ import annotations

import hmac
import os
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import HTTPException
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response

from ..gui_defaults import APP_NAME
from .settings import LOOPBACK

TOKEN_HEADER = "X-Fluorostats-Token"
TOKEN_COOKIE = "fs_token"  # the cookie name's prefix; see `token_cookie`
ALLOWED_HOSTS = ("localhost", LOOPBACK, "[::1]")
UNSAFE_METHODS = ("POST", "PUT", "PATCH", "DELETE")
SAME_SITE_FETCH = ("same-origin", "none")  # Sec-Fetch-Site values of the GUI's own requests
_DEFAULT_PORTS = {"http": 80, "https": 443}


def _host_ok(host_header: str) -> bool:
    host = host_header.rsplit(":", 1)[0] if not host_header.endswith("]") else host_header
    return host in ALLOWED_HOSTS


def _port(request: Request) -> int:
    """The port the browser addressed (from the Host header; the scheme's default if none)."""
    return request.url.port or _DEFAULT_PORTS.get(request.url.scheme, 80)


def token_cookie(port: int) -> str:
    """The token cookie's name for the server on ``port``."""
    return f"{TOKEN_COOKIE}_{port}"


def _origin_ok(origin: str, port: int) -> bool:
    """An ``Origin`` header naming a local host on ``port`` (``null`` and others are not)."""
    try:
        parts = urlsplit(origin)
        origin_port = parts.port or _DEFAULT_PORTS.get(parts.scheme)
    except ValueError:  # a malformed port
        return False
    host = f"[{parts.hostname}]" if parts.hostname and ":" in parts.hostname else parts.hostname
    return host in ALLOWED_HOSTS and origin_port == port


class LocalOnlyMiddleware(BaseHTTPMiddleware):
    """Host allowlist for every request; token for ``/api``; cookie set from ``?token=``."""

    def __init__(self, app, token: str):
        super().__init__(app)
        self.token = token

    def _valid(self, candidate: str | None) -> bool:
        return candidate is not None and hmac.compare_digest(candidate, self.token)

    async def dispatch(self, request: Request, call_next) -> Response:
        if not _host_ok(request.headers.get("host", "")):
            return JSONResponse({"detail": "host not allowed"}, status_code=403)
        port = _port(request)
        if request.method in UNSAFE_METHODS:
            fetch_site = request.headers.get("sec-fetch-site")
            origin = request.headers.get("origin")
            if (fetch_site is not None and fetch_site not in SAME_SITE_FETCH) or (
                origin is not None and not _origin_ok(origin, port)
            ):
                return JSONResponse({"detail": "cross-site request refused"}, status_code=403)
        query_token = request.query_params.get("token")
        if request.url.path == "/" and query_token is not None:
            if not self._valid(query_token):
                return JSONResponse({"detail": "invalid token"}, status_code=403)
            response = RedirectResponse("/", status_code=303)
            response.set_cookie(token_cookie(port), self.token, httponly=True, samesite="strict")
            return response
        if request.url.path.startswith("/api"):
            given = request.headers.get(TOKEN_HEADER) or request.cookies.get(token_cookie(port))
            if not self._valid(given):
                return JSONResponse({"detail": "missing or invalid token"}, status_code=401)
        return await call_next(request)


def confine(path: str | Path, allowed: tuple[Path, ...]) -> Path:
    """``path`` resolved, if it lies within one of ``allowed``; else HTTP 403."""
    try:  # realpath, unlike Path.resolve on Python < 3.13, never raises on a symlink loop
        p = Path(os.path.realpath(Path(path).expanduser()))
    except (OSError, ValueError) as e:  # e.g. a NUL byte in the path
        raise HTTPException(400, f"invalid path: {e}") from e
    if not within(p, allowed):
        # names, not whole paths: the message reaches the user as it is
        raise HTTPException(403, refusal(p, allowed))
    return p


def within(resolved: Path, allowed: tuple[Path, ...]) -> bool:
    """Whether ``resolved`` (a path with its links resolved) lies within one of ``allowed``."""
    return any(resolved == root or root in resolved.parents for root in allowed)


def refusal(path: Path, allowed: tuple[Path, ...]) -> str:
    """Why ``path`` is not read, and how to let it be: the folders that may be read, by name."""
    # the app's own hidden work folder is no folder the user chose
    shown = [r for r in allowed if not any(part.startswith(".") for part in r.parts)]
    folders = ", ".join(f"“{root.name or root}”" for root in shown)
    return (
        f"“{path.name or path}” is outside the folders {APP_NAME} may read ({folders or 'none'}). "
        f"To read it, {CLI_REMEDY}"
    )


# How a folder is made readable: a browser's server is started with it (it grants nothing
# itself, `files.grant_roots`); the desktop app opens it from its menu (`without_cli_remedy`).
# Each ends the sentence it is in, with its own mark: a stop after the menu's ellipsis would be "…."
CLI_REMEDY = "start fluorostats gui with --root and that folder."
MENU_REMEDY = "open its folder with File › Open Folder…"


def without_cli_remedy(detail: object) -> object:
    """A refusal's words as the desktop app shows them: its menu in place of the command line."""
    return detail.replace(CLI_REMEDY, MENU_REMEDY) if isinstance(detail, str) else detail


__all__ = [
    "ALLOWED_HOSTS",
    "TOKEN_COOKIE",
    "TOKEN_HEADER",
    "LocalOnlyMiddleware",
    "confine",
    "token_cookie",
    "within",
]

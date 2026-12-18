"""Long requests asked again: one computation per ask.

The desktop window (WebKit) gives up on a request after 60 s, while a preview of a large
stack can compute for minutes: the engine finished it, and the window had nothing to show
for it. A request sent with `ASK_HEADER` (an id the window makes once per ask) and asked
again under the same id after the window gave up waits for the computation already
running for it, or takes its answer once done (the latest `KEPT` answers are kept), never
starting it again. Without the header a request runs as before.
"""

from __future__ import annotations

import asyncio
import threading
from concurrent.futures import Future
from collections import OrderedDict
from typing import Any, Awaitable, Callable

from fastapi import Request, Response

ASK_HEADER = "X-Fluorostats-Ask"
KEPT = 16  # answers kept for asks again
# bytes of answers kept: an answer is the response's JSON only (a preview's arrays stay in
# `preview_store.PreviewStore`, within its budget, and the answer names them by id), so this
# is apart from, and small beside, `PREVIEW_BUDGET`; the newest answer is kept whatever its size
KEPT_BYTES = 8 * 2**20

_lock = threading.Lock()
# thread-safe futures: an ask again may be served on another event loop than the one computing it
_asks: OrderedDict[tuple[str, str], Future] = OrderedDict()


def _copy(r: Response) -> Response:
    """A response that can be sent again: ``r``'s body, status and headers."""
    headers = {k: v for k, v in r.headers.items() if k.lower() != "content-length"}
    return Response(r.body, r.status_code, headers, r.media_type)


async def once(request: Request, run: Callable[[Request], Awaitable[Response]]) -> Response:
    """``run(request)``, or, for an ask already made (`ASK_HEADER`), its computation's answer
    (or its error), waited for while it runs."""
    ask = request.headers.get(ASK_HEADER)
    if not ask:
        return await run(request)
    key = (request.url.path, ask)
    with _lock:
        made = _asks.get(key)
        if made is None:
            made = _asks[key] = Future()
            _evict()
            mine = True
        else:
            _asks.move_to_end(key)
            mine = False
    if mine:
        await (
            request.body()
        )  # read now: the window may give up on this request before it is answered
        # its own task: the window giving up on the request never stops the computation
        task = asyncio.ensure_future(run(request))
        task.add_done_callback(lambda t: _settle(made, t))
    answer: Any = await asyncio.shield(asyncio.wrap_future(made))
    return _copy(answer)


def _size(made: Future) -> int:
    """The bytes an answer kept takes (none while it runs, or for an error)."""
    if not made.done() or made.cancelled() or made.exception() is not None:
        return 0
    return len(getattr(made.result(), "body", b""))


def _evict() -> None:
    """Drop the oldest answers past `KEPT` or `KEPT_BYTES` (held under ``_lock``); the newest stays."""
    total = sum(_size(f) for f in _asks.values())
    while len(_asks) > 1 and (len(_asks) > KEPT or total > KEPT_BYTES):
        total -= _size(_asks.popitem(last=False)[1])


def kept_bytes() -> int:
    """The bytes of the answers kept now."""
    with _lock:
        return sum(_size(f) for f in _asks.values())


def _settle(made: Future, task: asyncio.Task) -> None:
    """``made`` settled as ``task`` ended: cancelled (the engine shutting down), failed or answered."""
    if task.cancelled():
        made.cancel()
    elif task.exception() is not None:
        made.set_exception(task.exception())
    else:
        made.set_result(task.result())
    with _lock:
        _evict()

"""Refusals the app expects, answered rather than failed.

A request that expects a refusal as an answer (a preview of a stack the analysis cannot
read, the listing of a recent folder since moved, a stack's header that cannot be read, a
run asked to write into its data) asks for it with `REFUSAL_HEADER`: the refusal (HTTP
404, 409 or 422) then comes as HTTP 200 ``{"detail": …}`` marked with that
header, so the browser logs no failed request for what is no fault.
Without the header a refusal keeps its status, as before.
"""

from __future__ import annotations

from typing import Any, Callable, Coroutine

from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute

from .asks import once

REFUSAL_HEADER = "X-Refusal-As-Answer"
# what an expected refusal is: a thing not there, a question to ask first (a run's output
# in its data: `dataguard`), or data the request cannot be done on
ANSWERED = (404, 409, 422)


class RefusalRoute(APIRoute):
    """A route whose refusal (`ANSWERED`) answers a request sent with `REFUSAL_HEADER`
    as HTTP 200 ``{"detail": …}`` with that header set."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def answer(request: Request) -> Response:
            try:
                # a long request asked again after the window gave up on it takes the computation made for it
                return await once(request, handler)
            except HTTPException as e:
                if e.status_code not in ANSWERED or REFUSAL_HEADER.lower() not in request.headers:
                    raise
                return JSONResponse(
                    {"detail": e.detail}, headers={REFUSAL_HEADER: str(e.status_code)}
                )

        return answer

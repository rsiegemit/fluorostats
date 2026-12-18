"""A long request asked again under its ask id (`asks.ASK_HEADER`) after the window gave up on it
(WebKit drops a request at 60 s) waits for, or takes, the computation already made for it."""

from __future__ import annotations

import threading
import time

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

from fluorostats.gui.asks import ASK_HEADER
from fluorostats.gui.refusals import RefusalRoute


def _app():
    runs = {"n": 0}
    router = APIRouter(route_class=RefusalRoute)

    @router.post("/slow")
    def slow(body: dict) -> dict:
        runs["n"] += 1
        time.sleep(0.4)
        return {"run": runs["n"], **body}

    @router.post("/refused")
    def refused(body: dict) -> dict:
        runs["n"] += 1
        raise HTTPException(422, "cannot read it")

    app = FastAPI()
    app.include_router(router)
    return app, runs


def test_an_ask_again_while_it_runs_waits_for_the_same_computation():
    app, runs = _app()
    client = TestClient(app)
    out: list[dict] = []
    ask = lambda: out.append(client.post("/slow", json={"a": 1}, headers={ASK_HEADER: "k1"}).json())  # noqa: E731
    first = threading.Thread(target=ask)
    first.start()
    time.sleep(0.1)
    ask()
    first.join()
    assert runs["n"] == 1
    assert out == [{"run": 1, "a": 1}] * 2


def test_an_ask_again_after_it_finished_takes_its_answer():
    app, runs = _app()
    client = TestClient(app)
    a = client.post("/slow", json={"a": 2}, headers={ASK_HEADER: "k2"}).json()
    b = client.post("/slow", json={"a": 2}, headers={ASK_HEADER: "k2"}).json()
    assert runs["n"] == 1 and a == b


def test_a_refusal_is_answered_again_without_running_again():
    app, runs = _app()
    client = TestClient(app)
    for _ in range(2):
        r = client.post("/refused", json={}, headers={ASK_HEADER: "k3"})
        assert r.status_code == 422 and r.json() == {"detail": "cannot read it"}
    assert runs["n"] == 1


def test_without_an_ask_id_each_request_runs():
    app, runs = _app()
    client = TestClient(app)
    client.post("/slow", json={})
    client.post("/slow", json={})
    assert runs["n"] == 2


def test_the_answers_kept_stay_within_their_budget(monkeypatch):
    from fluorostats.gui import asks

    monkeypatch.setattr(asks, "KEPT_BYTES", 2000)
    router = APIRouter(route_class=RefusalRoute)

    @router.post("/big")
    def big(body: dict) -> dict:
        return {"pad": "x" * 900, **body}

    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    for i in range(6):
        client.post("/big", json={"i": i}, headers={ASK_HEADER: f"big{i}"})
    assert asks.kept_bytes() <= 2000


def test_a_computation_stopped_with_the_engine_ends_its_ask_as_cancelled():
    import asyncio
    from concurrent.futures import Future

    from fluorostats.gui import asks

    async def stopped():
        task = asyncio.ensure_future(asyncio.sleep(10))
        await asyncio.sleep(0)
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        made: Future = Future()
        asks._settle(made, task)
        return made

    assert asyncio.run(stopped()).cancelled()

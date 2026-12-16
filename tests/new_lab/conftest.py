"""One server and one cache of runs for the whole grid: a case is generated and run once, and
every invariant (and the interface checks) reads the same run."""

from __future__ import annotations

import pytest

from . import harness
from .generate import Spec


class Lab:
    """The scratch folder, the server over it and the runs made so far."""

    def __init__(self, base, client, vocab):
        self.base, self.client, self.vocab = base, client, vocab
        self._runs: dict[tuple[str, Spec], harness.Run] = {}

    def run(self, analysis: str, spec: Spec) -> harness.Run:
        if (analysis, spec) not in self._runs:
            self._runs[(analysis, spec)] = harness.run_case(
                analysis, spec, self.base, self.client, self.vocab
            )
        return self._runs[(analysis, spec)]

    def nothing(self, analysis: str, kind: str) -> harness.Run:
        """``analysis`` on a folder with nothing to measure in it (`harness.NOTHING`)."""
        return harness.run_nothing(analysis, kind, self.base)


@pytest.fixture(scope="session")
def lab(tmp_path_factory):
    pytest.importorskip("fastapi")  # the optional `gui` extra: the grid reads its server too
    from fastapi.testclient import TestClient

    from fluorostats.gui import create_app
    from fluorostats.gui.security import TOKEN_HEADER
    from fluorostats.gui.settings import GuiSettings

    base = tmp_path_factory.mktemp("new_lab").resolve()
    settings = GuiSettings.create([base], base / "work")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    vocab = client.get("/api/vocabulary").json()
    return Lab(base, client, vocab)

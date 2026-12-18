"""Every analysis's preview takes each of its settings at a value other than the default and
answers (a result, or a refusal in words), never a server error: a preview that hands a
setting to an engine function that does not take it (Live/Dead's background radius reached
`segment.binarize`) fails here."""

from __future__ import annotations

import pytest

pytest.importorskip("fastapi")

from fluorostats.gui import preview  # noqa: E402
from fluorostats.gui.routes import get_analyses  # noqa: E402
from gui_data import served  # noqa: E402

# Settings whose value is a channel, a file or a list of windows: their own tests set them.
_SKIPPED_KINDS = {"channel", "windows"}
_TEXT = {"pixel_size_um": "0.5", "z_step_um": "2", "tile_grid": "3,3"}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    return served(tmp_path_factory.mktemp("gui"))


def _base(kind: str, p: dict) -> dict:
    return {
        "quant3d": {"path": p["b1"]},
        "quant2d": {"path": p["image"]},
        "viability": {"path": p["b2"], "live_channel": 0, "dead_channel": 1},
        "depth": {"path": p["b1"]},
        "domains": {"path": p["b1"], "blank": p["blank"]},
    }[kind]


def _other(param) -> object:
    """A value of ``param`` other than its default, within what it takes."""
    d = param.default
    if param.kind == "boolean":
        return not d
    if param.kind == "choice":
        return next(c for c in param.choices if c != d)
    if param.kind == "numbers":
        return [v * 1.5 for v in d]
    if param.kind == "text":
        return _TEXT[param.name]
    lo = next((b for b in (param.lowest, param.min) if b is not None), 0)
    hi = next((b for b in (param.highest, param.max) if b is not None), None)
    v = 3 if not d else d * 1.5
    if param.kind == "integer":
        v = round(v) if round(v) != d else d + 1
    v = max(v, lo) if not param.lowest_open else max(v, lo + (param.step or 0.1))
    v = min(v, hi) if hi is not None else v
    assert v != d, param.name
    return v


def _cases():
    out = []
    for a in get_analyses():
        if a.id not in preview.PREVIEW_MODELS:
            continue
        fields = set(preview.preview_fields(a.id))
        for p in a.params:
            if p.kind in _SKIPPED_KINDS:
                continue
            if p.name in fields or (a.id == "domains" and p.group == "params"):
                out.append(pytest.param(a.id, p, id=f"{a.id}-{p.name}"))
    return out


@pytest.mark.parametrize(("kind", "param"), _cases())
def test_each_setting_previews_without_a_server_error(env, kind, param):
    c, p = env["client"], env["paths"]
    body = _base(kind, p)
    value = _other(param)
    if param.name in preview.preview_fields(kind):
        body = {**body, param.name: value}
    else:  # the domains preview takes its detection settings under params
        body = {**body, "params": {param.name: value}}
    r = c.post(f"/api/preview/{kind}", json=body)
    assert r.status_code in (200, 422), (kind, param.name, value, r.status_code, r.text[:300])
    if r.status_code == 422:  # a refusal in words names the problem
        assert r.json()["detail"], (kind, param.name)

"""The interface's preset suggestion: whether the stack open in Explore looks like dense nuclei
that the default segmentation merges (`dense_hint`), so it can offer the ``dense_nuclei``
preset. Asked apart from the preview, so a preview never waits for it, and answered once per
stack, channel and size (`Memo`). It only suggests: nothing is applied but by the person."""

from __future__ import annotations

import time

from fastapi import APIRouter, Request
from pydantic import BaseModel

from .. import dense_hint, preprocess
from .preview_read import Reading, read_stack, run_analysis
from .refusals import RefusalRoute

router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)

DENSE_NUCLEI = "dense_nuclei"


class HintIn(Reading):
    channel: int | str | None = None  # the analysis's channel, as its preview takes it


class HintOut(BaseModel):
    preset: str | None  # the preset the stack looks made for; None: none
    seconds: float  # the time the check took (0 when remembered)


@router.post("/preset-hint", response_model=HintOut)
def preset_hint(request: Request, body: HintIn) -> HintOut:
    st = read_stack(request, body)
    names = st.meta["channel_names"]
    ch = run_analysis(preprocess.green_channel_index, names, st.data.shape[0], body.channel)
    pixel = float(st.meta["voxel_size_um"][1])
    key = (str(st.path), st.path.stat().st_mtime_ns, body.time_points, ch, pixel)
    t0 = time.perf_counter()
    found, _ = request.app.state.hints.get(key, lambda _: dense_hint.measure(st.data[ch], pixel))
    return HintOut(
        preset=DENSE_NUCLEI if dense_hint.suggests(found) else None,
        seconds=time.perf_counter() - t0,
    )

"""The nucleus diameter of the previewed stack, for the Nucleus diameter field under the
Dense nuclei preset (`cli_diameter.estimate_loaded`, as ``--nucleus-diameter-um auto``
estimates each file of a run)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .. import cli_diameter
from .. import io as fio
from .catalog import analysis
from .preview_read import Reading, read_stack
from .refusals import RefusalRoute

router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)


class DiameterIn(Reading):
    kind: Literal["quant3d", "quant2d"]
    channel: int | str | None = None
    downsample_xy: int = 1
    auto_crop: bool = True
    # the person chose to measure this uncalibrated stack in pixels
    in_pixels: bool = False


class DiameterOut(BaseModel):
    diameter_um: float
    # measured in pixels (a stack without a calibration, ``in_pixels``)
    in_pixels: bool


@router.post("/nucleus-diameter", response_model=DiameterOut)
def nucleus_diameter(request: Request, body: DiameterIn) -> DiameterOut:
    """The previewed stack's nucleus diameter; HTTP 422 for one it cannot be measured on (no
    calibration and pixels not chosen, no nucleus-like blob, a z-stack for 2D coverage)."""
    st = read_stack(request, body)
    data, chosen = st.data, analysis(body.kind)
    flat = chosen.planes == "2d"  # an analysis of 2D images: no z measured
    if flat:
        if data.shape[1] != 1:
            raise HTTPException(422, f"{st.path.name} has {data.shape[1]} slices; {chosen.title} measures 2D images")  # fmt: skip
        data = data[:, 0]
    try:
        d = cli_diameter.estimate_loaded(
            body.kind,
            data,
            st.meta,
            body.channel,
            body.downsample_xy,
            body.auto_crop,
            body.in_pixels,
        )
    except cli_diameter.Uncalibrated as err:
        raise HTTPException(422, f"{err}: give the pixel size and z-step it was imaged at") from err  # fmt: skip
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    axes = fio.axis_sources(st.meta)
    bare = any(s == "default" for a, s in axes.items() if a != "z" or not flat)
    return DiameterOut(diameter_um=d, in_pixels=bare)

"""The objects a preview counted, as the viewer shows them: each in its own ink on a plane,
the one under the pointer by number, size and centre, and all of them as a label image.

The labels are the preview's own (`preview_store.Result.objects`), cut by the code the run
counts with, so what the viewer shows is what the run counts and saves (`--save-labels`).
"""

from __future__ import annotations

import io

import numpy as np
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel
from scipy import ndimage as ndi

from .. import cli_measure
from ..colors import OBJECT_RGB
from .preview_store import Result, counted_objects, object_inks
from .refusals import RefusalRoute
from .stacks import Axis, png

router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)

# How strongly an object's inside is tinted (0-255), under its solid outline: enough to tell
# its ink, little enough to see the nucleus through it.
FILL_ALPHA = 72


@router.get("/{key}/objects-overlay")
def get_objects_overlay(request: Request, key: str, axis: Axis = "z", index: int = 0):
    """The counted objects on one plane, as RGBA: each in its ink (`object_inks`, touching
    objects never in the same one), a translucent fill and a solid outline on both sides
    of where two objects meet, so the split shows without colour too."""
    res = request.app.state.previews.get(key)
    labels = res.plane(axis, index, counted_objects(res))
    inks = np.asarray(((0, 0, 0), *OBJECT_RGB), np.uint8)[object_inks(res)]
    edge = (labels != ndi.grey_erosion(labels, size=3)) | (
        labels != ndi.grey_dilation(labels, size=3)
    )
    edge &= labels > 0
    rgba = np.zeros((*labels.shape, 4), np.uint8)
    rgba[..., :3] = inks[labels]
    rgba[..., 3] = np.where(edge, 255, np.where(labels > 0, FILL_ALPHA, 0))
    return png(rgba)


def object_sizes(res: Result) -> np.ndarray:
    """Each counted object's voxel count and z, y, x centroid (grid voxels), by label, as
    rows of an (n + 1, 4) array (row 0 the background): summed a plane at a time, so memory
    stays a plane's; worked out once per preview."""
    if res.sizes is None:
        labels = counted_objects(res)
        n = int(labels.max(initial=0))
        sums = np.zeros((n + 1, 4))
        yy, xx = np.indices(labels.shape[1:])
        for z, plane in enumerate(labels):
            flat = plane.ravel()
            count = np.bincount(flat, minlength=n + 1)
            sums[:, 0] += count
            sums[:, 1] += z * count
            sums[:, 2] += np.bincount(flat, yy.ravel(), minlength=n + 1)
            sums[:, 3] += np.bincount(flat, xx.ravel(), minlength=n + 1)
        with np.errstate(invalid="ignore", divide="ignore"):
            sums[:, 1:] /= sums[:, :1]
        res.sizes = sums
    return res.sizes


class ObjectOut(BaseModel):
    """One counted object: its number, size and centre (µm on the stack; on an uncalibrated
    axis, 1 µm per pixel as the run assumes)."""

    id: int
    volume_um3: float
    eq_diameter_um: float
    centroid_um: tuple[float, float, float]  # z, y, x


@router.get("/{key}/object", response_model=ObjectOut | None)
def get_object(request: Request, key: str, z: int, y: int, x: int) -> ObjectOut | None:
    """The counted object at stack voxel (``z``, ``y``, ``x``), or None (background, or
    outside the previewed region)."""
    res = request.app.state.previews.get(key)
    labels = counted_objects(res)
    gy, gx = y // res.scale - res.origin[0], x // res.scale - res.origin[1]
    if not (0 <= z < labels.shape[0] and 0 <= gy < labels.shape[1] and 0 <= gx < labels.shape[2]):
        return None
    label = int(labels[z, gy, gx])
    if label == 0:
        return None
    count, cz, cy, cx = object_sizes(res)[label]
    vz, vy, vx = res.voxel_size_um
    volume = float(count) * vz * vy * vx
    return ObjectOut(
        id=label,
        volume_um3=volume,
        eq_diameter_um=float(2 * np.cbrt(3 * volume / (4 * np.pi))),
        centroid_um=(cz * vz, (cy + res.origin[0]) * vy, (cx + res.origin[1]) * vx),
    )


@router.get("/{key}/labels.tif")
def get_labels_tif(request: Request, key: str) -> Response:
    """The counted objects as a label image, as ``--save-labels`` writes one (0 background,
    each object its own number, on the measured grid), with its voxel size when the stack
    has one on every axis (`Result.calibrated`). HTTP 409 for a preview of a central region: a part of the stack is
    not the run's label image."""
    res = request.app.state.previews.get(key)
    labels = counted_objects(res)
    if res.grid is not None:
        raise HTTPException(
            409,
            "this preview measured a central region of the stack: preview the whole stack "
            "to save its objects",
        )
    buf = io.BytesIO()
    one = labels[0] if labels.shape[0] == 1 else labels
    size = res.voxel_size_um if res.calibrated else None
    cli_measure.write_label_tiff(buf, one, None if size is None else size[-one.ndim :])
    return Response(buf.getvalue(), media_type="image/tiff", headers={"Cache-Control": "no-store"})


__all__ = ["router"]

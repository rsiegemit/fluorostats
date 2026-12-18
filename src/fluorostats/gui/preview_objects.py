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

from .. import cli_labels
from .. import objects
from ..colors import OBJECT_FILL_ALPHA, OBJECT_RGB
from .preview_store import Result, counted_objects, object_inks
from .refusals import RefusalRoute
from .stacks import Axis, png

router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)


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
    rgba[..., 3] = np.where(edge, 255, np.where(labels > 0, OBJECT_FILL_ALPHA, 0))
    return png(rgba)


def object_sizes(res: Result) -> np.ndarray:
    """Each counted object's size (µm³; µm² on a 2D image), equivalent diameter (µm) and
    z, y, x centroid (grid voxels), by label, as rows of an (n + 1, 5) array (row 0 and
    numbers no object holds: NaN), measured as the run measures them (`objects`: its sizes,
    centroids and diameters, a 2D image's as a circle's); worked out once per preview."""
    with res.cache_lock:
        if res.sizes is None:
            labels = counted_objects(res)
            flat = labels.shape[0] == 1  # a 2D image: the run measures its plane
            lab = labels[0] if flat else labels
            vs = res.voxel_size_um[-lab.ndim :]
            ids = np.unique(lab[lab > 0])
            table = np.full((int(lab.max(initial=0)) + 1, 5), np.nan)
            table[ids, 0] = objects.object_volumes_voxels(lab) * float(np.prod(vs))
            table[ids, 1] = objects.equivalent_diameters_um(lab, vs)
            table[ids, 2:] = np.pad(objects.object_centroids(lab), ((0, 0), (3 - lab.ndim, 0)))
            res.sizes = table
        return res.sizes


class ObjectOut(BaseModel):
    """One counted object: its number, size and centre (µm on the stack; on an uncalibrated
    axis, 1 µm per pixel as the run assumes)."""

    id: int
    volume_um3: float | None  # a stack's object
    area_um2: float | None  # a 2D image's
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
    size, diameter, cz, cy, cx = (float(v) for v in object_sizes(res)[label])
    flat = labels.shape[0] == 1
    vz, vy, vx = res.voxel_size_um
    return ObjectOut(
        id=label,
        volume_um3=None if flat else size,
        area_um2=size if flat else None,
        eq_diameter_um=diameter,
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
    cli_labels.write_label_tiff(buf, one, None if size is None else size[-one.ndim :])
    return Response(buf.getvalue(), media_type="image/tiff", headers={"Cache-Control": "no-store"})


__all__ = ["router"]

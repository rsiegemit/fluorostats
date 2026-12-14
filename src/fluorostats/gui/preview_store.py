"""The previews kept for the viewer: each preview's arrays on its own grid (`Result`), the
latest few within a memory budget (`PreviewStore`), the blank levels and profiles computed
once (`Memo`), and what the viewer draws from a kept preview: its overlay on one plane and
a 3D mesh of what it found."""

from __future__ import annotations

import struct
import threading
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

import numpy as np
from fastapi import APIRouter, HTTPException, Request, Response
from scipy import ndimage as ndi

from ..colors import DEAD_RGB, LIVE_RGB
from ..qc import FOUND_RGB
from ..render3d import laplacian_smooth
from .refusals import RefusalRoute
from .stacks import Axis, png, take_plane

router = APIRouter(prefix="/api/preview", tags=["preview"], route_class=RefusalRoute)


@dataclass
class Result:
    """One preview's arrays on its own grid (``scale`` = stack pixels per grid pixel in Y/X).

    A preview of a central region found ``found`` at ``origin`` (y, x, in grid pixels)
    of the whole stack's ``grid`` (Z, Y, X); its planes and mesh are placed there."""

    found: np.ndarray  # int labels (domains) or bool mask (quant3d), (Z, Y, X)
    voxel_size_um: tuple[float, float, float]
    scale: int
    origin: tuple[int, int] = (0, 0)
    grid: tuple[int, int, int] | None = None
    # labels are two classes as bits (1 live, 2 dead, 3 both), each in its own ink, not one
    # per structure
    live_dead: bool = False
    # what the mesh draws when it is not ``found`` (a projection's cells at their depths)
    volume: np.ndarray | None = None

    @property
    def shape(self) -> tuple[int, int, int]:
        """The planes the overlay has along z, y and x (the whole stack's grid for a region)."""
        z, y, x = self.found.shape if self.grid is None else self.grid
        return z, y, x

    @property
    def nbytes(self) -> int:
        """The bytes the store holds for this preview."""
        return self.found.nbytes + (0 if self.volume is None else self.volume.nbytes)

    def plane(self, axis: Axis, index: int) -> np.ndarray:
        """The plane at ``index`` along ``axis`` of the whole grid, empty outside the region."""
        if self.grid is None:
            return take_plane(self.found, axis, index)
        ax = "zyx".index(axis)
        if not 0 <= index < self.grid[ax]:
            raise HTTPException(
                400, f"index {index} is outside 0..{self.grid[ax] - 1} along {axis}"
            )
        # where the region sits on the grid, per axis (z: all of it)
        place = [
            slice(0, self.grid[0]),
            *(slice(o, o + n) for o, n in zip(self.origin, self.found.shape[1:])),
        ]
        out = np.zeros([n for i, n in enumerate(self.grid) if i != ax], self.found.dtype)
        inside = place.pop(ax)
        if inside.start <= index < inside.stop:
            out[tuple(place)] = np.take(self.found, index - inside.start, axis=ax)
        return out


PREVIEW_BUDGET = 2**30  # bytes of found arrays kept; a full-resolution stack's mask is ~0.4 GB


class PreviewStore:
    """The latest ``size`` previews, as many as fit in ``max_bytes`` (the newest is kept
    even when larger), for their overlays and meshes."""

    def __init__(self, size: int = 4, max_bytes: int = PREVIEW_BUDGET):
        self.size = size
        self.max_bytes = max_bytes
        self._items: OrderedDict[str, Result] = OrderedDict()
        self._lock = threading.Lock()

    def put(self, result: Result) -> str:
        key = uuid.uuid4().hex[:12]
        with self._lock:
            self._items[key] = result
            total = sum(r.nbytes for r in self._items.values())
            while len(self._items) > 1 and (len(self._items) > self.size or total > self.max_bytes):
                total -= self._items.popitem(last=False)[1].nbytes
        return key

    def get(self, key: str) -> Result:
        with self._lock:
            if key not in self._items:
                raise HTTPException(404, "preview expired; run it again")
            return self._items[key]


class Memo:
    """Thread-safe LRU of computed values (blank levels and profiles) with the
    warnings raised computing them, keyed by what they depend on."""

    def __init__(self, size: int = 16):
        self.size = size
        self._items: OrderedDict[tuple, tuple[Any, list[str]]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: tuple, compute) -> tuple[Any, list[str]]:
        """The value for ``key`` and its warnings, from ``compute(notes)`` on a miss."""
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                return self._items[key]
        notes: list[str] = []
        item = (compute(notes), notes)
        with self._lock:
            self._items[key] = item
            while len(self._items) > self.size:
                self._items.popitem(last=False)
        return item


@router.get("/{key}/overlay")
def get_overlay(request: Request, key: str, axis: Axis = "z", index: int = 0):
    """What the preview found on one plane, as RGBA: a translucent fill and a solid outline
    in the reserved overlay ink, on the preview's grid (``scale`` from the preview). Live
    and dead take their own inks (`colors.LIVE_RGB`, `colors.DEAD_RGB`); a pixel in both
    masks (3) alternates the two, pixel by pixel, as it counts in both."""
    res = request.app.state.previews.get(key)
    plane = res.plane(axis, index)
    labels = plane.astype(np.int64) if plane.dtype != bool else ndi.label(plane)[0]
    edge = labels != ndi.grey_erosion(labels, size=3)
    edge &= labels > 0
    rgba = np.zeros((*labels.shape, 4), np.uint8)
    rgba[..., :3] = FOUND_RGB
    if res.live_dead:
        checker = np.indices(labels.shape).sum(0) % 2 == 0
        rgba[(labels == 1) | ((labels == 3) & checker), :3] = LIVE_RGB
        rgba[(labels == 2) | ((labels == 3) & ~checker), :3] = DEAD_RGB
    rgba[..., 3] = np.where(edge, 255, np.where(labels > 0, 56, 0))
    return png(rgba)


# Below this many slices a surface's slice steps are smoothed, by this many passes.
THIN_SLICES = 20


THIN_SMOOTHING = 3


@router.get("/{key}/mesh")
def get_mesh(request: Request, key: str, max_vertices: int = 400_000, label: int | None = None):
    """An isosurface of everything found (or of one class, ``label``, of a two-class
    finding, a voxel in both classes in each), in µm: little-endian ``uint32`` vertex and face counts, then ``float32`` xyz
    vertices and ``uint32`` triangle indices."""
    from skimage.measure import marching_cubes

    res = request.app.state.previews.get(key)
    vol = res.found if res.volume is None else res.volume
    found = vol > 0 if label is None else (vol & label) > 0 if res.live_dead else vol == label
    if not found.any():
        return Response(struct.pack("<II", 0, 0), media_type="application/octet-stream")
    step = 1
    while True:
        verts, faces, _, _ = marching_cubes(
            np.pad(found, 1).astype(np.float32), 0.5, spacing=res.voxel_size_um, step_size=step
        )
        if len(verts) <= max_vertices or step >= 8:
            break
        step *= 2
    # a stack of few slices: each slice is a thick step, and the staircase reads as extruded
    # columns; a few smoothing passes round it as the structures are (`render3d`'s, which keep
    # every face, so nothing found is lost)
    if found.shape[0] < THIN_SLICES:
        verts = laplacian_smooth(verts, faces, n_iter=THIN_SMOOTHING)
    # unpad, and place a central region's surface where the region is in the stack
    shift = np.array(res.voxel_size_um) * (1, 1 - res.origin[0], 1 - res.origin[1])
    verts = (verts - shift).astype("<f4")[:, ::-1]  # to x, y, z
    body = (
        struct.pack("<II", len(verts), len(faces)) + verts.tobytes() + faces.astype("<u4").tobytes()
    )
    return Response(
        body, media_type="application/octet-stream", headers={"Cache-Control": "no-store"}
    )


__all__ = ["Memo", "PreviewStore", "Result", "router"]

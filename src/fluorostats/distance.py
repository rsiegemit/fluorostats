"""Euclidean distance transforms that fit large stacks in memory.

`distance_transform` returns exactly what ``scipy.ndimage.distance_transform_edt``
returns (the distances, and with ``return_indices`` the nearest background voxel of
each voxel), but computes the distances from the feature transform a few z-slices at a
time: scipy turns the whole feature transform into float64 offsets first, about 56
bytes a voxel at its peak against 21 here. `take_nearest` looks up a label image at
those nearest voxels, again a few slices at a time. `chunk_slices` is how many slices
make such a chunk, here and in the other whole-volume loops of the package.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

from . import backend

# About this many voxels are worked on at a time by the chunked loops (`chunk_slices`):
# a few hundred MB of temporaries at most, whatever the stack's size.
CHUNK_VOXELS = 2**22


def chunk_slices(shape: tuple[int, ...]) -> int:
    """Slices (along the first axis of ``shape``) in a chunk of about `CHUNK_VOXELS`
    voxels; at least one."""
    return max(1, CHUNK_VOXELS // max(1, int(np.prod(shape[1:]))))


def distance_transform(
    input: np.ndarray,
    sampling: tuple[float, ...] | None = None,
    return_indices: bool = False,
):
    """``scipy.ndimage.distance_transform_edt(input, sampling, return_indices=...)``: the
    distance of every nonzero voxel of ``input`` to the nearest zero (0 on the zeros), and
    with ``return_indices`` also that zero's index array, int32 ``(ndim, *shape)``. The
    same numbers as scipy's: the same integer offsets, scaled, squared and summed in the
    same order. On the GPU (`backend`) the distances alone are computed there, the same
    numbers; the nearest zero's index is not, as the GPU breaks a tie between equally
    near zeros otherwise than scipy."""
    if (
        not return_indices
        and (dist := backend.offload(_distances_gpu, input, sampling)) is not None
    ):
        return dist
    ft = ndi.distance_transform_edt(
        input, sampling=sampling, return_distances=False, return_indices=True
    )
    dist = np.empty(ft.shape[1:])
    step = chunk_slices(dist.shape)
    for z0 in range(0, dist.shape[0], step):
        part = ft[:, z0 : z0 + step]
        grid = np.indices(part.shape[1:], dtype=ft.dtype)
        grid[0] += z0
        dt = (part - grid).astype(np.float64)
        if sampling is not None:
            sizes = np.broadcast_to(np.asarray(sampling, dtype=np.float64), (ft.shape[0],))
            for axis, size in enumerate(sizes):
                dt[axis, ...] *= size
        np.multiply(dt, dt, dt)
        dist[z0 : z0 + step] = np.sqrt(dt.sum(axis=0))  # np.add.reduce, as scipy
    return (dist, ft) if return_indices else dist


def _distances_gpu(g, input: np.ndarray, sampling) -> np.ndarray:
    """The distances of `distance_transform` from the GPU's feature transform, in the CPU's
    arithmetic: the same numbers where the nearest zero is the same one, and where it is
    another equally near zero (a tie) the same distance to rounding."""
    xp = g.xp
    ft = g.ndi.distance_transform_edt(
        xp.asarray(input), sampling=sampling, return_distances=False, return_indices=True
    )
    total = None
    for axis in range(ft.shape[0]):
        grid = xp.arange(ft.shape[axis + 1], dtype=ft.dtype).reshape(
            [-1 if a == axis else 1 for a in range(ft.shape[0])]
        )
        d = (ft[axis] - grid).astype(np.float64)
        if sampling is not None:
            d *= np.broadcast_to(np.asarray(sampling, dtype=np.float64), (ft.shape[0],))[axis]
        d *= d
        total = d if total is None else total + d
    return backend.to_host(xp.sqrt(total))


def take_nearest(values: np.ndarray, indices: np.ndarray) -> np.ndarray:
    """``values[tuple(indices)]`` for the ``indices`` of `distance_transform`, looked up a
    few slices at a time (one indexing of the whole volume makes int64 copies of all
    three index arrays)."""
    out = np.empty(indices.shape[1:], values.dtype)
    step = chunk_slices(out.shape)
    for z0 in range(0, out.shape[0], step):
        out[z0 : z0 + step] = values[tuple(indices[:, z0 : z0 + step])]
    return out


__all__ = ["CHUNK_VOXELS", "chunk_slices", "distance_transform", "take_nearest"]

"""What a live preview will need, before it runs: its peak memory and its time.

A preview of a full-size stack can take minutes and more memory than the computer
has (a real Keyence BZ-X tube field is 2 x 106 x 2748 x 3664 voxels). `estimate`
predicts the peak from the stack's size and the analysis, so the interface can say
so before starting, and offer the two ways to fit: pooling pixels (the analysis's
``downsample_xy``, which changes the numbers and is recorded) or previewing a
central region of the stack (the same settings on part of the field).

The coefficients were measured with ``/usr/bin/time -l`` (peak memory footprint)
on synthetic 2-channel Keyence-size stacks of 20, 40 and 106 slices, analysed with
the default settings: bytes and seconds per voxel of the grid the analysis runs on,
above the loaded stack (106 slices, in GB: quant3d 13.0 measured v 13.1 predicted,
pooled 2 x 2 8.7 v 8.9; domains, pooled 2 x 2 by default, 21.9 v 22.2). The limit is the share of physical memory that
``--workers auto`` lets its workers fill (`parallel.MEMORY_FRACTION`).
"""

from __future__ import annotations

import math

from pydantic import BaseModel

from .. import parallel, preprocess

# Peak bytes per analysed voxel, beyond the loaded stack (calibration in the module
# docstring). quant3d: its mask, the cleaning's labels and the connectivity counts; its
# float64 denoised copy is added below when it is small enough to stay in memory
# (`preprocess.DISK_BACKED_BYTES`). domains: the segmentation on the pooled grid.
BYTES_PER_VOXEL = {"quant3d": 8.0, "domains": 66.0}
# Bytes per voxel of the float64 denoised copy an analysis keeps in memory below the limit,
# by analysis (quant3d's; the others keep none).
DENOISED_BYTES = {"quant3d": 8}
# domains converts the whole channel to float32 before pooling it.
FULL_CHANNEL_BYTES = {"domains": 4}
# The pooled copy of a stack (`cli_measure.pooled_volume`, float32 per channel).
POOLED_BYTES = 4
# Seconds per million analysed voxels on the calibration computer (Apple M-series,
# loaded): a first guess until this computer has timed a preview of its own.
SECONDS_PER_MVOXEL = {"quant3d": 0.12, "domains": 0.9}
# The interpreter, libraries and small arrays of a preview.
FIXED_BYTES = 300 * 2**20
# The largest pooling offered (the analyses' own upper bound in the interface).
MAX_DOWNSAMPLE = 8
# A central region is at least this many pixels across.
MIN_REGION_PX = 64


class Estimate(BaseModel):
    """A preview's predicted peak memory and time, against what the computer allows."""

    peak_bytes: int
    # what the stack and its analysis add to the program's own memory (`FIXED_BYTES`): the
    # figure said to the user, so a 330 KB stack is not said to need the program's 300 MB
    analysis_bytes: int
    limit_bytes: int | None  # None: the computer's memory is not known
    seconds: float
    fits: bool
    # the smallest pooling (``downsample_xy``) that fits, None when none up to MAX_DOWNSAMPLE does
    downsample_xy: int | None
    # a central region (y0, y1, x0, x1) in stack pixels that fits at these settings,
    # None when the whole stack fits (or the limit is not known)
    region: tuple[int, int, int, int] | None
    # the predicted time of a preview of that region; None without a region
    region_seconds: float | None = None


def peak_bytes(kind: str, shape: tuple[int, ...], itemsize: int, factor: int) -> int:
    """Predicted peak of a ``kind`` preview of a (C, Z, Y, X) stack of ``itemsize``-byte
    voxels pooled by ``factor`` (the loaded stack included)."""
    c, z, y, x = shape
    full = z * y * x
    grid = z * (y // factor) * (x // factor)
    analysed = BYTES_PER_VOXEL[kind] * grid
    if kind in DENOISED_BYTES:
        if grid * DENOISED_BYTES[kind] <= preprocess.DISK_BACKED_BYTES:
            analysed += DENOISED_BYTES[kind] * grid
        if factor > 1:
            analysed += POOLED_BYTES * c * grid
    front = FULL_CHANNEL_BYTES.get(kind, 0) * full
    return int(FIXED_BYTES + c * full * itemsize + max(analysed, front))


def estimate(kind: str, shape: tuple[int, ...], itemsize: int, factor: int) -> Estimate:
    """The `Estimate` of a ``kind`` preview (a key of `BYTES_PER_VOXEL`) of a (C, Z, Y, X)
    stack pooled by ``factor``."""
    peak = peak_bytes(kind, shape, itemsize, factor)
    memory = parallel.physical_memory_bytes()
    limit = None if memory is None else int(parallel.MEMORY_FRACTION * memory)
    fits = limit is None or peak <= limit
    pooled = next(
        (
            f
            for f in range(factor, MAX_DOWNSAMPLE + 1)
            if limit is None or peak_bytes(kind, shape, itemsize, f) <= limit
        ),
        None,
    )
    _, z, y, x = shape
    region = None if fits or limit is None else central_region(kind, shape, itemsize, factor, limit)
    return Estimate(
        peak_bytes=peak,
        analysis_bytes=peak - FIXED_BYTES,
        limit_bytes=limit,
        seconds=seconds(kind, z, y, x, factor),
        fits=fits,
        downsample_xy=pooled,
        region=region,
        region_seconds=None
        if region is None
        else seconds(kind, z, region[1] - region[0], region[3] - region[2], factor),
    )


def seconds(kind: str, z: int, y: int, x: int, factor: int) -> float:
    """Predicted time of a ``kind`` preview of ``z`` slices of ``y`` x ``x`` pixels pooled by
    ``factor``."""
    return SECONDS_PER_MVOXEL[kind] * z * (y // factor) * (x // factor) / 1e6


def central_region(
    kind: str, shape: tuple[int, ...], itemsize: int, factor: int, limit: int
) -> tuple[int, int, int, int]:
    """The largest central (y0, y1, x0, x1) region, in the stack's proportions and on
    whole pooled pixels, whose preview fits in ``limit`` bytes (at least `MIN_REGION_PX`
    across, even when that does not fit: the loaded stack alone may not)."""
    c, z, y, x = shape
    lo, hi = 0.0, 1.0  # the region's side as a share of the stack's, by bisection
    for _ in range(30):
        mid = (lo + hi) / 2
        part = (c, z, max(1, int(y * mid)), max(1, int(x * mid)))
        # the loaded stack stays in memory: only the analysis shrinks with the region
        cost = peak_bytes(kind, part, itemsize, factor) - c * math.prod(part[1:]) * itemsize
        if cost + c * z * y * x * itemsize <= limit:
            lo = mid
        else:
            hi = mid
    h = max(min(MIN_REGION_PX, y), int(y * lo) // factor * factor)
    w = max(min(MIN_REGION_PX, x), int(x * lo) // factor * factor)
    y0 = (y - h) // 2 // factor * factor
    x0 = (x - w) // 2 // factor * factor
    return y0, y0 + h, x0, x0 + w


__all__ = ["Estimate", "central_region", "estimate", "peak_bytes", "seconds"]

"""3D volumetric metrics: volume fraction, connectivity, skeleton analysis.

Also exposes field-of-view normalisation helpers (``fov_volume_mm3``,
``*_per_mm3``, and ``density_per_mm2`` for a 2D image). Use these whenever
stacks have different voxel sizes (digital-zoom heterogeneity); they convert
per-FOV counts to absolute densities that can be compared across acquisition
settings.
"""

from __future__ import annotations


import numpy as np
from scipy import ndimage as ndi
from skimage.measure import euler_number
from skimage.measure._regionprops_utils import EULER_COEFS3D_26

from . import backend, notes
from .distance import chunk_slices
from .metrics_2d import area_fraction
from .segment import label_compact, label_sizes

# skimage's 2x2x2 configuration weights: each voxel's configuration index is the sum
# of these over the voxel and its predecessors, a number 0..255.
_EULER_CONFIG = np.array(
    [
        [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
        [[0, 0, 0], [0, 1, 4], [0, 2, 8]],
        [[0, 0, 0], [0, 16, 64], [0, 32, 128]],
    ]
)


# Fraction of voxels that are foreground (``mask > 0``), in [0, 1] (not a percent): the
# one foreground fraction (SIN-1), by its 3D name.
volume_fraction = area_fraction


def connectivity_metrics(mask: np.ndarray) -> dict:
    """Connected component and topological metrics of a mask (nonzero = foreground).

    Returns
    -------
    dict with keys:
        n_components : int
            Number of face-connected (6-connected) components, as `objects.label_3d`.
        euler_number : int
            Euler characteristic with 26-connected foreground (connectivity=3).
            More negative = more loops/handles = more interconnected.
        largest_component_fraction : float
            Fraction of total foreground volume in the largest component.
            Near 1.0 = one dominant connected network; low = fragmented.
            NaN for an empty mask.
    """
    # Two connectivities, on purpose. χ uses 26-connected foreground (and so, inside
    # skimage's computation, 6-connected background: the dual pair that makes χ
    # topologically consistent); this reproduces the analytic χ of the topology
    # phantoms exactly (benchmarks/results/b1_topology_phantoms.csv). n_components
    # counts face-connected components like label_3d. Objects touching only at an
    # edge or corner are therefore 2 components but one object for χ, so these two
    # values are not a consistent pair of Betti numbers.
    mask = np.asarray(mask)
    if mask.dtype != bool:  # a boolean mask is used as it is, not copied
        mask = mask > 0
    labeled, n_comp = label_compact(mask)
    if mask.ndim == 3:
        euler = euler_number_3d(mask)
    else:
        euler = int(euler_number(mask, connectivity=3))

    # Largest component fraction
    total_fg = np.count_nonzero(mask)
    if total_fg == 0 or n_comp == 0:
        lcf = float("nan")  # no component: undefined, not 0
    else:
        component_sizes = label_sizes(labeled, n_comp)
        # Index 0 is background, skip it
        lcf = float(int(component_sizes[1:].max()) / total_fg)

    return {
        "n_components": n_comp,
        "euler_number": euler,
        "largest_component_fraction": float(lcf),
    }


def euler_number_3d(mask: np.ndarray) -> int:
    """``skimage.measure.euler_number(mask, connectivity=3)`` of a 3D boolean mask, the
    same integer at a fraction of its memory.

    skimage pads the whole volume as int64, convolves it with `_EULER_CONFIG` into a
    second int64 volume and counts the 256 configuration indices (24 bytes a voxel).
    The index of a padded slice depends only on that slice and the one before it, so
    the counts are summed here over a few slices at a time (`distance.chunk_slices`),
    in uint8 (the indices fit in a byte). On the GPU (`backend`), the whole padded volume
    at once: the same indices, so the same counts."""
    if (euler := backend.offload(_euler_gpu, mask)) is not None:
        return euler
    nz, ny, nx = mask.shape
    counts = np.zeros(256, np.int64)
    step = chunk_slices(mask.shape)
    for z0 in range(0, nz + 2, step):  # padded slices z0..z1-1, with z0-1
        z1 = min(z0 + step, nz + 2)
        block = np.zeros((z1 - z0 + 1, ny + 2, nx + 2), np.uint8)
        for k, zp in enumerate(range(z0 - 1, z1)):
            if 1 <= zp <= nz:  # padded slice zp is the mask's slice zp - 1
                block[k, 1:-1, 1:-1] = mask[zp - 1]
        index = ndi.convolve(block, _EULER_CONFIG, mode="constant", cval=0)[1:]
        counts += np.bincount(index.ravel(), minlength=256)
    return int(0.125 * EULER_COEFS3D_26 @ counts)


def _euler_gpu(g, mask: np.ndarray) -> int:
    xp = g.xp
    block = xp.pad(xp.asarray(mask, dtype=xp.uint8), 1)
    index = g.ndi.convolve(
        block, xp.asarray(_EULER_CONFIG, dtype=xp.uint8), mode="constant", cval=0
    )
    counts = backend.to_host(xp.bincount(index.ravel(), minlength=256))
    return int(0.125 * EULER_COEFS3D_26 @ counts)


# ---------------------------------------------------------------------------
# FOV-normalised densities (voxel-size invariant)
# ---------------------------------------------------------------------------


def fov_volume_mm3(
    shape_zyx: tuple[int, int, int],
    voxel_size_um: tuple[float, float, float],
    valid: np.ndarray | None = None,
) -> float:
    """Imaged volume in mm³ from voxel count and physical voxel size.

    Use to normalise count- or length-style metrics into densities that
    are comparable across stacks with different digital zoom. With ``valid``
    (`segment.finite_region`), the volume of the measured voxels alone.
    """
    n = np.prod(shape_zyx) if valid is None else np.count_nonzero(valid)
    return float(n) * float(np.prod(voxel_size_um)) * 1e-9


def _per_unit(count: float, volume: float, what: str = "volume", unit: str = "mm³") -> float:
    """``count / volume``; NaN, with a warning, for a non-positive volume (or area)."""
    if volume > 0:
        return float(count / volume)
    notes.warn(
        f"non-positive imaged {what} ({volume} {unit}); density is NaN",
        RuntimeWarning,
        stacklevel=3,
    )
    return float("nan")


def density_per_mm2(
    count: float,
    shape_yx: tuple[int, ...],
    pixel_size_um: tuple[float, ...],
    valid: np.ndarray | None = None,
) -> float:
    """Convert a per-field count of a 2D image to per-mm² density, the area from the
    pixel count and the last two (y, x) entries of ``pixel_size_um`` (with ``valid``,
    the measured pixels alone: `segment.finite_region`).

    NaN, with a RuntimeWarning, when the imaged area is zero.
    """
    n = np.prod(shape_yx) if valid is None else np.count_nonzero(valid)
    area_mm2 = float(n) * float(np.prod(pixel_size_um[-2:])) * 1e-6
    return _per_unit(count, area_mm2, "area", "mm²")


def density_per_mm3(
    count: float,
    shape_zyx: tuple[int, int, int],
    voxel_size_um: tuple[float, float, float],
    valid: np.ndarray | None = None,
) -> float:
    """Convert a per-FOV count (or length in µm) to per-mm³ density (with ``valid``, of
    the measured voxels alone: `segment.finite_region`).

    NaN, with a RuntimeWarning, when the imaged volume is zero (an empty shape
    or a zero voxel size).
    """
    return _per_unit(count, fov_volume_mm3(shape_zyx, voxel_size_um, valid))


def normalise_skeleton_metrics(
    metrics: dict,
    shape_zyx: tuple[int, int, int],
    voxel_size_um: tuple[float, float, float],
    valid: np.ndarray | None = None,
) -> dict:
    """Append `length_density_um_per_mm3`, `junction_density_per_mm3`,
    `branch_density_per_mm3`, and `fov_volume_mm3`. A density whose count is
    missing from ``metrics`` is NaN. With ``valid`` (`segment.finite_region`) the
    volume is that of the measured voxels alone.

    Returns a new dict; the input is not mutated.
    """
    v = fov_volume_mm3(shape_zyx, voxel_size_um, valid)
    nan = float("nan")  # a count missing from ``metrics`` was not measured
    out = dict(metrics)
    out["fov_volume_mm3"] = v
    out["length_density_um_per_mm3"] = _per_unit(metrics.get("total_length_um", nan), v)
    # junction DENSITY uses the same field-standard branchpoint definition as the
    # reported junction COUNT (n_junction_nodes, degree>=3 nodes — AngioTool/REAVER),
    # not skan's n_junctions (junction-to-junction branch segments), so count and
    # density describe the same quantity per unit volume.
    out["junction_density_per_mm3"] = _per_unit(metrics.get("n_junction_nodes", nan), v)
    out["branch_density_per_mm3"] = _per_unit(metrics.get("n_branches", nan), v)
    return out

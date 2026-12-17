"""Tracer-enriched (or -depleted) domains inside a diffusing-tracer volume.

A soaked fluorescent tracer (e.g. FITC-dextran in a hydrogel) fills the
matrix with a smooth, depth-attenuated signal. Phase-separated inclusions
show up as regions brighter (enriched) or darker (depleted) than the matrix
*around them*. A global threshold cannot find them: the matrix level falls
with depth, varies across the field (tilt, illumination), and in dense
samples the bright phase is the majority. This module

1. estimates the local matrix level per slice (anchored to a low local
   percentile, then refined by a masked normalised convolution that ignores
   enriched and depleted voxels),
2. restricts analysis to *usable* voxels: in the sample, not on its surface
   slice (where blur mixes in the outside), with a matrix level at least
   ``min_signal_fraction`` of the sample's bright matrix level and
   ``n_sigma`` × noise above zero,
3. detects a domain where it is ``enrich`` × the local matrix level and
   ``n_sigma`` × noise above it (depleted: below ``1 / enrich`` and
   ``n_sigma`` × noise under it), then re-draws each domain's edge at half its
   own contrast (the half-maximum edge of the blurred boundary), so measured
   size does not depend on how bright the domain is,
4. splits touching domains with a physical-unit distance-transform watershed
   (`objects.watershed_split` with ``sampling``), and
5. measures each domain: size, shape, position, and its intensity against a
   matrix shell around it (the enrichment / partition ratio).

Domain definitions are contrast-based and fixed, so the same parameters can
be applied to every condition; a homogeneous control should return ~0.
Defaults are scaled for ~2.5–5 µm voxels and domains tens to hundreds of µm
across (FITC-dextran in hydrogels); they are starting points, so report a
sensitivity sweep of ``enrich`` with any result.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage as ndi

from . import backend
from .distance import chunk_slices, distance_transform, take_nearest
from .objects import watershed_split
from .parallel import map_slices

# Effective number of samples averaged by a Gaussian kernel of per-axis sigma s
# is prod(2*sqrt(pi)*s): the noise of a smoothed white-noise field is
# sigma / sqrt(that).
_SQRT_4PI = 2.0 * np.sqrt(np.pi)


@dataclass(frozen=True)
class DomainSegmentation:
    """Result of `segment_domains` (all arrays share the analysed grid).

    labels : int (Z, Y, X) — enriched domains, 0 = none.
    depleted : bool — tracer-depleted voxels (voids, excluded phase).
    rejected : bool — enriched voxels dropped as below ``min_diameter_um``.
    matrix : bool — usable voxels that are none of the above.
    usable : bool — voxels that were classified (see module docstring, step 2).
    smoothed, background : float — smoothed intensity and local matrix level.
    voxel_size_um : (z, y, x) of the analysed grid.
    """

    labels: np.ndarray
    depleted: np.ndarray
    rejected: np.ndarray
    matrix: np.ndarray
    usable: np.ndarray
    smoothed: np.ndarray
    background: np.ndarray
    voxel_size_um: tuple[float, float, float]


def downsample_xy(volume: np.ndarray, factor: int) -> np.ndarray:
    """Mean-pool Y and X by an integer factor (cropping the remainder), in float32, one
    z-slice at a time (no float copy of the whole volume)."""
    if factor == 1:
        return volume
    nz, ny, nx = volume.shape
    ny, nx = ny // factor * factor, nx // factor * factor
    out = np.empty((nz, ny // factor, nx // factor), np.float32)
    for z in range(nz):
        v = volume[z, :ny, :nx].astype(np.float32)
        out[z] = v.reshape(ny // factor, factor, nx // factor, factor).mean(axis=(1, 3))
    return out


def slice_noise_sigma(
    raw: np.ndarray, smoothed: np.ndarray, sigma_vox, mask: np.ndarray, min_voxels: int = 100
) -> np.ndarray:
    """Per-slice noise SD of ``smoothed``, from the MAD of ``raw - smoothed`` over
    ``mask`` voxels (zero-clipped or out-of-sample voxels would deflate it).
    Slices with fewer than ``min_voxels`` masked voxels get NaN."""
    out = np.full(raw.shape[0], np.nan)
    n_eff = np.prod([max(_SQRT_4PI * s, 1.0) for s in sigma_vox])
    for z in range(raw.shape[0]):
        r = (raw[z] - smoothed[z])[mask[z]]
        if r.size >= min_voxels:
            out[z] = 1.4826 * np.median(np.abs(r - np.median(r))) / np.sqrt(n_eff)
    return out


def local_matrix_level(
    smoothed: np.ndarray,
    in_sample: np.ndarray,
    sigma_px: float,
    *,
    enrich: float = 1.5,
    init_percentile: float = 20.0,
    n_iter: int = 3,
) -> np.ndarray:
    """Local matrix intensity per slice (see module docstring, step 1).

    ``sigma_px`` is the lateral scale of the estimate in pixels of
    ``smoothed``; the initial percentile window is ``4 * sigma_px`` wide. The
    estimate is computed on a grid subsampled by ~``sigma_px / 8`` (it is smooth on
    that scale) and upsampled. Voxels outside ``in_sample`` get 0.
    """
    f = max(1, int(round(sigma_px / 8)))
    s, m, sig = smoothed[:, ::f, ::f], in_sample[:, ::f, ::f], sigma_px / f
    win = max(3, int(round(4 * sig)) | 1)
    big = np.float32(np.finfo(np.float32).max)

    def percentile(sz, mz):
        return ndi.percentile_filter(
            np.where(mz, sz, big), init_percentile, size=win, mode="reflect"
        )

    bg = backend.offload(_percentile_gpu, s, m, big, init_percentile, win)
    if bg is None:
        bg = np.stack(map_slices(percentile, list(zip(s, m))))
    bg = np.where(bg >= big, np.nan, bg)
    for _ in range(n_iter):
        with np.errstate(invalid="ignore", divide="ignore"):
            r = s / bg
        keep = m & (r < enrich) & (r > 1.0 / enrich)
        num = ndi.gaussian_filter(np.where(keep, s, 0).astype(np.float32), (0, sig, sig))
        den = ndi.gaussian_filter(keep.astype(np.float32), (0, sig, sig))
        bg = np.where(den > 1e-3, num / np.maximum(den, 1e-3), np.nan)
    bg = np.nan_to_num(bg, nan=0.0)
    zoom = (1, smoothed.shape[1] / bg.shape[1], smoothed.shape[2] / bg.shape[2])
    up = ndi.zoom(bg, zoom, order=1, mode="nearest", grid_mode=True)
    return np.where(in_sample, up[:, : smoothed.shape[1], : smoothed.shape[2]], 0.0)


def _percentile_gpu(g, s, m, big, percentile: float, win: int) -> np.ndarray:
    """`local_matrix_level`'s first estimate on the GPU: every slice at once (a window one
    slice deep), the same order statistic of the same values."""
    xp = g.xp
    sz = xp.where(xp.asarray(m), xp.asarray(s), big)
    return backend.to_host(
        g.ndi.percentile_filter(sz, percentile, size=(1, win, win), mode="reflect")
    )


def _fill_slices_gpu(g, grown: np.ndarray) -> np.ndarray:
    """``binary_fill_holes`` of each slice, on the GPU (cupyx's 3D fill with a structure one
    plane deep does not fill each plane as scipy does)."""
    stack = g.xp.asarray(grown)
    return backend.to_host(g.xp.stack([g.ndi.binary_fill_holes(plane) for plane in stack]))


def _masked_smooth(raw: np.ndarray, mask: np.ndarray, sigma_vox) -> np.ndarray:
    """Gaussian smoothing within ``mask`` (normalised convolution; 0 outside), so the
    dark outside of the sample does not bleed into its edges."""
    m = mask.astype(np.float32)
    num = ndi.gaussian_filter(raw * m, sigma_vox)
    den = ndi.gaussian_filter(m, sigma_vox)
    return np.where(mask, num / np.maximum(den, 1e-6), 0.0).astype(np.float32)


def _check_grid(name: str, arr: np.ndarray, shape: tuple) -> None:
    if arr.shape != shape:
        raise ValueError(f"{name} shape {arr.shape} != analysed grid {shape}")


def segment_domains(
    volume: np.ndarray,
    voxel_size_um,
    in_sample: np.ndarray,
    *,
    smooth_sigma_um=(5.0, 7.5, 7.5),
    background_sigma_um: float = 150.0,
    enrich: float = 1.5,
    n_sigma: float = 3.0,
    min_signal_fraction: float = 0.25,
    min_diameter_um: float = 20.0,
    split_min_distance_um: float = 16.0,
) -> DomainSegmentation:
    """Segment tracer-enriched domains in a background-subtracted (Z, Y, X) stack.

    ``in_sample`` marks voxels inside the specimen (e.g. `surface.SurfaceMap.gel_mask`).
    ``min_signal_fraction`` keeps only voxels whose matrix level is at least that
    fraction of the 95th percentile of the in-sample matrix level (where the
    tracer has penetrated well enough to contrast against). Domains smaller than
    a ``min_diameter_um`` sphere are dropped (into ``rejected``);
    ``split_min_distance_um`` is `objects.watershed_split`'s ``min_distance``.
    """
    vz, vy, vx = (float(v) for v in voxel_size_um)
    vs = (vz, vy, vx)
    _check_grid("in_sample", in_sample, volume.shape)
    raw = np.asarray(volume, dtype=np.float32)  # not modified: no copy of a float32 stack
    if not np.isfinite(raw).all():
        raise ValueError("volume contains NaN or inf")
    sig_vox = tuple(s / v for s, v in zip(smooth_sigma_um, vs))
    sm = _masked_smooth(raw, in_sample, sig_vox)
    inner = in_sample & backend.ndimage(
        "binary_erosion", in_sample, np.ones((3, 1, 1), bool), border_value=1
    )
    noise = slice_noise_sigma(raw, sm, sig_vox, inner)[:, None, None]
    bg = local_matrix_level(sm, inner, background_sigma_um / vs[1], enrich=enrich)
    floor = min_signal_fraction * np.percentile(bg[inner], 95) if inner.any() else np.inf
    with np.errstate(invalid="ignore"):
        usable = inner & (bg >= floor) & (bg > n_sigma * noise)
        enriched = usable & (sm > enrich * bg) & (sm - bg > n_sigma * noise)
        depleted = usable & (sm < bg / enrich) & (bg - sm > n_sigma * noise)
    opened = backend.ndimage("binary_opening", enriched, np.ones((1, 3, 3), bool))
    enriched = backend.ndimage("binary_fill_holes", opened) & usable
    reach = 2.0 * max(smooth_sigma_um)
    with np.errstate(invalid="ignore", divide="ignore"):
        ratio = np.where(usable, sm / bg, 0.0)
    enriched = _half_level_boundary(
        enriched, ratio, usable & (sm - bg > n_sigma * noise), vs, reach, core_um=smooth_sigma_um[1]
    )
    min_vox = int(np.ceil((np.pi / 6.0) * min_diameter_um**3 / np.prod(vs)))
    labels, _ = watershed_split(
        enriched, min_size=min_vox, min_distance=split_min_distance_um, sampling=vs
    )
    labels = labels.astype(np.int32)
    rejected = enriched & (labels == 0)
    matrix = usable & ~enriched & ~depleted
    return DomainSegmentation(labels, depleted, rejected, matrix, usable, sm, bg, vs)


def _half_level_boundary(
    detected: np.ndarray,
    ratio: np.ndarray,
    allowed: np.ndarray,
    vs,
    reach_um: float,
    core_um: float,
    min_voxels: int = 20,
) -> np.ndarray:
    """Re-draw each detected region's edge at half its own local contrast.

    A fixed ratio threshold on a blurred step sits inside the true edge for a
    faint domain and outside it for a bright one, so size would track contrast.
    Each connected region's plateau ``p`` is the median ``ratio`` of its core
    (voxels more than ``core_um`` inside its edge, so the blurred rim is left
    out), taken per slice — contrast changes with depth as the matrix level
    falls — as the median over ``reach_um`` in z of the slices with
    ``min_voxels`` of core (so the blurred caps borrow the plateau of the core
    nearby), and over the whole core elsewhere; a region with no core uses its
    90th-percentile ratio. Voxels within ``reach_um`` of a region (nearest
    region wins) belong to it where ``ratio > 1 + (p - 1) / 2``, the
    half-maximum edge of the blurred step; holes are then filled per slice and
    in 3D. Limitation: a graded domain whose bright centre fills most of its
    core is measured near the centre's half level (a 70 µm body at 1.6x with a
    24 µm centre at 3.5x reads ~59 µm); uniform domains read their true size
    whatever their contrast.
    """
    comps, n = ndi.label(detected)
    if n == 0:
        return detected
    nz = detected.shape[0]
    ids = np.arange(1, n + 1)
    core = detected & (distance_transform(detected, vs) > core_um)

    def med(v):
        return np.median(v) if v.size >= min_voxels else np.nan

    whole = ndi.labeled_comprehension(ratio, np.where(core, comps, 0), ids, med, float, np.nan)
    p90 = ndi.labeled_comprehension(
        ratio, comps, ids, lambda v: np.percentile(v, 90), float, np.nan
    )
    whole = np.where(np.isnan(whole), p90, whole)
    zz = np.broadcast_to(np.arange(nz)[:, None, None], detected.shape)
    key = np.where(core, comps * nz + zz, 0)
    per = ndi.labeled_comprehension(ratio, key, np.arange(nz, (n + 1) * nz), med, float, np.nan)
    per = per.reshape(n, nz)
    del key, core  # whole-volume arrays not needed past here
    # NaN-median over +-reach_um in z: unbiased under a depth trend, and at a
    # domain's blurred caps the slices without core are NaN, so it leans on the core
    half = int(np.ceil(reach_um / vs[0]))
    padded = np.pad(per, ((0, 0), (half, half)), constant_values=np.nan)
    windows = np.lib.stride_tricks.sliding_window_view(padded, 2 * half + 1, axis=1)
    # all-NaN windows stay NaN without being reduced (no warning, no filter touched)
    some = ~np.isnan(windows).all(axis=-1)
    per = np.full(windows.shape[:-1], np.nan)
    per[some] = np.nanmedian(windows[some], axis=-1)
    per = np.where(np.isfinite(per), per, whole[:, None])
    level = np.vstack([np.full((1, nz), np.inf), 1.0 + 0.5 * (per - 1.0)])
    dist, idx = distance_transform(~detected, vs, return_indices=True)
    owner = take_nearest(comps, idx)
    del idx
    grown = np.empty(detected.shape, bool)
    step = chunk_slices(detected.shape)
    for z0 in range(0, nz, step):  # a few slices at a time: no whole-volume level copy
        z = slice(z0, z0 + step)
        reached = ratio[z] > level[owner[z], zz[z]]
        grown[z] = allowed[z] & (dist[z] <= reach_um) & reached
    del dist, owner
    filled = backend.offload(_fill_slices_gpu, grown)
    grown = (
        np.stack(map_slices(ndi.binary_fill_holes, [(g,) for g in grown]))
        if filled is None
        else filled
    )
    return backend.ndimage("binary_fill_holes", grown) & allowed


def domain_table(
    seg: DomainSegmentation,
    intensity: np.ndarray,
    surface_z_index: np.ndarray | None = None,
    shell_um: float = 15.0,
    shell_gap_um: float = 7.5,
) -> dict[str, np.ndarray]:
    """Per-domain measurements (one array per column, one row per domain).

    ``intensity`` is the background-subtracted stack on the analysed grid. The
    shell is the matrix voxels between ``shell_gap_um`` and ``shell_gap_um +
    shell_um`` from the domain (each goes to its nearest domain; the gap keeps
    the smoothed boundary's blur out of both means); ``enrichment`` = mean
    inside / mean of the shell. ``depth_um`` is below the local surface when
    ``surface_z_index`` (on the analysed grid) is given, else below slice 0.
    ``truncated`` flags domains touching the stack's faces or unusable voxels
    (their size is a lower bound). ``elongation`` = major / minor axis length
    (as `objects.object_shape_metrics`).
    """
    from skimage.measure import regionprops

    lab, vs = seg.labels, seg.voxel_size_um
    _check_grid("intensity", intensity, lab.shape)
    if surface_z_index is not None:
        _check_grid("surface_z_index", surface_z_index, lab.shape[1:])
    n = int(lab.max())
    idx = np.arange(1, n + 1)
    dist, nearest = distance_transform(lab == 0, vs, return_indices=True)
    shell = seg.matrix & (dist > shell_gap_um) & (dist <= shell_gap_um + shell_um)
    del dist
    owner = take_nearest(lab, nearest)
    del nearest
    owner[~shell] = 0
    # ndi.mean sums in float64 (bincount weights) whatever the input: no float64 copy here
    inside = ndi.mean(intensity, lab, idx) if n else np.zeros(0)
    shell_mean = ndi.mean(intensity, owner, idx) if n else np.zeros(0)
    props = regionprops(lab, spacing=vs)
    vol = np.array([p.area for p in props], float)
    cz, cy, cx = (np.array([p.centroid[i] for p in props], float) for i in range(3))
    major = np.array([p.axis_major_length for p in props], float)
    minor = np.array([p.axis_minor_length for p in props], float)
    depth = cz.copy()
    if surface_z_index is not None and n:
        yy = np.clip(np.round(cy / vs[1]).astype(int), 0, lab.shape[1] - 1)
        xx = np.clip(np.round(cx / vs[2]).astype(int), 0, lab.shape[2] - 1)
        depth = cz - surface_z_index[yy, xx] * vs[0]
    with np.errstate(invalid="ignore", divide="ignore"):
        enrichment = inside / shell_mean
        elongation = major / minor
    return {
        "label": idx,
        "volume_um3": vol,
        "eq_diameter_um": np.cbrt(6.0 * vol / np.pi),
        "elongation": elongation,
        "sphericity": _sphericity(props, vs),
        "z_um": cz,
        "y_um": cy,
        "x_um": cx,
        "depth_um": depth,
        "truncated": _truncated(lab, seg.usable, n),
        "mean_inside": inside,
        "mean_shell": shell_mean,
        "enrichment": enrichment,
    }


def _truncated(lab: np.ndarray, usable: np.ndarray, n: int) -> np.ndarray:
    """Labels touching any face of the stack or a non-usable voxel."""
    out = np.zeros(n + 1, bool)
    for face in (lab[0], lab[-1], lab[:, 0], lab[:, -1], lab[:, :, 0], lab[:, :, -1]):
        out[np.unique(face)] = True
    edge = backend.ndimage("binary_dilation", ~usable) & (lab > 0)
    out[np.unique(lab[edge])] = True
    return out[1:]


def _sphericity(props, vs) -> np.ndarray:
    """Wadell sphericity pi^(1/3) (6V)^(2/3) / A from a marching-cubes surface."""
    from skimage.measure import marching_cubes, mesh_surface_area

    out = np.full(len(props), np.nan)
    for i, p in enumerate(props):
        crop = np.pad(p.image, 1).astype(np.float32)  # >= 3 per axis
        verts, faces, _, _ = marching_cubes(crop, 0.5, spacing=vs)
        area = mesh_surface_area(verts, faces)
        if area > 0:
            out[i] = np.pi ** (1 / 3) * (6 * p.area) ** (2 / 3) / area
    return out


def depth_resolved_partition(
    seg: DomainSegmentation,
    intensity: np.ndarray,
    surface_z_index: np.ndarray | None = None,
) -> dict[str, np.ndarray]:
    """Mean intensity inside domains, in matrix and in depleted voxels vs depth.

    Binned per slice, or — with ``surface_z_index`` (analysed grid) — per slice
    offset below the local surface, so tilted stacks do not mix depths.
    """
    lab = seg.labels
    _check_grid("intensity", intensity, lab.shape)
    nz = lab.shape[0]
    z = np.broadcast_to(np.arange(nz)[:, None, None], lab.shape)
    if surface_z_index is not None:
        _check_grid("surface_z_index", surface_z_index, lab.shape[1:])
        z = z - np.round(surface_z_index).astype(np.int64)[None]
    vals = intensity.astype(np.float64)

    def binned(mask):
        k = z[mask & (z >= 0)]
        cnt = np.bincount(k, minlength=nz)[:nz]
        tot = np.bincount(k, weights=vals[mask & (z >= 0)], minlength=nz)[:nz]
        with np.errstate(invalid="ignore", divide="ignore"):
            return np.where(cnt > 0, tot / cnt, np.nan), cnt

    dom, n_dom = binned(lab > 0)
    mat, n_mat = binned(seg.matrix)
    dep, n_dep = binned(seg.depleted)
    return {
        "depth_um": np.arange(nz) * seg.voxel_size_um[0],
        "mean_domain": dom,
        "mean_matrix": mat,
        "mean_depleted": dep,
        "n_domain": n_dom,
        "n_matrix": n_mat,
        "n_depleted": n_dep,
    }


__all__ = [
    "DomainSegmentation",
    "downsample_xy",
    "slice_noise_sigma",
    "local_matrix_level",
    "segment_domains",
    "domain_table",
    "depth_resolved_partition",
]

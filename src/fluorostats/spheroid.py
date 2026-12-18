"""Spheroid geometry: where counted nuclei sit in a spheroid, by shell and by depth.

quant3d --spheroid-geometry (`geometry`). The spheroid's outline is a smoothed hull of
the segmented foreground: a closing by a ball whose radius is `HULL_SCALE` times the larger
of the objects' median equivalent diameter and the median distance between neighbouring
objects' centres (`closing_radius_um`: gaps between nuclei close, also where they lie apart,
and the outline keeps the spheroid's shape), holes filled, the largest piece kept. When that
piece holds fewer than `ENCLOSED_MIN` of the nuclei, the run says so. Each nucleus is then placed by its distance in from
that outline, normalised by the deepest point (`SHELLS` equal-width shells, core to rim),
and by its depth below the hull's top surface in its (y, x) column (slice 0 is the top, as
in `surface`; `DEPTH_BANDS` equal bands from the top to the hull's deepest point). Each
shell's and band's density is its nuclei over its share of the hull's volume.

The hull is built on a grid pooled (block majority) to about a quarter of the median
nucleus diameter per voxel (`geometry` passes it to `hull` as the resolution; never finer
than the stack's own voxels), so it costs little on large stacks; distances and depths are
read at that grid's voxel nearest each nucleus's centroid.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

from . import io as iq_io
from . import notes, objects

# The closing radius, in the larger of the median nucleus diameter and the median spacing
# of neighbouring nuclei: a documented choice, not benchmarked.
HULL_SCALE = 1.0
# The share of the nuclei the outline should enclose; below it the run says the shells
# describe only part of them (nuclei too sparse to outline, or several spheroids).
ENCLOSED_MIN = 0.9
# Pooled voxels per closing radius along each axis (the hull's resolution).
POOL_STEPS = 4
SHELLS = 5
DEPTH_BANDS = 5
UM3_PER_MM3 = 1e9


def _pool(mask: np.ndarray, factors: tuple[int, ...]) -> np.ndarray:
    """``mask`` pooled by ``factors``: a block is foreground when most of it is (a block
    maximum would swell the outline by up to a block; the far edges are padded with False)."""
    pad = [(0, -n % f) for n, f in zip(mask.shape, factors)]
    m = np.pad(mask, pad)
    shape = [x for n, f in zip(m.shape, factors) for x in (n // f, f)]
    return m.reshape(shape).mean(axis=(1, 3, 5)) >= 0.5


def hull(
    mask: np.ndarray,
    voxel_size_um: tuple[float, float, float],
    radius_um: float,
    resolution_um: float | None = None,
) -> tuple[np.ndarray, tuple[int, int, int]]:
    """The spheroid's smoothed hull of ``mask`` on a grid pooled to about
    ``resolution_um`` / `POOL_STEPS` per voxel (default ``radius_um``'s), and the pooling
    factors (z, y, x): closed by a ball of ``radius_um`` (by distance transforms, so a wide
    ball costs no more than a narrow one), holes filled in 3D and in each slice, the
    largest connected piece kept."""
    vs = np.asarray(voxel_size_um, float)
    step = (resolution_um or radius_um) / POOL_STEPS
    factors = tuple(int(max(1, step // v)) for v in vs)
    pooled = _pool(mask, factors)
    pvs = vs * factors
    pad = np.ceil(radius_um / pvs).astype(int) + 1
    padded = np.pad(pooled, [(p, p) for p in pad])
    grown = ndi.distance_transform_edt(~padded, sampling=pvs) <= radius_um
    closed = ndi.distance_transform_edt(grown, sampling=pvs) > radius_um
    h = ndi.binary_fill_holes(closed[tuple(slice(p, p + n) for p, n in zip(pad, pooled.shape))])
    h = np.stack([ndi.binary_fill_holes(s) for s in h])
    lab, n = ndi.label(h)
    if n > 1:
        h = lab == np.argmax(np.bincount(lab.ravel())[1:]) + 1
    return h, (factors[0], factors[1], factors[2])


def closing_radius_um(centroids_um: np.ndarray, diameters_um: np.ndarray) -> float:
    """The hull's closing radius: `HULL_SCALE` times the larger of the median diameter and
    the median distance from each object's centre to its nearest neighbour's (µm)."""
    spacing = 0.0
    if len(centroids_um) > 1:
        from scipy.spatial import cKDTree

        spacing = float(np.median(cKDTree(centroids_um).query(centroids_um, k=2)[0][:, 1]))
    return HULL_SCALE * max(float(np.median(diameters_um)), spacing)


def _bins(values: np.ndarray, top: float, n: int) -> np.ndarray:
    """1..n equal-width bins of ``values`` over [0, top] (ends clipped in)."""
    return np.clip(np.floor(values / (top or 1.0) * n), 0, n - 1).astype(int) + 1


def _note_limits(meta: dict, h: np.ndarray) -> None:
    """The notes a spheroid measure owes: axes with no size, and a hull cut by the stack."""
    bare = [a for a, s in iq_io.axis_sources(meta).items() if s == "default"]
    if bare:
        notes.note(
            f"--spheroid-geometry: the file gives no size for {', '.join(bare)}, so 1 µm per "
            "pixel (slice) is assumed there: the spheroid's volume, the distances, depths and "
            "densities are in pixels, not µm; the shells (normalised) still compare.",
            "spheroid",
            axes=bare,
        )
    if h[0].any():
        notes.note(
            "--spheroid-geometry: the spheroid reaches the first slice, so its top is at or "
            "above the stack: the depths are lower bounds.",
            "spheroid",
        )
    if h[-1].any():
        notes.note(
            "--spheroid-geometry: the spheroid reaches the last slice and continues below "
            "the stack: its distances in from the outline (the shells) are biased there.",
            "spheroid",
        )


def _empty() -> dict:
    """The measure's columns when there is no spheroid to measure (no objects)."""
    return {
        **dict.fromkeys(PER_FILE, np.nan),
        OBJECTS: dict.fromkeys(PER_OBJECT, np.array([])),
        PROFILE: [],
    }


# The per-file columns `geometry` gives (report.OPTIONAL_METRICS takes them from here), and the
# keys of its per-object columns (for objects.csv) and its shell and depth rows (for
# spheroid_profile.csv).
PER_FILE = (
    "spheroid_volume_um3",
    "spheroid_eq_diameter_um",
    "spheroid_core_density_per_mm3",
    "spheroid_rim_density_per_mm3",
)
OBJECTS = "objects"
PROFILE = "spheroid_profile"

PER_OBJECT = (
    "volume_um3",
    "centroid_z_um",
    "centroid_y_um",
    "centroid_x_um",
    "mean_intensity",
    "depth_um",
    "rim_distance_um",
    "centre_distance_um",
    "shell",
)


def _hull_layers(h: np.ndarray, pvs: np.ndarray) -> dict:
    """The hull ``h`` (on its pooled grid of voxel size ``pvs``) in layers: each hull voxel's
    distance in from the outline (``dist``, deepest ``deepest``), each column's top hull voxel
    (``top``; NaN where none), each hull voxel's depth below it (deepest ``thickest``), and the
    shell and depth band of each hull voxel."""
    dist = ndi.distance_transform_edt(np.pad(h, 1) if h.all() else h, sampling=pvs)
    dist = dist[1:-1, 1:-1, 1:-1] if h.all() else dist
    deepest = float(dist.max())
    top = np.where(h.any(axis=0), h.argmax(axis=0), np.nan)
    zz = np.arange(h.shape[0])[:, None, None]
    voxel_depth = ((zz - top) * pvs[0])[h]
    thickest = float(voxel_depth.max())
    return {
        "dist": dist,
        "deepest": deepest,
        "top": top,
        "thickest": thickest,
        "shell": _bins(1 - dist[h] / deepest, 1.0, SHELLS),
        "band": _bins(voxel_depth, thickest, DEPTH_BANDS),
    }


def _note_enclosed(inside: np.ndarray) -> None:
    """Note when the outline encloses too few of the nuclei to describe them all."""
    if inside.mean() < ENCLOSED_MIN:
        notes.note(
            f"--spheroid-geometry: the outline drawn round the foreground encloses "
            f"{int(inside.sum())} of the {inside.size} nuclei: they lie too far apart to "
            "outline as one spheroid (or the stack holds several), so the shells and depths "
            "describe the nuclei in its largest piece only.",
            "spheroid",
        )


def _profile(layers: dict, shell: np.ndarray, band: np.ndarray, voxel_um3: float) -> list[dict]:
    """The shell and depth band rows: each bin's objects (``shell`` / ``band``: per object,
    NaN outside the hull), hull volume and density."""
    rows = []
    for name, voxels, which, top_value, n in (
        ("shell", layers["shell"], shell, 1.0, SHELLS),
        ("depth", layers["band"], band, layers["thickest"], DEPTH_BANDS),
    ):
        for k in range(1, n + 1):
            volume = float(np.count_nonzero(voxels == k)) * voxel_um3
            count = int(np.count_nonzero(which == k))
            rows.append(
                {
                    "profile": name,
                    "bin": k,
                    "from": top_value * (k - 1) / n,
                    "to": top_value * k / n,
                    "n_objects": count,
                    "volume_um3": volume,
                    "density_per_mm3": count / volume * UM3_PER_MM3 if volume else np.nan,
                }
            )
    return rows


def geometry(labels: np.ndarray, mask: np.ndarray, meta: dict, image: np.ndarray) -> dict:
    """quant3d --spheroid-geometry for the counted objects ``labels`` of the segmented
    ``mask`` (``image``: the measured channel, for each object's mean intensity): the
    per-file columns (`PER_FILE`), the per-object columns for objects.csv (under
    `OBJECTS`: `PER_OBJECT`, in label order) and the shell and depth profile rows for
    spheroid_profile.csv (under `PROFILE`). No objects, or no outline to draw round
    them: the columns empty (`_empty`)."""
    vs = np.asarray([float(v) for v in meta["voxel_size_um"]][-3:])
    ids = np.unique(labels)[1:]
    if not ids.size:
        return _empty()
    diam = objects.equivalent_diameters_um(labels, tuple(vs))
    cent = objects.object_centroids(labels)  # voxels, label order
    radius = closing_radius_um(cent * vs, diam)
    h, f = hull(mask, (vs[0], vs[1], vs[2]), radius, HULL_SCALE * float(np.median(diam)))
    if not h.any():  # no foreground to outline (it pooled to nothing)
        return _empty()
    _note_limits(meta, h)
    pvs = vs * f
    voxel_um3 = float(np.prod(pvs))
    layers = _hull_layers(h, pvs)
    at = tuple(np.minimum((cent[:, i] // f[i]).astype(int), h.shape[i] - 1) for i in range(3))
    inside = h[at]
    _note_enclosed(inside)
    # below the top hull voxel's centre in the nucleus's column, in voxels (never above it)
    top = layers["top"][at[1], at[2]] * f[0] + (f[0] - 1) / 2
    obj_depth = np.where(inside, np.maximum(0.0, cent[:, 0] - top) * vs[0], np.nan)
    rim = np.where(inside, layers["dist"][at], np.nan)
    shell = np.where(inside, _bins(1 - np.nan_to_num(rim) / layers["deepest"], 1.0, SHELLS), np.nan)  # fmt: skip
    band = np.where(inside, _bins(np.nan_to_num(obj_depth), layers["thickest"], DEPTH_BANDS), np.nan)  # fmt: skip
    centre_um = (np.argwhere(h).mean(axis=0) * f + (np.asarray(f) - 1) / 2) * vs
    cent_um = cent * vs
    profile = _profile(layers, shell, band, voxel_um3)
    total = float(h.sum()) * voxel_um3
    return {
        "spheroid_volume_um3": total,
        "spheroid_eq_diameter_um": 2.0 * np.cbrt(3.0 * total / (4.0 * np.pi)),
        "spheroid_core_density_per_mm3": profile[0]["density_per_mm3"],
        "spheroid_rim_density_per_mm3": profile[SHELLS - 1]["density_per_mm3"],
        OBJECTS: {
            "volume_um3": objects.object_volumes_voxels(labels) * float(np.prod(vs)),
            "centroid_z_um": cent_um[:, 0],
            "centroid_y_um": cent_um[:, 1],
            "centroid_x_um": cent_um[:, 2],
            "mean_intensity": np.asarray(ndi.mean(image, labels, ids), float),
            "depth_um": obj_depth,
            "rim_distance_um": rim,
            "centre_distance_um": np.linalg.norm(cent_um - centre_um, axis=1),
            "shell": shell,
        },
        PROFILE: profile,
    }

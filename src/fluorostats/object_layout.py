"""Where counted objects lie: their nearest-neighbour spacing (Clark-Evans), their
association with a second structure, their density, how evenly their centroids spread
(tiles and angles), and their radial place in the field. `objects` names each as well."""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

from . import notes
from .metrics_3d import density_per_mm3
from .spatial import DEFAULT_TILES, tile_point_density, tile_reduce
from .stats import coefficient_of_variation, gini


def nearest_neighbor_stats(
    centroids: np.ndarray,
    voxel_size_um: tuple[float, ...] | None = None,
) -> dict:
    """Nearest-neighbour spacing + Clark-Evans clustering index for a point set.

    Characterises the spatial *pattern* of objects: are they clustered, randomly
    (Poisson) placed, or regularly spaced? Uses each object's distance to its
    nearest neighbour, compared to the value expected under complete spatial
    randomness (CSR) at the same density in the point bounding box.

    Parameters
    ----------
    centroids : (N, D) array of object positions (voxel coords); D is 2 or 3.
    voxel_size_um : optional per-axis size for physical distances (else pixels).

    Returns
    -------
    dict with keys:
        mean_nn_dist, median_nn_dist — nearest-neighbour distance.
        clark_evans_R — observed / CSR-expected mean NN (<1 clustered, ≈1 random,
            >1 dispersed/regular), using the 2D or 3D CSR formula for the number
            of axes with non-zero range (a constant axis is dropped); NaN if that
            number is not 2 or 3 (with a warning when it is below 2).
        pattern — "clustered" | "random" | "dispersed" from ``clark_evans_R``.
        n — number of points.
    """
    from scipy.spatial import cKDTree

    pts = np.asarray(centroids, dtype=float)
    n, d = pts.shape if pts.ndim == 2 else (0, 0)
    if n < 2:
        return {
            "mean_nn_dist": float("nan"),
            "median_nn_dist": float("nan"),
            "clark_evans_R": float("nan"),
            "pattern": "n/a",
            "n": int(n),
        }
    scale = np.asarray(voxel_size_um if voxel_size_um is not None else (1.0,) * d, float)
    xy = pts * scale
    nn = cKDTree(xy).query(xy, k=2)[0][:, 1]  # distance to nearest other point
    mean_nn = float(nn.mean())
    ranges = xy.max(0) - xy.min(0)
    # The pattern's dimension is the number of axes the points actually span: 3D
    # centroids in one z-plane are a 2D pattern and take the 2D CSR constant.
    d_eff = int((ranges > 0).sum())
    lam = n / float(np.prod(ranges[ranges > 0]))
    if d_eff == 2:
        expected = 0.5 / np.sqrt(lam)
    elif d_eff == 3:
        expected = 0.55396 / lam ** (1.0 / 3.0)
    else:
        if d_eff < 2:
            notes.warn(
                f"nearest_neighbor_stats: the points span fewer than 2 axes "
                f"({d_eff}); clark_evans_R is NaN.",
                RuntimeWarning,
                stacklevel=2,
            )
        expected = float("nan")
    R = mean_nn / expected if expected and expected == expected else float("nan")
    pattern = (
        "n/a" if R != R else ("clustered" if R < 0.9 else "dispersed" if R > 1.1 else "random")
    )
    return {
        "mean_nn_dist": mean_nn,
        "median_nn_dist": float(np.median(nn)),
        "clark_evans_R": float(R) if R == R else float("nan"),
        "pattern": pattern,
        "n": int(n),
    }


def object_mask_association(
    centroids: np.ndarray,
    mask: np.ndarray,
    voxel_size_um: tuple[float, ...] | None = None,
    max_dist_um: float | None = None,
) -> dict:
    """How close objects sit to a reference structure (e.g. nuclei to a network).

    Distance from each object centroid to the nearest ``True`` voxel of ``mask``.
    The last ``mask.ndim`` columns of ``centroids`` are used, so 3D ``(z, y, x)``
    centroids work against a 2D projection mask (uses ``y, x``) or a 3D mask.

    Parameters
    ----------
    centroids : (N, >=mask.ndim) array of object positions in voxel coordinates.
    mask : bool array — the reference structure to measure distance to.
    voxel_size_um : optional per-axis size for physical distances (else pixels);
        its last ``mask.ndim`` entries are used, so a (z, y, x) size suits a 2D mask.
    max_dist_um : "within" threshold for the co-localised fraction; defaults to
        one voxel step (objects effectively on the structure).

    Returns
    -------
    dict with keys: median_distance, mean_distance, frac_within, n.
    NaN / 0 counts if there are no objects or an empty mask.
    """
    m = np.asarray(mask) > 0
    pts = np.asarray(centroids, dtype=float)
    if pts.shape[0] == 0 or not m.any():
        return {
            "median_distance": float("nan"),
            "mean_distance": float("nan"),
            "frac_within": float("nan"),
            "n": int(pts.shape[0]),
        }
    sampling = tuple(voxel_size_um)[-m.ndim :] if voxel_size_um is not None else (1.0,) * m.ndim
    dt = ndi.distance_transform_edt(~m, sampling=sampling)
    idx = np.round(pts[:, -m.ndim :]).astype(int)
    for ax in range(m.ndim):
        idx[:, ax] = np.clip(idx[:, ax], 0, m.shape[ax] - 1)
    dist = dt[tuple(idx.T)]
    thr = max_dist_um if max_dist_um is not None else float(max(sampling))
    return {
        "median_distance": float(np.median(dist)),
        "mean_distance": float(np.mean(dist)),
        "frac_within": float(np.mean(dist <= thr)),
        "n": int(pts.shape[0]),
    }


def object_density_per_mm3(
    n_objects: int,
    shape_zyx: tuple[int, int, int],
    voxel_size_um: tuple[float, float, float],
) -> float:
    """Object count divided by the imaged volume in mm³ (see
    `metrics_3d.density_per_mm3`; NaN with a warning for a zero volume)."""
    return density_per_mm3(n_objects, shape_zyx, voxel_size_um)


def centroid_homogeneity(
    centroids: np.ndarray,
    shape_zyx: tuple[int, int, int],
    tiles: int = DEFAULT_TILES,
    valid: np.ndarray | None = None,
) -> dict:
    """Spatial uniformity of object centroids over an XY tile grid.

    Accepts centroids as (N, 3) in (z, y, x) voxel order (as from
    ``object_centroids``) or (N, 2) in (y, x), with ``shape_zyx`` the matching
    (Z, Y, X) or (Y, X) shape; only the last two axes are tiled. Same Gini/CV
    summary as
    `morphometry.lateral_homogeneity`, but computed on object *counts per
    tile* rather than intensity per tile. With ``valid`` (2D, the measured pixels of a
    field masked with NaN: `segment.finite_region`) only the tiles it covers wholly are
    counted, a tile partly outside it would read low by what it lacks; fewer than two
    such tiles give NaN.

    Returns dict with keys: centroid_gini, centroid_cv, n_objects.
    """
    n_obj = centroids.shape[0]
    nan = {"centroid_gini": float("nan"), "centroid_cv": float("nan"), "n_objects": int(n_obj)}
    if n_obj == 0:
        return nan
    counts = tile_point_density(centroids, (shape_zyx[-2], shape_zyx[-1]), grid=(tiles, tiles))
    if valid is not None:
        measured = tile_reduce(valid, lambda t: bool(t.all()), grid=(tiles, tiles))
        counts = counts[measured == 1]
        if counts.size < 2:
            return nan
    counts = counts.ravel()
    return {
        "centroid_gini": float(gini(counts)),
        "centroid_cv": float(coefficient_of_variation(counts)),
        "n_objects": int(n_obj),
    }


def angular_homogeneity(
    centroids: np.ndarray,
    center: tuple[float, float],
    bins: int = 36,
) -> dict:
    """Circumferential uniformity of points around a centre (polar angle).

    Complements `centroid_homogeneity` (Cartesian tiles) for annular geometry:
    are objects spread evenly around the ring or clustered on one side? Uses
    the last two columns of ``centroids`` as (y, x); ``center`` is (cy, cx).

    Returns dict with keys:
        angular_gini — 0 when counts are even across all angle bins, → 1 when
            concentrated in a narrow arc.
        resultant_length — circular concentration |mean(e^{iθ})|, 0 (uniform)
            to 1 (all one direction).
        dominant_angle_deg — direction of the mean vector, in [0, 360).
        n — number of points.
    """
    pts = np.asarray(centroids, dtype=float)
    if pts.shape[0] == 0:
        return {
            "angular_gini": float("nan"),
            "resultant_length": float("nan"),
            "dominant_angle_deg": float("nan"),
            "n": 0,
        }
    dy = pts[:, -2] - center[0]
    dx = pts[:, -1] - center[1]
    ang = np.arctan2(dy, dx)
    counts, _ = np.histogram(ang, bins=bins, range=(-np.pi, np.pi))
    resultant = np.mean(np.exp(1j * ang))
    return {
        "angular_gini": float(gini(counts)),
        "resultant_length": float(np.abs(resultant)),
        "dominant_angle_deg": float(np.degrees(np.angle(resultant)) % 360.0),
        "n": int(pts.shape[0]),
    }


def radial_distribution(
    centroids: np.ndarray,
    center: tuple[float, float],
    n_bins: int = 8,
    r_max: float | None = None,
) -> dict:
    """Fraction of points per normalised-radius shell from a centre.

    Answers "do objects sit near the lumen edge, the outer edge, or evenly
    through the wall?" Uses the last two columns of ``centroids`` as (y, x).

    Returns dict with keys:
        fractions — length-``n_bins`` array summing to 1 (inner→outer shells of
            equal normalised-radius width).
        mean_norm_radius — mean radius normalised to ``r_max`` (0 = centre).
        r_max — the radius used for normalisation.
        n — number of points.
    Points all at the centre (``r_max`` 0 from the data) are in the inner shell;
    an explicit ``r_max <= 0`` raises ValueError.
    """
    if r_max is not None and r_max <= 0:
        raise ValueError(f"radial_distribution: r_max must be positive, got {r_max}")
    pts = np.asarray(centroids, dtype=float)
    if pts.shape[0] == 0:
        return {
            "fractions": np.zeros(n_bins),
            "mean_norm_radius": float("nan"),
            "r_max": float("nan"),
            "n": 0,
        }
    r = np.hypot(pts[:, -2] - center[0], pts[:, -1] - center[1])
    rmax = float(r_max) if r_max is not None else float(r.max())
    rn = np.clip(r / rmax, 0.0, 1.0) if rmax > 0 else np.zeros_like(r)  # all at the centre
    counts, _ = np.histogram(rn, bins=n_bins, range=(0.0, 1.0))
    return {
        "fractions": counts / counts.sum(),
        "mean_norm_radius": float(rn.mean()),
        "r_max": rmax,
        "n": int(pts.shape[0]),
    }

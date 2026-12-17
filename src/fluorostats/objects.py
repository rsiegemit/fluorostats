"""Per-object measurements: counting, sizing, and spatial distribution.

These helpers operate on a 3D binary mask, label connected components,
and report per-object size/position summaries. Useful for nuclei counts
from DAPI, cluster-size distributions, and centroid-based homogeneity
checks (complementary to intensity-based `morphometry.lateral_homogeneity`).
"""

from __future__ import annotations


import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import h_maxima, local_maxima, reconstruction
from skimage.segmentation import clear_border, watershed

from . import backend, notes
from ._numpy_compat import quiet_shape_setting
from .distance import distance_transform
from .metrics_3d import density_per_mm3
from .segment import label_sizes, remove_small_labels
from .spatial import DEFAULT_TILES, tile_point_density, tile_reduce
from .stats import coefficient_of_variation, gini


def label_3d(mask: np.ndarray, min_size: int = 0) -> tuple[np.ndarray, int]:
    """Connected-component label with optional size filtering.

    Parameters
    ----------
    mask : np.ndarray of bool
        Foreground volume.
    min_size : int
        Drop components with fewer than `min_size` voxels. Use 0 to keep all.

    Returns
    -------
    labels : np.ndarray of int
        Label image with relabelled (1..N) surviving components.
    n : int
        Number of components after filtering.
    """
    labels, n = backend.ndimage("label", mask)
    if min_size <= 0 or n == 0:
        return labels, int(n)
    return remove_small_labels(labels, min_size)


# `h_reconstruction` reconstructs objects together while their joint bounding box holds
# at most this many voxels (one larger object is reconstructed alone).
RECONSTRUCTION_BOX_VOXELS = 2**22


def h_reconstruction(dist: np.ndarray, m: np.ndarray, h: float) -> np.ndarray:
    """``skimage.morphology.reconstruction(dist - h, dist, method="dilation")`` of the
    distance transform ``dist`` of the mask ``m`` (0 off it): the same values, computed
    over the objects' bounding boxes instead of the whole volume (skimage's sort takes
    about 85 bytes a voxel).

    Exact because reconstruction by dilation only selects values: a voxel of a
    26-connected object of ``m`` reaches another object only through background, whose
    mask value is 0, so it is its own object's reconstruction (in a box around it, the
    other objects made background) or the background's value ``min(G, 0)``, whichever is
    higher, where ``G`` is the largest seed; every background voxel has that value.
    Objects are taken in label order, as many together as fit in
    `RECONSTRUCTION_BOX_VOXELS`."""
    top = dist.max() - h  # the largest seed, (max dist) - h, as dist - h is monotone
    floor = 0.0 if top >= 0 else top
    rec = np.full(dist.shape, floor)
    objects, _ = ndi.label(m, structure=np.ones((3,) * m.ndim))
    for first, last, box in _object_groups(ndi.find_objects(objects)):
        part = objects[box]
        own = (part >= first) & (part <= last)
        d = np.where(own, dist[box], 0.0)
        with quiet_shape_setting():
            local = reconstruction(d - h, d, method="dilation")
        rec[box][own] = np.maximum(local[own], floor)
    return rec


def _object_groups(boxes: list):
    """``(first, last, box)`` runs of consecutive labels (from 1) whose joint bounding box,
    grown by a voxel each way, holds at most `RECONSTRUCTION_BOX_VOXELS` (or is one object)."""
    group: list | None = None
    for label, b in enumerate(boxes, start=1):
        grown = [(max(s.start - 1, 0), s.stop + 1) for s in b]
        if group is not None:
            joint = [(min(a0, b0), max(a1, b1)) for (a0, a1), (b0, b1) in zip(group[2], grown)]
            if np.prod([hi - lo for lo, hi in joint]) <= RECONSTRUCTION_BOX_VOXELS:
                group = [group[0], label, joint]
                continue
            yield group[0], group[1], tuple(slice(lo, hi) for lo, hi in group[2])
        group = [label, label, grown]
    if group is not None:
        yield group[0], group[1], tuple(slice(lo, hi) for lo, hi in group[2])


def parse_seeds(seeds: str) -> tuple[str, float | None]:
    """A `watershed_split` ``seeds`` spec as ``(kind, value)``: ``"distance"`` (no value),
    ``"log:<sigma>"`` or ``"hmax:<h>"`` with a positive number. ValueError naming the
    accepted forms for anything else."""
    kind, sep, value = seeds.partition(":")
    if kind == "distance" and not sep:
        return kind, None
    if kind in ("log", "hmax") and sep:
        try:
            number = float(value)
        except ValueError:
            number = float("nan")
        if number > 0 and np.isfinite(number):
            return kind, number
    raise ValueError(
        f"seeds must be 'distance', 'log:<sigma>' or 'hmax:<h>' (a positive number), got {seeds!r}"
    )


def _distance_seeds(m, image, value, sampling, min_distance):
    """The distance transform and its h-maxima, ``h = min_distance / 2`` (`watershed_split`)."""
    dist = distance_transform(m, sampling)
    # h-maxima as regional maxima of the reconstruction of (EDT - h) under the EDT;
    # peaks joined above their saddle by less than h merge into one plateau, one seed.
    rec = h_reconstruction(dist, m, min_distance / 2)
    return dist, local_maxima(rec, connectivity=m.ndim) & m


def log_response(image, sigma: float, spacing, axes=None) -> np.ndarray:
    """The scale-normalised Laplacian-of-Gaussian blob response ``-sigma² ∇²G * image`` at
    ``sigma`` (in the units of ``spacing``, one per axis), over ``axes`` only (every axis by
    default; an axis left out is neither smoothed nor differentiated: `dense_hint` looks within
    planes). Over every axis it is `scipy.ndimage.gaussian_laplace`'s, term for term (written
    out, as older SciPy takes no ``axes``)."""
    axes = tuple(range(image.ndim)) if axes is None else tuple(axes)
    s = [sigma / float(sp) if a in axes else 0.0 for a, sp in enumerate(spacing)]
    lap = None
    for a in axes:  # in axis order, as gaussian_laplace sums them
        term = ndi.gaussian_filter(image, s, order=[2 if b == a else 0 for b in range(image.ndim)])
        lap = term if lap is None else lap + term
    return -(sigma**2) * lap


def log_window(sigma: float, spacing, axes=None) -> tuple[int, ...]:
    """The local-maximum window of `log_response`'s peaks: ``2 round(sigma) + 1`` voxels on
    each axis of ``axes`` (every axis by default), 1 on the others."""
    axes = range(len(spacing)) if axes is None else axes
    return tuple(2 * max(1, round(sigma / float(sp))) + 1 if a in axes else 1 for a, sp in enumerate(spacing))  # fmt: skip


def _log_seeds(m, image, sigma, sampling, min_distance):
    """The blob response at ``sigma`` (`log_response`; in the units of ``sampling``, else
    voxels) and its local maxima over a `log_window` that are positive and in ``m``."""
    spacing = (1.0,) * m.ndim if sampling is None else tuple(float(s) for s in sampling)
    response = log_response(image, sigma, spacing)
    peaks = (response == ndi.maximum_filter(response, size=log_window(sigma, spacing))) & m
    return response, peaks & (response > 0)


def _hmax_seeds(m, image, fraction, sampling, min_distance):
    """The image and its h-maxima, ``h`` that ``fraction`` of the 1-99th percentile range
    of the image inside ``m``: bright peaks that rise more than ``h`` above their saddle."""
    lo, hi = np.percentile(image[m], (1, 99))
    h = fraction * float(hi - lo)
    if h <= 0:  # flat inside the mask: no peak rises, each component stays one object
        return image, np.zeros(m.shape, bool)
    return image, h_maxima(image, h).astype(bool) & m


# `watershed_split`'s seedings by name: ``(mask, image, value, sampling, min_distance)`` to
# ``(landscape, peaks)``; the watershed floods ``-landscape`` from the peaks.
SEEDINGS = {"distance": _distance_seeds, "log": _log_seeds, "hmax": _hmax_seeds}
# the seeding `watershed_split` uses unless told: the distance transform's, a split at necks
DEFAULT_SEEDS = "distance"


def watershed_split(
    mask: np.ndarray,
    min_size: int = 0,
    min_distance: float = 5,
    *,
    sampling: tuple[float, ...] | None = None,
    seeds: str = DEFAULT_SEEDS,
    image: np.ndarray | None = None,
) -> tuple[np.ndarray, int]:
    """Split touching convex objects by a seeded watershed.

    Connected-component labeling merges touching nuclei/cells into one object
    (fluorostats' main under-count failure mode in crowded fields). By default
    (``seeds="distance"``) this seeds a watershed at the h-maxima of the Euclidean
    distance transform (EDT), with ``h = min_distance / 2``: a seed is a distance
    peak that rises more than ``min_distance / 2`` above the saddle joining it to any
    higher peak. Bumps of an irregular outline and the ridge of an elongated object
    are shallower than that, so they do not split one object.

    Geometrically, two touching objects whose inscribed radius is ``r`` and
    whose neck has half-width ``w`` (both in pixels/voxels) are split when
    ``2r - 2w > min_distance``: the constriction is more than ``min_distance``
    narrower than the objects' inscribed diameter (a seed must rise *more* than
    ``min_distance / 2``; at exactly ``min_distance / 2`` the peaks merge).
    Every connected component keeps at least one seed, so objects too small to
    seed stay single objects.

    Dense nuclei whose union is round have no neck; two seedings of ``image`` (the
    intensity the mask was cut from, its shape) split them instead, the watershed
    flooding the negative of their landscape (`SEEDINGS`):

    - ``"log:<sigma>"``: local maxima of the scale-normalised Laplacian-of-Gaussian
      response at ``sigma`` (about a nucleus radius / sqrt(ndim), in the units of
      ``sampling``), one seed per blob;
    - ``"hmax:<h>"``: h-maxima of the image, ``h`` that fraction of the 1-99th
      percentile intensity range inside the mask.

    ``min_distance`` is used by ``"distance"`` only.

    Connectivity is the same as `label_3d`'s: objects are face-connected (4 in
    2D, 6 in 3D), so objects touching only at a corner or edge never share a
    label, and with ``min_size=0`` the count is never below `label_3d`'s.

    Parameters
    ----------
    mask : np.ndarray of bool
        2D or 3D foreground. Without ``sampling`` the EDT is in voxel units on
        every axis, so isotropic voxels are assumed.
    min_size : int
        Drop objects below this voxel count after splitting.
    min_distance : float
        About the smallest object radius, in pixels/voxels (or in the units of
        ``sampling`` when given): the neck-depth criterion above (seed
        dynamics > ``min_distance / 2``). Larger means fewer splits.
    sampling : optional per-axis voxel size (e.g. ``(z, y, x)`` µm). The EDT,
        ``min_distance`` and the LoG ``sigma`` are then physical, which splits
        anisotropic stacks correctly.
    seeds : ``"distance"`` (default), ``"log:<sigma>"`` or ``"hmax:<h>"`` (`parse_seeds`).
    image : the intensity ``mask`` was cut from; the intensity seedings need it.

    Returns (labels, n).
    """
    kind, value = parse_seeds(seeds)
    if kind != "distance" and (image is None or np.shape(image) != np.shape(mask)):
        raise ValueError(f"seeds {seeds!r} need the image the mask was cut from, of its shape")
    m = mask > 0
    if not m.any():
        return np.zeros(m.shape, int), 0
    pixels = None if image is None else np.asarray(image, dtype=float)
    landscape, peaks = SEEDINGS[kind](m, pixels, value, sampling, min_distance)
    markers, _ = ndi.label(peaks, structure=np.ones((3,) * m.ndim))
    components, n_comp = ndi.label(m)
    # A plateau joined across a corner can span two face-connected components:
    # one seed per (plateau, component) piece, so no label crosses a corner.
    pieces = markers[peaks] * (n_comp + 1) + components[peaks]
    markers[peaks] = np.unique(pieces, return_inverse=True)[1] + 1
    n_seeds = int(markers.max())
    unseeded = np.setdiff1d(np.arange(1, n_comp + 1), components[markers > 0])
    if unseeded.size:  # components too small to seed: one marker each
        pos = ndi.maximum_position(landscape, components, unseeded)
        markers[tuple(np.array(pos).T)] = np.arange(n_seeds + 1, n_seeds + unseeded.size + 1)
    labels = watershed(-landscape, markers, mask=m)
    if min_size > 0:
        return remove_small_labels(labels, min_size)
    return labels, int(labels.max())


def relative_sampling(sampling: tuple[float, ...] | None) -> tuple[float, ...] | None:
    """Each axis's voxel size over the finest axis's (``(5, 0.6, 0.6)`` µm → ``(8.33, 1,
    1)``), so a distance in voxels of the finest axis is that many fewer voxels on a coarser
    one; None when ``sampling`` is None or the same on every axis (nothing to scale)."""
    if sampling is None or len(set(sampling)) == 1:
        return None
    finest = min(sampling)
    return tuple(float(s) / finest for s in sampling)


def count_local_maxima(
    intensity: np.ndarray,
    min_distance: int = 3,
    threshold_rel: float = 0.15,
    mask: np.ndarray | None = None,
    smooth_sigma: float = 0.0,
    sampling: tuple[float, ...] | None = None,
) -> dict:
    """Count intensity local maxima — one peak per cell (skimage ``peak_local_max``).

    Peak counting excels at counting **crowded, overlapping**
    cells that each present a single intensity peak (realistic gaussian-like
    staining): area fraction and connected-component labeling under-count when
    cells touch (the merged-blob failure mode), while one peak still marks each
    cell. No training required.

    NOT a universal winner — choose by regime (see ``objects.label_3d`` for
    connected components and ``watershed_split`` for touching convex cells):

    - Over-counts **flat-topped / saturated** cells (a plateau is many equal
      maxima) and **noisy** images (every bump is a peak). Set ``smooth_sigma``
      (~cell radius / 1.5) to collapse each cell to one peak first.
    - For **well-separated** cells, connected-component counting is exact and far
      more noise-robust.
    - Answers "how many objects", NOT "what area fraction" — use
      ``metrics_2d.area_fraction`` for coverage questions.

    Parameters
    ----------
    intensity : np.ndarray
        Raw (or denoised) intensity image/volume — NOT a binary mask.
    min_distance : int
        Minimum separation (voxels) between peaks; larger = fewer, merges close cells.
    threshold_rel : float
        Peaks must exceed this fraction of the image maximum: an absolute height
        floor, not a prominence.
    mask : np.ndarray, optional
        Restrict peak search to this foreground region.
    smooth_sigma : float
        If > 0, gaussian-smooth before peak finding (suppresses plateau/noise
        over-counting). Recommended ~ cell radius / 1.5 for flat or noisy cells.
    sampling : optional per-axis voxel size (e.g. ``(z, y, x)`` µm). ``min_distance``
        and ``smooth_sigma`` are then in voxels of the finest axis, and proportionally
        fewer on a coarser one (`relative_sampling`); without it every axis counts alike.

    Returns dict: {'count', 'coords'} where coords is (n, ndim).
    """
    from skimage.feature import peak_local_max

    img = np.asarray(intensity, dtype=float)
    scale = relative_sampling(sampling)
    if smooth_sigma > 0:
        img = ndi.gaussian_filter(
            img, smooth_sigma if scale is None else [smooth_sigma / s for s in scale]
        )
    if mask is not None:
        img = np.where(np.asarray(mask) > 0, img, 0.0)
    if img.size == 0 or img.max() <= 0:
        return {"count": 0, "coords": np.empty((0, img.ndim), dtype=int)}
    floor = img.max() * threshold_rel
    if scale is None:
        coords = peak_local_max(img, min_distance=min_distance, threshold_abs=floor)
    else:  # the min_distance neighbourhood, in voxels of each axis
        half = tuple(max(1, round(min_distance / s)) for s in scale)
        footprint = np.ones([2 * h + 1 for h in half], bool)
        coords = peak_local_max(
            img, footprint=footprint, min_distance=1, exclude_border=half, threshold_abs=floor
        )
    return {"count": int(len(coords)), "coords": coords}


def clear_border_labels(labels: np.ndarray) -> tuple[np.ndarray, int]:
    """Remove objects touching any image border and relabel the rest 1..n.

    Useful for count endpoints where partial edge objects bias the total
    (e.g. BBBC039 ground truth excludes border nuclei). Touching objects keep
    their own labels, so a `watershed_split` result stays split. A boolean or 0/1
    mask is labelled first (`label_3d`). Returns (labels, n).
    """
    labels = np.asarray(labels)
    if labels.dtype == bool or labels.max(initial=0) <= 1:
        labels = label_3d(labels)[0]
    return remove_small_labels(clear_border(labels), 1)


def object_volumes_voxels(labels: np.ndarray) -> np.ndarray:
    """Per-object volume in voxels (excluding background label 0)."""
    if labels.max() == 0:
        return np.array([], dtype=np.int64)
    sizes = label_sizes(labels, int(labels.max()))[1:]
    return sizes[sizes > 0]  # drop gaps from non-contiguous label images


def equivalent_diameters_um(
    labels: np.ndarray,
    voxel_size_um: tuple[float, ...],
) -> np.ndarray:
    """Equivalent spherical diameter per object in micrometres.

    diameter = 2 * (3V / 4π)^(1/3) where V is per-object volume in µm³. For a 2D
    label image, the equivalent circular diameter 2 * (A / π)^(1/2), A the area in
    µm² from the last two (y, x) entries of ``voxel_size_um``.
    """
    sizes_vox = object_volumes_voxels(labels)
    if sizes_vox.size == 0:
        return np.array([], dtype=float)
    if labels.ndim == 2:
        areas_um2 = sizes_vox.astype(float) * float(np.prod(voxel_size_um[-2:]))
        return 2.0 * np.sqrt(areas_um2 / np.pi)
    voxel_um3 = float(np.prod(voxel_size_um))
    volumes_um3 = sizes_vox.astype(float) * voxel_um3
    return 2.0 * np.cbrt(3.0 * volumes_um3 / (4.0 * np.pi))


def object_centroids(labels: np.ndarray) -> np.ndarray:
    """Centroid per object in voxel units, shape (N, labels.ndim): (z, y, x) for a
    3D label image, (y, x) for 2D. One row per label present, in label order;
    ids missing from a non-contiguous label image give no row."""
    if (centers := backend.offload(_centroids_gpu, labels)) is not None:
        return centers
    ids = np.unique(labels[labels > 0])
    if ids.size == 0:
        return np.zeros((0, labels.ndim), dtype=float)
    centers = ndi.center_of_mass(labels > 0, labels, ids)
    return np.asarray(centers, dtype=float)


def _centroids_gpu(g, labels: np.ndarray) -> np.ndarray:
    """`object_centroids` on the GPU: each axis's coordinate sum over the label's voxels, a
    whole number, so exact (and so independent of the order it is summed in) as scipy's
    float64 sums are, divided by the voxel count as scipy divides."""
    xp = g.xp
    lab = xp.asarray(labels, dtype=xp.int64).ravel()
    n = int(lab.max()) if lab.size else 0
    counts = xp.bincount(lab, minlength=n + 1)
    ids = xp.flatnonzero(counts[1:]) + 1
    sums = [
        xp.bincount(lab, weights=xp.broadcast_to(grid, labels.shape).ravel(), minlength=n + 1)
        for grid in xp.ogrid[tuple(slice(0, k) for k in labels.shape)]
    ]
    centers = xp.stack([s[ids] / counts[ids] for s in sums], axis=1)
    return backend.to_host(centers).astype(float).reshape(-1, labels.ndim)


def object_shape_metrics(
    labels_2d: np.ndarray,
    voxel_size_um: tuple[float, float] | None = None,
) -> dict:
    """Per-object 2D shape descriptors from a labelled image.

    Quantifies object *shape* (as opposed to size/position): how elongated, how
    convex, and which way it points — e.g. whether nuclei are rounded or spread,
    and whether they share a common orientation (alignment).

    Parameters
    ----------
    labels_2d : 2D int label image (0 = background).
    voxel_size_um : optional (dy, dx); if given, axis lengths are returned in
        micrometres (mean pixel pitch; exact for isotropic pixels), else in pixels.

    Returns
    -------
    dict of 1D arrays in label order (empty arrays if no objects):
        elongation — major/minor axis ratio (1 = round, larger = more elongated).
        orientation_deg — major-axis angle in [0, 180).
        solidity — area / convex-hull area (1 = convex, lower = ragged/concave).
        major_axis, minor_axis — axis lengths (µm if voxel given, else pixels).
    """
    from skimage.measure import regionprops

    lab = np.asarray(labels_2d)
    if lab.ndim != 2:
        raise ValueError("object_shape_metrics expects a 2D label image")
    scale = float(np.mean(voxel_size_um)) if voxel_size_um is not None else 1.0
    elong, orient, solid, maj, minr = [], [], [], [], []
    for p in regionprops(lab):
        mn = p.axis_minor_length
        mj = p.axis_major_length
        elong.append(mj / mn if mn > 0 else float("nan"))
        orient.append(np.degrees(p.orientation) % 180.0)
        solid.append(float(p.solidity))
        maj.append(mj * scale)
        minr.append(mn * scale)
    return {
        "elongation": np.asarray(elong, dtype=float),
        "orientation_deg": np.asarray(orient, dtype=float),
        "solidity": np.asarray(solid, dtype=float),
        "major_axis": np.asarray(maj, dtype=float),
        "minor_axis": np.asarray(minr, dtype=float),
    }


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

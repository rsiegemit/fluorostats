"""Classical point-pattern statistics of object centres in the image plane: how
clustered, random or regular the objects lie, the reference statistics the paper sets
the tile Gini (`objects.centroid_homogeneity`) against.

`pattern_statistics` gives, for points (y, x) in pixels in a field of ``shape``:

- ``morisita_index``: Morisita's index of dispersion over a ``quadrats`` × ``quadrats``
  grid, q² Σ nᵢ(nᵢ − 1) / (N(N − 1)): 1 random, above 1 clustered, below 1 regular;
- ``quadrat_vmr``: the variance-to-mean ratio of those quadrat counts (1 random);
- ``lacunarity``: gliding-box lacunarity of the points' pixels, 1 + var/mean² of the
  occupied pixels in every box of side shape/``quadrats`` (reflected at the edges);
- ``ripley_l_minus_r_um``: Ripley's L(r) − r at r = ``ripley_fraction`` of the shorter
  side (µm; no edge correction): above 0 clustered at that scale, below 0 regular;
- ``clark_evans_field``: the Clark–Evans ratio with the field's own area (unlike
  `objects.nearest_neighbor_stats`, which uses the points' bounding box).

Fewer than `MIN_POINTS` points give NaN throughout: with a handful of centres every
statistic is noise (three points give a Ripley deviation of exactly −r, no pairs within
r, and Morisita 0), not a pattern.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from .spatial import DEFAULT_TILES

QUADRATS = DEFAULT_TILES  # per side, as the homogeneity analysis's tiles
RIPLEY_FRACTION = 0.1  # Ripley's r, as a share of the field's shorter side
# The fewest object centres the statistics are reported for; below it they are NaN.
MIN_POINTS = 10
COLUMNS = (
    "morisita_index",
    "quadrat_vmr",
    "lacunarity",
    "ripley_l_minus_r_um",
    "clark_evans_field",
)


def _quadrat_counts(
    points: np.ndarray, shape: tuple[int, ...], q: int, valid: np.ndarray | None
) -> np.ndarray:
    """The points in each of ``q`` x ``q`` tiles, only the tiles ``valid`` covers wholly."""
    edges = [np.linspace(0, shape[0], q + 1), np.linspace(0, shape[1], q + 1)]
    counts = np.histogram2d(points[:, 0], points[:, 1], bins=edges)[0]
    if valid is None:
        return counts.ravel()
    ys, xs = (np.round(e).astype(int) for e in edges)
    whole = [
        bool(valid[ys[i] : ys[i + 1], xs[j] : xs[j + 1]].all()) for i in range(q) for j in range(q)
    ]
    return counts.ravel()[np.array(whole)]


def _lacunarity(
    points: np.ndarray, shape: tuple[int, ...], q: int, valid: np.ndarray | None
) -> float:
    """Gliding-box lacunarity over the boxes ``valid`` covers wholly."""
    img = np.zeros(shape)
    idx = np.clip(np.floor(points).astype(int), 0, np.array(shape) - 1)
    img[idx[:, 0], idx[:, 1]] = 1  # occupancy: two centres in one pixel count once
    box = (max(1, shape[0] // q), max(1, shape[1] // q))
    s = ndi.uniform_filter(img, box) * box[0] * box[1]
    if valid is not None:
        s = s[ndi.minimum_filter(valid.astype(np.uint8), box).astype(bool)]
    m = s.mean() if s.size else 0.0
    return float(1 + s.var() / m**2) if m > 0 else float("nan")


def pattern_statistics(
    points: np.ndarray,
    shape: tuple[int, ...],
    pixel_um: tuple[float, ...] = (1.0, 1.0),
    quadrats: int = QUADRATS,
    ripley_fraction: float = RIPLEY_FRACTION,
    valid: np.ndarray | None = None,
) -> dict:
    """The `COLUMNS` statistics of ``points`` ((N, 2) as (y, x) pixels) in a field of
    ``shape`` pixels, with ``pixel_um`` the (y, x) pixel size for the distances; all NaN
    below `MIN_POINTS` points. With ``valid`` (the measured pixels of a field masked with
    NaN: `segment.finite_region`) the area of the Clark–Evans ratio and of Ripley's L is
    theirs, and the quadrat statistics and the lacunarity use only the tiles and boxes the
    measured pixels cover wholly (NaN with fewer than two such tiles)."""
    points = np.asarray(points, float).reshape(-1, 2)
    n = len(points)
    if n < MIN_POINTS:
        return dict.fromkeys(COLUMNS, float("nan"))
    um = points * np.asarray(pixel_um, float)
    side = np.asarray(shape, float) * np.asarray(pixel_um, float)
    area = float(side[0] * side[1]) * (1.0 if valid is None else float(valid.mean()))
    counts = _quadrat_counts(points, shape, quadrats, valid)
    tiled = len(counts) >= 2 and counts.sum() >= 2
    r = ripley_fraction * float(side.min())
    tree = cKDTree(um)
    k = area * 2 * len(tree.query_pairs(r)) / (n * (n - 1))
    nn = tree.query(um, k=2)[0][:, 1]
    return {
        "morisita_index": float(
            len(counts) * np.sum(counts * (counts - 1)) / (counts.sum() * (counts.sum() - 1))
        )
        if tiled
        else float("nan"),
        "quadrat_vmr": float(counts.var() / counts.mean()) if tiled else float("nan"),
        "lacunarity": _lacunarity(points, shape, quadrats, valid),
        "ripley_l_minus_r_um": float(np.sqrt(k / np.pi) - r),
        "clark_evans_field": float(nn.mean() / (0.5 / np.sqrt(n / area))),
    }


__all__ = ["COLUMNS", "MIN_POINTS", "QUADRATS", "RIPLEY_FRACTION", "pattern_statistics"]

"""2D image metrics: area coverage, connectivity, cluster analysis."""

from __future__ import annotations

import numpy as np
from scipy.ndimage import label


def area_fraction(mask: np.ndarray, valid: np.ndarray | None = None) -> float:
    """Fraction of pixels (or voxels) that are foreground (cell-covered, ``mask > 0``),
    in [0, 1] (not a percent); `metrics_3d.volume_fraction` is this function. With
    ``valid`` (`segment.finite_region`), the fraction of the measured pixels: the others
    are not counted."""
    measured = mask.size if valid is None else int(np.count_nonzero(valid))
    return float(int(np.count_nonzero(np.asarray(mask) > 0)) / measured)


def coverage_metrics(
    mask: np.ndarray,
    voxel_size_um: float | tuple[float, float] = 1.0,
    valid: np.ndarray | None = None,
) -> dict:
    """Connectivity and cluster analysis for 2D binary masks.

    Parameters
    ----------
    mask : ndarray (Y, X), bool
        Binary segmentation mask; any nonzero value is foreground (e.g. 0/255).
    voxel_size_um : float or (dy, dx)
        Pixel size in µm (for calibrated area). Default 1.0 (uncalibrated).
    valid : ndarray (Y, X), bool, optional
        The measured pixels (`segment.finite_region`); ``area_fraction`` is of these.

    Returns
    -------
    dict with keys:
        area_fraction : float
        n_components : int
            Number of disconnected cell clusters.
        largest_component_fraction : float
            Fraction of total foreground in the largest cluster.
            Near 1.0 = one confluent sheet; low = scattered patches.
            NaN for an empty mask, as are the cluster areas below.
        mean_cluster_area_px : float
            Average cluster size in pixels.
        median_cluster_area_px : float
            Median cluster size in pixels (robust to outliers).
        mean_cluster_area_um2, median_cluster_area_um2 : float
            The same cluster areas times the pixel area (``dy * dx``, or the
            scalar squared); equal to the pixel values when uncalibrated (1.0).
    """
    mask = np.asarray(mask) > 0
    af = area_fraction(mask, valid)
    labeled, n_comp = label(mask)

    total_fg = mask.sum()

    if n_comp == 0 or total_fg == 0:
        # no clusters: their sizes and the largest one's share are undefined (NaN)
        return {
            "area_fraction": af,
            "n_components": 0,
            "largest_component_fraction": float("nan"),
            "mean_cluster_area_px": float("nan"),
            "median_cluster_area_px": float("nan"),
            "mean_cluster_area_um2": float("nan"),
            "median_cluster_area_um2": float("nan"),
        }

    component_sizes: np.ndarray = np.bincount(labeled.ravel())
    # Index 0 is background, skip it
    fg_sizes = component_sizes[1:]
    largest = int(fg_sizes.max())
    lcf = largest / total_fg

    px2 = float(np.prod(np.broadcast_to(np.asarray(voxel_size_um, float), (2,))))
    return {
        "area_fraction": af,
        "n_components": n_comp,
        "largest_component_fraction": float(lcf),
        "mean_cluster_area_px": float(fg_sizes.mean()),
        "median_cluster_area_px": float(np.median(fg_sizes)),
        "mean_cluster_area_um2": float(fg_sizes.mean()) * px2,
        "median_cluster_area_um2": float(np.median(fg_sizes)) * px2,
    }

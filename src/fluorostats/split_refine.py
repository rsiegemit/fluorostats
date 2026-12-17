"""Refining the objects of a split of dense nuclei (opt-in; `cli_measure.object_labels`).

The distance split (`objects.watershed_split`) cuts touching nuclei where their outline has
a neck, and its objects keep the threshold's outline. These steps, each off by default,
redraw them (`Refine`):

- an intensity flood (``flood="intensity"``): each object's core (its voxels at least
  ``core_fraction`` of its deepest distance from its own boundary) seeds a watershed of the
  negative image, over the mask grown, with ``extent_um`` > 0, per object by its local Otsu
  threshold (`local_otsu_extent`), so the cut between two nuclei follows the dark gap
  between them rather than the outline's neck;
- an in-plane opening of each object (``opening="plane"``), which removes one-voxel
  spurs within a plane and never acts across z (z-steps are coarser than pixels);
- a z-trim (``z_trim`` > 0, stacks only): each object loses the z-planes where its area is
  under that fraction of its largest plane's (the axial blur of the point-spread function).

Objects under the size limit are dropped last. Chosen for the dense_nuclei preset
(`presets`); lengths are in the units of ``sampling`` (µm).
"""

from __future__ import annotations

from typing import NamedTuple

import numpy as np
from scipy import ndimage as ndi
from skimage.filters import threshold_otsu
from skimage.segmentation import find_boundaries, watershed

from .segment import remove_small_labels

# The floods of a split's objects: "distance" keeps the split's objects as they are.
FLOODS = ("distance", "intensity")
# The per-object openings: "plane" opens each object with the in-plane 4-neighbour cross.
OBJECT_OPENINGS = ("none", "plane")


class Refine(NamedTuple):
    """The refinement of a split's objects; the defaults change nothing (`active`)."""

    flood: str = "distance"
    extent_um: float = 0.0
    core_fraction: float = 0.3
    opening: str = "none"
    z_trim: float = 0.0

    @property
    def active(self) -> bool:
        """Whether any step changes the objects."""
        return self.flood != "distance" or self.opening != "none" or self.z_trim > 0


def local_otsu_extent(
    mask: np.ndarray,
    image: np.ndarray,
    labels: np.ndarray,
    margin_um: float,
    sampling: tuple[float, ...],
) -> np.ndarray:
    """``mask`` OR, per object of ``labels``, the voxels of ``image`` above the Otsu
    threshold of its bounding box grown by ``margin_um`` on each axis (at least one voxel,
    clipped to the image); a box of one value adds nothing. ``mask`` itself at 0."""
    if margin_um <= 0:
        return mask
    grow = [max(1, round(margin_um / s)) for s in sampling]
    out = mask.copy()
    for box in ndi.find_objects(labels):
        if box is None:
            continue
        grown = tuple(slice(max(0, s.start - g), s.stop + g) for s, g in zip(box, grow))
        values = image[grown]
        if values.max() > values.min():
            out[grown] |= values > threshold_otsu(values)
    return out


def object_cores(labels: np.ndarray, sampling: tuple[float, ...], fraction: float) -> np.ndarray:
    """Each object's core, labelled as the object: its voxels whose distance (in the units of
    ``sampling``) to the object's own boundary is above 0 and at least ``fraction`` of the
    object's largest; an object with no such voxel is its own core."""
    inner = (labels > 0) & ~find_boundaries(labels, mode="inner")
    depth = ndi.distance_transform_edt(inner, sampling=sampling)
    peak = np.zeros(int(labels.max()) + 1)
    ids = np.arange(1, peak.size)
    if ids.size:
        peak[1:] = ndi.maximum(depth, labels, ids)
    deepest = peak[labels]
    core = (labels > 0) & (depth >= fraction * deepest) & (depth > 0)
    return np.where(core | ((labels > 0) & (deepest == 0)), labels, 0)


def intensity_flood(
    labels: np.ndarray,
    mask: np.ndarray,
    image: np.ndarray,
    sampling: tuple[float, ...],
    extent_um: float,
    core_fraction: float,
) -> np.ndarray:
    """``labels`` redrawn by a watershed of ``-image`` from their cores (`object_cores`) over
    ``mask`` grown by `local_otsu_extent`; each connected part of the grown mask no core
    reaches becomes one object when it touches ``mask``, and is dropped when it lies in the
    grown part only."""
    extent = local_otsu_extent(mask, image, labels, extent_um, sampling)
    markers = object_cores(labels, sampling, core_fraction)
    flooded = watershed(-image, markers, mask=extent | (markers > 0))
    rest, _ = ndi.label(extent & (flooded == 0))
    touches = np.zeros(int(rest.max()) + 1, bool)
    touches[np.unique(rest[mask & (rest > 0)])] = True
    touches[0] = False
    return np.where(touches[rest], rest + flooded.max(), flooded)


def open_in_plane(labels: np.ndarray) -> np.ndarray:
    """Each object of ``labels`` opened with the in-plane 4-neighbour cross (a 2D image's
    4-neighbour cross): nothing is opened across z."""
    cross = ndi.generate_binary_structure(labels.ndim, 1)
    if labels.ndim == 3:
        cross[0] = cross[2] = False
    out = np.zeros_like(labels)
    for i, box in enumerate(ndi.find_objects(labels), start=1):
        if box is not None:
            out[box][ndi.binary_opening(labels[box] == i, cross)] = i
    return out


def trim_z(labels: np.ndarray, fraction: float) -> np.ndarray:
    """``labels`` (Z, Y, X) with each object's z-planes whose area is under ``fraction`` of
    the object's largest plane's area removed."""
    n = int(labels.max()) + 1
    area = np.stack([np.bincount(plane.ravel(), minlength=n) for plane in labels])
    largest = area.max(axis=0)
    keep = np.stack([area[z][plane] >= fraction * largest[plane] for z, plane in enumerate(labels)])
    return np.where(keep, labels, 0)


def refine(
    labels: np.ndarray,
    mask: np.ndarray,
    image: np.ndarray | None,
    sampling: tuple[float, ...],
    how: Refine,
    min_size: int,
) -> tuple[np.ndarray, int]:
    """The objects ``labels`` of ``mask`` (cut from ``image``) refined as ``how`` says, those
    under ``min_size`` voxels dropped, relabelled 1..n: ``(labels, n)``."""
    if how.flood not in FLOODS or how.opening not in OBJECT_OPENINGS:
        raise ValueError(f"flood must be one of {FLOODS} and opening one of {OBJECT_OPENINGS}")
    if how.z_trim > 0 and labels.ndim != 3:
        raise ValueError("the z-trim removes z-planes: it needs a (Z, Y, X) stack")
    out = labels
    if how.flood == "intensity":
        if image is None or np.shape(image) != np.shape(labels):
            raise ValueError("the intensity flood needs the image the mask was cut from")
        out = intensity_flood(out, mask > 0, image, sampling, how.extent_um, how.core_fraction)
    if how.opening == "plane":
        out = open_in_plane(out)
    if how.z_trim > 0:
        out = trim_z(out, how.z_trim)
    return remove_small_labels(out, max(1, min_size))


__all__ = [
    "FLOODS",
    "OBJECT_OPENINGS",
    "Refine",
    "intensity_flood",
    "local_otsu_extent",
    "object_cores",
    "open_in_plane",
    "refine",
    "trim_z",
]

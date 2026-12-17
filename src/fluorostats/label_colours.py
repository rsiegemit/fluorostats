"""One of a few inks per object of a label image, touching objects never in the same one.

The GUI draws a run's counted objects each in its own ink (`colors.OBJECT_COLORS`): with a
handful of colour-blind-safe inks, an object cannot have a colour of its own, but it can
always differ from every object it touches, so where two objects meet the eye sees two.
"""

from __future__ import annotations

import numpy as np


def touching_pairs(labels: np.ndarray) -> np.ndarray:
    """Every pair of distinct objects that share a face in ``labels`` (2D or 3D, 0 =
    background), as unique ``(a, b)`` rows with ``a < b``. Walks the first axis one plane at
    a time, so memory stays a plane's, never the volume's."""
    planes = labels if labels.ndim == 3 else labels[None]
    found = []
    for z, plane in enumerate(planes):
        sides = [(plane[1:], plane[:-1]), (plane[:, 1:], plane[:, :-1])]
        if z + 1 < len(planes):
            sides.append((plane, planes[z + 1]))
        for a, b in sides:
            meet = (a != b) & (a > 0) & (b > 0)
            if meet.any():
                pair = np.stack([a[meet], b[meet]], axis=1).astype(np.int64)
                found.append(np.unique(np.sort(pair, axis=1), axis=0))
    if not found:
        return np.zeros((0, 2), np.int64)
    return np.unique(np.concatenate(found), axis=0)


def distinct_colours(labels: np.ndarray, n_colours: int) -> np.ndarray:
    """An ink index (1..``n_colours``) per label value of ``labels``, 0 for the background,
    as an array indexed by label: a greedy colouring of the objects' touching graph, the
    objects with the most neighbours first (Welsh–Powell), so touching objects differ, each
    taking one of the inks its neighbours leave free by its label, so all are used alike.
    An object whose neighbours already hold every ink takes the one fewest of them hold."""
    n = int(labels.max(initial=0))
    colour = np.zeros(n + 1, np.int64)
    pairs = touching_pairs(labels)
    both = np.concatenate([pairs, pairs[:, ::-1]])
    both = both[np.argsort(both[:, 0], kind="stable")]
    starts = np.searchsorted(both[:, 0], np.arange(n + 2))
    degree = np.diff(starts)[: n + 1]
    present = np.zeros(n + 1, bool)
    present[np.unique(labels[labels > 0])] = True
    for label in np.argsort(-degree, kind="stable"):
        if not present[label]:
            continue
        held = np.bincount(
            colour[both[starts[label] : starts[label + 1], 1]], minlength=n_colours + 1
        )
        held[0] = 0
        free = np.flatnonzero(held[1:] == 0)
        # among the free inks, one by the label, so the inks spread evenly over the objects
        colour[label] = (free[label % free.size] if free.size else int(np.argmin(held[1:]))) + 1
    return colour

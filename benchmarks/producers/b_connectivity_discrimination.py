"""Produce results/connectivity_discrimination_{raw,correlations}.csv — connectivity-metric
discrimination of a fragmentation gradient.

We build synthetic 3D volumes that span a controlled gradient from FRAGMENTED
(N isolated blobs) to CONNECTED (one spanning network). The gradient is driven
by a single known parameter -- the number of bridges added between neighbouring
blobs. At 0 bridges the structure is maximally fragmented; once every adjacent
pair is bridged the structure is a single percolating network.

Five connectivity measures are compared on how well they track this known
gradient (Spearman rho vs. fragmentation level):

  1. fluorostats largest_component_fraction   (metrics_3d.connectivity_metrics)
  2. fluorostats euler_number                  (metrics_3d.connectivity_metrics)
  3. fluorostats n_components                  (metrics_3d.connectivity_metrics)
  4. spanning-cluster / percolation indicator  (implemented here via label_3d
     + per-component bounding-box span across all three axes)
  5. mean component size / fragmentation index (implemented here)

Synthetic and seeded; no data needed.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

import fluorostats.metrics_3d as m3
from common import write_table
from fluorostats.objects import label_3d

# ---------------------------------------------------------------------------
# Synthetic structure generation
# ---------------------------------------------------------------------------

# A 3x3x3 = 27-blob lattice living inside a single volume. Blobs are spheres on
# a regular grid. "Bridges" are cylinders joining axis-adjacent blob centres.
GRID = 3                       # blobs per axis -> GRID**3 total blobs
SPACING = 14                   # voxel spacing between blob centres
RADIUS = 4                     # blob radius (voxels)
BRIDGE_R = 1.6                 # bridge cylinder radius (voxels)
MARGIN = 6                     # empty border around the lattice


def _grid_centres() -> list[tuple[int, int, int]]:
    centres = []
    for i in range(GRID):
        for j in range(GRID):
            for k in range(GRID):
                centres.append(
                    (
                        MARGIN + RADIUS + i * SPACING,
                        MARGIN + RADIUS + j * SPACING,
                        MARGIN + RADIUS + k * SPACING,
                    )
                )
    return centres


def _all_adjacent_pairs(centres: list[tuple[int, int, int]]) -> list[tuple[int, int]]:
    """Index pairs of blobs that are neighbours along a single lattice axis."""
    pairs = []
    for a in range(len(centres)):
        for b in range(a + 1, len(centres)):
            d = np.abs(np.array(centres[a]) - np.array(centres[b]))
            # exactly one axis differs by one spacing, others identical
            if sorted(d.tolist()) == [0, 0, SPACING]:
                pairs.append((a, b))
    return pairs


def _shape() -> tuple[int, int, int]:
    extent = 2 * MARGIN + 2 * RADIUS + (GRID - 1) * SPACING + 1
    return (extent, extent, extent)


def _draw_sphere(vol: np.ndarray, centre, r: float) -> None:
    zz, yy, xx = np.ogrid[: vol.shape[0], : vol.shape[1], : vol.shape[2]]
    cz, cy, cx = centre
    mask = (zz - cz) ** 2 + (yy - cy) ** 2 + (xx - cx) ** 2 <= r ** 2
    vol[mask] = True


def _draw_cylinder(vol: np.ndarray, p0, p1, r: float) -> None:
    """Rasterise a capsule (cylinder + rounded caps) between two points."""
    p0 = np.asarray(p0, float)
    p1 = np.asarray(p1, float)
    seg = p1 - p0
    seg_len2 = float(seg @ seg)
    zz, yy, xx = np.mgrid[: vol.shape[0], : vol.shape[1], : vol.shape[2]]
    pts = np.stack([zz, yy, xx], axis=-1).astype(float)
    rel = pts - p0
    t = np.clip((rel @ seg) / seg_len2, 0.0, 1.0)
    proj = p0 + t[..., None] * seg
    dist2 = np.sum((pts - proj) ** 2, axis=-1)
    vol[dist2 <= r ** 2] = True


def make_volume(frac_bridges: float, seed: int = 0) -> np.ndarray:
    """
    Build a lattice of blobs and bridge a `frac_bridges` fraction of adjacent
    pairs (0.0 -> fully fragmented, 1.0 -> fully connected network).

    A fixed random order is used so that increasing frac_bridges is a strict
    superset of bridges -- the gradient is monotone by construction.
    """
    centres = _grid_centres()
    vol = np.zeros(_shape(), dtype=bool)
    for c in centres:
        _draw_sphere(vol, c, RADIUS)

    pairs = _all_adjacent_pairs(centres)
    order = np.random.RandomState(seed).permutation(len(pairs))
    n_bridge = int(round(frac_bridges * len(pairs)))
    for idx in order[:n_bridge]:
        a, b = pairs[idx]
        _draw_cylinder(vol, centres[a], centres[b], BRIDGE_R)
    return vol


# ---------------------------------------------------------------------------
# Measures implemented locally (not part of fluorostats)
# ---------------------------------------------------------------------------

def spanning_indicator(mask: np.ndarray) -> float:
    """
    Percolation indicator: 1.0 if any single component's bounding box spans the
    full foreground extent along all three axes, else the best per-axis span
    fraction achieved by any one component (continuous 0..1 so it can be ranked).
    """
    labels, n = label_3d(mask, min_size=0)
    if n == 0:
        return 0.0
    fg = np.argwhere(mask)
    global_span = fg.max(axis=0) - fg.min(axis=0) + 1  # extent occupied by ALL fg
    best = 0.0
    for lab in range(1, n + 1):
        coords = np.argwhere(labels == lab)
        span = coords.max(axis=0) - coords.min(axis=0) + 1
        frac = float(np.min(span / global_span))  # weakest axis governs spanning
        best = max(best, frac)
    return best


def mean_component_size(mask: np.ndarray) -> float:
    """Mean voxel count per connected component (fragmentation index)."""
    labels, n = label_3d(mask, min_size=0)
    if n == 0:
        return 0.0
    counts = np.bincount(labels.ravel())[1:]  # drop background
    return float(counts.mean())


# ---------------------------------------------------------------------------
# Benchmark driver
# ---------------------------------------------------------------------------

@dataclass
class Row:
    frag_level: float          # 0 = connected end, 1 = fragmented end
    frac_bridges: float
    seed: int
    largest_component_fraction: float
    euler_number: float
    n_components: float
    spanning_indicator: float
    mean_component_size: float


SEEDS = (0, 1, 2, 3, 4)


def run(seeds=SEEDS) -> pd.DataFrame:
    bridge_levels = np.linspace(0.0, 1.0, 11)  # 0%..100% of adjacent pairs bridged
    rows: list[Row] = []
    for seed in seeds:
        for fb in bridge_levels:
            vol = make_volume(float(fb), seed=seed)
            fs = m3.connectivity_metrics(vol)
            # Fragmentation level: high when few bridges. Define as 1 - frac_bridges
            # so that rho is reported against *fragmentation* (the intuitive axis).
            rows.append(
                Row(
                    frag_level=1.0 - float(fb),
                    frac_bridges=float(fb),
                    seed=seed,
                    largest_component_fraction=fs["largest_component_fraction"],
                    euler_number=float(fs["euler_number"]),
                    n_components=float(fs["n_components"]),
                    spanning_indicator=spanning_indicator(vol),
                    mean_component_size=mean_component_size(vol),
                )
            )
    return pd.DataFrame([r.__dict__ for r in rows])


MEASURES = [
    "largest_component_fraction",
    "euler_number",
    "n_components",
    "spanning_indicator",
    "mean_component_size",
]

# Human-readable note on each measure's origin.
SOURCE = {
    "largest_component_fraction": "fluorostats",
    "euler_number": "fluorostats",
    "n_components": "fluorostats",
    "spanning_indicator": "implemented (label_3d + bbox span)",
    "mean_component_size": "implemented (label_3d + component sizes)",
}


def correlations(df: pd.DataFrame) -> pd.DataFrame:
    out = []
    for measure in MEASURES:
        rho, p = spearmanr(df["frag_level"], df[measure])
        out.append(
            {
                "measure": measure,
                "source": SOURCE[measure],
                "spearman_rho_vs_fragmentation": round(float(rho), 4),
                "abs_rho": round(abs(float(rho)), 4),
                "p_value": float(p),
            }
        )
    res = pd.DataFrame(out).sort_values("abs_rho", ascending=False).reset_index(drop=True)
    return res


def main() -> int:
    df = run()
    corr = correlations(df)
    params = {"seeds": list(SEEDS), "bridge_levels": 11, "grid": GRID, "spacing": SPACING,
              "radius": RADIUS, "bridge_radius": BRIDGE_R, "margin": MARGIN}
    write_table(df, "connectivity_discrimination_raw", params)
    write_table(corr, "connectivity_discrimination_correlations", params)
    print(corr.to_string(index=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""The sampled grid: for each analysis a fixed number of dataset specs drawn so that every
value of every axis appears (each axis is cycled in a shuffled order that never changes), then
repaired where a format cannot hold what the draw asked for.

The grid is deterministic: the same code gives the same specs, so a case's id names the same
dataset on every machine and a known defect can be attached to it."""

from __future__ import annotations

import random
from dataclasses import replace

from .generate import FORMATS, LAYOUTS, NAMINGS, PIXEL_UM, Spec

SEED = 20261214

_ONE = ("c1_fitc", "c1_none")
_SIGNAL = (
    *_ONE, "c2_dapi_dextran", "c2_dextran_dapi", "c2_fitc_dapi", "c2_phall_dapi",
    "c2_none", "c2_placeholders", "c4_wide",
)  # fmt: skip
_LIVE_DEAD = (
    "c2_syto_pi",
    "c2_pi_syto",
    "c2_calcein_ethd",
    "c2_annexin_pi",
    "c2_placeholders",
    "c2_none",
    "c3_dapi_syto_pi",
    "c2_dapi_dextran",
    "c1_fitc",
)

# how many specs each analysis runs, and the values each axis draws from
SIZES = {"quant2d": 14, "quant3d": 14, "depth": 13, "domains": 13, "viability": 12}
CHANNEL_CHOICES = {
    "quant2d": _SIGNAL,
    "quant3d": _SIGNAL,
    "depth": _SIGNAL,
    "domains": _SIGNAL,
    "viability": _LIVE_DEAD,
}
NO_PLANES_2D = tuple(f for f in FORMATS if not f.startswith("planes"))
# planes of several stacks in one folder are a dataset of their own, not a flat folder's files
FORMAT_CHOICES = {
    "quant2d": NO_PLANES_2D,
    "quant3d": FORMATS,
    "depth": FORMATS,
    "domains": FORMATS,
    # most formats keep one channel and Live/Dead needs two: the others are refusals
    "viability": (
        "ome",
        "ome_multi",
        "tiff_ij",
        "npy",
        "planes",
        "planes_multi",
        "tiff_res",
        "png",
    ),
}


def _cycle(values: tuple, n: int, rng: random.Random) -> list:
    """``n`` values, each of ``values`` in turn, the order shuffled once per pass."""
    out: list = []
    while len(out) < n:
        order = list(values)
        rng.shuffle(order)
        out += order
    return out[:n]


def specs(analysis: str) -> list[Spec]:
    """The specs ``analysis`` runs: ``SIZES[analysis]`` of them, deterministic."""
    n = SIZES[analysis]
    rng = random.Random(f"{SEED}-{analysis}")
    axes = {
        "fmt": _cycle(FORMAT_CHOICES[analysis], n, rng),
        "channels": _cycle(CHANNEL_CHOICES[analysis], n, rng),
        "pixel_um": _cycle(PIXEL_UM, n, rng),
        "aniso": _cycle((1.0, 2.5, 0.5), n, rng),
        "naming": _cycle(tuple(NAMINGS), n, rng),
        "layout": _cycle(LAYOUTS, n, rng),
    }
    out = []
    for i in range(n):
        spec = Spec(**{k: v[i] for k, v in axes.items()}).repaired()
        if spec.fmt.startswith("planes") and spec.layout == "flat":
            spec = replace(spec, layout="folders")  # plane files of many stacks in one folder
        if spec.fmt == "planes_multi" and spec.layout in ("loose_beside", "thirty"):
            spec = replace(spec, layout="folders")
        out.append(spec)
    return list(dict.fromkeys(out))

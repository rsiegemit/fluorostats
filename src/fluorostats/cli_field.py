"""The quant commands' opt-in whole-field analyses: one row of extra columns per file.

``--texture`` (quant2d and quant3d: `texture.orientation_anisotropy` and
`texture.mesh_size`), ``--intensity-morphometry`` (quant3d: `morphometry`'s lateral
homogeneity, depth span and depth centroid, no segmentation involved) and ``--ring``
(quant2d: `ring.ring_morphometry` of each image's mask, one tube cross-section per
image). `options` defines them; `field_metrics` computes their columns
(`report.OPTIONAL_METRICS`) from the measured channel as preprocessed for
segmentation (smoothing, background correction) and its mask.
"""

from __future__ import annotations

import click
import numpy as np

from . import morphometry, report, ring, texture

# The parameter names of these options, as the measure functions take them.
OPTION_NAMES = ("texture", "intensity_morphometry", "ring")


def options(dims: int):
    """quant2d's (``dims`` 2: --texture, --ring) or quant3d's (3: --texture,
    --intensity-morphometry) options."""

    def apply(f):
        if dims == 3:
            f = click.option(
                "--intensity-morphometry",
                is_flag=True,
                help="Signal distribution from intensity alone (after the run's smoothing "
                "and background correction), without the mask: "
                "per_file.csv gains the lateral uniformity over an 8x8 tile grid "
                "(lateral_intensity_gini, lateral_intensity_cv), the depth span where the "
                "slice mean is at least 10% of its peak (depth_span_um) and the "
                "intensity-weighted depth centroid and quartile depths from the first "
                f"slice (µm) {report.ADDS_COLUMNS}",
            )(f)
        else:
            f = click.option(
                "--ring",
                is_flag=True,
                help="Each image is one tube cross-section, its mask the wall: per_file.csv "
                "gains outer, lumen and wall area (µm²), diameters and wall thickness (µm), "
                "wall coverage, lumen circularity, concentricity and whether a lumen was "
                f"found {report.ADDS_COLUMNS}",
            )(f)
        where = "the maximum projection over z" if dims == 3 else "the image"
        return click.option(
            "--texture",
            is_flag=True,
            help=f"Network organisation: per_file.csv gains the orientation coherence of "
            f"{where} (0 isotropic, 1 aligned), its dominant orientation (degrees) and the "
            f"mask's mesh size, the typical gap between strands (µm) {report.ADDS_COLUMNS}",
        )(f)

    return apply


def chosen(config: dict) -> dict:
    """The whole-field analysis options of a command's parameters ``config``."""
    return {k: config[k] for k in OPTION_NAMES if k in config}


def field_metrics(
    image: np.ndarray, mask: np.ndarray, meta: dict, opts: dict, valid: np.ndarray | None
) -> dict:
    """The per-file columns of the whole-field analyses in ``opts``, for the
    preprocessed channel ``image`` (2D, or (Z, Y, X)) and its ``mask``. ``valid`` is
    the measured region of a field masked with NaN (`segment.finite_region`), else None:
    --texture and --intensity-morphometry read every voxel, the unmeasured ones filled,
    so they refuse such a field; --ring reads the mask alone, and refuses a tube the
    region, or the image border, cuts (`ring.ring_morphometry`)."""
    if valid is not None:
        for name in ("texture", "intensity_morphometry"):
            if opts.get(name):
                flag = "--" + name.replace("_", "-")
                raise ValueError(
                    f"{flag} reads every voxel of the field, and "
                    f"{np.count_nonzero(~valid) / valid.size:.2%} of them are not a number "
                    f"(a masked, stitched or registered image): crop the image to its measured "
                    f"region, or run without {flag}"
                )
    vs = tuple(float(v) for v in meta["voxel_size_um"])[-image.ndim :]
    out: dict = {}
    if opts.get("texture"):
        plane = image.max(axis=0) if image.ndim == 3 else image
        a = texture.orientation_anisotropy(plane)
        values = (a["coherence"], a["dominant_orientation_deg"], texture.mesh_size(mask, vs))
        out |= dict(zip(report.OPTIONAL_METRICS["texture"], values))
    if opts.get("intensity_morphometry"):
        lateral = morphometry.lateral_homogeneity(image)
        span = morphometry.depth_span(image, vs)
        depth = morphometry.depth_centroid(image, vs)
        values = (
            lateral["lateral_gini"],
            lateral["lateral_cv"],
            span["span_um"],
            *(depth[k] for k in ("z_centroid_um", "z_p25_um", "z_p50_um", "z_p75_um")),
        )
        out |= dict(zip(report.OPTIONAL_METRICS["intensity_morphometry"], values))
    if opts.get("ring"):
        r = ring.ring_morphometry(mask, (vs[-2], vs[-1]), valid=valid)
        values = (*(r[k] for k in _RING_KEYS), int(r["lumen_present"]))
        out |= dict(zip(report.OPTIONAL_METRICS["ring"], values))
    return out


# `ring.ring_morphometry`'s numeric keys, in the order of report.OPTIONAL_METRICS["ring"]
# (lumen_present follows, as 0/1).
_RING_KEYS = (
    "outer_area",
    "lumen_area",
    "wall_area",
    "wall_coverage_frac",
    "outer_diam",
    "inner_diam",
    "wall_thickness_mean",
    "wall_thickness_cv",
    "lumen_circularity",
    "concentricity",
)

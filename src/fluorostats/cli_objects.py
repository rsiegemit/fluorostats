"""The quant commands' opt-in per-object analyses, extending --count-objects.

``--object-shape`` (quant2d), ``--object-spacing``, ``--radial-centre``,
``--exclude-border-objects`` and ``--associate-channel`` (`options` defines them);
`object_analyses` computes their per-file columns (`report.OPTIONAL_METRICS`) and
per-object columns for objects.csv from the counted objects, with the library's
`objects` and `texture` functions. Each implies --count-objects (`counts_objects`).
`object_options` defines --count-objects and the split of touching objects
(--split-min-distance-um, and --split-seeds with its scale: `seeds_spec`), and
`refine_options` the refinement of the split's objects (`refine_of`).
"""

from __future__ import annotations


import click
import numpy as np

from . import objects, point_patterns, report, spatial, spheroid, split_refine, texture

RADIAL_CENTRES = ("off", "image", "objects")
# --object-homogeneity's tiles per side: `spatial.DEFAULT_TILES`, as the methods paper's
# homogeneity analysis used it.
HOMOGENEITY_TILES: int = spatial.DEFAULT_TILES
# The parameter names of these options, as the measure functions take them.
OPTION_NAMES = (
    "object_shape",
    "object_spacing",
    "object_homogeneity",
    "point_pattern",
    "radial_centre",
    "exclude_border_objects",
    "associate_channel",
    "spheroid_geometry",
)


# exception MOD-6: one click option per flag; the options are the interface
def options(dims: int):
    """quant2d's (``dims`` 2) or quant3d's (3; no --object-shape, which is 2D) options."""

    def apply(f):
        f = click.option(
            "--associate-channel",
            type=click.IntRange(min=0),
            default=None,
            help="Channel index of a second structure (e.g. a vascular network), segmented "
            "with the same options: per_file.csv gains how far each object's centre sits "
            "from it (assoc_median_distance_um, assoc_mean_distance_um) and the fraction "
            f"within one voxel of it; implies --count-objects {report.ADDS_COLUMNS}",
        )(f)
        f = click.option(
            "--exclude-border-objects",
            is_flag=True,
            help="Leave out objects touching any image border (in a stack, also the "
            "first and last slice) before counting and measuring them; implies "
            f"--count-objects {report.CHANGES_RESULTS}",
        )(f)
        f = click.option(
            "--radial-centre",
            type=click.Choice(RADIAL_CENTRES),
            default="off",
            show_default=True,
            help="Where objects sit around a centre in the image plane: image (the field "
            "centre) or objects (the centroid of the counted objects); per_file.csv "
            "gains the mean normalised radius, the fraction per radial shell and the "
            "angular uniformity; off = not measured; implies --count-objects "
            f"{report.ADDS_COLUMNS}",
        )(f)
        f = click.option(
            "--object-homogeneity",
            is_flag=True,
            help="How evenly the counted objects' centres spread over the field: "
            f"per_file.csv gains the Gini and CV of their counts in a {HOMOGENEITY_TILES}x"
            f"{HOMOGENEITY_TILES} grid of tiles (0 = even); implies --count-objects "
            f"{report.ADDS_COLUMNS}",
        )(f)
        f = click.option(
            "--point-pattern",
            is_flag=True,
            help="Classical point-pattern statistics of the counted objects' centres in the "
            "image plane: per_file.csv gains Morisita's index and the variance-to-mean ratio "
            f"of their counts in a {point_patterns.QUADRATS}x{point_patterns.QUADRATS} grid, "
            "the gliding-box lacunarity, Ripley's L(r) - r (µm, r a tenth of the shorter side) "
            "and the Clark-Evans ratio over the field's area (point_patterns), each NaN "
            f"below {point_patterns.MIN_POINTS} objects (too few for a pattern); implies "
            f"--count-objects {report.ADDS_COLUMNS}",
        )(f)
        f = click.option(
            "--object-spacing",
            is_flag=True,
            help="Nearest-neighbour spacing of the counted objects: per_file.csv gains "
            "their mean and median nearest-neighbour distance (µm) and the Clark-Evans "
            "index (<1 clustered, 1 random, >1 regular); implies --count-objects "
            f"{report.ADDS_COLUMNS}",
        )(f)
        if dims == 3:
            return click.option(
                "--spheroid-geometry",
                is_flag=True,
                help="Where the counted nuclei sit in a spheroid: its outline is a smoothed "
                "hull of the foreground (closed by a ball whose radius is the larger of the "
                "nuclei's median diameter and their median spacing), each "
                f"nucleus is placed in one of {spheroid.SHELLS} shells by its distance in "
                f"from the outline (core to rim) and one of {spheroid.DEPTH_BANDS} bands by "
                "its depth below the top surface. per_file.csv gains the spheroid's volume and "
                "diameter and the nucleus density in its core and rim shells; objects.csv "
                "every nucleus's volume, centroid, mean intensity, depth, distances to the rim "
                "and the centre, and shell; spheroid_profile.csv the count, volume and density "
                "of every shell and band. Volumes, distances and densities are in µm only for "
                "a stack with a pixel size and z-step (else in pixels, said in a note); "
                f"implies --count-objects {report.ADDS_COLUMNS} {report.NOT_BENCHMARKED}",
            )(f)
        return click.option(
            "--object-shape",
            is_flag=True,
            help="Shape of every counted object: objects.csv gains elongation, "
            "orientation, solidity and axis lengths (µm), per_file.csv their medians and "
            "how aligned the objects are (orientation order); implies --count-objects "
            f"{report.ADDS_COLUMNS}",
        )(f)

    return apply


def chosen(config: dict) -> dict:
    """The per-object analysis options of a command's parameters ``config``."""
    return {k: config[k] for k in OPTION_NAMES if k in config}


# --split-seeds's choices (`objects.SEEDINGS`), and the defaults of --seed-sigma-um and
# --seed-h: mid-range of the candidates the spheroid tuning screens (log 2-4 µm, hmax
# 0.05-0.15), not chosen by it; the dense_nuclei preset carries the tuned values.
SPLIT_SEEDS = tuple(objects.SEEDINGS)
SEED_SIGMA_UM = 3.0
SEED_H = 0.1


def seeds_spec(split_seeds: str, seed_sigma_um: float, seed_h: float) -> str:
    """The `objects.watershed_split` ``seeds`` of --split-seeds and its scale option:
    ``"distance"``, ``"log:<seed_sigma_um>"`` or ``"hmax:<seed_h>"``."""
    value = {objects.DEFAULT_SEEDS: None, "log": seed_sigma_um, "hmax": seed_h}[split_seeds]
    return split_seeds if value is None else f"{split_seeds}:{value!r}"


def object_options(f):
    """quant2d and quant3d's --count-objects, --split-min-distance-um and the split's seeds
    (applied last option first, so they list in reading order)."""
    f = click.option(
        "--seed-h",
        type=click.FloatRange(min=0, min_open=True),
        default=SEED_H,
        show_default=True,
        help="--split-seeds hmax: how far a peak must rise above its saddle to seed an "
        "object, as a fraction of the 1-99th percentile signal range inside the mask "
        f"{report.CHANGES_RESULTS} {report.NOT_BENCHMARKED}",
    )(f)
    f = click.option(
        "--seed-sigma-um",
        type=click.FloatRange(min=0, min_open=True),
        default=SEED_SIGMA_UM,
        show_default=True,
        help="--split-seeds log: the blob scale, about a nucleus radius / 1.7 in 3D (/ 1.4 in "
        "2D), in µm "
        f"(pixels on an uncalibrated image) {report.CHANGES_RESULTS} {report.NOT_BENCHMARKED}",
    )(f)
    f = click.option(
        "--split-seeds",
        type=click.Choice(SPLIT_SEEDS),
        default=objects.DEFAULT_SEEDS,
        show_default=True,
        help="Where the split of touching objects starts each object: distance (the "
        "distance-transform peaks --split-min-distance-um sets), log (one blob per "
        "nucleus, from the intensity's Laplacian of Gaussian at --seed-sigma-um) or hmax "
        "(bright peaks rising --seed-h above their surroundings); log and hmax split dense "
        f"nuclei whose outline has no neck, and imply --count-objects {report.CHANGES_RESULTS}",
    )(f)
    f = click.option(
        "--split-min-distance-um",
        type=click.FloatRange(min=0),
        default=0.0,
        show_default=True,
        help="Split touching objects (e.g. nuclei) by a distance-transform watershed before "
        "counting: about the smallest object radius, in µm; 0 = no splitting; implies "
        f"--count-objects {report.CHANGES_RESULTS}",
    )(f)
    return click.option(
        "--count-objects",
        is_flag=True,
        help="Count the segmented objects (e.g. nuclei): per_file.csv gains n_objects, their "
        "density and median equivalent diameter, and objects.csv lists every object's "
        f"diameter, size and centre {report.ADDS_COLUMNS}",
    )(f)


def refine_options(ndim: int):
    """quant2d and quant3d's refinement of the split's objects (`split_refine.Refine`), each
    off by default; --z-trim for z-stacks (``ndim`` 3) only."""

    def apply(f):
        if ndim == 3:
            f = click.option(
                "--z-trim",
                type=click.FloatRange(min=0, max=1),
                default=0.0,
                show_default=True,
                help="Remove each object's z-planes whose area is under this fraction of its "
                "largest plane's (trims the axial blur above and below a nucleus); 0 = off; "
                f"implies --count-objects {report.CHANGES_RESULTS}",
            )(f)
        f = click.option(
            "--object-opening",
            type=click.Choice(split_refine.OBJECT_OPENINGS),
            default="none",
            show_default=True,
            help="plane: open each object with the one-pixel in-plane cross, removing "
            "one-pixel spurs (never across z); none = off; implies --count-objects "
            f"{report.CHANGES_RESULTS}",
        )(f)
        f = click.option(
            "--split-core-fraction",
            type=click.FloatRange(min=0, max=1),
            default=split_refine.Refine().core_fraction,
            show_default=True,
            help="--split-flood intensity: each object's start is its core, the voxels at "
            "least this fraction of its deepest distance from its own edge (0-1) "
            f"{report.CHANGES_RESULTS}",
        )(f)
        f = click.option(
            "--extent-local-otsu-um",
            type=click.FloatRange(min=0),
            default=0.0,
            show_default=True,
            help="--split-flood intensity: grow the mask, per object, by the voxels above "
            "the Otsu threshold of its bounding box widened by this many µm on each axis "
            f"(pixels on an uncalibrated image); 0 = off {report.CHANGES_RESULTS}",
        )(f)
        return click.option(
            "--split-flood",
            type=click.Choice(split_refine.FLOODS),
            default=objects.DEFAULT_SEEDS,
            show_default=True,
            help="How the split's objects are drawn: distance (as split) or intensity (a "
            "watershed of the signal from each object's core, so cuts follow the dark gap "
            f"between nuclei); intensity implies --count-objects {report.CHANGES_RESULTS}",
        )(f)

    return apply


def refine_of(config: dict) -> split_refine.Refine:
    """The `split_refine.Refine` of a command's parameters ``config`` (a setting it lacks, as
    an older run's record: the default, which refines nothing)."""
    d = split_refine.Refine()
    return split_refine.Refine(
        flood=config.get("split_flood", d.flood),
        extent_um=config.get("extent_local_otsu_um", d.extent_um),
        core_fraction=config.get("split_core_fraction", d.core_fraction),
        opening=config.get("object_opening", d.opening),
        z_trim=config.get("z_trim", d.z_trim),
    )


def splits(split_min_distance_um: float, seeds: str) -> bool:
    """Whether a run splits touching objects: a split distance, or intensity seeds."""
    return split_min_distance_um > 0 or seeds != objects.DEFAULT_SEEDS


def counts_objects(config: dict) -> bool:
    """Whether a run counts objects: --count-objects, a watershed split, a refinement
    that redraws the objects (`split_refine.Refine.active`), or any per-object analysis
    (each implies counting)."""
    opts = chosen(config)
    asked = (
        opts.get("object_shape")
        or opts["object_spacing"]
        or opts.get("object_homogeneity")
        or opts.get("point_pattern")
        or opts["radial_centre"] != "off"
        or opts["exclude_border_objects"]
        or opts["associate_channel"] is not None
        or opts.get("spheroid_geometry")
    )
    split = splits(config["split_min_distance_um"], config["split_seeds"])
    return bool(config["count_objects"] or split or refine_of(config).active or asked)


def object_analyses(
    labels: np.ndarray, meta: dict, assoc_mask, opts: dict, valid: np.ndarray | None = None
) -> dict:
    """The per-file columns (and objects.csv's per-object columns, under
    `report.OBJECT_COLUMNS`) of the per-object analyses in ``opts``, for the counted
    objects ``labels``; ``assoc_mask`` is --associate-channel's mask (or None).
    ``valid`` is the measured region of a field masked with NaN (`segment.finite_region`),
    else None: the analyses that tile or centre on the field take its in-plane region (a
    stack's pixels measured in every slice) rather than the whole field."""
    vs = tuple(float(v) for v in meta["voxel_size_um"])[-labels.ndim :]
    region = np.asarray(valid.all(axis=0)) if valid is not None and valid.ndim == 3 else valid
    centroids = objects.object_centroids(labels)
    out: dict = {}
    if opts.get("object_shape"):
        out |= _shape(labels, vs)
    if opts.get("object_spacing"):
        nn = objects.nearest_neighbor_stats(centroids, vs)
        values = (nn["mean_nn_dist"], nn["median_nn_dist"], nn["clark_evans_R"])
        out |= dict(zip(report.OPTIONAL_METRICS["object_spacing"], values))
    if opts.get("object_homogeneity"):
        h = objects.centroid_homogeneity(centroids, labels.shape, HOMOGENEITY_TILES, region)
        spread = (h["centroid_gini"], h["centroid_cv"])
        out |= dict(zip(report.OPTIONAL_METRICS["object_homogeneity"], spread))
    if opts.get("point_pattern"):
        yx = centroids[:, -2:]
        stats = point_patterns.pattern_statistics(yx, labels.shape[-2:], vs[-2:], valid=region)
        out |= {c: stats[c] for c in report.OPTIONAL_METRICS["point_pattern"]}
    if opts.get("radial_centre", "off") != "off":
        out |= _radial(centroids, labels.shape, vs, opts["radial_centre"], region)
    if assoc_mask is not None:
        a = objects.object_mask_association(centroids, assoc_mask, vs)
        values = (a["median_distance"], a["mean_distance"], a["frac_within"])
        out |= dict(zip(report.OPTIONAL_METRICS["associate_channel"], values))
    return out


def _shape(labels: np.ndarray, vs: tuple[float, ...]) -> dict:
    """--object-shape: `objects.object_shape_metrics` per object (objects.csv), their
    medians and `texture.orientation_order` of their orientations (per_file.csv)."""
    s = objects.object_shape_metrics(labels, (vs[-2], vs[-1]))
    order = texture.orientation_order(s["orientation_deg"])
    values = (
        _median(s["elongation"]),
        _median(s["solidity"]),
        _median(s["major_axis"]),
        _median(s["minor_axis"]),
        order["order"],
        order["mean_orientation_deg"],
    )
    per_object = {
        "elongation": s["elongation"],
        "orientation_deg": s["orientation_deg"],
        "solidity": s["solidity"],
        "major_axis_um": s["major_axis"],
        "minor_axis_um": s["minor_axis"],
    }
    return {
        **dict(zip(report.OPTIONAL_METRICS["object_shape"], values)),
        report.OBJECT_COLUMNS: per_object,
    }


def _field_centre(shape, region: np.ndarray | None) -> np.ndarray:
    """The centre (y, x, in pixels) of the field: of the image, or of its measured region
    ``region`` (`segment.finite_region`) when it has voxels that are not a number. That
    centre is a ValueError when no measured pixel holds it (a frame around a hole)."""
    if region is None:
        return (np.asarray(shape[-2:], float) - 1) / 2
    ys, xs = np.nonzero(region)
    if ys.size:
        centre = np.array([ys.mean(), xs.mean()])
        if region[tuple(np.rint(centre).astype(int))]:
            return centre
    raise ValueError(
        "--radial-centre image takes the centre of the measured region, and that centre is not "
        "a measured pixel (a masked, stitched or registered image): crop the image to its "
        "measured region, or use --radial-centre objects"
    )


def _radial(centroids, shape, vs, centre: str, region: np.ndarray | None) -> dict:
    """--radial-centre: `objects.radial_distribution` and `objects.angular_homogeneity`
    of the objects' (y, x) centres about the field centre (of the measured region ``region``
    of a masked field) or their own centroid, in µm."""
    yx_um = np.asarray(vs[-2:])
    points = centroids[:, -2:] * yx_um
    if centre == "image":
        middle = _field_centre(shape, region) * yx_um
    else:
        middle = points.mean(axis=0) if len(points) else np.zeros(2)
    c = (float(middle[0]), float(middle[1]))
    radial = objects.radial_distribution(points, c, n_bins=report.RADIAL_SHELLS)
    angular = objects.angular_homogeneity(points, c)
    # no object: the shares of 0 objects are not measured (NaN), not 0
    fractions = radial["fractions"] if radial["n"] else np.full(report.RADIAL_SHELLS, np.nan)
    values = (
        radial["mean_norm_radius"],
        radial["r_max"],
        *(float(f) for f in fractions),
        angular["angular_gini"],
        angular["resultant_length"],
        angular["dominant_angle_deg"],
    )
    return dict(zip(report.OPTIONAL_METRICS["radial_centre"], values))


def _median(values: np.ndarray) -> float:
    """The median of the finite values, NaN when there is none."""
    finite = values[np.isfinite(values)]
    return float(np.median(finite)) if finite.size else float("nan")

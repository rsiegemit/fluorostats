"""Per-file measurement for the quant commands: one file in, one row of metrics out.

`measure_volume` (quant3d) and `measure_image` (quant2d) load a file, segment the
measured channel with the command's options and return its row; `quantify_files`
runs one of them over the input files, tagging each row with its condition and
replicate. `counted_objects` is the optional object count (--count-objects, whose
options `cli_objects.object_options` defines) with the per-object analyses of
`cli_objects`; the settings given in µm are `cli_units`', the label images `cli_labels`'; the whole-field ones are `cli_field`'s. `workers_option` is the
``--workers`` every analysis command shares. The commands themselves (options,
output folder, reports) are in `cli`.
"""

from __future__ import annotations

import functools
import os
import sys
from pathlib import Path
from typing import Any

import click
import numpy as np

from . import cli_conditions
from . import cli_field, cli_labels, cli_objects, cli_paths, cli_units, notes, parallel
from . import io as iq_io
from .io_canonical import PLANES, TIME_POINTS_ENV
from .manifest import reading_of_file
from . import domains, metrics_2d, metrics_3d, objects, preprocess, qc, report, segment
from . import skeleton, spatial, spheroid, split_refine


def _workers(ctx, param, value: str) -> int | str:
    """``--workers``: ``"auto"`` or a positive integer."""
    if value == parallel.AUTO:
        return value
    if value.isdigit() and int(value) >= 1:
        return int(value)
    raise click.BadParameter(f"must be a positive integer or {parallel.AUTO!r}, got {value!r}")


# Every analysis command takes the same --workers (resolved by parallel.resolve_workers).
workers_option = click.option(
    "--workers",
    default=parallel.AUTO,
    show_default=True,
    callback=_workers,
    help="Stacks analysed at once, each in its own process: a number, or auto (the CPU "
    "count, the number of stacks and the memory decide); 1 = one after another. "
    "Results do not depend on it",
)

# How a time-lapse is read (`io_canonical.time_points_mode`); "each": every time point
# a sample of its own, for the folder analyses (`each_time_point`).
TIME_POINTS = ("first", "max", "each")
# What the 3D analysis says of a file of one z plane (`cli_quant` reads it back to name a plane sequence).
SINGLE_PLANE = "a single 2D plane, not a z-stack"


def each_time_point(files: list[Path]) -> list[Path]:
    """``files``, a time-lapse among them as each of its time points (`io.Frame`), when
    the run asks for every time point as a sample (--time-points each); else ``files``."""
    if os.environ.get(TIME_POINTS_ENV) != "each":
        return files
    out: list[Path] = []
    for f in files:
        # a time point --conditions named (`cli_conditions.condition_groups`) is one sample
        n = 1 if getattr(f, "frame", None) is not None else iq_io.time_point_count(f)
        s, name = getattr(f, "series", None), getattr(f, "series_name", "")
        out += [f] if n == 1 else [iq_io.Frame(f, frame=t, series=s, series_name=name) for t in range(n)]  # fmt: skip
        if n > 1:
            notes.note(
                f"{f.parent.name}/{f.name}: its {n} time points are {n} samples of one "
                "condition: they are repeated measures of one sample, and the tests treat "
                "them as independent samples (pseudo-replication).",
                "time_points_as_samples",
            )
    return out


def each_series(files: list[Path]) -> list[Path]:
    """``files``, a container among them (an OME-TIFF of several series, a LIF of several
    images, a CZI of several scenes, an ND2 of several positions) as each of its images
    (`io.Frame`), each a sample named by the name the file gives it; said in a note."""
    out: list[Path] = []
    for f in files:
        names = [] if isinstance(f, iq_io.Frame) else iq_io.series_names(f)
        if len(names) < 2:
            out.append(f)
            continue
        out += [iq_io.Frame(f, frame=None, series=i, series_name=n) for i, n in enumerate(names)]
        iq_io.note_series_as_samples(f, len(names))
    return out


# What --planes says it does: a volume command reads unlabelled planes as z-slices
# unless told otherwise; quant2d reads them as channels and refuses z-slices
# (`io_canonical.image_axes`).
PLANES_HELP = (
    "What the planes of a file that does not name them are (a TIFF of a few "
    "unlabelled planes): z-slices of one stack, or channels of one image. Unset: "
    f"z-slices, said in the run's notes {report.CHANGES_RESULTS}"
)
PLANES_HELP_2D = (
    "What the planes of a file that does not name them are (a TIFF of a few "
    "unlabelled planes): channels of one image, or z-slices of one stack, which a 2D "
    "analysis refuses (measure it with quant3d). Unset: channels, said in the run's "
    f"notes {report.CHANGES_RESULTS}"
)


def image_reading_options(f):
    """`reading_options` of quant2d, whose --planes reads unlabelled planes as channels."""
    return reading_options(f, PLANES_HELP_2D)


def reading_options(f, planes_help: str = PLANES_HELP):
    """--time-points, --pixel-size-um and --z-step-um, which every analysis command
    shares: how its files are read (`io.reading`), for the whole run and its worker
    processes. A manifest's own reading fields (`manifest.READING_FIELDS`) stand for the
    options not given, so a saved experiment runs again as it ran. The
    run's notes (`notes.DataNote`) say what they changed."""

    @functools.wraps(f)
    def run(*args, time_points, pixel_size_um, z_step_um, planes, **kwargs):
        if time_points == "each" and "manifest" in kwargs:
            raise click.UsageError(
                "--time-points each is for the folder analyses; in a manifest, give each "
                "stack the time point it measures (time_point, counted from 0)"
            )
        if "manifest" in kwargs:
            ctx = click.get_current_context()
            unset = {
                k: v
                for k, v in reading_of_file(kwargs["manifest"]).items()
                if ctx.get_parameter_source(k) is click.core.ParameterSource.DEFAULT
            }
            time_points = unset.get("time_points", time_points)
            pixel_size_um = unset.get("pixel_size_um", pixel_size_um)
            z_step_um = unset.get("z_step_um", z_step_um)
            planes = unset.get("planes", planes)
        with iq_io.reading(time_points, pixel_size_um, z_step_um, planes):
            return f(*args, **kwargs)

    size = click.FloatRange(min=0, min_open=True)
    options = [
        click.option(
            "--time-points",
            type=click.Choice(TIME_POINTS),
            default="first",
            show_default=True,
            help="A time-lapse file: measure its first time point, the maximum over its "
            "time points voxel by voxel, or (folder analyses) each time point as a sample of "
            "its own; a manifest names one time point per stack (time_point); the run's "
            f"notes say which {report.CHANGES_RESULTS}",
        ),
        click.option(
            "--pixel-size-um",
            type=size,
            default=None,
            help="Pixel size (y and x, µm) for files that do not record one; files that "
            f"do keep theirs. Unset: 1 µm per pixel, said in the run's notes {report.CHANGES_RESULTS}",
        ),
        click.option(
            "--z-step-um",
            type=size,
            default=None,
            help="Z-step (µm) for stacks that do not record one; stacks that do keep "
            f"theirs. Unset: 1 µm, said in the run's notes {report.CHANGES_RESULTS}",
        ),
        click.option(
            "--planes",
            type=click.Choice(PLANES),
            default=None,
            help=planes_help,
        ),
    ]
    for option in reversed(options):
        run = option(run)
    return run


def quantify_files(
    files, condition_from, label, measure, workers: int = 1, paths_from: Path | None = None
) -> tuple[list[dict], list[dict]]:
    """Run ``measure(path) -> dict`` over files, tagging condition + replicate, and with
    ``paths_from`` each file's path under it (``path``, as written; absolute when the file
    lies elsewhere), so files of one name in different folders stay told apart.

    Returns ``(rows, failures)``, in file order. A file that cannot be loaded or
    measured does not stop the batch: it becomes a failure ``{"file", "condition",
    "error"}`` (the exception's type and message) and takes no replicate number.
    ``workers`` files are measured at once (`parallel.map_stacks`; ``measure`` must
    then be picklable, e.g. a `functools.partial` of a module-level function).
    """
    rows: list[dict] = []
    failures: list[dict] = []
    rep_counter = _ReplicateCounter()
    piped = not sys.stdout.isatty()  # no bar on a pipe (the GUI's log): a line per file
    with click.progressbar(length=len(files), label=label) as bar:

        def announce(i: int) -> None:
            bar.update(1)
            if piped:
                report.print_stack_line(
                    cli_conditions.get_condition(files[i], condition_from), files[i].name
                )

        try:
            results = parallel.map_stacks(
                measure_or_error, [(measure, f) for f in files], workers, announce
            )
        except parallel.WorkerLost as e:  # said in words, never a traceback
            raise click.ClickException(str(e)) from e
    for fpath, (metrics, error) in zip(files, results):
        condition = cli_conditions.get_condition(fpath, condition_from)
        if error is not None:
            failures.append(
                {"file": cli_paths.sample_name(fpath), "condition": condition, "error": error}
            )
            continue
        replicate = rep_counter.next(condition)
        name = cli_paths.sample_name(fpath)
        row = {"file": name, "condition": condition, "replicate": replicate, **metrics}
        if paths_from is not None:
            where = Path(fpath)
            under = where.is_relative_to(paths_from)
            row[report.SOURCE_PATH] = str(where.relative_to(paths_from) if under else where)
        rows.append(row)
    return rows, failures


def measure_or_error(measure, fpath) -> tuple[dict | None, str | None]:
    """``(measure(fpath), None)``, or ``(None, why)`` when it raises: a read error (`io.READ_ERRORS`)
    in its own words, as a manifest run says it (`report.measure_or_failure`), any other
    exception, a bug, after its type."""
    try:
        # its notes on the data name the file; a long stack says how far it has got
        with notes.about(Path(fpath)), preprocess.reporting(report.say_progress):
            return measure(fpath), None
    # exception ERR-1: one unreadable file must not abort the batch; every
    # failure is named on the console and in failures.csv, and the command
    # exits 1 (cli_quant.finish).
    except Exception as e:
        why = str(e).removeprefix(f"{Path(fpath).name}: ")
        return None, why if isinstance(e, iq_io.READ_ERRORS) else f"{type(e).__name__}: {why}"


def segment_whole(
    img,
    *,
    sigma,
    bg_radius,
    threshold,
    threshold_scale,
    min_size,
    opening="ball",
    channel_is_labels=False,
    attenuation_correction="none",
    local_block_um=0.0,
    voxel_size_um=None,
    bg_radius_um=0.0,
    min_size_um3=0.0,
    min_size_um2=0.0,
    noise_guard=False,
):
    """The CLI's options mapped onto `segment.segment_channel`: the segmentation
    quant2d, quant3d and render run (quant2d's --opening is disk, a 1-pixel disk, or none;
    it has no --attenuation-correction, for z-stacks only). ``voxel_size_um`` is the image's,
    which turns --local-block-um, --bg-radius-um and --min-size-um3 / --min-size-um2
    (`cli_units.min_size_voxels`) into voxels (an uncalibrated image's default of
    1 µm: pixels). A channel with one value everywhere is
    refused (nothing to segment). Voxels that are not a number (a masked, stitched or
    registered field) are left out: the threshold is found from the others, they are
    never foreground, and the run's notes say so (the fractions that count only the
    measured voxels take the same region from `segment.finite_region`). A channel of two
    values is a mask already: the higher value is foreground, as given, and so is a label
    image's every id when ``channel_is_labels`` says it is one (`qc.read_as_mask`).
    With ``noise_guard``, a threshold in the image's noise is raised to its noise floor
    (`segment.noise_guarded`), and the run's notes say so.
    Returns ``(preprocessed image, mask, threshold mask)``: the mask is the threshold's
    (`segment_whole`'s third) with the objects under the size limit removed."""
    if (valid := segment.finite_region(img)) is not None:
        if not (measured := int(np.count_nonzero(valid))):
            raise ValueError("no contrast: no voxel holds a number, so there is nothing to segment")
        if measured < segment.MIN_MEASURED:
            raise ValueError(
                f"the measured region is too small: {measured} of the {img.size} "
                f"{'pixels' if img.ndim == 2 else 'voxels'} hold a number, and a threshold needs "
                f"at least {segment.MIN_MEASURED}; check the image's mask or registration, or "
                "measure a larger field"
            )
        img = np.where(valid, img, img[valid].min())
        notes.note(
            f"{np.count_nonzero(~valid) / img.size:.2%} of the voxels are not a number; the "
            "threshold was found from the others, and they are left out of the area and "
            "volume fractions and of the coverage uniformity (not foreground, not counted).",
            "nan",
        )
    if img.min() == img.max():
        raise ValueError(
            f"no contrast: every voxel holds {img.flat[0]:g}, so there is nothing to segment"
        )
    given = qc.read_as_mask(img, valid, channel_is_labels=channel_is_labels)
    if given is not None:  # already a segmentation: as given
        return img.astype(np.float64), given, given
    img, whole = segment.segment_channel(
        img,
        method=threshold,
        min_size=0,
        threshold_scale=threshold_scale,
        sigma=sigma,
        bg_radius=bg_radius,
        opening=opening,
        valid=valid,
        attenuation_correction=None if attenuation_correction == "none" else attenuation_correction,
        local_block_um=local_block_um,
        voxel_size_um=voxel_size_um,
        bg_radius_um=bg_radius_um,
    )
    min_size = cli_units.min_size_voxels(min_size, min_size_um3 or min_size_um2, voxel_size_um)
    if noise_guard:
        whole = _guard_noise(img, whole, min_size, valid)
    mask = segment.remove_small(whole, min_size)  # as `segment.binarize` does last
    cli_units.note_size_limit(whole, mask, min_size, img.ndim, min_size_um3 or min_size_um2)
    return img, mask, whole


def _guard_noise(img: np.ndarray, whole: np.ndarray, min_size: int, valid) -> np.ndarray:
    """``whole`` with `segment.noise_guarded` applied, noted (``noise_guard``) when it acted."""
    guarded, found = segment.noise_guarded(img, whole, min_size, valid)
    if found is not None:
        kept = int(np.count_nonzero(guarded)) / int(np.count_nonzero(whole))
        fields: dict[str, Any] = {k: round(v, 4) for k, v in found.items()}
        notes.note(
            f"the threshold ({found['threshold']:.4g}) lay in the image's noise (median "
            f"{found['median']:.4g}, pixel noise {found['noise_sigma']:.3g}) and cut the field "
            f"into {found['pieces']:.1f} times more pieces than objects of the size limit could "
            f"fill it with, so it was raised to the median plus {found['floor_sigmas']:g} times "
            f"the noise ({found['floor']:.4g}), the lowest such level at which they could all "
            f"be objects; that kept {kept:.1%} of the signal.",
            "noise_guard",
            **fields,
            kept=round(kept, 4),
        )
    return guarded


def segment_with_options(img, **options):
    """`segment_whole`'s ``(preprocessed image, mask)``."""
    img, mask, _ = segment_whole(img, **options)
    return img, mask


def measure_volume(
    fpath,
    *,
    ch_override,
    no_skeleton,
    prune,
    min_branch_length,
    overlay_dir,
    input_root,
    count_objects=False,
    split_min_distance_um=0.0,
    split_seeds="distance",
    refine=split_refine.Refine(),
    analyses=None,
    tile_grid=spatial.DEFAULT_GRID,
    tile_reducer="mean",
    densities=False,
    labels_dir=None,
    downsample_xy=1,
    **seg,
) -> dict:
    """quant3d's per-file metrics (volume fraction, connectivity, skeleton, coverage;
    with ``count_objects``, `counted_objects`'s too; ``analyses``: the opt-in
    `cli_objects` and `cli_field` options; ``tile_grid``, ``tile_reducer`` and
    ``densities`` as in `measure_loaded_volume`), measured on the volume pooled by
    ``downsample_xy`` (`pooled_volume`; 1 = as loaded). With ``labels_dir``, its
    objects are saved there too (`cli_labels.save_labels`), on the measured grid."""
    analyses = analyses or {}
    with notes.quiet(qc.NAN_NOTE):  # `segment_with_options` says it
        loaded = iq_io.load_volume(fpath)
    arr, meta = pooled_volume(*loaded, downsample_xy)
    metrics, vol, mask, valid, threshold_mask = measure_loaded_volume(
        arr,
        meta,
        ch_override=ch_override,
        no_skeleton=no_skeleton,
        prune=prune,
        min_branch_length=min_branch_length,
        tile_grid=tile_grid,
        tile_reducer=tile_reducer,
        densities=densities,
        split_um=cli_units.um_split_settings(split_min_distance_um, split_seeds, refine)
        if count_objects or labels_dir
        else None,
        **seg,
    )
    if overlay_dir is not None:
        qc.overlay_3d(vol, mask, cli_paths.overlay_path(fpath, input_root, overlay_dir))
    found = _objects_if(
        count_objects or labels_dir,
        mask,
        meta,
        split_min_distance_um,
        seg,
        analyses,
        split_seeds,
        vol,
        refine,
        threshold_mask,
    )
    if labels_dir is not None:
        whole = (slice(None),) * mask.ndim
        path = cli_labels.labels_path(fpath, input_root, labels_dir)
        cli_labels.save_labels(found[0], mask.shape, whole, path, meta)
    counted = counted_objects(arr, mask, meta, seg, analyses, found, valid) if count_objects else {}
    if analyses.get("spheroid_geometry"):
        ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], ch_override)
        geo = spheroid.geometry(found[0], mask, meta, arr[ch])
        per_object = {report.OBJECT_COLUMNS: geo.pop(spheroid.OBJECTS)}
        counted = with_object_columns(counted, {**geo, **per_object})
    return {**metrics, **counted, **cli_field.field_metrics(vol, mask, meta, analyses, valid)}


def with_object_columns(counted: dict, more: dict) -> dict:
    """``counted`` with ``more``'s columns, the per-object columns of both kept
    (`report.OBJECT_COLUMNS`)."""
    columns = {**counted.get(report.OBJECT_COLUMNS, {}), **more.get(report.OBJECT_COLUMNS, {})}
    return {**counted, **more, report.OBJECT_COLUMNS: columns}


def pooled_volume(arr: np.ndarray, meta: dict, factor: int) -> tuple[np.ndarray, dict]:
    """A (C, Z, Y, X) volume with every channel mean-pooled ``factor`` x ``factor`` in Y
    and X (`domains.downsample_xy`: float32, a remainder cropped), and its metadata with
    the voxel size scaled to match and ``downsample_xy`` recorded; unchanged for 1."""
    if factor == 1:
        return arr, meta
    pooled = np.stack([domains.downsample_xy(channel, factor) for channel in arr])
    vz, vy, vx = (float(v) for v in meta["voxel_size_um"])
    return pooled, {
        **meta,
        "voxel_size_um": (vz, vy * factor, vx * factor),
        "downsample_xy": factor,
    }


def measure_loaded_volume(
    arr,
    meta,
    *,
    ch_override,
    no_skeleton,
    prune,
    min_branch_length,
    tile_grid=spatial.DEFAULT_GRID,
    tile_reducer="mean",
    densities=False,
    split_um=None,
    **seg,
) -> tuple[dict, np.ndarray, np.ndarray, np.ndarray | None, np.ndarray]:
    """quant3d's metrics for an already-loaded (C, Z, Y, X) volume, plus the
    preprocessed channel, its mask and its measured region (`segment.finite_region`,
    None when every voxel holds a number): the code path both ``quant3d`` and the GUI
    preview run, so a preview is exactly what the run measures. Coverage uniformity
    uses ``tile_grid`` tiles reduced by ``tile_reducer``
    (`spatial.coverage_heterogeneity`); ``densities`` appends
    `metrics_3d.normalise_skeleton_metrics`'s densities over the measured volume;
    ``split_um``, the object split's settings in µm (`cli_units.um_split_settings`), is noted with
    the segmentation's (`cli_units.note_um_in_pixels`). A volume of one z-slice (a 2D image) is a
    ValueError."""
    if arr.shape[1] == 1:
        raise ValueError(
            f"{SINGLE_PLANE}: the 3D analysis measures z-stacks "
            "(measure 2D images with the 2D analysis, quant2d)"
        )
    voxel_size = meta["voxel_size_um"]
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], ch_override)
    cli_units.note_um_in_pixels(meta, {**seg, **(split_um or {})})
    vol, mask, whole = segment_whole(arr[ch], voxel_size_um=voxel_size, **seg)
    valid = segment.finite_region(arr[ch])

    # --no-skeleton: same keys as skeleton_metrics() so the CSV keeps its shape, but
    # NaN (not measured) rather than 0 (measured, nothing there), so skipped
    # metrics are left out of plots and statistics instead of entering as zeros.
    skel = dict(skeleton.UNMEASURED_METRICS)
    if not no_skeleton:
        skel = skeleton.skeleton_metrics(
            mask, voxel_size_um=voxel_size, prune=prune, min_branch_length_um=min_branch_length
        )
    metrics = {
        "shape": str(arr.shape),
        "voxel_size_um": str(voxel_size),
        "voxel_size_source": meta.get("voxel_size_source", ""),
        "channel_used": preprocess.measured_channel(ch, meta["channel_names"]),
        "volume_fraction": metrics_3d.volume_fraction(mask, valid),
        **metrics_3d.connectivity_metrics(mask),
        **skel,
        **spatial.coverage_heterogeneity(mask, tile_grid, tile_reducer, valid),
    }
    if densities:
        metrics = metrics_3d.normalise_skeleton_metrics(metrics, mask.shape, voxel_size, valid)
    return metrics, vol, mask, valid, whole


def measure_image(
    fpath,
    *,
    ch_override,
    auto_crop,
    overlay_dir,
    input_root,
    count_objects=False,
    split_min_distance_um=0.0,
    split_seeds="distance",
    refine=split_refine.Refine(),
    analyses=None,
    tile_grid=spatial.DEFAULT_GRID,
    tile_reducer="mean",
    labels_dir=None,
    **seg,
) -> dict:
    """quant2d's per-file metrics (area fraction, clusters, coverage uniformity over
    ``tile_grid`` tiles reduced by ``tile_reducer``; with ``count_objects``,
    `counted_objects`'s too; ``analyses``: the opt-in `cli_objects` and `cli_field`
    options). With ``labels_dir``, its objects are saved there too, at the image's
    size before any auto-crop (`cli_labels.save_labels`)."""
    analyses = analyses or {}
    with notes.quiet(qc.NAN_NOTE):  # `segment_with_options` says it
        arr, meta = iq_io.load_image(fpath)
    full_shape = arr.shape[1:]
    crop_box = ""
    window: tuple[slice, ...] = (slice(None), slice(None))
    if auto_crop:  # crop microscope borders before channel selection
        arr, (y0, y1, x0, x1) = preprocess.auto_crop(arr)
        crop_box = f"[{y0}:{y1}, {x0}:{x1}]"
        window = (slice(y0, y1), slice(x0, x1))
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], ch_override)
    split = cli_units.um_split_settings(split_min_distance_um, split_seeds, refine)
    cli_units.note_um_in_pixels(meta, {**seg, **(split if count_objects or labels_dir else {})})
    img, mask, whole = segment_whole(arr[ch], voxel_size_um=meta["voxel_size_um"], **seg)
    valid = segment.finite_region(arr[ch])
    if overlay_dir is not None:
        qc.overlay_2d(img, mask, cli_paths.overlay_path(fpath, input_root, overlay_dir))
    found = _objects_if(
        count_objects or labels_dir,
        mask,
        meta,
        split_min_distance_um,
        seg,
        analyses,
        split_seeds,
        img,
        refine,
        whole,
    )
    if labels_dir is not None:
        path = cli_labels.labels_path(fpath, input_root, labels_dir)
        cli_labels.save_labels(found[0], full_shape, window, path, meta)
    counted = counted_objects(arr, mask, meta, seg, analyses, found, valid) if count_objects else {}
    return {
        "shape": str(arr.shape),
        "voxel_size_um": str(meta["voxel_size_um"]),
        "voxel_size_source": meta.get("voxel_size_source", ""),
        "auto_crop_box": crop_box,
        "channel_used": preprocess.measured_channel(ch, meta["channel_names"]),
        **metrics_2d.coverage_metrics(mask, voxel_size_um=meta["voxel_size_um"], valid=valid),
        **spatial.coverage_heterogeneity(mask, tile_grid, tile_reducer, valid),
        **counted,
        **cli_field.field_metrics(img, mask, meta, analyses, valid),
    }


def _objects_if(
    wanted, mask, meta, split_min_distance_um, seg, analyses, seeds, image, refine, whole
):
    """`object_labels` of ``mask`` (cut from ``image``, the threshold's mask ``whole``) with a
    run's options when ``wanted``, else None."""
    if not wanted:
        return None
    exclude = analyses.get("exclude_border_objects", False)
    size_um = seg.get("min_size_um3", 0.0) or seg.get("min_size_um2", 0.0)
    size = cli_units.min_size_voxels(seg["min_size"], size_um, meta["voxel_size_um"])
    return object_labels(
        mask,
        meta,
        split_min_distance_um,
        size,
        exclude,
        seeds=seeds,
        image=image,
        refine=refine,
        threshold_mask=whole,
    )


def counted_objects(arr, mask, meta, seg, analyses, found, valid) -> dict:
    """The object count (`object_metrics`, its density over the measured region
    ``valid``: `segment.finite_region`) of ``mask``'s objects ``found`` (``(labels, n)``
    of `object_labels`), with the per-object analyses ``analyses`` asks for
    (`cli_objects`): for --associate-channel, that channel of ``arr`` segmented with
    ``seg`` as the measured one."""
    labels, n = found
    assoc = analyses.get("associate_channel")
    if assoc is not None:
        c = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], assoc)
        assoc = segment_with_options(arr[c], voxel_size_um=meta["voxel_size_um"], **seg)[1]
    return with_object_columns(
        object_metrics(mask, meta, labels, n, valid),
        cli_objects.object_analyses(labels, meta, assoc, analyses, valid),
    )


def object_labels(
    mask,
    meta,
    split_min_distance_um,
    min_size,
    exclude_border=False,
    *,
    seeds="distance",
    image=None,
    refine=split_refine.Refine(),
    threshold_mask=None,
) -> tuple[np.ndarray, int]:
    """The quant commands' objects: the mask's connected components
    (`objects.label_3d`), touching ones split first by `objects.watershed_split` when
    ``split_min_distance_um`` > 0 or ``seeds`` (its spec, `cli_objects.seeds_spec`) seeds from the
    ``image`` the mask was cut from (in µm: the voxel size is its sampling; fragments
    below ``min_size`` dropped), then refined as ``refine`` says (`split_refine.refine`:
    nothing by default; its extent and unseeded parts read ``threshold_mask``, the mask before
    the size limit, when given, else ``mask``), and with ``exclude_border`` those touching a border left out
    (`objects.clear_border_labels`). Returns ``(labels, n)``."""
    vs = tuple(float(v) for v in meta["voxel_size_um"])
    if cli_objects.splits(split_min_distance_um, seeds):
        labels, n = objects.watershed_split(
            mask,
            min_size=min_size,
            min_distance=split_min_distance_um,
            sampling=vs,
            seeds=seeds,
            image=image,
        )
    else:
        labels, n = objects.label_3d(mask)
    if refine.active:
        whole = mask if threshold_mask is None else threshold_mask
        labels, n = split_refine.refine(labels, whole, image, vs[-mask.ndim :], refine, min_size)
    _note_specks(labels, n, min_size)
    if exclude_border:
        labels, n = objects.clear_border_labels(labels)
    return labels, n


# More than this share of the objects under twice the size limit: noise taken for signal, likely.
SPECK_SHARE = 0.5


def _note_specks(labels: np.ndarray, n: int, min_size: int) -> None:
    """Note (``near_size_limit``) when more than `SPECK_SHARE` of the ``n`` objects ``labels``
    are under twice the size limit ``min_size`` (voxels): specks of noise more likely than
    objects, as when a threshold lands in a mostly empty field's noise."""
    if n == 0 or min_size <= 0:
        return
    sizes = segment.label_sizes(labels, int(labels.max()))[1:]
    sizes = sizes[sizes > 0]
    share = float(np.mean(sizes < 2 * min_size))
    if share <= SPECK_SHARE:
        return
    unit = "voxels" if labels.ndim == 3 else "px"
    notes.note(
        f"{share:.0%} of the {sizes.size} objects are under twice the size limit "
        f"({2 * min_size} {unit}): they are likely specks of noise rather than objects (a "
        "threshold in the noise of a mostly empty field); check the overlays, and raise the "
        "threshold or the size limit if so.",
        "near_size_limit",
        share=round(share, 3),
        n_objects=int(sizes.size),
        limit_voxels=int(min_size),
    )


def object_metrics(mask, meta, labels, n, valid=None) -> dict:
    """The quant commands' object count (--count-objects) of ``mask``'s ``n``
    objects ``labels`` (`object_labels`): their number, density over the field (per
    mm² for a 2D mask, mm³ for 3D; of the measured region ``valid``, `segment.finite_region`,
    when the field has voxels that are not a number) and median equivalent diameter
    (`objects.equivalent_diameters_um`), plus every object's diameter under
    `report.OBJECT_DIAMETERS` and its size and centre under `report.OBJECT_COLUMNS`
    (`object_places`) for objects.csv."""
    vs = tuple(float(v) for v in meta["voxel_size_um"])
    diameters = objects.equivalent_diameters_um(labels, vs)
    if mask.ndim == 3:
        zyx = (vs[0], vs[1], vs[2])
        density = {"object_density_per_mm3": metrics_3d.density_per_mm3(n, mask.shape, zyx, valid)}
    else:
        density = {"object_density_per_mm2": metrics_3d.density_per_mm2(n, mask.shape, vs, valid)}
    return {
        "n_objects": n,
        **density,
        "median_eq_diameter_um": float(np.median(diameters)) if n else float("nan"),
        report.OBJECT_DIAMETERS: diameters,
        report.OBJECT_COLUMNS: object_places(labels, vs),
    }


def object_places(labels, voxel_size_um) -> dict:
    """Each object's size (``volume_um3``; ``area_um2`` for a 2D image) and centre in µm
    (``centroid_z_um`` for 3D, ``centroid_y_um``, ``centroid_x_um``), in label order as
    `objects.equivalent_diameters_um` gives the diameters: what the viewer's hover says of an
    object, so objects.csv can chart them."""
    sizes = objects.object_volumes_voxels(labels) * float(np.prod(voxel_size_um))
    axes = ("centroid_z_um", "centroid_y_um", "centroid_x_um")[-labels.ndim :]
    centres = objects.object_centroids(labels) * np.asarray(voxel_size_um, float)[-labels.ndim :]
    size = "volume_um3" if labels.ndim == 3 else "area_um2"
    return {size: sizes, **{a: centres[:, k] for k, a in enumerate(axes)}}


class _ReplicateCounter:
    """Auto-assign replicate IDs per condition."""

    def __init__(self):
        self._counts: dict[str, int] = {}

    def next(self, condition: str) -> int:
        self._counts[condition] = self._counts.get(condition, 0) + 1
        return self._counts[condition]

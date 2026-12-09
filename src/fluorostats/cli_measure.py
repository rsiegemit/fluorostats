"""Per-file measurement for the quant commands: one file in, one row of metrics out.

`measure_volume` (quant3d) and `measure_image` (quant2d) load a file, segment the
measured channel with the command's options and return its row; `quantify_files`
runs one of them over the input files, tagging each row with its condition and
replicate. The commands themselves (options, output folder, reports) are in `cli`;
`workers_option` is the ``--workers`` every analysis command shares.
"""

from __future__ import annotations

import click
import numpy as np

from . import cli_paths, parallel
from . import io as iq_io
from . import metrics_2d, metrics_3d, preprocess, qc, segment, skeleton, spatial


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


def quantify_files(
    files, condition_from, label, measure, workers: int = 1
) -> tuple[list[dict], list[dict]]:
    """Run ``measure(path) -> dict`` over files, tagging condition + replicate.

    Returns ``(rows, failures)``, in file order. A file that cannot be loaded or
    measured does not stop the batch: it becomes a failure ``{"file", "condition",
    "error"}`` (the exception's type and message) and takes no replicate number.
    ``workers`` files are measured at once (`parallel.map_stacks`; ``measure`` must
    then be picklable, e.g. a `functools.partial` of a module-level function).
    """
    rows: list[dict] = []
    failures: list[dict] = []
    rep_counter = _ReplicateCounter()
    with click.progressbar(length=len(files), label=label) as bar:
        results = parallel.map_stacks(
            measure_or_error, [(measure, f) for f in files], workers, lambda i: bar.update(1)
        )
    for fpath, (metrics, error) in zip(files, results):
        condition = cli_paths.get_condition(fpath, condition_from)
        if error is not None:
            failures.append({"file": fpath.name, "condition": condition, "error": error})
            continue
        replicate = rep_counter.next(condition)
        rows.append({"file": fpath.name, "condition": condition, "replicate": replicate, **metrics})
    return rows, failures


def measure_or_error(measure, fpath) -> tuple[dict | None, str | None]:
    """``(measure(fpath), None)``, or ``(None, "<type>: <message>")`` when it raises."""
    try:
        return measure(fpath), None
    # exception ERR-1: one unreadable file must not abort the batch; every
    # failure is named on the console and in failures.csv, and the command
    # exits 1 (cli._finish).
    except Exception as e:
        return None, f"{type(e).__name__}: {e}"


def _segment(img, *, sigma, bg_radius, threshold, threshold_scale, min_size, opening="ball"):
    """The CLI's options mapped onto `segment.segment_channel` (quant2d has no
    --opening: its 2D opening is disk(1) for every choice but "none")."""
    return segment.segment_channel(
        img,
        method=threshold,
        min_size=min_size,
        threshold_scale=threshold_scale,
        sigma=sigma,
        bg_radius=bg_radius,
        opening=opening,
    )


def measure_volume(
    fpath, *, ch_override, no_skeleton, prune, min_branch_length, overlay_dir, input_root, **seg
) -> dict:
    """quant3d's per-file metrics (volume fraction, connectivity, skeleton, coverage)."""
    arr, meta = iq_io.load_volume(fpath)
    metrics, vol, mask = measure_loaded_volume(
        arr,
        meta,
        ch_override=ch_override,
        no_skeleton=no_skeleton,
        prune=prune,
        min_branch_length=min_branch_length,
        **seg,
    )
    if overlay_dir is not None:
        qc.overlay_3d(vol, mask, cli_paths.overlay_path(fpath, input_root, overlay_dir))
    return metrics


def measure_loaded_volume(
    arr, meta, *, ch_override, no_skeleton, prune, min_branch_length, **seg
) -> tuple[dict, np.ndarray, np.ndarray]:
    """quant3d's metrics for an already-loaded (C, Z, Y, X) volume, plus the
    preprocessed channel and its mask: the code path both ``quant3d`` and the GUI
    preview run, so a preview is exactly what the run measures."""
    voxel_size = meta["voxel_size_um"]
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], ch_override)
    vol, mask = _segment(arr[ch], **seg)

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
        "channel_used": _channel_label(ch, meta["channel_names"]),
        "volume_fraction": metrics_3d.volume_fraction(mask),
        **metrics_3d.connectivity_metrics(mask),
        **skel,
        **spatial.coverage_heterogeneity(mask),
    }
    return metrics, vol, mask


def measure_image(fpath, *, ch_override, auto_crop, overlay_dir, input_root, **seg) -> dict:
    """quant2d's per-file metrics (area fraction, clusters, coverage uniformity)."""
    arr, meta = iq_io.load_image(fpath)
    crop_box = ""
    if auto_crop:  # crop microscope borders before channel selection
        arr, (y0, y1, x0, x1) = preprocess.auto_crop(arr)
        crop_box = f"[{y0}:{y1}, {x0}:{x1}]"
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], ch_override)
    img, mask = _segment(arr[ch], **seg)
    if overlay_dir is not None:
        qc.overlay_2d(img, mask, cli_paths.overlay_path(fpath, input_root, overlay_dir))
    return {
        "shape": str(arr.shape),
        "voxel_size_um": str(meta["voxel_size_um"]),
        "voxel_size_source": meta.get("voxel_size_source", ""),
        "auto_crop_box": crop_box,
        "channel_used": _channel_label(ch, meta["channel_names"]),
        **metrics_2d.coverage_metrics(mask, voxel_size_um=meta["voxel_size_um"]),
        **spatial.coverage_heterogeneity(mask),
    }


def _channel_label(index: int, names: list[str]) -> str:
    """The measured channel as ``"<index> (<name>)"`` for the per-file record."""
    return f"{index} ({names[index]})" if index < len(names) else str(index)


class _ReplicateCounter:
    """Auto-assign replicate IDs per condition."""

    def __init__(self):
        self._counts: dict[str, int] = {}

    def next(self, condition: str) -> int:
        self._counts[condition] = self._counts.get(condition, 0) + 1
        return self._counts[condition]

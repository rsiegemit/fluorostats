"""--save-labels: each file's objects as a calibrated label image under the output folder.

16-bit, or 32-bit past 65,535 objects (`write_label_tiff`).
"""

from __future__ import annotations

from pathlib import Path

import click
import numpy as np
import tifffile

from . import cli_paths
from . import report


# A TIFF's resolution unit of a 32-bit label image (ImageJ's format holds none).
UM_PER_CM = 1e4


# Where --save-labels writes each file's objects, under the output folder.


def save_labels_option(f):
    """quant2d and quant3d's --save-labels."""
    return click.option(
        "--save-labels",
        is_flag=True,
        help=f"Save each file's objects as a label image, {report.LABELS_DIR}/<subfolder>/<name>.tif "
        "(0 = background, each object its own number: the objects --count-objects counts, "
        "else the mask's connected objects; when the file records every axis's size, a "
        "16-bit TIFF with the pixel size as its resolution and the z-step as ImageJ's spacing, "
        "or a 32-bit OME-TIFF with PhysicalSizeX, PhysicalSizeY and PhysicalSizeZ past 65,535 "
        "objects), e.g. to score them against a ground truth "
        "with `fluorostats validate --batch`. Results do not change",
    )(f)


def labels_path(fpath: Path, input_root: Path, labels_dir: Path) -> Path:
    """Where ``fpath``'s label image goes: its subfolder under the input root mirrored
    under ``labels_dir``, so same-named files of two conditions stay apart."""
    return labels_dir / fpath.relative_to(input_root).parent / f"{cli_paths.sample_stem(fpath)}.tif"


def save_labels(
    labels: np.ndarray, shape, window: tuple[slice, ...], path: Path, meta: dict | None = None
) -> None:
    """Write ``labels`` (the field at ``window`` of an image of ``shape``, e.g. what
    auto-crop kept) as a ``shape`` label image at ``path`` (`write_label_tiff`), with the
    voxel size of the file's ``meta`` when the file gives every axis one."""
    full = np.zeros(shape, labels.dtype)
    full[window] = labels
    path.parent.mkdir(parents=True, exist_ok=True)
    write_label_tiff(path, full, label_calibration(meta))


def label_calibration(meta: dict | None) -> tuple[float, ...] | None:
    """The voxel size a label image of ``meta``'s file is saved with: None (no calibration
    tags) when the file leaves an axis without a size (`report.missing_axes`)."""
    if meta is None or report.missing_axes(meta.get("voxel_size_source")):
        return None
    return tuple(float(v) for v in meta["voxel_size_um"])


def write_label_tiff(target, labels: np.ndarray, voxel_size_um: tuple[float, ...] | None) -> None:
    """Write the 2D or 3D ``labels`` as a label image to ``target`` (a path or a binary
    file): 16-bit, 32-bit past 65,535 objects, its axes named so that a stack reads back as
    slices (grey levels: a stack of 3 or 4 slices is otherwise stored as one RGB(A) image),
    and with ``voxel_size_um`` ((z,) y, x) its calibration as ImageJ reads it (pixels per
    µm in x and y, the z-step as the spacing; past 65,535 objects as OME-TIFF, every axis's
    PhysicalSize). Without one, no calibration is written."""
    dtype = np.uint16 if labels.max(initial=0) <= np.iinfo(np.uint16).max else np.uint32
    data = labels.astype(dtype, copy=False)
    axes = "ZYX" if data.ndim == 3 else "YX"
    if voxel_size_um is None:
        tifffile.imwrite(target, data, photometric="minisblack", metadata={"axes": axes})
        return
    vy, vx = voxel_size_um[-2:]
    extra = {"spacing": voxel_size_um[0]} if data.ndim == 3 else {}
    if dtype == np.uint16:
        tifffile.imwrite(
            target,
            data,
            imagej=True,
            resolution=(1 / vx, 1 / vy),
            metadata={"axes": axes, "unit": "um", **extra},
        )
        return
    # ImageJ's format holds no 32-bit integers, and a TIFF's resolution no z-step: OME-TIFF
    # names every axis's size (the TIFF's own resolution, per cm, as well for other readers)
    sizes = dict(zip(axes, voxel_size_um[-data.ndim :]))
    physical: dict[str, float | str] = {f"PhysicalSize{a}": float(v) for a, v in sizes.items()}
    physical |= {f"PhysicalSize{a}Unit": "µm" for a in sizes}
    tifffile.imwrite(
        target,
        data,
        ome=True,
        photometric="minisblack",
        resolution=(UM_PER_CM / vx, UM_PER_CM / vy),
        resolutionunit="CENTIMETER",
        metadata={"axes": axes, **physical},
    )

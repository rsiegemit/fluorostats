"""Universal microscopy file loaders with auto-detection.

Supported formats:
  Core (always available):
    .tif, .tiff     — TIFF / OME-TIFF (via tifffile)
    .png, .jpg, .jpeg, .bmp — standard images (via imageio)
    .npy            — NumPy arrays

  Optional (install extras):
    .oib, .oif      — Olympus FluoView     (pip install oiffile)
    .czi            — Zeiss ZEN             (pip install czifile)
    .nd2            — Nikon NIS-Elements    (pip install nd2)
    .lif            — Leica LAS X          (pip install readlif)

All loaders return (array, metadata_dict) where array is canonicalized to:
  - 3D volumes: (C, Z, Y, X)
  - 2D images:  (C, Y, X)
with channel axis always present (C=1 if single-channel).

Metadata dict carries:
  - voxel_size_um: tuple of floats (z, y, x) for 3D or (y, x) for 2D
  - voxel_size_source: str — where each axis's size came from (e.g. "z:file,y:default,x:default")
  - channel_names: list[str]
  - format: str — detected file format

This module is the entry point and the format registry; the per-format readers
live in ``io_tiff`` and ``io_vendors`` and the array layout rules in ``io_canonical``.
"""

from __future__ import annotations

import contextlib
import functools
import math
import os
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, TypeVar, cast

import imageio.v3 as iio
import numpy as np
import tifffile

from . import io_tiff, io_vendors, keyence, notes
from .io_canonical import (
    NOT_2D,
    PLANES_ENV,
    TIME_POINTS_ENV,
    canonicalize_image,
    canonicalize_volume,
    time_points,
)
from .io_vendors import READER_EXTRAS

T = TypeVar("T")

# What a failed read raises: a malformed or truncated file, an unreadable path, or a
# missing reader extra. tifffile's TiffFileError is a ValueError only in recent
# releases (2025.5.10, the last for Python 3.10, derives it from Exception).
READ_ERRORS: tuple[type[Exception], ...] = (
    ValueError,
    OSError,
    ImportError,
    tifffile.TiffFileError,
)


def _record_calibration(meta: dict, axes: str, path: Path, planes: int | None = None) -> None:
    """Record which voxel axes came from the file and warn about defaulted ones.

    Loaders note the axes they read in ``meta["_read_axes"]``; every other axis
    of ``voxel_size_um`` is the 1.0 µm placeholder. Sets ``voxel_size_source``
    (e.g. ``"z:file,y:default,x:default"``) and warns when any axis defaulted,
    because calibrated lengths, areas, volumes and densities along it are then
    in pixel units. Values in ``voxel_size_um`` are not changed. A loader that
    took an axis from the file with a caveat (e.g. an unknown length unit)
    names it in ``meta["_axis_source"]`` ({axis: source}) and warns itself.
    """
    read = meta.pop("_read_axes", set())
    noted = meta.pop("_axis_source", {})
    missing = [a for a in axes if a not in read and a not in noted]
    given = {a: v for a, v in given_voxel_size().items() if a in missing and v is not None}
    if given:  # the size the user gave for the axes the file does not calibrate
        size = dict(zip(axes, meta["voxel_size_um"][-len(axes) :]))
        size.update(given)
        meta["voxel_size_um"] = (*meta["voxel_size_um"][: -len(axes)], *(size[a] for a in axes))
        noted = {**noted, **dict.fromkeys(given, "user")}
        said = ", ".join(f"{a} {v:g} µm" for a, v in given.items())
        notes.note(
            f"{path.name}: no {'/'.join(given)} calibration in the file; using the size "
            f"given for the run ({said}).",
            "pixel_size_given",
            stacklevel=3,
        )
        missing = [a for a in missing if a not in given]
    meta["voxel_size_source"] = ",".join(
        f"{a}:{noted.get(a) or ('file' if a in read else 'default')}" for a in axes
    )
    if (
        planes == 1
    ):  # one plane has no z to calibrate: never said uncalibrated, as a 2D image is not
        missing = [a for a in missing if a != "z"]
    if missing:
        sizes = (
            "lengths, areas, volumes and densities"
            if "z" in axes
            else "lengths, areas and densities"
        )
        notes.note(
            f"{path.name}: no {'/'.join(missing)} calibration found in the file; assuming "
            f"1.0 µm per pixel on that axis, so {sizes} along it are in pixel units. Check "
            "the pixel size the microscope saved with the file.",
            "uncalibrated",
            stacklevel=3,
        )


# The pixel size (y and x) and z-step, in µm, the analysis commands' --pixel-size-um
# and --z-step-um give for a whole run (and its worker processes): used only for the
# axes a file does not calibrate.
PIXEL_SIZE_ENV = "FLUOROSTATS_PIXEL_SIZE_UM"
Z_STEP_ENV = "FLUOROSTATS_Z_STEP_UM"


def given_voxel_size() -> dict[str, float | None]:
    """The voxel size the run gives for uncalibrated axes, by axis (None: not given)."""

    def size(name: str) -> float | None:
        text = os.environ.get(name, "")
        return float(text) if text else None

    xy = size(PIXEL_SIZE_ENV)
    return {"z": size(Z_STEP_ENV), "y": xy, "x": xy}


def reading_record() -> dict:
    """How this run reads its files, as its record keeps it (`report.write_run_config`):
    a time-lapse read other than at its first time point, what unlabelled planes were
    said to be, and a pixel size or z-step given for files without one; nothing for a run read as the files say (r14 ood N2)."""
    mode = os.environ.get(TIME_POINTS_ENV, "first")
    given = given_voxel_size()
    planes = os.environ.get(PLANES_ENV)
    return {
        **({"time_points": mode} if mode != "first" else {}),
        **({"planes": planes} if planes else {}),
        **({"pixel_size_um": given["y"]} if given["y"] is not None else {}),
        **({"z_step_um": given["z"]} if given["z"] is not None else {}),
    }


def axis_sources(meta) -> dict[str, str]:
    """Where each axis's size came from, in axis order, read from a loaded file's
    ``voxel_size_source`` (``"z:file,y:default,x:default"`` → ``{"z": "file", "y":
    "default", "x": "default"}``); empty when it has none. The one reader of that string."""
    parts = str(meta.get("voxel_size_source", "")).split(",")
    return dict(part.split(":", 1) for part in parts if part)


def given_size(
    meta: dict, pixel_size_um: float | None, z_step_um: float | None
) -> tuple[dict, str | None]:
    """A loaded file's ``meta`` with the pixel size (y, x) and z-step given for the axes
    its file does not calibrate (``voxel_size_source`` "default"), and the note that says
    so; ``meta`` itself and None when nothing is given for such an axis."""
    axes = list(axis_sources(meta).items())
    given = {"z": z_step_um, "y": pixel_size_um, "x": pixel_size_um}
    take = {a: given[a] for a, source in axes if source == "default" and given.get(a)}
    if not take:
        return meta, None
    sizes = list(meta["voxel_size_um"])
    first = len(sizes) - len(axes)  # a 2D image shown as one slice has a z it does not name
    for i, (a, _) in enumerate(axes):
        sizes[first + i] = take.get(a, sizes[first + i])
    source = ",".join(f"{a}:{'user' if a in take else s}" for a, s in axes)
    said = ", ".join(f"{a} {v:g} µm" for a, v in take.items())
    note = f"The file records no {'/'.join(take)} size; using the size given ({said})."
    return {**meta, "voxel_size_um": tuple(sizes), "voxel_size_source": source}, note


@contextlib.contextmanager
def reading(
    time_points: str | None = None,
    pixel_size_um: float | None = None,
    z_step_um: float | None = None,
    planes: str | None = None,
) -> Iterator[None]:
    """Read every file of the block (in this process and the worker processes it
    starts) with these choices: a time-lapse by ``time_points`` ("first" or "max",
    `io_canonical.time_points_mode`), ``pixel_size_um`` / ``z_step_um`` for the
    axes a file does not calibrate, and the planes of a file that does not name them
    as ``planes`` (`io_canonical.planes_mode`). None leaves a choice as it is."""
    wanted = {
        PLANES_ENV: planes,
        TIME_POINTS_ENV: time_points,
        PIXEL_SIZE_ENV: None if pixel_size_um is None else repr(float(pixel_size_um)),
        Z_STEP_ENV: None if z_step_um is None else repr(float(z_step_um)),
    }
    before = {k: os.environ.get(k) for k in wanted}
    os.environ.update({k: v for k, v in wanted.items() if v is not None})
    try:
        yield
    finally:
        for k, v in before.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


# A channel with at least this fraction of its pixels at the largest value its data
# type holds is saturated: its brightest structures are clipped.
SATURATED_FRACTION = 1e-3


def check_values(arr: np.ndarray, path: Path) -> None:
    """Note what an analysis cannot see in a loaded array (`notes.DataNote`): channels
    with saturated pixels (`SATURATED_FRACTION` at the data type's maximum), voxels that
    are not a number, values below zero, and one value everywhere: a file with no contrast
    when every channel holds one, else an empty channel beside channels that vary (an RGB
    picture's unused blue), which says nothing of a measure of the others (r14 ood N3)."""
    named = [
        f"{path.name}: channel {c + 1}" if len(arr) > 1 else path.name for c in range(len(arr))
    ]
    flat = [_check_channel(channel, which) for channel, which in zip(arr, named)]
    site = "voxel" if arr.ndim > 3 else "pixel"
    for which, value in zip(named, flat):
        if value is None:
            continue
        if all(v is not None for v in flat):
            notes.note(
                f"{which}: every {site} holds {value:g}: there is no contrast to measure.",
                "no_contrast",
                stacklevel=3,
            )
        else:
            notes.note(
                f"{which} holds {value:g} at every {site}; the file's other channels vary, "
                "so this says nothing of a measure of them.",
                "empty_channel",
                stacklevel=3,
            )


def value_range(arr: np.ndarray) -> tuple[float, float]:
    """The lowest and highest value of ``arr``, voxels that are not a number left out
    ((nan, nan) when every one is NaN). Read plane by plane, so it warns of nothing and
    touches no warning filter (not thread-safe, and requests run in threads), and it
    never holds a mask of the whole array."""
    if arr.dtype.kind != "f":
        return float(arr.min()), float(arr.max())
    lo, hi = math.inf, -math.inf
    for plane in arr.reshape(-1, *arr.shape[-2:]) if arr.ndim > 1 else [arr]:
        if not np.isnan(plane).all():
            lo, hi = min(lo, float(np.nanmin(plane))), max(hi, float(np.nanmax(plane)))
    return (lo, hi) if lo <= hi else (math.nan, math.nan)


def _check_channel(channel: np.ndarray, which: str) -> float | None:
    """Note saturated, missing and negative values; the one value ``channel`` holds
    everywhere, else None."""
    if channel.dtype.kind in "ui":
        top = np.iinfo(channel.dtype).max
        # plane by plane: a comparison of a whole channel would copy it
        share = sum(np.count_nonzero(plane == top) for plane in channel) / channel.size
        if share >= SATURATED_FRACTION:
            notes.note(
                f"{which}: {share:.2%} of the pixels are at {top}, the largest value the "
                "file's data type holds: they are saturated, so the brightest intensities "
                "are clipped.",
                "saturated",
                stacklevel=4,
            )
    elif channel.dtype.kind == "f" and (missing := sum(np.isnan(p).sum() for p in channel)):
        notes.note(
            f"{which}: {missing / channel.size:.2%} of the voxels are not a number (NaN: "
            "masked, or outside a registered field).",
            "nan",
            stacklevel=4,
        )
    lo, hi = value_range(channel)
    if lo < 0:
        notes.note(f"{which}: values go down to {lo:g}, below zero.", "negative", stacklevel=4)
    return lo if lo == hi else None


class Frame(type(Path())):  # type: ignore[misc]
    """One time point of a time-lapse file, read as a file of its own: the file's path,
    and ``frame``, the time point (0-based). Paths made from it (its folder, a sibling)
    are plain paths; `name` stays the file's own, `label` names the time point too."""

    def __init__(self, *segments: str | os.PathLike, frame: int = 0):
        super().__init__(*segments)
        self.frame = frame

    def with_segments(self, *segments: str | os.PathLike) -> Path:
        return Path(*segments)

    def __reduce__(self):  # a worker process gets the frame too
        return _frame, (str(self), self.frame)

    def __repr__(self) -> str:
        return f"Frame({str(self)!r}, frame={self.frame})"

    @property
    def label(self) -> str:
        """The file's name and its time point, counted from 1: "s1.tif [t 3]"."""
        return f"{self.name} [t {self.frame + 1}]"


def _frame(path: str, frame: int) -> Frame:
    return Frame(path, frame=frame)


def time_point_count(path: str | Path) -> int:
    """How many time points a file holds (1 for any file that is not a time-lapse): it
    is read once, its notes kept quiet (each of its time points says its own); the
    process's warning filters are left alone, as requests run in threads."""
    with notes.quiet():
        return int(load_auto(path)[1].get("time_points", 1))


def frame_of(path: str | os.PathLike, time_point: int | None) -> Path:
    """``path`` as a `Frame` when ``time_point`` names one, else as a path."""
    return Path(path) if time_point is None else Frame(path, frame=int(time_point))


def _about_the_file(read: Callable[[str | Path], T]) -> Callable[[str | Path], T]:
    """``read`` with its notes on the data naming the file they are about (`notes.about`);
    a `Frame` is read at its time point."""

    @functools.wraps(read)
    def reader(path: str | Path) -> T:
        frame = getattr(path, "frame", None)
        with notes.about(path), contextlib.ExitStack() as stack:
            if frame is not None:
                stack.enter_context(time_points(frame))
            return read(Path(str(path)))

    return reader


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


@_about_the_file
def load_auto(path: str | Path) -> tuple[np.ndarray, dict]:
    """Auto-detect format and load as volume or image.

    PNG/JPG/BMP load straight as 2D. Other formats try volume loading
    first and fall back to 2D on any error (or when the volume has Z=1).
    """
    path = Path(path)
    suffix = path.suffix.lower()

    if suffix in IMAGE_ONLY_SUFFIXES:
        return load_image(path)

    try:
        arr, meta = _read_volume(path)
    except Exception as exc:
        # A genuine volume-read failure (not a format we recognise as 2D) should not
        # be silently retried as a 2D read — surface it so a real error is visible.
        notes.warn(
            f"load_volume failed for {path.name} ({type(exc).__name__}: {exc}); "
            "falling back to a 2D image read.",
            RuntimeWarning,
            stacklevel=2,
        )
        return load_image(path)
    if arr.shape[1] == 1:  # a single plane: (C, 1, Y, X) -> (C, Y, X), no z calibration
        arr, meta = _single_plane(arr, meta)
        _record_calibration(meta, "yx", path)
    else:
        _record_calibration(meta, "zyx", path)
    check_values(arr, path)
    return arr, meta


@_about_the_file
def load_volume(path: str | Path) -> tuple[np.ndarray, dict]:
    """Load a 3D volume. Returns (array[C,Z,Y,X], metadata).

    A directory is auto-detected as a Keyence BZ-X export (folder of per-slice
    ``*_CHF*`` OME-TIFFs + ``.gci``) and assembled via ``fluorostats.keyence``.
    """
    path = Path(path)
    arr, meta = _read_volume(path)
    _record_calibration(meta, "zyx", path, arr.shape[1])
    check_values(arr, path)
    return arr, meta


def _read_volume(path: Path) -> tuple[np.ndarray, dict]:
    """(C, Z, Y, X) array and metadata, before the calibration record is made."""
    if path.is_dir():
        dir_fmt = next((f for f in DIRECTORY_FORMATS if f.probe(path)), None)
        if dir_fmt is None:
            kinds = " or ".join(f.description for f in DIRECTORY_FORMATS)
            raise ValueError(f"Directory is not a recognised {kinds}: {path}")
        return dir_fmt.volume(path)

    suffix = path.suffix.lower()

    fmt = FORMATS.get(suffix)
    if fmt is None or fmt.volume is None:
        raise ValueError(
            f"Unsupported volume format: {suffix}\nSupported: {', '.join(sorted(VOLUME_SUFFIXES))}"
        )
    return fmt.volume(path)


@_about_the_file
def load_image(path: str | Path) -> tuple[np.ndarray, dict]:
    """Load a 2D image. Returns (array[C,Y,X], metadata).

    A format read only as a volume (.oib, .oif, .czi, .nd2, .lif) is read with its
    volume reader and must hold a single z plane; a stack of several planes is
    refused (ValueError) rather than projected or cut to one plane.
    """
    path = Path(path)
    suffix = path.suffix.lower()

    fmt = FORMATS.get(suffix)
    loader = _load_standard_image if fmt is None else fmt.image
    if loader is None:  # a format read only as a volume
        arr, meta = cast(Callable, cast(Format, fmt).volume)(path)
        if arr.shape[1] != 1:
            raise ValueError(NOT_2D.format(name=path.name, n=arr.shape[1]))
        arr, meta = _single_plane(arr, meta)
    else:
        arr, meta = loader(path)
    _record_calibration(meta, "yx", path)
    check_values(arr, path)
    return arr, meta


def _single_plane(arr: np.ndarray, meta: dict) -> tuple[np.ndarray, dict]:
    """A one-plane (C, 1, Y, X) volume as a (C, Y, X) image, its z size dropped."""
    return arr[:, 0, :, :], {**meta, "voxel_size_um": meta["voxel_size_um"][1:]}


@_about_the_file
def read_voxel_size(path: str | Path) -> tuple[tuple[float, ...], str]:
    """``(voxel_size_um, voxel_size_source)`` of a volume file, as `load_volume`
    records them, read from the file's metadata without loading its pixels.

    Supported for TIFF (plain, OME and ImageJ); other formats raise
    NotImplementedError (use `load_volume` there). Warns about defaulted axes
    exactly as `load_volume` does.
    """
    path = Path(path)
    fmt = FORMATS.get(path.suffix.lower())
    if fmt is None or fmt.volume_meta is None:
        readable = ", ".join(sorted(ext for ext, f in FORMATS.items() if f.volume_meta))
        raise NotImplementedError(
            f"read_voxel_size reads {readable} only; use load_volume for "
            f"{path.name} and take meta['voxel_size_um']."
        )
    meta = fmt.volume_meta(path)
    _record_calibration(meta, "zyx", path)
    return meta["voxel_size_um"], meta["voxel_size_source"]


def read_volume_layout(path: str | Path) -> tuple[tuple[int, ...], dict]:
    """The (C, Z, Y, X) shape and ``meta`` `load_volume` gives a file, its calibration
    recorded as there, read from the file's header and metadata without its pixels: a
    file that cannot be read is refused as `load_volume` refuses it, and in seconds for a
    whole experiment. A file whose format is read only with its pixels (a folder export,
    a vendor format) raises NotImplementedError."""
    path = Path(path)
    fmt = None if path.is_dir() else FORMATS.get(path.suffix.lower())
    if fmt is None or fmt.volume_layout is None:
        raise NotImplementedError(f"{path.name} is read with its pixels only")
    shape, meta = fmt.volume_layout(path)
    _record_calibration(meta, "zyx", path, shape[1])
    return shape, meta


def supported_formats() -> dict[str, str]:
    """Return dict of extension -> description for all supported formats."""
    formats: dict[str, str] = {}
    for ext, fmt in FORMATS.items():
        if fmt.package is None:
            formats[ext] = fmt.description
            continue
        try:
            io_vendors.require(fmt.package, fmt.extra)
            formats[ext] = fmt.description
        except ImportError:
            formats[ext] = f"{fmt.description} (requires: {io_vendors.install_hint(fmt.package)})"
    return formats


# ---------------------------------------------------------------------------
# Keyence BZ-X export folder
# ---------------------------------------------------------------------------


def _load_keyence_volume(path: Path) -> tuple[np.ndarray, dict]:
    arr, meta = keyence.load_keyence_stack(path)
    meta["_read_axes"] = set(meta.pop("gci_axes"))  # recorded as voxel_size_source
    # keyence.parse_gci warns that the Stack/Pitch unit is assumed.
    meta["_axis_source"] = {"z": "file-assumed-0.1um"} if "z" in meta["_read_axes"] else {}
    chd = meta.get("channels") or {}
    meta["channel_names"] = [chd.get(str(i), {}).get("name", f"CH{i}") for i in range(arr.shape[0])]
    return arr, meta


# ---------------------------------------------------------------------------
# NumPy .npy
# ---------------------------------------------------------------------------


def _load_npy_volume(path: Path) -> tuple[np.ndarray, dict]:
    data = np.load(str(path))
    meta: dict = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": [], "format": "numpy"}
    data, meta = canonicalize_volume(data, meta)
    return data, meta


def _load_npy_image(path: Path) -> tuple[np.ndarray, dict]:
    data = np.load(str(path))
    meta: dict = {"voxel_size_um": (1.0, 1.0), "channel_names": [], "format": "numpy"}
    data, meta = canonicalize_image(data, meta)
    return data, meta


# ---------------------------------------------------------------------------
# Standard images (PNG, JPEG, BMP)
# ---------------------------------------------------------------------------


def _load_standard_image(path: Path) -> tuple[np.ndarray, dict]:
    if path.stat().st_size == 0:  # said as the TIFF reader says it, never imageio's error
        raise ValueError(f"{path.name}: the file is empty (0 bytes)")
    if path.suffix.lower() in (".jpg", ".jpeg"):
        notes.note(
            f"{path.name}: a JPEG, compressed lossily: its intensities are not the ones "
            "imaged, so they compare only roughly; measure the original images where you can.",
            "lossy",
        )
    try:
        data = iio.imread(str(path))
    except SyntaxError as e:  # Pillow's word for a damaged PNG: a refusal like any other
        raise ValueError(f"{path.name}: the file is damaged; its picture cannot be decoded") from e
    meta: dict = {
        "voxel_size_um": (1.0, 1.0),
        "channel_names": [],
        "format": path.suffix.lstrip(".").lower(),
    }
    data, meta = canonicalize_image(data, meta)
    return data, meta


# ---------------------------------------------------------------------------
# Format registry: the one place each supported format is described (SIN-4).
# The suffix sets, `load_volume` / `load_image` dispatch, `supported_formats`
# and the CLI's reader list all derive from it. Insertion order is the order
# `supported_formats` reports. Defined last so it can name the loaders above.
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Format:
    """How one file suffix is read."""

    description: str
    volume: Callable[[Path], tuple[np.ndarray, dict]] | None  # -> (C, Z, Y, X)
    # -> (C, Y, X); None: `load_image` reads the volume and takes its only plane
    image: Callable[[Path], tuple[np.ndarray, dict]] | None
    package: str | None = None  # optional vendor reader distribution
    extra: str | None = None  # pyproject extra that installs it
    volume_meta: Callable[[Path], dict] | None = None  # volume meta without pixels
    # (C, Z, Y, X) shape and meta without pixels
    volume_layout: Callable[[Path], tuple[tuple[int, ...], dict]] | None = None


FORMATS: dict[str, Format] = {
    ".tif": Format(
        "TIFF / OME-TIFF",
        io_tiff.load_tiff_volume,
        io_tiff.load_tiff_image,
        volume_meta=io_tiff.read_tiff_volume_meta,
        volume_layout=io_tiff.read_tiff_volume_layout,
    ),
    ".tiff": Format(
        "TIFF / OME-TIFF",
        io_tiff.load_tiff_volume,
        io_tiff.load_tiff_image,
        volume_meta=io_tiff.read_tiff_volume_meta,
        volume_layout=io_tiff.read_tiff_volume_layout,
    ),
    ".png": Format("PNG", None, _load_standard_image),
    ".jpg": Format("JPEG", None, _load_standard_image),
    ".jpeg": Format("JPEG", None, _load_standard_image),
    ".bmp": Format("BMP", None, _load_standard_image),
    ".npy": Format("NumPy array", _load_npy_volume, _load_npy_image),
    ".oib": Format(
        "Olympus FluoView (OIB)",
        io_vendors.load_olympus_volume,
        None,
        "oiffile",
        READER_EXTRAS["oiffile"],
        volume_layout=io_vendors.read_olympus_volume_layout,
    ),
    ".oif": Format(
        "Olympus FluoView (OIF)",
        io_vendors.load_olympus_volume,
        None,
        "oiffile",
        READER_EXTRAS["oiffile"],
        volume_layout=io_vendors.read_olympus_volume_layout,
    ),
    ".czi": Format(
        "Zeiss ZEN (CZI)", io_vendors.load_czi_volume, None, "czifile", READER_EXTRAS["czifile"]
    ),
    ".nd2": Format(
        "Nikon NIS-Elements (ND2)", io_vendors.load_nd2_volume, None, "nd2", READER_EXTRAS["nd2"]
    ),
    ".lif": Format(
        "Leica LAS X (LIF)", io_vendors.load_lif_volume, None, "readlif", READER_EXTRAS["readlif"]
    ),
}


@dataclass(frozen=True)
class DirectoryFormat:
    """How one kind of folder export (read by ``load_volume``) is recognised and read."""

    description: str
    probe: Callable[[Path], bool]  # True if the folder is this kind
    volume: Callable[[Path], tuple[np.ndarray, dict]]  # -> (C, Z, Y, X)


DIRECTORY_FORMATS: tuple[DirectoryFormat, ...] = (
    DirectoryFormat("Keyence BZ-X export", keyence.is_keyence_folder, _load_keyence_volume),
)

VOLUME_SUFFIXES = {ext for ext, f in FORMATS.items() if f.volume is not None}
IMAGE_SUFFIXES = set(FORMATS)  # `load_image` reads single-plane files of every format
IMAGE_ONLY_SUFFIXES = {ext for ext, f in FORMATS.items() if f.volume is None}
ALL_SUFFIXES = VOLUME_SUFFIXES | IMAGE_SUFFIXES
OPTIONAL_READERS = tuple(dict.fromkeys(f.package for f in FORMATS.values() if f.package))

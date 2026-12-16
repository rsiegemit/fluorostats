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
import os
import sys
from collections.abc import Collection, Iterator
from dataclasses import dataclass, replace
from pathlib import Path, PurePath
from typing import Any, Callable, TypeVar, cast

import imageio.v3 as iio
import numpy as np
import tifffile

from . import io_tiff, io_vendors, keyence, notes, plane_sequence
from .io_canonical import (
    NOT_2D,
    PLANES_ENV,
    TIME_POINTS_ENV,
    canonicalize_image,
    canonicalize_volume,
    series,
    time_points,
)
from .io_vendors import READER_EXTRAS
from .qc import SATURATED_FRACTION, check_values, value_range  # noqa: F401  (io's API)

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


def _empty_is_said(path: Path, read: Callable[[Path], T]) -> T:
    """``read(path)``, a file of 0 bytes that fails to read said to be empty, as the TIFF reader
    says it, not in its vendor library's words (r31 real-data G2)."""
    try:
        return read(path)
    except READ_ERRORS as e:
        if path.is_file() and path.stat().st_size == 0:
            raise ValueError(f"{path.name}: the file is empty (0 bytes)") from e
        raise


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
    inches = meta.pop("_resolution_in_inches", False)  # a resolution tag that is no length
    unread = meta.pop("_unread_units", set())  # length units no table reads (`io_tiff`)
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
            size_um=given,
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
        if missing == ["z"]:  # the in-plane size was read: no area or density is in pixels
            sizes = "depths, volumes and lengths"
        why = ""
        # per axis, for the interface: which axes lack a size, and the size read on the others
        size = dict(zip(axes, meta["voxel_size_um"][-len(axes) :]))
        fields: dict[str, Any] = {
            "axes": list(missing),
            "read_um": {a: float(size[a]) for a in axes if a in read},
        }
        if given:  # the in-plane size the user gave is no size the file read (r35 real-data N1)
            fields["given_um"] = {a: float(size[a]) for a in axes if a in given}
        if inches and {"y", "x"} & set(missing):
            why = " (its resolution is in inches, a print setting that is not read as a pixel size)"
        elif unread:
            said = ", ".join(repr(u) for u in sorted(unread))
            why = f" (its length unit {said} is not one this program reads, so it was not taken as µm)"
            fields["unit"] = ", ".join(sorted(unread))  # for the record, not the text
        # in pixels (and slices for z), said once: the 1.0 µm assumed is no size to quote
        words = uncalibrated_words(missing)
        units = " and ".join(f"{unit}s" for unit, _ in words)
        # what to check: the pixel size for y/x, the z-step for z, both when both are missing
        check = " and ".join(what for _, what in words)
        notes.note(
            f"{path.name}: no {'/'.join(missing)} calibration found in the file{why}; "
            f"{sizes} along {'/'.join(missing)} are in {units}, not µm. Check the {check} "
            "the microscope saved with the file.",
            "uncalibrated",
            stacklevel=3,
            **fields,
        )


def uncalibrated_words(axes: Collection[str]) -> list[tuple[str, str]]:
    """``(unit, what to check)`` for the ``axes`` ("z", "y", "x") a file gave no size: ("pixel",
    "pixel size") when y or x is among them and ("slice", "z-step") when z is."""
    kinds = (("pixel", "pixel size", {"y", "x"} & set(axes)), ("slice", "z-step", "z" in axes))
    return [(unit, what) for unit, what, on in kinds if on]


# The pixel size (y and x) and z-step, in µm, the analysis commands' --pixel-size-um
# and --z-step-um give for a whole run (and its worker processes): used only for the
# axes a file does not calibrate.
PIXEL_SIZE_ENV = "FLUOROSTATS_PIXEL_SIZE_UM"
Z_STEP_ENV = "FLUOROSTATS_Z_STEP_UM"


def given_voxel_size() -> dict[str, float | None]:
    """The voxel size the run gives for uncalibrated axes, by axis (None: not given)."""

    def size(name: str) -> float | None:
        # exception CFG-3: worker processes inherit the run's reading choices through the environment
        text = os.environ.get(name, "")
        return float(text) if text else None

    xy = size(PIXEL_SIZE_ENV)
    return {"z": size(Z_STEP_ENV), "y": xy, "x": xy}


def reading_record() -> dict:
    """How this run reads its files, as its record keeps it (`report.write_run_config`):
    a time-lapse read other than at its first time point, what unlabelled planes were
    said to be, and a pixel size or z-step given for files without one; nothing for a run read as the files say (r14 ood N2)."""
    # exception CFG-3: worker processes inherit the run's reading choices through the environment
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


def length_unit(metas, axis: str) -> str:
    """The unit a run says the lengths along ``axis`` ("z", "y" or "x") in: "slices" for z
    and "px" for y or x when no file of ``metas`` (their loaded metas) gave that axis a size
    (each plane or pixel was taken as 1 µm, so a length is a count), else "µm"."""
    sources = [axis_sources(m) for m in metas]
    if not sources or not all(s.get(axis) == "default" for s in sources):
        return "µm"
    return "slices" if axis == "z" else "px"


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
    # exception CFG-3: worker processes inherit the run's reading choices through the environment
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


class Frame(type(Path())):  # type: ignore[misc]
    """One image of a file, read as a file of its own: the file's path, ``frame``, a
    time point of a time-lapse (0-based; None: read as the run reads time-lapses), and
    ``series``, one image of a container (an OME-TIFF's series, a LIF's image, a CZI's
    scene, an ND2's position; 0-based, None: the first), named ``series_name`` as the file
    names it. Paths made from it (its folder, a sibling) are plain paths; `name` stays the
    file's own, `label` names the image too."""

    def __init__(
        self,
        *segments: str | os.PathLike,
        frame: int | None = 0,
        series: int | None = None,
        series_name: str = "",
    ):
        # 3.11's PurePath has no __init__ to take the segments (one line: both versions cover it)
        super().__init__(*segments) if sys.version_info >= (3, 12) else None
        self.frame = frame
        self.series = series
        self.series_name = series_name

    # Each half runs on one Python only, so neither counts for coverage: 3.12 builds the paths
    # derived from a Frame with `with_segments`; 3.11 has no such hook, and builds them with
    # the class methods below (plain paths), while `__new__` still makes the Frame itself.
    if sys.version_info >= (3, 12):  # pragma: no cover

        def with_segments(self, *segments: str | os.PathLike) -> Path:
            return Path(*segments)

    else:  # pragma: no cover

        def __new__(cls, *segments, **_):
            return PurePath._from_parts.__func__(cls, segments)

        @classmethod
        def _from_parts(cls, args):
            return type(Path())._from_parts(args)

        @classmethod
        def _from_parsed_parts(cls, drv, root, parts):
            return type(Path())._from_parsed_parts(drv, root, parts)

    def __reduce__(self):  # a worker process gets the frame and series too
        return _frame, (str(self), self.frame, self.series, self.series_name)

    def __repr__(self) -> str:
        return f"Frame({str(self)!r}, frame={self.frame}, series={self.series})"

    @property
    def label(self) -> str:
        """The file's name, its series and its time point, counted from 1:
        "s1.tif [t 3]", "Experiment.lif [Gel A 2]"."""
        series = [] if self.series is None else [self.series_name or f"series {self.series + 1}"]
        frame = [] if self.frame is None else [f"t {self.frame + 1}"]
        return f"{self.name} [{', '.join(series + frame)}]"


def _frame(path: str, frame: int | None, series: int | None = None, name: str = "") -> Frame:
    return Frame(path, frame=frame, series=series, series_name=name)


def series_names(path: str | Path) -> list[str]:
    """The name of each image a container file holds (an OME-TIFF's series, a LIF's
    images, a CZI's scenes, an ND2's positions), read from its header; one name for any
    other file or folder (a folder of several stacks saved plane by plane: each stack)."""
    fmt: Format | DirectoryFormat | None
    if Path(path).is_dir():
        fmt = next((f for f in DIRECTORY_FORMATS if f.probe(Path(path))), None)
    else:
        fmt = FORMATS.get(Path(path).suffix.lower())
    if fmt is None or fmt.series is None:
        return [Path(path).name]
    try:
        return fmt.series(Path(path))
    except READ_ERRORS:  # unreadable: one input, whose read fails and is reported as measured
        return [Path(path).name]


def note_series_as_samples(path: Path, n: int) -> None:
    """Say (`notes.DataNote`) that the ``n`` images of container ``path`` are measured as
    ``n`` samples, each named by its series."""
    notes.note(
        f"{path.parent.name}/{path.name}: its {n} images (series) are measured as {n} "
        "samples, each named by its series.",
        "series_as_samples",
        stacklevel=2,
    )


def time_point_count(path: str | Path) -> int:
    """How many time points a file holds (1 for any file that is not a time-lapse): it
    is read once, its notes kept quiet (each of its time points says its own); the
    process's warning filters are left alone, as requests run in threads."""
    with notes.quiet():
        return int(load_auto(path)[1].get("time_points", 1))


def frame_of(path: str | os.PathLike, time_point: int | None, series: int | None = None) -> Path:
    """``path`` as a `Frame` when ``time_point`` or ``series`` names one, else as a path."""
    if time_point is None and series is None:
        return Path(path)
    names = [""] if series is None else series_names(Path(path))
    if series is not None and series >= len(names):
        raise ValueError(
            f"{Path(path).name} has {len(names)} images (series); series {series} is not "
            "one (counted from 0)"
        )
    name = names[series or 0]
    t = None if time_point is None else int(time_point)
    return Frame(path, frame=t, series=series, series_name=name)


def _about_the_file(read: Callable[[str | Path], T]) -> Callable[[str | Path], T]:
    """``read`` with its notes on the data naming the file they are about (`notes.about`);
    a `Frame` is read at its time point and series."""

    @functools.wraps(read)
    def reader(path: str | Path) -> T:
        frame, chosen = getattr(path, "frame", None), getattr(path, "series", None)
        with notes.about(path), contextlib.ExitStack() as stack:
            if frame is not None:
                stack.enter_context(time_points(frame))
            if chosen is not None:
                stack.enter_context(series(chosen))
            return read(Path(str(path)))

    return reader


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


@_about_the_file
def load_auto(path: str | Path) -> tuple[np.ndarray, dict]:
    """Auto-detect format and load as volume or image.

    PNG/JPG/BMP load straight as 2D. Other formats try volume loading
    first and fall back to 2D when the volume read fails as a read does
    (`READ_ERRORS`; recorded as a ``read_as_2d`` note) or the volume has Z=1.
    """
    path = Path(path)
    suffix = path.suffix.lower()

    if suffix in IMAGE_ONLY_SUFFIXES:
        return load_image(path)

    try:
        arr, meta = _read_volume(path)
    except READ_ERRORS as exc:  # a reader bug or MemoryError is raised, not read as 2D
        notes.note(
            f"{path.name} could not be read as a stack ({type(exc).__name__}: {exc}); "
            "reading it as one 2D image.",
            "read_as_2d",
            stacklevel=2,
        )
        return load_image(path)
    if arr.shape[1] == 1:  # a single plane: (C, 1, Y, X) -> (C, Y, X), no z calibration
        arr, meta = _single_plane(arr, meta)
        _record_calibration(meta, "yx", path)
    else:
        _record_calibration(meta, "zyx", path)
    check_values(arr, path, meta.get("channel_names") or ())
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
    check_values(arr, path, meta.get("channel_names") or ())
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
    _refuse_unread(path)
    fmt = FORMATS.get(suffix)
    if fmt is None or fmt.volume is None:
        raise ValueError(
            f"Unsupported volume format: {suffix}\nSupported: {', '.join(sorted(VOLUME_SUFFIXES))}"
        )
    return _empty_is_said(path, fmt.volume)


@_about_the_file
def load_image(path: str | Path) -> tuple[np.ndarray, dict]:
    """Load a 2D image. Returns (array[C,Y,X], metadata).

    A format read only as a volume (.oib, .oif, .czi, .nd2, .lif) is read with its
    volume reader and must hold a single z plane; a stack of several planes is
    refused (ValueError) rather than projected or cut to one plane.
    """
    path = Path(path)
    suffix = path.suffix.lower()
    _refuse_unread(path)
    fmt = FORMATS.get(suffix)
    loader = _load_standard_image if fmt is None else fmt.image
    if loader is None:  # a format read only as a volume
        arr, meta = _empty_is_said(path, cast(Callable, cast(Format, fmt).volume))
        if arr.shape[1] != 1:
            raise ValueError(NOT_2D.format(name=path.name, n=arr.shape[1]))
        arr, meta = _single_plane(arr, meta)
    else:
        arr, meta = loader(path)
    _record_calibration(meta, "yx", path)
    check_values(arr, path, meta.get("channel_names") or ())
    return arr, meta


def load_volume_or_image(path: str | Path) -> tuple[np.ndarray, dict]:
    """Load ``path`` as (array[C,Z,Y,X], metadata): a volume (`load_volume`), or any other
    image (a PNG, JPEG or BMP picture: `load_image`) as a volume of one z-slice, its z
    size 1 µm."""
    if Path(path).is_dir() or Path(path).suffix.lower() in VOLUME_SUFFIXES:
        return load_volume(path)  # a `Frame` stays one: its time point and series are read
    img, meta = load_image(path)  # (C, Y, X)
    vs = meta.get("voxel_size_um", (1.0, 1.0))
    return img[:, None], {**meta, "voxel_size_um": (1.0, *tuple(vs)[-2:])}


def _single_plane(arr: np.ndarray, meta: dict) -> tuple[np.ndarray, dict]:
    """A one-plane (C, 1, Y, X) volume as a (C, Y, X) image, its z size dropped."""
    return arr[:, 0, :, :], {**meta, "voxel_size_um": meta["voxel_size_um"][1:]}


@_about_the_file
def read_voxel_size(path: str | Path) -> tuple[tuple[float, ...], str]:
    """``(voxel_size_um, voxel_size_source)`` of a volume file, as `load_volume`
    records them, read from the file's metadata without loading its pixels.

    Supported for TIFF (plain, OME, ImageJ, LSM and STK); other formats raise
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
    shape, meta = _empty_is_said(path, fmt.volume_layout)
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
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": [], "format": "numpy"}
    return canonicalize_volume(np.load(str(path)), meta)


def _load_npy_image(path: Path) -> tuple[np.ndarray, dict]:
    meta = {"voxel_size_um": (1.0, 1.0), "channel_names": [], "format": "numpy"}
    return canonicalize_image(np.load(str(path)), meta)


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
    # the name of each image a container holds (`series_names`); None: one image
    series: Callable[[Path], list[str]] | None = None


_TIFF = Format(
    "TIFF / OME-TIFF",
    io_tiff.load_tiff_volume,
    io_tiff.load_tiff_image,
    volume_meta=io_tiff.read_tiff_volume_meta,
    volume_layout=io_tiff.read_tiff_volume_layout,
    series=io_tiff.tiff_series_names,
)
_JPEG = Format("JPEG", None, _load_standard_image)
_OLYMPUS = Format(
    "Olympus FluoView (OIB)",
    io_vendors.load_olympus_volume,
    None,
    "oiffile",
    READER_EXTRAS["oiffile"],
    volume_layout=io_vendors.read_olympus_volume_layout,
)
FORMATS: dict[str, Format] = {
    ".tif": _TIFF,
    ".tiff": _TIFF,
    ".png": Format("PNG", None, _load_standard_image),
    ".jpg": _JPEG,
    ".jpeg": _JPEG,
    ".bmp": Format("BMP", None, _load_standard_image),
    ".npy": Format("NumPy array", _load_npy_volume, _load_npy_image),
    ".oib": _OLYMPUS,
    ".oif": replace(_OLYMPUS, description="Olympus FluoView (OIF)"),
    ".czi": Format(
        "Zeiss ZEN (CZI)",
        io_vendors.load_czi_volume,
        None,
        "czifile",
        READER_EXTRAS["czifile"],
        series=io_vendors.czi_series_names,
    ),
    ".nd2": Format(
        "Nikon NIS-Elements (ND2)",
        io_vendors.load_nd2_volume,
        None,
        "nd2",
        READER_EXTRAS["nd2"],
        series=io_vendors.nd2_series_names,
    ),
    ".lif": Format(
        "Leica LAS X (LIF)",
        io_vendors.load_lif_volume,
        None,
        "readlif",
        READER_EXTRAS["readlif"],
        series=io_vendors.lif_series_names,
    ),
    ".lsm": replace(_TIFF, description="Zeiss LSM"),
    ".stk": replace(_TIFF, description="MetaMorph STK"),
}

# Microscope formats no installed package reads (MIN-4: no new dependency for them), each
# with the export its own software writes that the app does read.
EXPORT_ADVICE = {
    ".oir": "export it from cellSens or FV31S as OME-TIFF",
    ".ims": "export it from Imaris as TIFF (File > Export)",
}


def _refuse_unread(path: Path) -> None:
    """ValueError naming the export to make when ``path`` is a format in `EXPORT_ADVICE`."""
    advice = EXPORT_ADVICE.get(path.suffix.lower())
    if advice is not None:
        raise ValueError(f"cannot read {path.suffix.lower()} files ({path.name}): {advice}")


@dataclass(frozen=True)
class DirectoryFormat:
    """How one kind of folder export (read by ``load_volume``) is recognised and read."""

    description: str
    probe: Callable[[Path], bool]  # True if the folder is this kind
    volume: Callable[[Path], tuple[np.ndarray, dict]]  # -> (C, Z, Y, X)
    series: Callable[[Path], list[str]] | None = None  # the names of its images, if several


DIRECTORY_FORMATS: tuple[DirectoryFormat, ...] = (
    DirectoryFormat("Keyence BZ-X export", keyence.is_keyence_folder, _load_keyence_volume),
    DirectoryFormat(
        "stack saved plane by plane",
        plane_sequence.is_plane_folder,
        plane_sequence.load_plane_sequence,
        plane_sequence.stack_names,
    ),
)

VOLUME_SUFFIXES = {ext for ext, f in FORMATS.items() if f.volume is not None}
IMAGE_SUFFIXES = set(FORMATS)  # `load_image` reads single-plane files of every format
IMAGE_ONLY_SUFFIXES = {ext for ext, f in FORMATS.items() if f.volume is None}
ALL_SUFFIXES = VOLUME_SUFFIXES | IMAGE_SUFFIXES
OPTIONAL_READERS = tuple(dict.fromkeys(f.package for f in FORMATS.values() if f.package))

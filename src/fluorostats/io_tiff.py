"""TIFF reader and metadata parsers: OME-TIFF, ImageJ TIFF and plain TIFF.

``load_tiff_volume`` -> ``(C, Z, Y, X)`` and ``load_tiff_image`` -> ``(C, Y, X)``,
with ``meta`` as the vendor readers give it (see ``io_vendors``): the voxel size
in µm converted from the file's length unit, ``channel_names`` and ``format``.
``fluorostats.io`` registers these readers and is the public entry point.
"""

from __future__ import annotations

import logging
import re
import threading
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import cast

import numpy as np
import tifffile

from . import notes
from .io_canonical import (
    canonical_layout,
    canonicalize_image,
    canonicalize_volume,
    chosen_series,
    image_axes,
    series_at,
)
from .io_vendors import positional_names, valid_size, warn_first_only, warn_unread


def load_tiff_volume(path: Path) -> tuple[np.ndarray, dict]:
    """TIFF / OME-TIFF / ImageJ TIFF -> ((C, Z, Y, X), meta), of an OME-TIFF's images
    the one chosen (`io_canonical.series`), else the first."""
    with _complete_tiff(path) as tif:
        i = _series_of(tif, path)
        data, axes = tif.series[i].asarray(), tif.series[i].axes
        meta = _tiff_volume_meta(tif, image=i)
    data, meta = canonicalize_volume(data, meta, axes, _TIFF_INDEX_AXES)
    return data, meta


# What tifffile logs when a file's page chain ends early or its metadata does not
# match what is there: a file cut short or damaged, which must not be read as a
# smaller image.
_DAMAGE_LOGS = ("invalid page offset", "invalid offset to page", "corrupted")

# tifffile's own log lines ("<tifffile.TiffPages @8> invalid offset to first page") never
# reach the console raw: a read that needs them takes them (`_ThreadLog`) and says the
# problem in plain words, and every other read of a file says it as the file's refusal.
logging.getLogger("tifffile").addHandler(logging.NullHandler())
logging.getLogger("tifffile").propagate = False


class _ThreadLog(logging.Handler):
    """The messages tifffile logs in this thread (the GUI reads files in several)."""

    def __init__(self) -> None:
        super().__init__(logging.WARNING)
        self.thread = threading.get_ident()
        self.messages: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        if record.thread == self.thread:
            self.messages.append(record.getMessage())


@contextmanager
def _complete_tiff(path: Path) -> Iterator[tifffile.TiffFile]:
    """The open TIFF at ``path``, for reading its first series; ValueError in plain
    words for an empty file, a file that is not a TIFF, and one that is truncated or
    damaged (tifffile cannot follow its pages, an ImageJ header counts more images
    than it holds, or its data runs past the end of the file)."""
    if path.stat().st_size == 0:
        raise ValueError(f"{path.name}: the file is empty (0 bytes)")
    log = _ThreadLog()
    logger = logging.getLogger("tifffile")
    logger.addHandler(log)
    try:
        with tifffile.TiffFile(str(path)) as tif:
            problem = _damage(tif, log.messages)
            if problem is None:
                yield tif
    except tifffile.TiffFileError as e:
        if str(e).startswith("not a TIFF file"):
            raise ValueError(f"{path.name}: not a TIFF file (it has no TIFF header)") from e
        problem = str(e)
    finally:
        logger.removeHandler(log)
    if problem:
        raise ValueError(f"{path.name}: the file is truncated or damaged ({problem})")


def _damage(tif: tifffile.TiffFile, logged: list[str]) -> str | None:
    """Why the first series of an open TIFF is not all there, or None."""
    len(tif.pages)  # follow the whole page chain (an ImageJ series may not), logging a break
    damaged = [m for m in logged if any(k in m for k in _DAMAGE_LOGS)]
    if damaged:  # without tifffile's "<tifffile.TiffPages @8>" object prefix
        return re.sub(r"^<[^>]*>\s*", "", damaged[0])
    if not tif.series:
        return "it holds no image"
    series = tif.series[0]
    images = (tif.imagej_metadata or {}).get("images")
    plane = int(np.prod([n for n, a in zip(series.shape, series.axes) if a in "YXS"]))
    if isinstance(images, int) and series.size // max(plane, 1) < images:
        return f"its ImageJ header counts {images} images; {series.size // plane} are there"
    if series.dataoffset is not None:
        end = series.dataoffset + series.nbytes
    else:
        ends = [
            o + n for p in series.pages if p is not None
            for o, n in zip(p.dataoffsets, p.databytecounts)
        ]  # fmt: skip
        end = max(ends, default=0)
    if end > tif.filehandle.size:
        return f"its data runs to byte {end}, past the file's end at {tif.filehandle.size}"
    return None


def read_tiff_volume_meta(path: Path) -> dict:
    """The ``meta`` of `load_tiff_volume` before channel names are padded, read
    from the TIFF header and metadata only (no pixel data)."""
    with tifffile.TiffFile(str(path)) as tif:
        return _tiff_volume_meta(tif, image=series_at(_images(tif)))


def read_tiff_volume_layout(path: Path) -> tuple[tuple[int, ...], dict]:
    """The (C, Z, Y, X) shape and ``meta`` `load_tiff_volume` gives, from the TIFF's
    header and metadata only: no pixel is read, and a file that is empty, not a TIFF,
    or cut short is refused with the same words."""
    with _complete_tiff(path) as tif:
        i = series_at(_images(tif))
        series = tif.series[i]
        shape, axes, dtype = series.shape, series.axes, series.dtype
        meta = _tiff_volume_meta(tif, image=i)
    canonical, meta = canonical_layout(shape, meta, axes, _TIFF_INDEX_AXES)
    return canonical, {**meta, "dtype": str(dtype)}


def _tiff_volume_meta(tif: tifffile.TiffFile, axes: str = "zyx", image: int = 0) -> dict:
    """Volume ``meta`` from the OME-XML (of its ``image``-th image), ImageJ, Zeiss LSM or
    MetaMorph STK metadata of an open TIFF, else from its resolution tags in a length unit;
    only the voxel sizes of ``axes`` are read (a 2D read passes ``"yx"``, so a z size it
    would discard is neither parsed nor warned about)."""
    meta: dict = {"voxel_size_um": (1.0, 1.0, 1.0), "channel_names": [], "format": "tiff"}
    if tif.ome_metadata:
        parsed = _parse_ome_metadata(tif.ome_metadata, meta, axes, image)
        return {**parsed, "format": "ome_tiff"}
    if tif.imagej_metadata:
        xy = _imagej_xy_um(tif, tif.imagej_metadata)
        parsed = _parse_imagej_metadata(tif.imagej_metadata, meta, xy, read_z="z" in axes)
        names = _imagej_channel_names(tif.imagej_metadata)
        return {**parsed, "format": "imagej_tiff", **({"channel_names": names} if names else {})}
    if tif.lsm_metadata:  # Zeiss LSM 510/710: VoxelSizeX/Y/Z in metres
        lsm = tif.lsm_metadata
        sizes = {
            a: (float(lsm[key]) * 1e6, "file")
            for a in axes
            if valid_size(lsm.get(key := f"VoxelSize{a.upper()}"))
        }
        return {**_with_sizes(meta, sizes), "format": "lsm"}
    if tif.stk_metadata:  # MetaMorph: x/y calibration in CalibrationUnits ("pixel": none)
        stk = tif.stk_metadata
        unit = stk.get("CalibrationUnits")
        sizes = {
            a: got
            for a in "yx"
            if unit not in _NO_LENGTH
            and valid_size(stk.get(key := f"{a.upper()}Calibration"))
            and (got := _length_um(float(stk[key]), unit, a))
        }
        return {**_with_sizes(meta, sizes), "format": "stk", "_unread_units": _unread_unit(unit)}
    sizes = _resolution_xy_um(tif)
    if not sizes and _has_inch_resolution(tif):  # said by the uncalibrated note (`io`)
        meta = {**meta, "_resolution_in_inches": True}
    return _with_sizes(meta, sizes)


# Units that say the numbers beside them are not a length (ImageJ's and MetaMorph's "pixel").
_NO_LENGTH = (None, "", "pixel", "pixels")
# Plain-TIFF ResolutionUnit values that are lengths, in µm. INCH is left out: 72 dpi is
# most writers' default and says nothing about the sample.
_UM_PER_RESUNIT: dict[int, float] = {
    tifffile.RESUNIT.CENTIMETER: 1e4,
    tifffile.RESUNIT.MILLIMETER: 1e3,
    tifffile.RESUNIT.MICROMETER: 1.0,
}


def _resolution_xy_um(tif: tifffile.TiffFile) -> dict:
    """y/x pixel size in µm from a plain TIFF's resolution tags (pixels per
    ResolutionUnit, as LAS X and NIS-Elements "Export TIFF" write them),
    ``{axis: (µm, "file")}``; empty unless the unit is a length."""
    page = cast(tifffile.TiffPage, tif.pages[0])  # the first page is never a TiffFrame
    um = _UM_PER_RESUNIT.get(page.resolutionunit)
    x, y = page.resolution
    if um is None or not (x > 0 and y > 0):
        return {}
    return {"y": (um / y, "file"), "x": (um / x, "file")}


def _has_inch_resolution(tif: tifffile.TiffFile) -> bool:
    """Whether a plain TIFF's first page tags a resolution in inches: a print setting, which
    `_resolution_xy_um` leaves out, so the file has a resolution that is not read."""
    page = cast(tifffile.TiffPage, tif.pages[0])
    return page.resolutionunit == tifffile.RESUNIT.INCH and "XResolution" in page.tags


def _with_sizes(meta: dict, sizes: dict) -> dict:
    """``meta`` with the voxel sizes ``{axis: (µm, source)}`` read from the file, as a
    new dict; ``meta`` itself when there are none."""
    if not sizes:
        return meta
    size = dict(zip("zyx", meta["voxel_size_um"]))
    size.update({a: v for a, (v, _) in sizes.items()})
    return {
        **meta,
        "voxel_size_um": (size["z"], size["y"], size["x"]),
        "_read_axes": set(sizes),
        "_axis_source": {a: s for a, (_, s) in sizes.items() if s != "file"},
    }


def _images(tif: tifffile.TiffFile) -> int:
    """How many images (series) an open TIFF holds: an OME-TIFF's every series; any other
    TIFF one, its extra series being thumbnails or reduced copies (pyramid levels are not
    series)."""
    return len(tif.series) if tif.is_ome else 1


def _series_of(tif: tifffile.TiffFile, path: Path) -> int:
    """The series of an open TIFF a read takes: the one chosen (`io_canonical.series`),
    else the first, the others announced."""
    if chosen_series() is None:
        warn_first_only(path, _images(tif), "series")
    return series_at(_images(tif))


def tiff_series_names(path: Path) -> list[str]:
    """The name of each image of a TIFF (`_images`), as an OME-TIFF stores it, else
    "Series <n>"; one name for a TIFF of one image."""
    with tifffile.TiffFile(str(path)) as tif:
        series = tif.series[: _images(tif)]
        return [s.name or f"Series {i + 1}" for i, s in enumerate(series)]


def load_tiff_image(path: Path) -> tuple[np.ndarray, dict]:
    """TIFF -> ((C, Y, X), meta), series 0; the y/x pixel size and channel names
    are read as `load_tiff_volume` reads them (OME-XML first, then ImageJ)."""
    with _complete_tiff(path) as tif:
        i = _series_of(tif, path)
        data, axes = tif.series[i].asarray(), tif.series[i].axes
        volume_meta = _tiff_volume_meta(tif, "yx", i)
    meta = {
        **volume_meta,
        "voxel_size_um": volume_meta["voxel_size_um"][1:],
        "_read_axes": volume_meta.get("_read_axes", set()) - {"z"},
        "_axis_source": {a: s for a, s in volume_meta.get("_axis_source", {}).items() if a != "z"},
    }
    axes = image_axes(axes, data.shape, _TIFF_INDEX_AXES, path.name)
    data, meta = canonicalize_image(data, meta, axes, _TIFF_INDEX_AXES)
    return data, meta


# tifffile axis letters reduced to their first index ('Q', 'I' and the like say
# nothing about what an axis is, so files carrying them fall back to the shape).
_TIFF_INDEX_AXES = {"T": "time point"}


# Length units as OME (UnitsLength) and ImageJ write them -> µm per unit.
# ImageJ descriptions are ASCII, so Fiji spells µm "micron" or "\\u00B5m".
_UM_PER_UNIT: dict[str | None, float] = {
    "pm": 1e-6,
    "Å": 1e-4,
    "nm": 1e-3,
    "µm": 1.0,
    "μm": 1.0,
    "um": 1.0,
    "micron": 1.0,
    "microns": 1.0,
    "\\u00B5m": 1.0,
    "\\u00b5m": 1.0,
    "\u212b": 1e-4,  # the angstrom sign, as against the letter A with a ring above (Å)
    "angstrom": 1e-4,
    "angstroms": 1e-4,
    "\u00e5ngstr\u00f6m": 1e-4,
    "\u00e5ngstr\u00f6ms": 1e-4,
    "nanometer": 1e-3,
    "nanometers": 1e-3,
    "nanometre": 1e-3,
    "nanometres": 1e-3,
    "micrometer": 1.0,
    "micrometers": 1.0,
    "micrometre": 1.0,
    "micrometres": 1.0,
    "mm": 1e3,
    "millimeter": 1e3,
    "millimeters": 1e3,
    "millimetre": 1e3,
    "millimetres": 1e3,
    "cm": 1e4,
    "m": 1e6,
    "inch": 25400.0,
}


def _um_per_unit(unit: str | None) -> float | None:
    """µm per ``unit``, None for a unit no table here reads. The spelled-out names read in any
    case ("Micron", "Ångström"); a symbol of two letters or fewer only as written, since "Mm" is
    the megametre, a thousand million times "mm"."""
    if unit is None:
        return None
    if (factor := _UM_PER_UNIT.get(unit)) is not None:
        return factor
    folded = unit.casefold()
    return _UM_PER_UNIT.get(folded) if len(folded) > 2 else None


def _unread_unit(unit: str | None) -> set[str]:
    """``{unit}`` when it names a length no table here reads (and is not one that says the
    numbers are no length, `_NO_LENGTH`), so an axis in it is left uncalibrated: the loaders
    carry it as ``_unread_units`` for the note that says so (`io`); else empty."""
    return set() if unit in _NO_LENGTH or _um_per_unit(unit) is not None else {unit}


def _length_um(value: float, unit: str | None, axis: str) -> tuple[float, str] | None:
    """``value`` in ``unit`` converted to µm, with its ``voxel_size_source``.

    A unit no table here reads gives None: the axis is left uncalibrated, never taken as µm
    (a size in angstroms or nanometres kept as µm is 1000 to 10000 times too large). A missing
    unit keeps the value as if it were µm, records the source ``"file-unit-unknown"`` and warns.
    """
    factor = _um_per_unit(unit)
    if factor is not None:
        return value * factor, "file"
    if unit is not None:
        return None
    notes.warn(
        f"the file gives the {axis} voxel size {value} with no length unit; keeping it as µm. "
        "Check the pixel size the microscope saved with the file.",
        RuntimeWarning,
        stacklevel=3,
    )
    return value, "file-unit-unknown"


def _parse_ome_metadata(ome_xml: str, meta: dict, axes: str = "zyx", image: int = 0) -> dict:
    """``meta`` plus the OME voxel size of ``axes`` (converted to µm) and channel
    names of its ``image``-th image, as a new dict; ``meta`` itself is returned
    unchanged for unparseable XML."""
    try:
        root = ET.fromstring(ome_xml)
    except ET.ParseError as exc:
        warn_unread("OME-XML (voxel size and channel names)", exc)
        return meta
    images = root.findall("{*}Image")
    pixels = (images[image] if image < len(images) else root).find(".//{*}Pixels")
    if pixels is None:
        return meta
    size, read, unread = {"z": 1.0, "y": 1.0, "x": 1.0}, [], set()
    for a in axes:
        key = f"PhysicalSize{a.upper()}"
        if not valid_size(pixels.get(key)):
            continue
        unit = pixels.get(f"{key}Unit", "µm")  # the OME default unit is µm
        unread |= _unread_unit(unit)
        if (got := _length_um(float(pixels.attrib[key]), unit, a)) is not None:
            size[a] = got[0]
            read.append(a)
    names = positional_names(
        [ch.get("Name") or ch.get("Fluor") for ch in pixels.findall("{*}Channel")]
    )
    return {
        **meta,
        "voxel_size_um": (size["z"], size["y"], size["x"]),
        "_read_axes": set(read),
        "_unread_units": unread,
        "channel_names": meta["channel_names"] + names,
    }


def _imagej_xy_um(tif: tifffile.TiffFile, ij_meta: dict) -> dict | None:
    """ImageJ y/x pixel size in µm from the resolution tags, ``{axis: (µm, source)}``.

    ImageJ writes pixels per ``unit``; with no unit (its uncalibrated "pixel")
    the tags carry no length, so None is returned and the axes stay defaulted.
    """
    unit = ij_meta.get("unit")
    if unit in _NO_LENGTH:
        return None
    tags = cast(tifffile.TiffPage, tif.pages[0]).tags  # the first page is never a TiffFrame
    out = {}
    for axis, key in (("y", "YResolution"), ("x", "XResolution")):
        tag = tags.get(key)
        num, den = tag.value if tag is not None else (0, 0)
        if not num or not den:
            return None
        if (got := _length_um(den / num, unit, axis)) is None:  # a unit no table reads
            return None
        out[axis] = got
    return out


def _magnitude(value):
    """``|value|`` as a float, or ``value`` itself when it is not a number."""
    try:
        return abs(float(value))
    except (TypeError, ValueError):
        return value


def _imagej_channel_names(ij_meta: dict) -> list[str]:
    """ImageJ's slice ``Labels`` as the channel names of a file with one plane per channel (so
    each label is a channel's own, as an ImageJ user names a channel); none for a stack, whose
    labels name its planes, or when a label is empty or repeated."""
    channels = ij_meta.get("channels", 1)
    names = [str(x).strip() for x in ij_meta.get("Labels") or ()]
    one_each = channels > 1 and ij_meta.get("images", channels) == channels == len(names)
    return names if one_each and all(names) and len(set(names)) == channels else []


def _parse_imagej_metadata(
    ij_meta: dict, meta: dict, xy: dict | None = None, read_z: bool = True
) -> dict:
    """``meta`` plus the ImageJ voxel size converted to µm, as a new dict: z from
    ``spacing`` (unless not ``read_z``), y/x from ``xy`` (see `_imagej_xy_um`)."""
    size = dict(zip("zyx", meta["voxel_size_um"]))
    read, noted, unread = set(), {}, _unread_unit(ij_meta.get("unit")) if xy is None else set()
    spacing = _magnitude(ij_meta.get("spacing"))  # negative: a stack acquired top-down
    has_spacing = read_z and "spacing" in ij_meta
    if has_spacing and not valid_size(spacing):
        notes.warn(
            f"ImageJ spacing {ij_meta['spacing']!r} is not a nonzero number; the z "
            "spacing is not read.",
            RuntimeWarning,
            stacklevel=3,
        )
    elif has_spacing:
        unit = ij_meta.get("zunit", ij_meta.get("unit"))
        unread |= _unread_unit(unit)
        if (z := _length_um(spacing, unit, "z")) is not None:
            size["z"], source = z
            read.add("z")
            noted.update({} if source == "file" else {"z": source})
    for axis, (value, source) in (xy or {}).items():
        size[axis] = value
        read.add(axis)
        noted.update({} if source == "file" else {axis: source})
    if not (read or unread):
        return meta
    return {
        **meta,
        "voxel_size_um": (size["z"], size["y"], size["x"]),
        "_read_axes": read,
        "_axis_source": noted,
        "_unread_units": unread,
    }

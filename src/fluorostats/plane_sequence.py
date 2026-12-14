"""A z-stack saved plane by plane: one file per plane, its z (and channel) index in the
file name, as LAS X ("Series001_z00_ch00.tif"), ZEN ("Image_z01c1.tif") and other
"export as TIFF" commands write it.

A folder holding the planes of stacks and nothing else is those stacks
(`is_plane_folder`, read by `load_plane_sequence`: an `io.DIRECTORY_FORMATS` entry); with
several, each is an image of the folder (`stack_names`, chosen as a container's series is).
Plane files anywhere else, beside other images, are refused by the quant commands
(`planes_among`) rather than measured as many samples.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from pathlib import Path

import imageio.v3 as iio
import numpy as np
import tifffile

from . import io_tiff
from .io_canonical import canonicalize_volume, chosen_series, series, series_at
from .io_vendors import warn_first_only

__all__ = [
    "channel_files",
    "is_plane_folder",
    "load_plane_sequence",
    "numbered_planes",
    "plane_index",
    "planes_among",
    "refuse_single_plane",
    "stack_names",
]

# The formats a plane is saved in.
PLANE_SUFFIXES = (".tif", ".tiff", ".png")
# A name's trailing plane indexes ("_z00_ch01", "_z01c1", "_t0_z3"), after the stack's name.
_TAIL = re.compile(r"^(?P<stack>.+?)(?P<tail>(?:[_\-\s]?(?:z|ch|c|t)\d+)+)$", re.IGNORECASE)
_INDEX = re.compile(r"(z|ch|c|t)(\d+)", re.IGNORECASE)


def plane_index(path: Path) -> tuple[str, dict[str, int]] | None:
    """The stack a plane file belongs to (its name before the indexes) and its indexes by
    axis (``z``, and ``c``, ``t`` when named), when its name numbers its z plane; else None."""
    if path.suffix.lower() not in PLANE_SUFFIXES:
        return None
    m = _TAIL.match(re.sub(r"\.ome$", "", path.stem, flags=re.IGNORECASE))
    if m is None:
        return None
    index: dict[str, int] = {}
    for letter, n in _INDEX.findall(m["tail"]):
        axis = "c" if letter.lower() in ("c", "ch") else letter.lower()
        if axis in index:
            return None
        index[axis] = int(n)
    return (m["stack"], index) if "z" in index else None


def refuse_single_plane(vol: np.ndarray, name: str, measure: str) -> None:
    """A ValueError when the (C, Z, Y, X) volume ``vol`` of ``name`` is one z-slice: what
    ``measure`` (a phrase: "dye penetration") reads is measured over z-slices, so a plane file
    of a stack, or a container's 2D overview, is no sample of it. Names the fix."""
    if vol.shape[1] != 1:
        return
    fix = "Give a stack of two or more z-slices, or leave it out."
    if plane_index(Path(name)) is not None:
        fix = (
            "It is one plane of a stack saved one file per plane: give that stack's "
            "folder as the path, or leave it out."
        )
    raise ValueError(
        f"{name}: a single 2D plane, not a z-stack: {measure} is measured over z-slices. {fix}"
    )


def planes_among(files: Iterable[Path]) -> dict[tuple[Path, str], list[Path]]:
    """The plane files among ``files``, by folder and stack name: only the stacks of two
    or more z planes."""
    stacks: dict[tuple[Path, str], list[Path]] = {}
    for f in files:
        found = plane_index(f) if f.is_file() else None
        if found is not None:
            stacks.setdefault((f.parent, found[0].casefold()), []).append(f)
    return {k: fs for k, fs in stacks.items() if len({plane_index(f)[1]["z"] for f in fs}) > 1}  # type: ignore[index]


# A name's trailing number ("001" in "001.tif"; "slice_12" has the stem "slice_"), and a
# channel's tail after a separator ("_C0", "-ch01", " w2"): the separator keeps "SOC1" a name.
_NUMBER_TAIL = re.compile(r"^(?P<stem>.*?)(?P<n>\d+)$")
_CHANNEL_TAIL = re.compile(r"^(?P<stem>.+?)[_\-\s.](?:ch|c|w)(?P<n>\d+)$", re.IGNORECASE)


def _by_tail(
    files: Iterable[Path], tail: re.Pattern[str]
) -> dict[tuple[Path, str], dict[int, Path]]:
    """The plane-format ``files`` that name no z (`plane_index`) and end in ``tail``, by
    folder and the name before the number, each by its number."""
    out: dict[tuple[Path, str], dict[int, Path]] = {}
    for f in files:
        m = tail.match(re.sub(r"\.ome$", "", f.stem, flags=re.IGNORECASE))
        if m and f.suffix.lower() in PLANE_SUFFIXES and plane_index(f) is None:
            out.setdefault((f.parent, m["stem"].casefold()), {})[int(m["n"])] = f
    return out


def numbered_planes(files: Iterable[Path]) -> dict[tuple[Path, str], list[Path]]:
    """The files among ``files`` numbered one after another in their names ("001.tif" …
    "010.tif", an image-sequence export), by folder: three or more consecutive numbers of
    one name, in number order. No name says z, so they are no plane folder
    (`planes_among`); they may be the planes of one stack, or replicates."""
    found = _by_tail(files, _NUMBER_TAIL)
    return {
        k: [by_n[n] for n in sorted(by_n)]
        for k, by_n in found.items()
        if len(by_n) >= 3 and max(by_n) - min(by_n) == len(by_n) - 1
    }


def channel_files(files: Iterable[Path]) -> dict[tuple[Path, str], list[Path]]:
    """The fields among ``files`` saved one file per channel ("Ctrl1_C0.tif",
    "Ctrl1_C1.tif": field Ctrl1), by folder and field, each in channel order: only those of
    two or more channels that two or more fields share, so one name with numbered tails
    ("Ctrl_C1", "Ctrl_C2", "Ctrl_C3": replicates) is no channels."""
    fields = {k: by_n for k, by_n in _by_tail(files, _CHANNEL_TAIL).items() if len(by_n) > 1}
    shared = Counter(frozenset(by_n) for by_n in fields.values())
    return {
        k: [by_n[n] for n in sorted(by_n)]
        for k, by_n in fields.items()
        if shared[frozenset(by_n)] > 1
    }


def _files(folder: Path) -> list[Path]:
    return sorted(
        p
        for p in folder.iterdir()
        if p.is_file() and p.suffix.lower() in PLANE_SUFFIXES and not p.name.startswith(".")
    )


def is_plane_folder(folder: Path) -> bool:
    """Whether ``folder`` holds the planes of stacks and no other image (names only)."""
    if not folder.is_dir():
        return False
    files = _files(folder)
    stacks = planes_among(files)
    return bool(stacks) and sum(len(fs) for fs in stacks.values()) == len(files)


def stack_names(folder: Path) -> list[str]:
    """The name of each stack of a plane folder (`is_plane_folder`), in file order."""
    return [plane_index(fs[0])[0] for fs in planes_among(_files(folder)).values()]  # type: ignore[index]


def _plane(path: Path) -> np.ndarray:
    """One plane's pixels: a 2D image, else ValueError."""
    data = tifffile.imread(path) if path.suffix.lower() != ".png" else iio.imread(path)
    if data.ndim != 2:
        raise ValueError(f"{path.name} is not a single plane (shape {data.shape})")
    return data


def load_plane_sequence(folder: Path) -> tuple[np.ndarray, dict]:
    """A folder of stacks' planes (`is_plane_folder`) -> ((C, Z, Y, X), meta) of its chosen
    stack (`io_canonical.series`), else the first, the others announced: planes by their z
    and channel indexes, the y/x pixel size as the first plane's file records it (the
    z-step is not in such files: given for the run, else said uncalibrated). A missing
    plane, planes of several time points or of other sizes are refused."""
    stacks = list(planes_among(_files(folder)).values())
    if chosen_series() is None:
        warn_first_only(folder, len(stacks), "stacks")
    planes = {tuple(plane_index(f)[1].get(a, 0) for a in "tcz"): f for f in stacks[series_at(len(stacks))]}  # type: ignore[index]  # fmt: skip
    ts, cs, zs = (sorted({k[i] for k in planes}) for i in range(3))
    if len(ts) > 1:
        raise ValueError(
            f"{folder.name}: planes of {len(ts)} time points; put each time point's planes "
            "in a folder of its own"
        )
    missing = [(c, z) for c in cs for z in zs if (ts[0], c, z) not in planes]
    if missing:
        c, z = missing[0]
        raise ValueError(f"{folder.name}: no plane for z {z}, channel {c} ({len(missing)} missing)")
    stack = [[_plane(planes[(ts[0], c, z)]) for z in zs] for c in cs]
    if len({p.shape for ps in stack for p in ps}) > 1:
        raise ValueError(f"{folder.name}: its planes are not all the same size")
    first = planes[(ts[0], cs[0], zs[0])]
    with series(None):  # the stack was chosen above; a plane file is one image
        yx = io_tiff.load_tiff_image(first)[1] if first.suffix.lower() != ".png" else {}
    meta = {
        "voxel_size_um": (1.0, *yx.get("voxel_size_um", (1.0, 1.0))),
        "_read_axes": yx.get("_read_axes", set()),
        "_axis_source": yx.get("_axis_source", {}),
        "_resolution_in_inches": yx.get("_resolution_in_inches", False),
        "channel_names": [],
        "format": "plane_sequence",
    }
    return canonicalize_volume(np.asarray(stack), meta, "CZYX")

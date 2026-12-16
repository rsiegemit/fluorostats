"""A generator of new-lab datasets on disk: the axes a lab's own data differs along.

``make(spec, root, ndim)`` writes one dataset under ``root`` and returns a `Dataset`: every
input unit it wrote (a file, or a folder of plane files) with what is true of it (its
condition, whether it is a blank, its pixel size, its channel names, how many images a
container holds), so a test can say what a run must account for without reading the run.

Axes (`Spec`): the file format, the channel layout, the pixel size, the naming (blank words
in other languages, scripts, replicate letters, mixed units) and the folder layout. Arrays are
tiny (`SHAPE_3D`, `SHAPE_2D`) so a grid of many datasets stays fast; what is written is a
dim noise field with bright discs, brighter in later conditions, and a depth decay in stacks.
"""

from __future__ import annotations

import zlib
from dataclasses import dataclass, field, replace
from pathlib import Path

import imageio.v3 as iio
import numpy as np
import tifffile

SHAPE_3D = (8, 40, 40)  # z, y, x
SHAPE_2D = (40, 40)
REPLICATES = 2
SERIES = 3  # images in a multi-series file

# ---------------------------------------------------------------------------------------
# the axes
# ---------------------------------------------------------------------------------------

# file formats: how one sample is saved
FORMATS = (
    "ome",  # OME-TIFF, calibrated, channels named
    "ome_multi",  # OME-TIFF holding SERIES images
    "tiff_res",  # plain TIFF with a resolution tag in cm (xy only)
    "tiff_nores",  # plain TIFF with no resolution
    "tiff_ij",  # ImageJ hyperstack, calibrated, channels unnamed
    "lsm",  # a TIFF saved as .lsm
    "stk",  # a TIFF saved as .stk
    "png",
    "jpeg",
    "bmp",
    "npy",
    "planes",  # a folder of plane files per stack (LAS X names)
    "planes_multi",  # several stacks' plane files in one folder
)
# formats with no axis metadata or channel names: a single channel (a picture is one grey plane)
SINGLE_CHANNEL = frozenset({"tiff_res", "tiff_nores", "lsm", "stk", "png", "jpeg", "bmp"})
PICTURES = frozenset({"png", "jpeg", "bmp"})
# formats that carry the file's own pixel size (xy), and z too
CALIBRATED_XY = frozenset(
    {"ome", "ome_multi", "tiff_res", "tiff_ij", "lsm", "stk", "planes", "planes_multi"}
)
CALIBRATED_Z = frozenset({"ome", "ome_multi", "tiff_ij", "lsm"})
SUFFIX = {
    "ome": ".ome.tif",
    "ome_multi": ".ome.tif",
    "tiff_res": ".tif",
    "tiff_nores": ".tif",
    "tiff_ij": ".tif",
    "lsm": ".lsm",
    "stk": ".stk",
    "png": ".png",
    "jpeg": ".jpg",
    "bmp": ".bmp",
    "npy": ".npy",
}


@dataclass(frozen=True)
class Channels:
    """A channel layout: the names written (empty: unnamed) and what a reader may take
    from them."""

    names: tuple[str, ...]
    n: int
    # how a run finds the signal channel: "name" (a dye's name says), "elimination" (the one
    # channel that is no nuclear stain), "position" (nothing says: a guess), "single"
    signal: str
    # the stack's names identify a live and a dead dye (Live/Dead chosen by name)
    live_dead: bool = False
    # a name that marks a dying-cell stain, never read as live
    annexin: bool = False


CHANNELS = {
    "c1_fitc": Channels(("FITC",), 1, "single"),
    "c1_none": Channels((), 1, "single"),
    "c2_syto_pi": Channels(("SYTO 9", "PI"), 2, "name", live_dead=True),
    "c2_pi_syto": Channels(("PI", "SYTO 9"), 2, "name", live_dead=True),
    "c2_calcein_ethd": Channels(("Calcein-AM", "EthD-1"), 2, "name", live_dead=True),
    "c2_dapi_dextran": Channels(("DAPI", "TRITC-dextran"), 2, "elimination"),
    "c2_dextran_dapi": Channels(("TRITC-dextran", "DAPI"), 2, "elimination"),
    "c2_fitc_dapi": Channels(("FITC-dextran", "DAPI"), 2, "name"),
    "c2_phall_dapi": Channels(("AF568-phalloidin", "DAPI"), 2, "name"),
    "c2_annexin_pi": Channels(("Annexin V-FITC", "PI"), 2, "name", annexin=True),
    "c2_placeholders": Channels(("C1", "Ch2"), 2, "position"),
    "c2_none": Channels((), 2, "position"),
    "c3_dapi_syto_pi": Channels(("DAPI", "SYTO 9", "PI"), 3, "name", live_dead=True),
    "c4_wide": Channels(("DAPI", "FITC", "TRITC", "Cy5"), 4, "name", live_dead=True),
}


@dataclass(frozen=True)
class Naming:
    conditions: tuple[str, ...]
    blank: str | None  # the file stem of a no-dye control, or None
    reps: str = "num"  # how replicates are told apart: "num" | "letter"
    # the blank's words are in the shipped list of blank words, as the interface reads it
    # (the harness restates the rule in `harness.blank_kind`)


NAMINGS = {
    "plain": Naming(("Ctrl", "Drug A", "Drug B"), None),
    "plain_blank": Naming(("Ctrl", "Drug A", "Drug B"), "no fluo 1"),
    "de": Naming(("Kontrolle", "Antibiotikum 5 ug", "Antibiotikum 20 ug"), "ohne Farbstoff 1"),
    "fr": Naming(("Témoin", "Gel 5 pct", "Gel 10 pct"), "sans colorant 2"),
    "es": Naming(("Control", "Gel 5 pct", "Gel 10 pct"), "sin tinción 1"),
    "cjk": Naming(("对照", "药物A", "药物B"), "空白 1"),
    "unicode": Naming(("Ctrl_Gel é 1", "µM  10 gel", "Δ-mutant"), None),
    "letters": Naming(("Gel", "Drug", "Mix"), None, reps="letter"),
    "conc": Naming(("100 nM", "1 uM", "10 uM", "500 ug per mL", "1 mg per mL"), None),
    "lmh": Naming(("Low", "Medium", "High"), "unstained 1"),
}

LAYOUTS = ("folders", "flat", "loose_beside", "bad_files", "one_condition", "thirty")
PIXEL_UM = (0.2, 0.6, 1.06, 2.0, 5.0)


@dataclass(frozen=True)
class Spec:
    """One point of the grid."""

    fmt: str = "ome"
    channels: str = "c1_fitc"
    pixel_um: float = 0.6
    aniso: float = 1.0  # z-step = pixel size x this
    naming: str = "plain"
    layout: str = "folders"

    @property
    def key(self) -> str:
        z = "" if self.aniso == 1.0 else f"_z{self.aniso:g}"
        return f"{self.fmt}-{self.channels}-{self.pixel_um:g}um{z}-{self.naming}-{self.layout}"

    @property
    def chan(self) -> Channels:
        return CHANNELS[self.channels]

    @property
    def z_um(self) -> float:
        return round(self.pixel_um * self.aniso, 4)

    def repaired(self) -> Spec:
        """The spec with a channel layout its format can hold: a picture, a plain TIFF or an
        .lsm/.stk file keeps one channel."""
        if self.fmt in SINGLE_CHANNEL and self.chan.n > 1:
            return replace(self, channels="c1_fitc")
        return self


# ---------------------------------------------------------------------------------------
# what is true of what was written
# ---------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Item:
    """One input unit: a file (or a folder of plane files: one stack's, or several stacks', each
    an image of the folder) and what is true of it."""

    path: Path
    condition: str  # the condition it belongs to ("" for a loose file)
    # "sample" | "blank" | "empty" | "corrupt" | "unread" (a folder of plane files beside other
    # images: the engine refuses plane files there, so no stack of the folder is measured)
    kind: str
    n_images: int = 1  # images a container holds, each a sample
    px_um: float | None = None  # the file's own pixel size (None: it gives none)
    z_um: float | None = None
    channels: tuple[str, ...] = ()  # names written, () when unnamed
    n_channels: int = 1
    loose: bool = False  # beside the condition folders, in none of them
    unlabelled_planes: bool = False  # plain TIFF planes: z or channels, said by nobody

    @property
    def readable(self) -> bool:
        return self.kind in ("sample", "blank")


@dataclass
class Dataset:
    root: Path
    spec: Spec
    ndim: int
    items: list[Item] = field(default_factory=list)
    others: list[Path] = field(default_factory=list)  # files no analysis reads (notes)
    flat: bool = False  # conditions come from the file names, not folders

    @property
    def conditions(self) -> list[str]:
        """The conditions of the measurable samples, in order of first appearance."""
        return list(dict.fromkeys(i.condition for i in self.items if i.kind == "sample"))

    def of_kind(self, *kinds: str) -> list[Item]:
        return [i for i in self.items if i.kind in kinds]


# ---------------------------------------------------------------------------------------
# pixels
# ---------------------------------------------------------------------------------------


def _discs(rng: np.random.Generator, ny: int, nx: int, n: int, radius: float) -> np.ndarray:
    yy, xx = np.indices((ny, nx))
    out = np.zeros((ny, nx), bool)
    for _ in range(n):
        cy, cx = rng.uniform(radius, ny - radius), rng.uniform(radius, nx - radius)
        out |= (yy - cy) ** 2 + (xx - cx) ** 2 <= radius**2
    return out


def pixels(
    rng: np.random.Generator, shape: tuple[int, ...], n_channels: int, level: int, blank: bool
) -> np.ndarray:
    """(C, Z, Y, X) or (C, Y, X) uint16: noise, plus bright discs (more in higher ``level``)
    decaying with depth; noise alone for a blank."""
    out = np.empty((n_channels, *shape), np.uint16)
    for c in range(n_channels):
        field_ = rng.normal(40.0, 4.0, shape)
        if not blank:
            plane = _discs(rng, shape[-2], shape[-1], 3 + 2 * level + c, 3.5)
            if len(shape) == 3:
                decay = 900.0 * np.exp(-np.arange(shape[0]) / 5.0)
                field_ += plane[None] * decay[:, None, None]
            else:
                field_ += plane * 700.0
        out[c] = np.clip(field_, 1, 65000).astype(np.uint16)
    return out


def to_uint8(a: np.ndarray) -> np.ndarray:
    return np.clip(a.astype(np.float32) / 4.0, 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------------------
# writers
# ---------------------------------------------------------------------------------------


def _ome_meta(axes: str, names: tuple[str, ...], px: float, z: float, ndim: int) -> dict:
    meta: dict = {"axes": axes, "PhysicalSizeX": px, "PhysicalSizeY": px}
    if ndim == 3:
        meta["PhysicalSizeZ"] = z
    if names:
        meta["Channel"] = {"Name": list(names)}
    return meta


def write_unit(path: Path, spec: Spec, ndim: int, arrays: list[np.ndarray]) -> None:
    """Write one sample (``arrays``: one (C, Z, Y, X) or (C, Y, X) array per image) to
    ``path`` in the spec's format."""
    px, z, names = spec.pixel_um, spec.z_um, spec.chan.names
    axes = "CZYX" if ndim == 3 else "CYX"
    a = arrays[0]
    path.parent.mkdir(parents=True, exist_ok=True)
    fmt = spec.fmt
    if fmt == "ome":
        tifffile.imwrite(path, a, ome=True, metadata=_ome_meta(axes, names, px, z, ndim))
    elif fmt == "ome_multi":
        with tifffile.TiffWriter(path, ome=True) as tw:
            for k, arr in enumerate(arrays):
                meta = {**_ome_meta(axes, names, px, z, ndim), "Name": f"{path.name[:-8]} img{k}"}
                tw.write(arr, metadata=meta)
    elif fmt in ("tiff_res", "stk"):
        res = (1e4 / px, 1e4 / px)
        tifffile.imwrite(path, a[0], resolution=res, resolutionunit="CENTIMETER", metadata=None)
    elif fmt == "tiff_nores":
        tifffile.imwrite(path, a[0], metadata=None)
    elif fmt in ("tiff_ij", "lsm"):
        data = np.moveaxis(a, 0, 1) if ndim == 3 else a  # ZCYX / CYX
        meta = {"axes": "ZCYX" if ndim == 3 else "CYX", "unit": "um"}
        if ndim == 3:
            meta["spacing"] = z
        if a.shape[0] == 1:  # a hyperstack with one channel drops that axis
            data, meta["axes"] = a[0], "ZYX" if ndim == 3 else "YX"
        tifffile.imwrite(path, data, imagej=True, resolution=(1 / px, 1 / px), metadata=meta)
    elif fmt in PICTURES:
        iio.imwrite(path, to_uint8(a[0] if ndim == 2 else a[0].max(0)))
    elif fmt == "npy":
        np.save(path, a[0] if a.shape[0] == 1 else a)
    else:  # pragma: no cover
        raise ValueError(f"unknown format {fmt}")


def write_planes(folder: Path, spec: Spec, stem: str, a: np.ndarray) -> None:
    """One stack as plane files "<stem>_z00_ch00.tif" (LAS X's names), each with the
    resolution tag in cm."""
    folder.mkdir(parents=True, exist_ok=True)
    res = (1e4 / spec.pixel_um, 1e4 / spec.pixel_um)
    for c in range(a.shape[0]):
        for z in range(a.shape[1]):
            name = f"{stem}_z{z:02d}_ch{c:02d}.tif"
            tifffile.imwrite(
                folder / name, a[c, z], resolution=res, resolutionunit="CENTIMETER", metadata=None
            )


# ---------------------------------------------------------------------------------------
# datasets
# ---------------------------------------------------------------------------------------


def _rep_label(naming: Naming, i: int) -> str:
    return "ABCDEFGH"[i] if naming.reps == "letter" else str(i + 1)


def _calibration(spec: Spec, ndim: int) -> tuple[float | None, float | None]:
    px = spec.pixel_um if spec.fmt in CALIBRATED_XY else None
    z = spec.z_um if ndim == 3 and spec.fmt in CALIBRATED_Z else None
    return px, z


def make(spec: Spec, root: Path, ndim: int) -> Dataset:
    """Write the dataset ``spec`` describes under ``root``, as ``ndim``-dimensional samples
    (3: z-stacks, 2: single images), and return what was written."""
    spec = spec.repaired()
    naming = NAMINGS[spec.naming]
    rng = np.random.default_rng(zlib.crc32(f"{spec.key}-{ndim}".encode()))
    shape = SHAPE_3D if ndim == 3 else SHAPE_2D
    px, z = _calibration(spec, ndim)
    chan = spec.chan
    flat = spec.layout == "flat"
    conds = list(naming.conditions)
    if spec.layout == "thirty":
        conds = [f"Dose {i:02d}" for i in range(30)]
    if spec.layout == "one_condition":
        conds = conds[:1]
    ds = Dataset(root, spec, ndim, flat=flat)
    root.mkdir(parents=True, exist_ok=True)
    reps = 1 if spec.layout == "thirty" else REPLICATES  # thirty conditions of one sample each
    planes = spec.fmt in ("planes", "planes_multi")
    n_img = SERIES if spec.fmt == "ome_multi" else 1

    def item_for(path: Path, cond: str, kind: str, **kw) -> Item:
        return Item(
            path, cond, kind, n_images=n_img if kind == "sample" else 1, px_um=px, z_um=z,
            channels=chan.names, n_channels=chan.n,
            unlabelled_planes=(
                ndim == 3 and spec.fmt in ("tiff_res", "tiff_nores", "stk") and kind != "empty"
            ),
            **kw,
        )  # fmt: skip

    def sample(folder: Path, stem: str, cond: str, level: int, blank: bool = False) -> None:
        kind = "blank" if blank else "sample"
        if planes:
            sub = folder / stem if spec.fmt == "planes" else folder
            write_planes(sub, spec, stem if spec.fmt == "planes" else stem.replace(" ", ""),
                         pixels(rng, shape, chan.n, level, blank))  # fmt: skip
            # a folder of several stacks' planes is one input, each stack in it one of its images
            at = next((i for i, it in enumerate(ds.items) if it.path == sub), None)
            if at is None:
                ds.items.append(item_for(sub, cond, kind))
            else:
                ds.items[at] = replace(ds.items[at], n_images=ds.items[at].n_images + 1)
            return
        imgs = [pixels(rng, shape, chan.n, level + k, blank) for k in range(n_img)]
        path = folder / f"{stem}{SUFFIX[spec.fmt]}"
        write_unit(path, spec, ndim, imgs if not blank else imgs[:1])
        ds.items.append(item_for(path, cond, kind))

    for ci, cond in enumerate(conds):
        folder = root if flat else root / cond
        for r in range(reps):
            label = _rep_label(naming, r)
            stem = f"{cond}_{label}" if flat else f"s{label}"
            if planes and flat:
                stem = f"{cond} {label}"
            sample(folder, stem, cond, ci)
    blank_name = naming.blank
    if blank_name:
        # the blank sits in the last condition's folder (or among the files of a flat one)
        cond = conds[-1]
        sample(root if flat else root / cond, blank_name, cond, 0, blank=True)
    if spec.layout == "loose_beside":
        # files beside the condition folders: a blank by its name, and a sample of no condition
        extra = blank_name or "no dye"
        sample(root, f"{extra} loose", "", 0, blank=True)
        ds.items[-1] = replace(ds.items[-1], loose=True)
        sample(root, "overview", "", 1)
        ds.items[-1] = replace(ds.items[-1], loose=True)
    if spec.layout == "bad_files":
        first = root / conds[0]
        first.mkdir(parents=True, exist_ok=True)
        empty, bad = first / "empty_2.tif", first / "broken_1.tif"
        empty.write_bytes(b"")
        bad.write_bytes(b"II*\x00\x08\x00\x00\x00" + bytes(range(64)))  # a TIFF header, then junk
        notes = first / "notes.txt"
        notes.write_text("imaged on the second day\n", encoding="utf-8")
        if spec.fmt == "planes_multi":  # its plane files now sit beside other images
            ds.items = [replace(i, kind="unread") if i.path == first else i for i in ds.items]
        ds.items.append(item_for(empty, conds[0], "empty"))
        ds.items.append(item_for(bad, conds[0], "corrupt"))
        ds.others.append(notes)
    return ds

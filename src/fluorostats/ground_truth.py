"""Ground-truth label images: telling them from the samples, and pairing them with
the segmentations they score.

A label image (each object its own whole number, 0 the background) or a mask is
ground truth for scoring, never a sample to measure. `is_label_image` knows one by
its name (a word such as ``labels``, ``mask``, ``gt`` or ``ground truth``) unless its
pixels read as an intensity image's; `split_labels` keeps one out of the samples, by
default only when the image it labels is beside it (`label_partners`: a lone binary
``X mask.tif`` is a sample, measured as asked); `holds_labels` also knows a
truth by its content alone (`reads_as_labels`): whole numbers on a 0 background, few
values for the pixels they cover, and neighbouring object pixels that share their
value (`validate.looks_like_intensity` is the opposite).

`stem_key` is the part of a name an image and its ground truth share
(``image-final_7`` and ``image-labels_7``: ``7``). `propose_pairs` pairs two
folders of label images by it within each sub-folder, then by order in the folder
for the ones whose names say nothing (``validate --batch --pair-by stem``); names that
differ (``sample 1`` and ``sample 3_labels``) are never paired by order.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path

import imageio.v3 as iio
import numpy as np
import tifffile

from . import validate

# Words that make a file name a label image's (whole words of the name, any case).
LABEL_WORDS = frozenset(
    {"label", "labels", "mask", "masks", "gt", "truth", "groundtruth", "annotation", "annotations"}
)
# ilastik's pixel classification export ("<image>_Simple Segmentation"): its classes are
# numbered from 1, so it has no 0 background (`is_class_map`).
CLASS_MAP_PHRASE = ("simple", "segmentation")
# Pairs of words that make a name a label image's: ground truth, and ilastik's exports
# ("<image>_Simple Segmentation", "<image>_Object Identities").
LABEL_PHRASES = (("ground", "truth"), CLASS_MAP_PHRASE, ("object", "identities"))
# Words an image and its ground truth differ by, dropped from both to find what they share
# (Cellpose's "<image>_cp_masks" among them).
STEM_WORDS = LABEL_WORDS | {w for phrase in LABEL_PHRASES for w in phrase} | {
    "image", "images", "img", "final", "raw", "pred", "prediction", "seg",
    "objects", "intensity", "cp",
}  # fmt: skip
# The trailing tags a label image's name may carry after its image's name, longest first
# (`validate_batch.name_key`: "a1_cp_masks" and "a1_Simple Segmentation" are "a1"'s).
NAME_TAGS = (
    "_cp_masks", "_simple segmentation", "_object identities",
    "_labels", "_label", "_masks", "_mask", "_gt", "_truth",
)  # fmt: skip
CONTENT_SUFFIXES = (".tif", ".tiff", ".png")
# A label image covers each value with at least this many pixels on average.
MIN_OBJECT_PIXELS = 4
# The planes of a stack looked at, as fractions of its depth (the first one not empty decides).
PROBE_AT = (0.5, 0.25, 0.75)
# How a pair was found: by the names' shared part (`stem_key`), or by order in the folder.
BY_NAME, BY_POSITION = "stem", "position"


def _stem(path: Path) -> str:
    name = path.name
    for suffix in (".ome.tiff", ".ome.tif"):
        if name.lower().endswith(suffix):
            return name[: -len(suffix)]
    return path.stem


def words(path: Path) -> list[str]:
    """The lower-case words of ``path``'s name without its extension."""
    return [w for w in re.split(r"[^0-9a-z]+", _stem(path).lower()) if w]


def named_as_labels(path: Path) -> bool:
    """Whether ``path``'s name says it is ground truth (a `LABEL_WORDS` word, or the
    words of a `LABEL_PHRASES` pair in turn)."""
    w = words(path)
    return bool(LABEL_WORDS.intersection(w)) or any(pair in LABEL_PHRASES for pair in zip(w, w[1:]))


def is_class_map(path: Path) -> bool:
    """Whether ``path``'s name says it is ilastik's Simple Segmentation: pixel classes
    numbered from 1 (the background one of them), not objects on a 0 background."""
    w = words(path)
    return CLASS_MAP_PHRASE in zip(w, w[1:])


def reads_as_labels(plane: np.ndarray) -> bool:
    """Whether one 2D plane holds labels or a mask (module docstring)."""
    if plane.ndim != 2 or not np.issubdtype(plane.dtype, np.integer) or plane.min() < 0:
        return False
    fg = plane > 0
    n_fg = int(fg.sum())
    if n_fg == 0 or n_fg == plane.size:
        return False
    values = np.unique(plane[fg]).size
    return values * MIN_OBJECT_PIXELS <= n_fg and not validate.looks_like_intensity(plane)


def _planes(path: Path) -> Iterable[np.ndarray]:
    """The planes `is_label_image` looks at: a TIFF's at `PROBE_AT`, read one page at a
    time (an integer one only), or a PNG's one plane."""
    if path.suffix.lower() == ".png":
        yield iio.imread(path)
    else:
        yield from _tiff_planes(path)


def _tiff_planes(path: Path) -> Iterable[np.ndarray]:
    with tifffile.TiffFile(path) as tf:
        pages = tf.pages
        if not np.issubdtype(tf.series[0].dtype, np.integer):
            return
        for at in PROBE_AT:
            yield pages[min(int(len(pages) * at), len(pages) - 1)].asarray()


def _first_plane(path: Path) -> np.ndarray | None:
    """The first probed plane of ``path`` that is not empty (`_planes`); None when every
    one is, or the file cannot be read as an integer image."""
    try:
        return next((plane for plane in _planes(path) if np.any(plane)), None)
    except (OSError, ValueError, IndexError, KeyError, tifffile.TiffFileError):
        return None


def is_label_image(path: Path) -> bool:
    """Whether the TIFF or PNG at ``path`` is ground truth to keep out of the samples:
    its name has a label word (`named_as_labels`) and its pixels, when they can be read,
    are not an intensity image's (a condition named "labels" stays a sample). A raw
    microscope format never is, nor an image named like a sample whatever it holds (a
    thresholded image is measured as the user asked)."""
    if path.suffix.lower() not in CONTENT_SUFFIXES or not named_as_labels(path):
        return False
    plane = _first_plane(path)
    return plane is None or not validate.looks_like_intensity(plane)


def holds_labels(path: Path) -> bool:
    """Whether the TIFF or PNG at ``path`` can be a ground truth to score against: a
    label image by name (`is_label_image`) or by content (`reads_as_labels`) whatever
    its name, as a folder of truths named like their images holds."""
    if is_label_image(path):
        return True
    if path.suffix.lower() not in CONTENT_SUFFIXES:
        return False
    plane = _first_plane(path)
    return plane is not None and reads_as_labels(plane)


def _partner_key(path: Path) -> tuple[Path, str]:
    """``path``'s folder and its `stem_key`: what an image and its label image share."""
    return path.parent, stem_key(path)


def label_partners(files: Iterable[Path]) -> dict[Path, Path]:
    """The label images among ``files`` (`is_label_image`) that have the image they label
    beside them, each to that image: a file in the same folder, not named as labels, whose
    name shares the label image's `stem_key` (``X 1 mask.tif`` and ``X 1.czi``,
    ``image-labels_7.tif`` and ``image-final_7.tif``)."""
    files = list(files)
    named = [f for f in files if named_as_labels(f)]
    if not named:
        return {}
    images = {_partner_key(f): f for f in files if f not in named and stem_key(f)}
    return {
        f: images[_partner_key(f)] for f in named if _partner_key(f) in images and is_label_image(f)
    }


# Which label images a quant run leaves out of its samples (``--label-images``): those
# with the image they label beside them (the default), every one, or none.
LABEL_MODES = ("beside", "all", "none")


def split_labels(files: Iterable[Path], mode: str = "beside") -> tuple[list[Path], list[Path]]:
    """``files`` as ``(samples, label images left out)``, each in input order. ``mode``
    (`LABEL_MODES`): "beside" leaves out a label image only when the image it labels is
    among ``files`` in its folder (`label_partners`), so a lone binary ``X mask.tif`` is
    measured; "all" leaves out every one (`is_label_image`); "none" leaves out nothing."""
    files = list(files)
    if mode == "none":
        labels: list[Path] = []
    elif mode == "all":
        labels = [f for f in files if is_label_image(f)]
    else:
        partners = label_partners(files)
        labels = [f for f in files if f in partners]
    return [f for f in files if f not in labels], labels


def stem_key(path: Path) -> str:
    """The part of ``path``'s name an image and its ground truth share: its words
    without `STEM_WORDS`, joined by ``_`` ("" when nothing is left)."""
    return "_".join(w for w in words(path) if w not in STEM_WORDS)


def _natural(path: Path) -> list:
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", path.name.lower())]


def _by_folder(files: Iterable[Path], root: Path) -> dict[str, list[Path]]:
    out: dict[str, list[Path]] = {}
    for f in sorted(files, key=_natural):
        out.setdefault(f.parent.relative_to(root).as_posix(), []).append(f)
    return out


def _unique_keys(files: list[Path]) -> dict[str, Path]:
    """Each file by its `stem_key`, only the keys exactly one file has."""
    keys = [stem_key(f) for f in files]
    return {k: f for k, f in zip(keys, files) if k and keys.count(k) == 1}


def _say_nothing(preds: list[Path], truths: list[Path]) -> bool:
    """Whether the names of the predictions and truths left say nothing about which
    pairs with which: no word of a `stem_key` on one side is on the other, and not both
    sides are numbered (``sample 1`` with ``sample 3_labels``, or ``1`` with ``3``, are
    named apart, not left unnamed)."""

    def key_words(files: list[Path]) -> set[str]:
        return {w for f in files for w in stem_key(f).split("_") if w}

    p_words, t_words = key_words(preds), key_words(truths)

    def numbered(ws: set[str]) -> bool:
        return any(any(c.isdigit() for c in w) for w in ws)

    return not (p_words & t_words) and not (numbered(p_words) and numbered(t_words))


def _pair_folder(
    preds: list[Path], truths: list[Path], by_order: bool = True
) -> list[tuple[Path, Path, str]]:
    """One folder's pairs: by shared `stem_key`, then (``by_order``) the rest by order
    only when as many predictions as truths are left and their names say nothing
    (`_say_nothing`); names that differ are never paired by order (they are reported
    as unpaired)."""
    p_keys, t_keys = _unique_keys(preds), _unique_keys(truths)
    pairs = [(p, t_keys[k], BY_NAME) for k, p in p_keys.items() if k in t_keys]
    used = {p for p, _, _ in pairs} | {t for _, t, _ in pairs}
    rest_p = [p for p in preds if p not in used]
    rest_t = [t for t in truths if t not in used]
    if by_order and len(rest_p) == len(rest_t) and _say_nothing(rest_p, rest_t):
        pairs += [(p, t, BY_POSITION) for p, t in zip(rest_p, rest_t)]
    return sorted(pairs, key=lambda x: _natural(x[0]))


def propose_pairs(
    preds: Iterable[Path], pred_root: Path, truths: Iterable[Path], truth_root: Path
) -> tuple[list[tuple[str, Path, Path, str]], list[Path], list[Path]]:
    """``(pairs, predictions without a truth, truths without a prediction)``; each pair
    is ``(condition, prediction, truth, how)``, ``how`` `BY_NAME` or `BY_POSITION`.
    Predictions and truths pair within the same sub-folder of their roots, so the same
    image number in two conditions never crosses (one folder of each pair whatever their
    names); the condition is that sub-folder (the prediction root's own name for ``"."``).
    A sub-folder of predictions with no truth sub-folder of its name (a run's condition
    folders scored against one flat folder of truths) pairs with the truths straight in
    the truth root, by name only: those are shared, so never paired by order."""
    p_by, t_by = _by_folder(preds, pred_root), _by_folder(truths, truth_root)
    if len(p_by) == 1 and len(t_by) == 1:  # one folder each (images/ beside labels/): they pair
        t_by = {next(iter(p_by)): next(iter(t_by.values()))}
    pairs: list[tuple[str, Path, Path, str]] = []
    for folder, ps in sorted(p_by.items(), key=lambda kv: _natural(Path(kv[0]))):
        condition = pred_root.name if folder == "." else folder
        shared = folder not in t_by and folder != "."
        taken = {t for _, _, t, _ in pairs}
        ts = [t for t in t_by.get(".", []) if t not in taken] if shared else t_by.get(folder, [])
        pairs += [(condition, p, t, how) for p, t, how in _pair_folder(ps, ts, not shared)]
    paired = {p for _, p, _, _ in pairs} | {t for _, _, t, _ in pairs}
    lone_p = [p for ps in p_by.values() for p in ps if p not in paired]
    lone_t = [t for ts in t_by.values() for t in ts if t not in paired]
    return pairs, lone_p, lone_t


__all__ = [
    "BY_NAME",
    "BY_POSITION",
    "LABEL_MODES",
    "LABEL_WORDS",
    "holds_labels",
    "is_label_image",
    "label_partners",
    "named_as_labels",
    "propose_pairs",
    "reads_as_labels",
    "split_labels",
    "stem_key",
    "words",
]

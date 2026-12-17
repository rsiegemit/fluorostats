"""The quant commands' settings given in µm (µm², µm³), in the pixels a file measures.

`min_size_voxels` turns a size limit into voxels; `note_um_in_pixels` says when a setting was
measured at 1 µm per pixel because the file has no calibration (``um_in_pixels``), and
`note_size_limit` when a size limit removed most of the signal (``size_limit``).
"""

from __future__ import annotations

from typing import Any

import numpy as np

from . import cli_objects, notes, objects, segment, split_refine
from . import io as iq_io


# The run's settings given in µm (µm², µm³), each counted in pixels where a file has no calibration.
UM_SETTINGS = (
    "bg_radius_um",
    "local_block_um",
    "min_size_um3",
    "min_size_um2",
    "split_min_distance_um",
    "seed_sigma_um",
    "extent_local_otsu_um",
    "min_diameter_um",  # Live/Dead's size limit, a disk's diameter
)


# The ones measured in-plane only (`preprocess.background_radii`); the rest along every axis.
IN_PLANE_UM = frozenset({"bg_radius_um", "min_diameter_um"})


def in_pixels(meta: dict, settings: dict) -> tuple[list[str], list[str]]:
    """The settings given in µm (`UM_SETTINGS`, the ones set above 0) that are measured along
    an axis ``meta``'s file does not calibrate, and those axes: an in-plane setting
    (`IN_PLANE_UM`) never along z."""
    if not any((settings.get(k) or 0) > 0 for k in UM_SETTINGS):
        return [], []
    bare = [a for a, source in iq_io.axis_sources(meta).items() if source == "default"]
    on = {k: [a for a in bare if a != "z" or k not in IN_PLANE_UM] for k in UM_SETTINGS}
    used = [k for k in UM_SETTINGS if (settings.get(k) or 0) > 0 and on[k]]
    return used, [a for a in bare if any(a in on[k] for k in used)]


def note_um_in_pixels(meta: dict, settings: dict, group: str = "", default_px: int = 0) -> None:
    """Note (``um_in_pixels``) when settings given in µm (`UM_SETTINGS`, the ones set above 0)
    are measured along an axis the file does not calibrate, 1 µm per pixel (slice) assumed
    there: the settings (``settings``), those axes (``axes``) and, for a size limit, the
    µm³ (``size_um3``; µm², ``size_um2``) given and the voxels (pixels) it came to
    (``size_voxels``).
    A Live/Dead size limit (``min_diameter_um``) is not measured so but replaced by the
    pixels ``default_px``: recorded as ``diameter_um`` and ``size_px`` (r41 HV-C).
    The text names each by its option, or by its manifest key in ``group`` (seg.bg_radius_um); which settings and axes are `in_pixels`'."""
    used, axes = in_pixels(meta, settings)
    if not used:
        return
    lacks = " or ".join(
        w for w, ax in (("pixel size", "yx"), ("z-step", "z")) if set(ax) & set(axes)
    )
    per = " and per ".join(w for w, ax in (("pixel", "yx"), ("slice", "z")) if set(ax) & set(axes))
    size: dict[str, Any] = {}
    said = ""
    if key := next((k for k in ("min_size_um3", "min_size_um2") if k in used), None):
        n = min_size_voxels(0, settings[key], meta["voxel_size_um"])
        size = {key.removeprefix("min_"): settings[key], "size_voxels": n}
        unit = "µm³" if key.endswith("3") else "µm²"
        said = f" (the {settings[key]:g} {unit} size limit came to {n} "
        said += f"{'voxels' if unit == 'µm³' else 'px'})"

    def named(k: str) -> str:
        return f"{group}.{k}" if group else f"--{k.replace('_', '-')}"

    # a replaced size limit is said apart: it was not measured at 1 µm per pixel (r42 HV-E)
    replaced = "min_diameter_um" in used and default_px > 0
    measured = [k for k in used if not (replaced and k == "min_diameter_um")]
    clauses = []
    if measured:
        clauses.append(
            f"{', '.join(map(named, measured))} {'was' if len(measured) == 1 else 'were'} "
            f"measured with 1 µm per {per} assumed, not in the sample{said}"
        )
    if replaced:
        size = {"diameter_um": settings["min_diameter_um"], "size_px": default_px}
        clauses.append(
            f"the {settings['min_diameter_um']:g} µm size limit ({named('min_diameter_um')}) "
            f"was replaced by the default of {default_px} px"
        )
    notes.note(
        f"the file has no {lacks}, so {', and '.join(clauses)}; give the "
        f"{lacks.replace(' or ', ' and ')} to measure {'it' if len(used) == 1 else 'them'} "
        "in the sample.",
        "um_in_pixels",
        settings=used,
        axes=axes,
        **size,
    )


def um_split_settings(
    split_min_distance_um: float, seeds: str, refine: split_refine.Refine = split_refine.Refine()
) -> dict:
    """The settings in µm a split of touching objects reads (`note_um_in_pixels`): its
    distance, the blob size of ``seeds`` (`cli_objects.seeds_spec`) "log", and the local-Otsu margin of
    ``refine``'s intensity flood; none without a split."""
    flooded = refine.flood == "intensity"
    if not (cli_objects.splits(split_min_distance_um, seeds) or flooded):
        return {}
    kind, value = objects.parse_seeds(seeds)
    return {
        "split_min_distance_um": split_min_distance_um,
        "seed_sigma_um": value if kind == "log" else 0,
        **({"extent_local_otsu_um": refine.extent_um} if flooded else {}),
    }


def min_size_voxels(min_size: int, size_um: float, voxel_size_um) -> int:
    """The size limit a run applies, in voxels (pixels): ``size_um`` (--min-size-um3 of a
    stack, --min-size-um2 of an image) in voxels of ``voxel_size_um`` when it is set
    (`segment.size_in_voxels`), else --min-size."""
    if size_um <= 0:
        return min_size
    return segment.size_in_voxels(size_um, tuple(float(v) for v in voxel_size_um))


def note_size_limit(
    whole: np.ndarray, mask: np.ndarray, min_size: int, ndim: int, size_um: float = 0.0
) -> None:
    """Note (``size_limit``) when ``min_size`` removed most of the segmented signal:
    --min-size counts pixels (voxels), so at a low magnification it drops whole cells. A
    limit given in µm³ (µm², ``size_um``) is said as given and recorded (``size_um3``,
    ``size_um2``)."""
    n_whole, n_kept = int(np.count_nonzero(whole)), int(np.count_nonzero(mask))
    if n_whole == 0 or n_kept >= segment.SIZE_LIMIT_KEPT * n_whole:
        return
    unit = "px" if ndim == 2 else "voxels"
    removed = f"removed {1 - n_kept / n_whole:.0%} of the signal"
    if size_um > 0:
        area = ndim == 2
        given: dict[str, Any] = {"size_um2" if area else "size_um3": size_um}
        notes.note(
            f"objects under {min_size} {unit} ({size_um:g} {'µm²' if area else 'µm³'}) were "
            f"dropped, and that {removed}; if the cells are that small here, set a smaller "
            f"{'--min-size-um2' if area else '--min-size-um3'}.",
            "size_limit",
            min_size_px=min_size,
            removed=round(1 - n_kept / n_whole, 3),
            **given,
        )
        return
    notes.note(
        f"objects under {min_size} {unit} were dropped, and that {removed}; if the cells are "
        "that small here (a low magnification: --min-size counts pixels, not µm), set a "
        "smaller --min-size.",
        "size_limit",
        min_size_px=min_size,
        removed=round(1 - n_kept / n_whole, 3),
    )

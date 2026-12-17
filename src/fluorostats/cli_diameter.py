"""--nucleus-diameter-um of quant3d and quant2d: the dense_nuclei preset's size-dependent
settings carried to the sample's nuclei (`presets.scaled`), at a diameter given in µm or
estimated from the files themselves (``auto``: `nucleus_size.estimate_diameter_um` of each
file's measured channel, the median over the files, so every file is measured alike).
Options given as well still win; the run records the diameter, how it was obtained and the
values it set (``nucleus_diameter`` in run_config.json)."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import click
import numpy as np

from . import cli_measure, nucleus_size, parallel, preprocess, presets, report
from . import io as iq_io

AUTO = "auto"
# The preset the diameter scales: the one chosen at a nucleus size.
SCALED_PRESET = "dense_nuclei"
_SIZE_WORDS = {"x": "pixel size", "y": "pixel size", "z": "z-step"}


class Uncalibrated(ValueError):
    """A file whose nuclei cannot be measured in µm: it does not say its voxel size."""


class _Diameter(click.FloatRange):
    """A positive number of µm, or ``auto``: a range above 0, so the interface's form and
    its check before a job (`gui.forms`, `gui.job_spec`) take it as any such number."""

    name = "µm|auto"

    def __init__(self) -> None:
        super().__init__(min=0.0, min_open=True)

    def convert(self, value: Any, param, ctx) -> Any:  # a float, or AUTO
        if value == AUTO:
            return AUTO
        try:
            number = float(value)
        except (TypeError, ValueError):
            self.fail(f"must be a number of µm or {AUTO!r}, got {value!r}", param, ctx)
        if not (math.isfinite(number) and number > 0):
            self.fail(f"must be above 0 µm, got {value!r}", param, ctx)
        return number


option = click.option(
    "--nucleus-diameter-um",
    type=_Diameter(),
    default=None,
    help=f"With --preset {SCALED_PRESET}: the typical nucleus diameter of the sample in µm "
    "(equivalent-sphere), to which the preset's background radius and split distance are "
    "scaled in proportion and its size limit as the cube (an area: the square); "
    f"{presets.DENSE_NUCLEUS_DIAMETER_UM:g} µm, the nuclei it was chosen on, keeps its values. "
    f"{AUTO!r} estimates it from the files (the median of each file's estimate; files with "
    "no calibration need --pixel-size-um, and --z-step-um for stacks, 1 to work in pixels). "
    f"Options given as well win {report.CHANGES_RESULTS}",
)


def estimate_loaded(
    command: str,
    arr: np.ndarray,
    meta: dict,
    ch_override=None,
    downsample_xy: int = 1,
    auto_crop: bool = False,
    in_pixels: bool = False,
) -> float:
    """The nucleus diameter in µm of a loaded file (quant3d's (C, Z, Y, X), quant2d's
    (C, Y, X)), on the channel and grid ``command`` measures. ValueError when its size is not
    known along an axis measured (unless ``in_pixels``: then in pixels, 1 µm each), or it has
    no nucleus-like blob."""
    if command == "quant3d":
        arr, meta = cli_measure.pooled_volume(arr, meta, downsample_xy)
    elif auto_crop:
        arr = preprocess.auto_crop(arr)[0]
    bare = {a for a, s in iq_io.axis_sources(meta).items() if s == "default"}
    bare -= set() if command == "quant3d" else {"z"}
    if bare and not in_pixels:
        words = " and ".join(sorted({_SIZE_WORDS[a] for a in bare}))
        raise Uncalibrated(
            f"the file does not say its {words}, so its nuclei cannot be measured in µm"
        )
    ch = preprocess.green_channel_index(meta["channel_names"], arr.shape[0], ch_override)
    image = arr[ch]
    return nucleus_size.estimate_diameter_um(image, meta["voxel_size_um"][-image.ndim :])


def _estimate(command: str, path: Path, ch_override, downsample_xy: int, auto_crop: bool) -> float:
    """One file's nucleus diameter in µm (`estimate_loaded`), named by the file when it fails."""
    loaded = iq_io.load_volume(path) if command == "quant3d" else iq_io.load_image(path)
    try:
        return estimate_loaded(command, *loaded, ch_override, downsample_xy, auto_crop)
    except ValueError as err:
        raise type(err)(f"{Path(path).name}: {err}") from err


def resolve(
    command: str,
    preset: str,
    diameter: float | str | None,
    files: list[Path],
    workers: int,
    *,
    ch_override=None,
    downsample_xy: int = 1,
    auto_crop: bool = False,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The settings ``diameter`` changes (those the preset filled, not given as well) and
    the record of it (None, and no change, without a diameter). UsageError without the
    preset it scales, or when ``auto`` cannot estimate a file."""
    if diameter is None:
        return {}, None
    if preset != SCALED_PRESET:
        raise click.UsageError(
            f"--nucleus-diameter-um scales --preset {SCALED_PRESET}; give that preset too"
        )
    record: dict[str, Any] = {"source": "given"}
    if diameter == AUTO:
        click.echo(f"Estimating the nucleus diameter of {len(files)} file(s)")
        args = [(command, f, ch_override, downsample_xy, auto_crop) for f in files]
        try:
            each = parallel.map_stacks(_estimate, args, workers, lambda i: None)
        except Uncalibrated as err:
            raise click.UsageError(
                f"--nucleus-diameter-um {AUTO}: {err}; give --pixel-size-um (and --z-step-um "
                "for stacks; 1 to work in pixels) or the diameter in µm"
            ) from err
        except ValueError as err:
            raise click.UsageError(f"--nucleus-diameter-um {AUTO}: {err}") from err
        diameter = float(np.median(each))
        record = {"source": "estimated", "estimates_um": {str(f): d for f, d in zip(files, each)}}
        click.echo(f"Nucleus diameter: {diameter:.2f} µm (the median of the files' estimates)")
    sizes = presets.PRESETS[SCALED_PRESET].scales
    values = {
        k: v
        for k, v in presets.scaled(SCALED_PRESET, command, float(diameter)).items()
        if k in sizes
    }
    source = click.get_current_context().get_parameter_source
    filled = {
        k: v for k, v in values.items() if source(k) is click.core.ParameterSource.DEFAULT_MAP
    }
    return filled, {
        "diameter_um": float(diameter),
        **record,
        "reference_um": presets.DENSE_NUCLEUS_DIAMETER_UM,
        "settings": values,
    }


__all__ = ["AUTO", "SCALED_PRESET", "Uncalibrated", "estimate_loaded", "option", "resolve"]

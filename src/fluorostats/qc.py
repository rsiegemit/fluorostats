"""Quality-control overlay images for visual verification."""

from __future__ import annotations

from pathlib import Path

import imageio.v3 as iio
import numpy as np

from .colors import FOUND_COLOR, FOUND_RGB  # noqa: F401  (FOUND_COLOR: domains figures)

# The colour a mask is drawn in over its image: what an analysis found, as on screen.
MASK_OVERLAY_RGB: tuple[int, int, int] = (FOUND_RGB[0], FOUND_RGB[1], FOUND_RGB[2])


def overlay_3d(
    vol: np.ndarray,
    mask: np.ndarray,
    out_path: Path,
    alpha: float = 0.5,
) -> None:
    """Save a MIP overlay: grayscale intensity + magenta mask.

    Parameters
    ----------
    vol : ndarray (Z, Y, X)
        Single-channel intensity volume.
    mask : ndarray (Z, Y, X)
        Binary mask, same shape as vol.
    out_path : Path
        Output PNG path.
    alpha : float
        Mask overlay opacity (0–1).
    """
    # Maximum intensity projection along Z
    mip_intensity = vol.max(axis=0).astype(np.float64)
    mip_mask = mask.max(axis=0)

    _save_overlay(mip_intensity, mip_mask, out_path, alpha)


def overlay_2d(
    img: np.ndarray,
    mask: np.ndarray,
    out_path: Path,
    alpha: float = 0.5,
) -> None:
    """Save a 2D overlay: grayscale intensity + magenta mask.

    Parameters
    ----------
    img : ndarray (Y, X)
        Single-channel intensity image.
    mask : ndarray (Y, X)
        Binary mask.
    out_path : Path
        Output PNG path.
    alpha : float
        Mask overlay opacity (0–1).
    """
    _save_overlay(img.astype(np.float64), mask, out_path, alpha)


def overlay_rgb(
    intensity: np.ndarray,
    mask: np.ndarray,
    color: tuple[int, int, int] = MASK_OVERLAY_RGB,
    alpha: float = 0.5,
) -> np.ndarray:
    """A 2D image stretched min-max to grey, with ``mask`` blended in ``color``.

    Returns a ``uint8`` (Y, X, 3) image; a flat image is black. The one overlay
    rule shared by the QC PNGs and `projections.mip_overlay`.
    """
    intensity = np.asarray(intensity, dtype=np.float64)
    vmin, vmax = intensity.min(), intensity.max()
    if vmax > vmin:
        gray = ((intensity - vmin) / (vmax - vmin) * 255).astype(np.uint8)
    else:
        gray = np.zeros_like(intensity, dtype=np.uint8)
    rgb = np.stack([gray, gray, gray], axis=-1).astype(np.float64)
    sel = np.asarray(mask, dtype=bool)
    rgb[sel] = rgb[sel] * (1 - alpha) + np.asarray(color, dtype=float) * alpha
    return rgb.astype(np.uint8)


# The fewest pixels an overlay's longer side is written at: a smaller image is enlarged by a
# whole factor, each pixel a block of equal ones (nearest neighbour, nothing smoothed or
# invented), so a tiny field is still legible where the overlay is shown.
OVERLAY_MIN_PX = 512


def legible(rgb: np.ndarray, min_px: int = OVERLAY_MIN_PX) -> np.ndarray:
    """``rgb`` enlarged by the smallest whole factor that brings its longer side to
    ``min_px`` (each pixel repeated); unchanged when it is that big already."""
    factor = -(-min_px // max(1, max(rgb.shape[:2])))
    return rgb if factor <= 1 else np.repeat(np.repeat(rgb, factor, axis=0), factor, axis=1)


def _save_overlay(
    intensity: np.ndarray,
    mask: np.ndarray,
    out_path: Path,
    alpha: float,
) -> None:
    """Write `overlay_rgb` (the mask in `MASK_OVERLAY_RGB`) to ``out_path``, a small image enlarged (`legible`)."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    iio.imwrite(str(out_path), legible(overlay_rgb(intensity, mask, alpha=alpha)))

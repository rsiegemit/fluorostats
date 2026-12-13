"""3D mask visualisation: isosurface meshes and voxel clouds.

Produces publication-style reconstructions on a physical-micrometre
grid, suitable for side-by-side material/condition comparisons.

Both renderers downsample the mask first (configurable per axis) to
keep mesh sizes manageable; pass ``downsample=(1, 1, 1)`` for full
resolution.

The µm axis labels and scale bars assume a calibrated ``voxel_size_um``
(``(z, y, x)`` in µm, e.g. ``meta["voxel_size_um"]`` from `fluorostats.io`). The
default ``(1, 1, 1)`` means voxel units: the axes then count voxels and a
"100 µm" bar is 100 voxels long.
"""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
from mpl_toolkits.mplot3d.art3d import Poly3DCollection
from mpl_toolkits.mplot3d import Axes3D
from skimage.measure import marching_cubes

from .colors import CHROME
from .pubfig import DARK_PALETTE, PALETTE, save_figure, tight_layout


# Where a scale bar starts, as a share of the box from its corner, and how far behind
# it (further along y) its label sits, as a share of the box's y extent.
_BAR_INSET, _LABEL_LIFT = 0.1, 0.03
# A scale bar takes at most this share of the box's width.
_BAR_SHARE = 1 / 3


def scalebar_length(extent_um: float) -> float:
    """The longest round scale bar (1, 2 or 5 × a power of ten, in µm) at most `_BAR_SHARE`
    of ``extent_um``, so a bar on a small volume stays inside its box (r16 figure sweep)."""
    most = extent_um * _BAR_SHARE
    power = 10.0 ** np.floor(np.log10(most))
    return float(max(m * power for m in (1, 2, 5) if m * power <= most))


# ---------------------------------------------------------------------------
# Downsampling
# ---------------------------------------------------------------------------


def block_reduce_max(mask: np.ndarray, factors: tuple[int, int, int]) -> np.ndarray:
    """Max-pool a 3D mask by integer factors per axis.

    Trailing voxels that don't fill a block are dropped (matches the
    behaviour of `skimage.measure.block_reduce` with `func=np.max` but
    avoids the float upcast).
    """
    fz, fy, fx = factors
    nz, ny, nx = mask.shape
    nz2, ny2, nx2 = nz // fz, ny // fy, nx // fx
    if nz2 == 0 or ny2 == 0 or nx2 == 0:
        return np.zeros((max(1, nz2), max(1, ny2), max(1, nx2)), dtype=mask.dtype)
    m = mask[: nz2 * fz, : ny2 * fy, : nx2 * fx]
    return m.reshape(nz2, fz, ny2, fy, nx2, fx).max(axis=(1, 3, 5))


# ---------------------------------------------------------------------------
# Isosurface mesh
# ---------------------------------------------------------------------------


def render_isosurface(
    mask: np.ndarray,
    voxel_size_um: tuple[float, float, float] = (1.0, 1.0, 1.0),
    ax: Axes3D | None = None,
    color: str = CHROME["mask_3d"],
    alpha: float = 0.95,
    downsample: tuple[int, int, int] = (1, 4, 4),
    scalebar_um: float | None = 100.0,
    elev: float = 22.0,
    azim: float = -58.0,
    grid: bool = True,
    title: str | None = None,
    style: str = "light",
    smooth_iter: int = 0,
    shade: bool = True,
) -> Axes3D:
    """Marching-cubes isosurface render on a physical-micrometre grid.

    Parameters
    ----------
    style : "light" | "dark"
        ``"light"`` keeps the white-on-grey publication look. ``"dark"``
        renders on a black background with bright mesh and faint grey
        grid, for dark presentation slides.
    smooth_iter : int
        Number of Laplacian smoothing passes applied to the vertex
        positions before rendering. 0 = raw marching-cubes (slightly
        faceted); 1–3 = smoother tubes. Each pass averages every vertex
        with the centroid of its face-neighbours.
    shade : bool
        When True, lets matplotlib apply per-face shading based on the
        light source instead of a flat fill — gives the mesh visible
        depth.

    Returns the matplotlib ``Axes3D``.
    """
    if ax is None:
        fig = plt.figure(figsize=(6, 5))
        ax = fig.add_subplot(111, projection="3d")
    ds = block_reduce_max(mask.astype(np.uint8), downsample)
    theme = _theme(style)
    bg, text_color, scalebar_color = theme["background"], theme["text"], theme["scalebar"]

    if ds.sum() < 100:
        ax.set_facecolor(bg)
        ax.text2D(
            0.5,
            0.5,
            "(insufficient signal)",
            ha="center",
            va="center",
            transform=ax.transAxes,
            color=text_color,
        )
        if title:
            ax.set_title(title, color=text_color)
        return ax
    spacing = (
        voxel_size_um[0] * downsample[0],
        voxel_size_um[1] * downsample[1],
        voxel_size_um[2] * downsample[2],
    )
    ax.add_collection3d(_isosurface_mesh(ds, spacing, smooth_iter, shade, color, alpha))
    nz, ny, nx = ds.shape
    box = (nx * spacing[2], ny * spacing[1], nz * spacing[0])
    _style_mesh_axes(ax, box, theme, grid)
    ax.view_init(elev=elev, azim=azim)
    if scalebar_um:
        # on the floor, set in from the corner, its label above it: clear of the axis's
        # tick labels and its "0" (r16 figure sweep)
        x0, y0 = box[0] * _BAR_INSET, box[1] * _BAR_INSET
        ax.plot(
            [x0, x0 + scalebar_um], [y0, y0], [0, 0], color=scalebar_color, linewidth=3.0, zorder=10
        )
        ax.text(
            x0 + scalebar_um / 2,
            y0 + box[1] * _LABEL_LIFT,
            0,
            f"{scalebar_um:g} µm",
            color=scalebar_color,
            ha="center",
            va="bottom",
            fontsize=10,
            fontweight="semibold",
        )
    if title:
        ax.set_title(title, color=text_color)
    return ax


# Isosurface themes by ``style`` name: colours, and whether the axes are bare (no
# ticks or µm labels, bounding box drawn instead) as on dark slides.
THEMES = {
    "light": {
        "background": "white",
        "grid": CHROME["grid_3d"],
        "text": PALETTE["ink"],
        "scalebar": PALETTE["ink"],
        "bare_axes": False,
    },
    "dark": {
        "background": DARK_PALETTE["background"],
        "grid": DARK_PALETTE["grid"],
        "text": DARK_PALETTE["ink"],
        "scalebar": DARK_PALETTE["scalebar"],
        "bare_axes": True,
    },
}


def _theme(style: str) -> dict:
    """The :data:`THEMES` entry for ``style``; ValueError naming the valid styles."""
    if style not in THEMES:
        raise ValueError(f"style must be one of {tuple(THEMES)}, got {style!r}")
    return THEMES[style]


def _surface(ds, spacing, smooth_iter: int) -> tuple[np.ndarray, np.ndarray]:
    """Marching-cubes surface of a binary (Z, Y, X) volume with ``spacing`` per axis:
    vertices (N, 3) as (x, y, z) and faces (M, 3) of vertex indices."""
    padded = np.pad(ds, 1, mode="constant", constant_values=0)
    verts, faces, _, _ = marching_cubes(padded.astype(np.float32), level=0.5, spacing=spacing)
    if smooth_iter > 0:
        verts = _laplacian_smooth(verts, faces, n_iter=smooth_iter)
    return verts[:, [2, 1, 0]], faces


def _isosurface_mesh(ds, spacing, smooth_iter: int, shade: bool, color: str, alpha: float):
    """Marching-cubes mesh of a binary volume as a Poly3DCollection.

    With ``shade``, each face is lit by a Lambertian dot product with a fixed
    light; otherwise it is a flat fill.
    """
    verts_xyz, faces = _surface(ds, spacing, smooth_iter)
    polys = verts_xyz[faces]
    if not shade:
        mesh = Poly3DCollection(polys, alpha=alpha, facecolor=color, edgecolor="none", linewidth=0)
        mesh.set_facecolor(color)
        return mesh
    from matplotlib.colors import to_rgb

    rgb = np.array(to_rgb(color))
    e1 = polys[:, 1] - polys[:, 0]
    e2 = polys[:, 2] - polys[:, 0]
    normals = np.cross(e1, e2)
    norm = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.divide(normals, np.where(norm == 0, 1, norm))
    light = np.array(
        [
            np.cos(np.radians(45)) * np.cos(np.radians(315)),
            np.cos(np.radians(45)) * np.sin(np.radians(315)),
            np.sin(np.radians(45)),
        ]
    )
    shading = np.clip(normals @ light, 0.0, 1.0)
    intensities = 0.55 + 0.45 * shading
    face_colors = rgb[None, :] * intensities[:, None]
    face_colors = np.clip(face_colors, 0, 1)
    face_rgba = np.concatenate([face_colors, np.full((face_colors.shape[0], 1), alpha)], axis=1)
    return Poly3DCollection(polys, facecolors=face_rgba, edgecolor="none", linewidth=0)


def _style_mesh_axes(ax, box, theme: dict, grid: bool) -> None:
    """Physical-µm limits, aspect, panes, grid and labels for an isosurface axis."""
    bg, grid_color, text_color = theme["background"], theme["grid"], theme["text"]
    ax.set_xlim(0, box[0])
    ax.set_ylim(0, box[1])
    ax.set_zlim(0, box[2])
    ax.set_box_aspect(box)
    ax.set_facecolor(bg)
    for pane in (ax.xaxis.pane, ax.yaxis.pane, ax.zaxis.pane):
        pane.fill = False
        pane.set_edgecolor(grid_color)
    ax.grid(grid, color=grid_color, linewidth=0.5)
    ax.tick_params(axis="both", labelsize=7, length=2, colors=text_color)
    ax.xaxis.label.set_color(text_color)
    ax.yaxis.label.set_color(text_color)
    ax.zaxis.label.set_color(text_color)
    if theme["bare_axes"]:
        ax.set_xticks([])
        ax.set_yticks([])
        ax.set_zticks([])
        # Draw the bounding-box edges explicitly for the dark grid look
        for edge in _box_edges(box):
            ax.plot(*edge, color=grid_color, linewidth=0.6, alpha=0.7, zorder=0)
    else:
        ax.set_xlabel("µm")
        ax.set_ylabel("µm")
        ax.set_zlabel("µm")


# ---------------------------------------------------------------------------
# Smoothing + box helpers
# ---------------------------------------------------------------------------


def _laplacian_smooth(verts: np.ndarray, faces: np.ndarray, n_iter: int = 1) -> np.ndarray:
    """Move each vertex halfway toward the centroid of its face-neighbours.

    Plain Laplacian smoothing (no Taubin inflation step, so every pass shrinks the
    mesh slightly) — softens the marching-cubes staircase without melting away
    fine branches when ``n_iter`` is small (1–3).
    """
    v = verts.astype(np.float64).copy()
    n_v = v.shape[0]
    for _ in range(n_iter):
        sums = np.zeros_like(v)
        counts = np.zeros(n_v, dtype=np.int64)
        for col_a, col_b in ((0, 1), (1, 2), (2, 0)):
            a = faces[:, col_a]
            b = faces[:, col_b]
            np.add.at(sums, a, v[b])
            np.add.at(counts, a, 1)
            np.add.at(sums, b, v[a])
            np.add.at(counts, b, 1)
        mask = counts > 0
        v_new = v.copy()
        v_new[mask] = 0.5 * v[mask] + 0.5 * (sums[mask] / counts[mask, None])
        v = v_new
    return v


def _box_edges(box: tuple[float, float, float]):
    """12 edges of the bounding box for explicit grid rendering."""
    x, y, z = box
    corners = [
        (0, 0, 0),
        (x, 0, 0),
        (x, y, 0),
        (0, y, 0),
        (0, 0, z),
        (x, 0, z),
        (x, y, z),
        (0, y, z),
    ]
    pairs = [
        (0, 1),
        (1, 2),
        (2, 3),
        (3, 0),
        (4, 5),
        (5, 6),
        (6, 7),
        (7, 4),
        (0, 4),
        (1, 5),
        (2, 6),
        (3, 7),
    ]
    for i, j in pairs:
        a, b = corners[i], corners[j]
        yield ([a[0], b[0]], [a[1], b[1]], [a[2], b[2]])


# ---------------------------------------------------------------------------
# Voxel cloud
# ---------------------------------------------------------------------------


def render_voxel_cloud(
    mask: np.ndarray,
    voxel_size_um: tuple[float, float, float] = (1.0, 1.0, 1.0),
    ax: Axes3D | None = None,
    color: str = CHROME["mask_3d"],
    alpha: float = 0.4,
    downsample: tuple[int, int, int] = (1, 8, 8),
    elev: float = 22.0,
    azim: float = -58.0,
    title: str | None = None,
) -> Axes3D:
    """Voxel-cloud render — chunky but clear "is there material here?"."""
    if ax is None:
        fig = plt.figure(figsize=(6, 5))
        ax = fig.add_subplot(111, projection="3d")
    ds = block_reduce_max(mask.astype(bool), downsample)
    if ds.sum() == 0:
        ax.text2D(0.5, 0.5, "(no signal)", ha="center", va="center", transform=ax.transAxes)
        if title:
            ax.set_title(title, fontsize=11)
        return ax
    # matplotlib voxels() indexes as (X, Y, Z), so we transpose from (Z, Y, X).
    ax.voxels(ds.transpose(2, 1, 0), facecolors=color, edgecolor=None, alpha=alpha)
    nz, ny, nx = ds.shape
    # physical box aspect (accounts for anisotropic voxels + per-axis downsample)
    spacing = (
        voxel_size_um[0] * downsample[0],
        voxel_size_um[1] * downsample[1],
        voxel_size_um[2] * downsample[2],
    )
    ax.set_box_aspect((nx * spacing[2], ny * spacing[1], nz * spacing[0]))
    ax.view_init(elev=elev, azim=azim)
    ax.set_xticks([])
    ax.set_yticks([])
    ax.set_zticks([])
    if title:
        ax.set_title(title, fontsize=11)
    return ax


# ---------------------------------------------------------------------------
# Save helper for one-stop rendering
# ---------------------------------------------------------------------------


def save_isosurface(
    mask: np.ndarray,
    out_path: str | Path | Sequence[str | Path],
    voxel_size_um: tuple[float, float, float] = (1.0, 1.0, 1.0),
    **kwargs,
) -> None:
    """Render a single isosurface (`render_isosurface`, ``kwargs`` passed on) to
    ``out_path``: one path, or several (e.g. PNG, PDF and SVG of the same figure)."""
    _save_render(render_isosurface, mask, out_path, voxel_size_um, kwargs)


def save_voxel_cloud(
    mask: np.ndarray,
    out_path: str | Path | Sequence[str | Path],
    voxel_size_um: tuple[float, float, float] = (1.0, 1.0, 1.0),
    **kwargs,
) -> None:
    """Render a voxel cloud (`render_voxel_cloud`) to disk, as `save_isosurface`."""
    _save_render(render_voxel_cloud, mask, out_path, voxel_size_um, kwargs)


def _save_render(render, mask, out_path, voxel_size_um, kwargs) -> None:
    """``render`` drawn on one 3D axis and written to each path of ``out_path``."""
    fig = plt.figure(figsize=(6, 5))
    ax = fig.add_subplot(111, projection="3d")
    render(mask, voxel_size_um=voxel_size_um, ax=ax, **kwargs)
    tight_layout(fig)
    paths = [out_path] if isinstance(out_path, (str, Path)) else list(out_path)
    save_figure(fig, dict.fromkeys(paths, 180), bbox_inches="tight")


# ---------------------------------------------------------------------------
# Mesh export
# ---------------------------------------------------------------------------


def isosurface_mesh(
    mask: np.ndarray,
    voxel_size_um: tuple[float, float, float] = (1.0, 1.0, 1.0),
    downsample: tuple[int, int, int] = (1, 4, 4),
    smooth_iter: int = 0,
) -> tuple[np.ndarray, np.ndarray]:
    """The surface `render_isosurface` draws for a (Z, Y, X) ``mask`` with the same
    ``downsample`` and ``smooth_iter``: vertices (N, 3) as (x, y, z) in µm and
    faces (M, 3) of vertex indices. ValueError when the downsampled mask is empty."""
    ds = block_reduce_max(mask.astype(np.uint8), downsample)
    if not ds.any():
        raise ValueError("the mask is empty: there is no surface to export")
    spacing = tuple(v * d for v, d in zip(voxel_size_um, downsample))
    return _surface(ds, spacing, smooth_iter)


def _write_obj(path: Path, verts: np.ndarray, faces: np.ndarray) -> None:
    """Wavefront OBJ: one ``v`` line per vertex, one 1-based ``f`` line per face."""
    with open(path, "w", encoding="ascii") as f:
        f.write("# fluorostats isosurface; coordinates in micrometres\n")
        np.savetxt(f, verts, fmt="v %.4f %.4f %.4f")
        np.savetxt(f, faces + 1, fmt="f %d %d %d")


def _write_stl(path: Path, verts: np.ndarray, faces: np.ndarray) -> None:
    """ASCII STL: each face with its unit normal; coordinates in micrometres."""
    tri = verts[faces]
    normals = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    length = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.divide(normals, np.where(length == 0, 1, length))
    rows = np.concatenate([normals, tri.reshape(len(tri), 9)], axis=1)
    vertex = "  vertex %.4f %.4f %.4f\n"
    facet = "facet normal %.6f %.6f %.6f\n outer loop\n" + vertex * 3 + " endloop\nendfacet"
    with open(path, "w", encoding="ascii") as f:
        f.write("solid fluorostats\n")
        np.savetxt(f, rows, fmt=facet)
        f.write("endsolid fluorostats\n")


# Mesh file formats by suffix: what `save_mesh` can write.
MESH_WRITERS = {".obj": _write_obj, ".stl": _write_stl}


def save_mesh(verts: np.ndarray, faces: np.ndarray, out_path: str | Path) -> None:
    """Write a mesh (as from `isosurface_mesh`) to ``out_path``, in the format its
    suffix names (:data:`MESH_WRITERS`: Wavefront OBJ or ASCII STL, both readable by
    Blender, MeshLab, ParaView and slicers). ValueError for another suffix."""
    out_path = Path(out_path)
    writer = MESH_WRITERS.get(out_path.suffix.lower())
    if writer is None:
        raise ValueError(f"mesh format must be one of {tuple(MESH_WRITERS)}, got {out_path.name}")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    writer(out_path, verts, faces)


__all__ = [
    "block_reduce_max",
    "isosurface_mesh",
    "render_isosurface",
    "render_voxel_cloud",
    "save_isosurface",
    "save_mesh",
    "save_voxel_cloud",
    "scalebar_length",
]

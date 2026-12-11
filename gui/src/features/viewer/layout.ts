// Where each plane sits in the viewer's world. World units are µm, so every
// pane keeps its true aspect and one scale bar serves them all. Pure functions.

import type { Axis } from "@/api/types";
import { planeGeometry, type PlaneGeometry } from "./maths";

type Shape = [number, number, number, number];
type Voxel = [number, number, number];

export interface Pane {
  axis: Axis;
  /** Top-left corner and size in µm. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Shown transposed (columns run down): the YZ pane beside XY in orthogonal view. */
  transpose: boolean;
  geo: PlaneGeometry;
  /** µm per plane row. */
  umPerRow: number;
}

export interface Layout {
  panes: Pane[];
  width: number;
  height: number;
}

function pane(shape: Shape, voxel: Voxel, axis: Axis, x: number, y: number, transpose = false): Pane {
  const geo = planeGeometry(shape, voxel, axis);
  const umPerRow = geo.umPerCol * geo.rowAspect;
  const across = geo.cols * geo.umPerCol;
  const down = geo.rows * umPerRow;
  return { axis, x, y, w: transpose ? down : across, h: transpose ? across : down, transpose, geo, umPerRow };
}

/** One plane perpendicular to `axis`. */
export function sliceLayout(shape: Shape, voxel: Voxel, axis: Axis): Layout {
  const p = pane(shape, voxel, axis, 0, 0);
  return { panes: [p], width: p.w, height: p.h };
}

/** XY with XZ below it and YZ (transposed, z across) to its right, sharing axes. */
export function orthoLayout(shape: Shape, voxel: Voxel): Layout {
  const xy = pane(shape, voxel, "z", 0, 0);
  const gap = Math.max(xy.w, xy.h) * 0.015;
  const xz = pane(shape, voxel, "y", 0, xy.h + gap);
  const yz = pane(shape, voxel, "x", xy.w + gap, 0, true);
  return { panes: [xy, xz, yz], width: xy.w + gap + yz.w, height: xy.h + gap + xz.h };
}

export interface Hit {
  pane: number;
  col: number;
  row: number;
}

/** The plane pixel under a world point, or null outside every pane. */
export function hitTest(layout: Layout, wx: number, wy: number): Hit | null {
  for (let i = 0; i < layout.panes.length; i++) {
    const p = layout.panes[i]!;
    const lx = wx - p.x;
    const ly = wy - p.y;
    if (lx < 0 || ly < 0 || lx >= p.w || ly >= p.h) continue;
    const [along, down] = p.transpose ? [ly, lx] : [lx, ly];
    const col = Math.min(p.geo.cols - 1, Math.floor(along / p.geo.umPerCol));
    const row = Math.min(p.geo.rows - 1, Math.floor(down / p.umPerRow));
    return { pane: i, col, row };
  }
  return null;
}

/** Stack coordinates of a plane pixel; the third coordinate is the plane's index. */
export function toStack(axis: Axis, col: number, row: number, index: Record<Axis, number>): Record<Axis, number> {
  if (axis === "z") return { x: col, y: row, z: index.z };
  if (axis === "y") return { x: col, z: row, y: index.y };
  return { y: col, z: row, x: index.x };
}

/** Crosshair lines of the orthogonal view for one pane, as world segments. */
export function crosshair(p: Pane, index: Record<Axis, number>): [number, number, number, number][] {
  const c = index[p.geo.colAxis] + 0.5;
  const r = index[p.geo.rowAxis] + 0.5;
  const a = c * p.geo.umPerCol;
  const d = r * p.umPerRow;
  const [vx, hy] = p.transpose ? [d, a] : [a, d];
  return [
    [p.x + vx, p.y, p.x + vx, p.y + p.h],
    [p.x, p.y + hy, p.x + p.w, p.y + hy],
  ];
}

/** The plane each pane shows, named by the two axes it spans. */
const PLANE_NAME: Record<Axis, string> = { z: "XY", y: "XZ", x: "YZ" };

/** Where each side strip of the orthogonal view starts on screen (px from the stage's top left), with
    its plane's name, so a reader knows which strip is which; the XY image is the view itself and goes unnamed. */
export function paneLabels(layout: Layout, view: { zoom: number; tx: number; ty: number }): { name: string; left: number; top: number }[] {
  return layout.panes.slice(1).map((p) => ({ name: PLANE_NAME[p.axis], left: view.tx + p.x * view.zoom, top: view.ty + p.y * view.zoom }));
}

/** The largest box of the layout's aspect that fits `width` × `height` (whole pixels): the image is
    framed at its own shape, so what sits beside it (the depth column) sits right against it. */
export function fittedBox(layout: Pick<Layout, "width" | "height">, width: number, height: number): { width: number; height: number } {
  const k = Math.max(0, Math.min(width / Math.max(layout.width, 1e-9), height / Math.max(layout.height, 1e-9)));
  return { width: Math.floor(layout.width * k), height: Math.floor(layout.height * k) };
}

/** Where the first pane's bottom-right corner is on screen, in px from the stage's top left:
    in the side views the scale bar sits there, on the XY image, never over the XZ strip below it. */
export function firstPaneCorner(layout: Layout, view: { zoom: number; tx: number; ty: number }): { right: number; bottom: number } {
  const p = layout.panes[0]!;
  return { right: view.tx + (p.x + p.w) * view.zoom, bottom: view.ty + (p.y + p.h) * view.zoom };
}

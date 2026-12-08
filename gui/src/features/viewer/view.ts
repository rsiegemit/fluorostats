// The pan/zoom transform of the canvas: screen = world × zoom + (tx, ty).
// World units are µm, so zoom is screen pixels per µm. Pure functions.

export interface View {
  zoom: number;
  tx: number;
  ty: number;
}

export const MIN_ZOOM = 0.002;
export const MAX_ZOOM = 2000;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Fit a `w` × `h` world box centred in a `vw` × `vh` viewport with `pad` pixels around it. */
export function fitView(w: number, h: number, vw: number, vh: number, pad = 24): View {
  const zoom = clampZoom(Math.min((vw - 2 * pad) / Math.max(w, 1e-9), (vh - 2 * pad) / Math.max(h, 1e-9)));
  return { zoom, tx: (vw - w * zoom) / 2, ty: (vh - h * zoom) / 2 };
}

/** Zoom by `factor` keeping the screen point (`sx`, `sy`) fixed. */
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const zoom = clampZoom(v.zoom * factor);
  const k = zoom / v.zoom;
  return { zoom, tx: sx - (sx - v.tx) * k, ty: sy - (sy - v.ty) * k };
}

/** The world point under a screen point. */
export const toWorld = (v: View, sx: number, sy: number): [number, number] => [(sx - v.tx) / v.zoom, (sy - v.ty) / v.zoom];

/** A wheel delta as a zoom factor (trackpads send small deltas, mice large ones). */
export const wheelFactor = (deltaY: number) => Math.exp(-Math.max(-300, Math.min(300, deltaY)) * 0.0022);

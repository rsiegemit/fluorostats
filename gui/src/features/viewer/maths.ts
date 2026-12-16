// Pure maths of the 2D viewer: display mapping and compositing, scale bars,
// overlay index mapping, auto-contrast and plane geometry. No DOM, no React.

import type { Axis } from "@/api/types";

/** A channel's display settings as the compositor needs them. */
export interface ChannelLook {
  min: number;
  max: number;
  gamma: number;
  /** RGB weights in [0, 1]. */
  rgb: [number, number, number];
}

/** One display byte (0–255) mapped through the contrast window and gamma to [0, 1]. */
export function displayValue(v: number, min: number, max: number, gamma: number): number {
  const span = max - min;
  const t = span <= 0 ? (v >= max ? 1 : 0) : (v - min) / span;
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return gamma === 1 ? c : Math.pow(c, gamma);
}

/** A 256-entry lookup of `displayValue` for one channel. */
function lookup(min: number, max: number, gamma: number): Float32Array {
  const lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) lut[v] = displayValue(v, min, max, gamma);
  return lut;
}

/** Additive composite of single-channel planes into opaque RGBA bytes, clamped.
    `planes[i]` is shown with `looks[i]`; `null` planes are skipped. */
export function composite(
  planes: (Uint8Array | null)[],
  looks: (ChannelLook | null)[],
  width: number,
  height: number,
): Uint8ClampedArray {
  const n = width * height;
  const acc = new Float32Array(n * 3);
  planes.forEach((plane, i) => {
    const look = looks[i];
    if (!plane || !look) return;
    const lut = lookup(look.min, look.max, look.gamma);
    const [r, g, b] = look.rgb;
    for (let p = 0; p < n; p++) {
      const t = lut[plane[p]!]!;
      if (t === 0) continue;
      acc[p * 3] = acc[p * 3]! + t * r;
      acc[p * 3 + 1] = acc[p * 3 + 1]! + t * g;
      acc[p * 3 + 2] = acc[p * 3 + 2]! + t * b;
    }
  });
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0; p < n; p++) {
    out[p * 4] = Math.round(acc[p * 3]! * 255);
    out[p * 4 + 1] = Math.round(acc[p * 3 + 1]! * 255);
    out[p * 4 + 2] = Math.round(acc[p * 3 + 2]! * 255);
    out[p * 4 + 3] = 255;
  }
  return out;
}

interface ScaleBar {
  um: number;
  px: number;
  label: string;
}

const trim = (v: number) => String(Number(v.toPrecision(6)));

/** Up to this length a scale bar is in µm, the unit every axis, table and sentence of the interface uses
    (a 1 mm bar beside a 0–1,000 µm depth axis reads as two scales). */
const MAX_UM_LABEL = 10_000;

/** The longest 1-2-5 × 10ⁿ µm length that fits in `maxPx` screen pixels. */
export function niceScaleBar(umPerPx: number, maxPx = 120, pixels = false): ScaleBar {
  const maxUm = umPerPx * maxPx;
  const pow = Math.pow(10, Math.floor(Math.log10(maxUm)));
  const um = [5, 2, 1].map((m) => m * pow).find((v) => v <= maxUm * (1 + 1e-9)) ?? pow;
  const label = pixels
    ? `${Number(trim(um)).toLocaleString("en-US")} px`
    : um >= MAX_UM_LABEL ? `${trim(um / 1000)} mm` : um < 1 ? `${trim(um * 1000)} nm` : `${Number(trim(um)).toLocaleString("en-US")} µm`;
  return { um, px: um / umPerPx, label };
}

/** The plane of the preview overlay that matches stack plane `index` along
    `axis`: the overlay grid is pooled by `scale` in Y and X, never in Z. The plane is held to the
    stack's `extent` along the axis, as the viewer's index is for a render after the stack changed
    shape (read as channels, one z) and before it is reset, and to the overlay's own `planes` along it:
    the overlay on screen may belong to a preview of the earlier reading, and no plane past either is asked for. */
export function overlayIndex(axis: Axis, index: number, scale: number, extent: number, planes: number): number {
  const plane = Math.max(0, Math.min(index, extent - 1));
  const at = axis === "z" ? plane : Math.floor(plane / Math.max(1, scale));
  return Math.max(0, Math.min(at, planes - 1));
}

/** The [lo, hi] bins holding the `lowFrac` and `highFrac` quantiles of a histogram. */
export function percentileRange(counts: number[], lowFrac = 0.001, highFrac = 0.999): [number, number] {
  const last = Math.max(0, counts.length - 1);
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return [0, last];
  const find = (frac: number) => {
    const target = Math.max(frac * total, 1e-12);
    let cum = 0;
    for (let i = 0; i < counts.length; i++) {
      cum += counts[i]!;
      if (cum >= target) return i;
    }
    return last;
  };
  const lo = find(lowFrac);
  const hi = find(highFrac);
  if (hi > lo) return [lo, hi];
  return lo < last ? [lo, lo + 1] : [lo - 1, lo];
}

/** Histogram bar heights in [0, 1] on a log scale, log(1 + count). */
export function logHeights(counts: number[]): number[] {
  const logs = counts.map((c) => Math.log1p(Math.max(0, c)));
  const top = Math.max(0, ...logs);
  return logs.map((l) => (top === 0 ? 0 : l / top));
}

/** Size of the stack along an axis from its (C, Z, Y, X) shape. */
export const axisLength = (shape: [number, number, number, number], axis: Axis) =>
  axis === "z" ? shape[1] : axis === "y" ? shape[2] : shape[3];

export interface PlaneGeometry {
  /** Pixel size of the plane image the server sends. */
  cols: number;
  rows: number;
  /** The stack axes along the columns and rows. */
  colAxis: Axis;
  rowAxis: Axis;
  /** Display height of one row in units of one column's width (true aspect). */
  rowAspect: number;
  /** µm per column. */
  umPerCol: number;
}

/** The plane perpendicular to `axis`: XY for z, XZ for y, YZ for x (rows are z). */
export function planeGeometry(
  shape: [number, number, number, number],
  voxel: [number, number, number],
  axis: Axis,
): PlaneGeometry {
  const [, nz, ny, nx] = shape;
  const [vz, vy, vx] = voxel.map((v) => (v > 0 ? v : 1)) as [number, number, number];
  if (axis === "z") return { cols: nx, rows: ny, colAxis: "x", rowAxis: "y", rowAspect: vy / vx, umPerCol: vx };
  if (axis === "y") return { cols: nx, rows: nz, colAxis: "x", rowAxis: "z", rowAspect: vz / vx, umPerCol: vx };
  return { cols: ny, rows: nz, colAxis: "y", rowAxis: "z", rowAspect: vz / vy, umPerCol: vy };
}

/** The axes ("z", "y", "x") whose size the file does not record (`voxel_size_source` "default"; a bare "default": all). */
export function uncalibratedAxes(source: string): Set<string> {
  if (!source.includes(":")) return new Set(source.includes("default") ? ["z", "y", "x"] : []);
  return new Set(source.split(",").flatMap((p) => (p.trim().endsWith(":default") ? [p.trim().split(":")[0]!] : [])));
}

/** The axes a stack lacks a size for: its `missing_axes` (`stacks.imaging`: only the axes it has), else those its
    `voxel_size_source` marks "default" (a server that does not send them). */
export const missingAxesOf = (meta: { voxel_size_source: string; missing_axes?: readonly string[] }): Set<string> => new Set(meta.missing_axes ?? uncalibratedAxes(meta.voxel_size_source));

/** Plain-language summary of a `voxel_size_source` such as "z:file,y:default,x:default"; for a single plane
    (`slices` 1) its z, which nothing measures, is left out. */
export function describeCalibration(source: string, slices?: number): { text: string; calibrated: boolean } {
  const parts = new Map(
    source
      .split(",")
      .map((p) => p.split(":").map((s) => s.trim()))
      .filter((p): p is [string, string] => p.length === 2 && !(slices === 1 && p[0] === "z")),
  );
  if (parts.size === 0) {
    const calibrated = !source.includes("default");
    return { text: calibrated ? source || "Unknown" : "Not calibrated: 1 µm placeholder", calibrated };
  }
  const missing = [...parts].filter(([, v]) => v === "default").map(([a]) => a);
  if (missing.length === 0) return { text: "Read from the file", calibrated: true };
  if (missing.length === parts.size) return { text: "Not calibrated: 1 µm placeholder", calibrated: false };
  return { text: `1 µm placeholder for ${missing.join(", ")}; the rest from the file`, calibrated: false };
}

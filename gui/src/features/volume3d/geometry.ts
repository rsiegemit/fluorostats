// Pure geometry of the 3D view: physical box size, axis ticks, camera fitting
// and preset view directions. Everything is in µm unless it says "world":
// world space scales the stack so its longest side is 1.

export type Vec3 = [number, number, number];

/** Physical size (x, y, z) in µm of a (Z, Y, X) grid with (z, y, x) spacing. */
export function physicalExtent(shape: Vec3, spacingUm: Vec3): Vec3 {
  const [nz, ny, nx] = shape;
  const [sz, sy, sx] = spacingUm;
  return [nx * sx, ny * sy, nz * sz];
}

/** World units per µm, so the longest side of the box measures 1. */
export function worldScale(extentUm: Vec3): number {
  const longest = Math.max(...extentUm);
  return longest > 0 ? 1 / longest : 1;
}

/** The box size in world units: true proportions, longest side 1. */
export function worldSize(extentUm: Vec3): Vec3 {
  const k = worldScale(extentUm);
  return [extentUm[0] * k, extentUm[1] * k, extentUm[2] * k];
}

/** A round tick step (1, 2 or 5 × 10^n) giving at most ``maxTicks`` intervals over ``length``. */
export function niceStep(length: number, maxTicks: number): number {
  if (!(length > 0) || maxTicks < 1) return 0;
  const raw = length / maxTicks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * mag >= raw - 1e-12) return m * mag;
  return 10 * mag;
}

/** Tick positions 0, step, 2·step … up to ``length`` (inclusive within rounding). */
export function ticks(length: number, maxTicks: number): number[] {
  const step = niceStep(length, maxTicks);
  if (step === 0) return [0];
  const out: number[] = [];
  for (let i = 0; i * step <= length + step * 1e-6; i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}

/** Camera distance from the box centre at which the whole box fits the view, with a margin. */
export function fitDistance(size: Vec3, vfovDeg: number, aspect: number, margin = 1.12): number {
  const radius = 0.5 * Math.hypot(...size);
  const vfov = (vfovDeg * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const half = Math.min(vfov, hfov) / 2;
  return (radius / Math.sin(half)) * margin;
}

export type ViewPreset = "top" | "side" | "oblique";

/** Unit direction from the box centre towards the camera, in world space.
    World axes: x = image x, y = image −y (image top is up), z = towards the
    first slice, so "top" looks down the stack like the slice view. The tiny y
    offset on "top" keeps the orbit's up axis (+z) from being degenerate. */
export function presetDirection(preset: ViewPreset): Vec3 {
  const d: Vec3 = preset === "top" ? [0, -1e-3, 1] : preset === "side" ? [0, -1, 0] : [0.85, -1.35, 0.95];
  const n = Math.hypot(...d);
  return [d[0] / n, d[1] / n, d[2] / n];
}

/** Texture-depth range [w0, w1] for an inclusive slice range on an ``nz``-slice grid. */
export function clipRange(first: number, last: number, nz: number): [number, number] {
  if (nz <= 0) return [0, 1];
  const a = Math.max(0, Math.min(first, last));
  const b = Math.min(nz - 1, Math.max(first, last));
  return [a / nz, (b + 1) / nz];
}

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

/** The camera of a 3D render (`fluorostats render --elev --azim`, degrees) looking
    from ``dir`` (box centre towards the camera, world space). The render's axes are
    image x, image y and slice number, so world y (image −y) and z (towards the first
    slice) flip: the same angles, seen from the render's side of the stack.
    The render keeps its z axis (the last slice) up, the view its first slice, so the
    camera goes over the pole: elevation e becomes ±(180 − e) and the azimuth turns
    half a circle, the same viewpoint with the render upside down (matplotlib flips
    its up axis past ±90°), which puts the first slice on top as in the view. Past the
    pole by at least 1°, so a view straight down the stack still turns over. */
export function renderCamera(dir: Vec3): { elev: number; azim: number } {
  const n = Math.hypot(...dir) || 1;
  const [x, y, z] = [dir[0] / n, -dir[1] / n, -dir[2] / n];
  const deg = (r: number) => Math.round((r * 180) / Math.PI);
  const elev = deg(Math.asin(Math.max(-1, Math.min(1, z))));
  const azim = deg(Math.atan2(y, x)) + 180;
  return { elev: (elev < 0 ? -1 : 1) * Math.max(180 - Math.abs(elev), 91), azim: (azim > 180 ? azim - 360 : azim) + 0 }; // + 0: no −0
}

/** Texture-depth range [w0, w1] for an inclusive slice range on an ``nz``-slice grid. */
export function clipRange(first: number, last: number, nz: number): [number, number] {
  if (nz <= 0) return [0, 1];
  const a = Math.max(0, Math.min(first, last));
  const b = Math.min(nz - 1, Math.max(first, last));
  return [a / nz, (b + 1) / nz];
}

// Geometry of the depth column beside the image: where its µm ticks go and the
// outline of "structures found at each depth". Pure functions; top is the first plane.

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Round µm ticks from 0 to `lengthUm`, at most `most` of them. */
export function depthTicks(lengthUm: number, most = 5): number[] {
  if (!(lengthUm > 0)) return [0];
  const step = STEPS.find((s) => Math.floor(lengthUm / s + 1e-9) + 1 <= most) ?? STEPS[STEPS.length - 1]!;
  return Array.from({ length: Math.floor(lengthUm / step + 1e-9) + 1 }, (_, i) => i * step);
}

/** Up to this length the ruler is in µm, as the scale bar is (`maths.niceScaleBar`). */
const MAX_UM = 10_000;

/** The ruler's unit for a column `spanUm` long, as the scale bar says lengths: pixels for an axis the file records
    no size for (1 µm per pixel was assumed), nm under a micrometre, mm from 10 mm; `per`: that unit's count per µm. `slices`: along z, when only the z-step is missing. */
export function depthUnit(spanUm: number, pixels: boolean, slices = false): { unit: string; per: number } {
  if (slices) return { unit: "slices", per: 1 };
  if (pixels) return { unit: "px", per: 1 };
  if (spanUm > 0 && spanUm < 1) return { unit: "nm", per: 1000 };
  if (spanUm >= MAX_UM) return { unit: "mm", per: 0.001 };
  return { unit: "µm", per: 1 };
}

/** The plane under a point `t` of the way down (0–1) a column of `length` planes. */
export const planeAt = (t: number, length: number) => Math.round(Math.min(1, Math.max(0, t)) * Math.max(0, length - 1));

/** How far down (0–1) plane `i` of `length` sits. */
export const planeFraction = (i: number, length: number) => (length > 1 ? i / (length - 1) : 0);

/**
 * The area of per-plane counts as an SVG path in a `width` × `height` box: depth runs
 * down, the count runs right from the left edge (scaled to the largest). Null when
 * nothing was found anywhere.
 */
export function countsPath(counts: readonly number[], width: number, height: number): string | null {
  const most = Math.max(0, ...counts);
  if (!counts.length || most <= 0) return null;
  const pts = counts.map((c, i) => `${((c / most) * width).toFixed(2)},${(planeFraction(i, counts.length) * height).toFixed(2)}`);
  return `M0,0 L${pts.join(" L")} L0,${height} Z`;
}

/** A depth preview's mean signal above the blank per slice, top first, for the column's area (below the blank, or none, as 0). */
export function profileSignal(profile: { bg_subtracted: readonly (number | null)[]; depth_um?: readonly number[] }, planes?: { slices: number; zStepUm: number; surfaceUm: number | null }): number[] {
  const signal = profile.bg_subtracted.map((v) => (v !== null && Number.isFinite(v) && v > 0 ? v : 0));
  if (!planes || signal.length === planes.slices || !profile.depth_um || planes.zStepUm <= 0) return signal;
  // a profile measured from the detected surface, not from the first slice: each slice takes the profile's value at its
  // depth below that surface (the nearest within half a slice), and nothing above the surface or past the profile's end.
  // Depth 0 is the first slice wholly below the surface's slice (`surface.surface_registered_profile`), one step past it.
  const depths = profile.depth_um;
  const offset = (planes.surfaceUm ?? 0) + planes.zStepUm;
  return Array.from({ length: planes.slices }, (_, i) => {
    const d = i * planes.zStepUm - offset;
    let best = -1;
    depths.forEach((x, k) => {
      if (Math.abs(x - d) <= planes.zStepUm / 2 && (best < 0 || Math.abs(x - d) < Math.abs(depths[best]! - d))) best = k;
    });
    return best < 0 ? 0 : (signal[best] ?? 0);
  });
}

/** The plane where the most was found (the first of a tie), or null when nothing was found. */
export function peakPlane(counts: readonly number[]): number | null {
  const most = Math.max(0, ...counts);
  return most > 0 ? counts.indexOf(most) : null;
}

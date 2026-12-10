// Whether a depth profile measured from the first slice looks like a stack that starts
// above the gel: its brightest slice lies well below the first, so "the first slice is the
// surface" is implausible and the AUC and λ measure the air or medium above the gel too.

/** Slices the profile's peak may lie below the first before the first slice is doubted (at least). */
const PEAK_SLICES = 3;
/** The same, as a share of the stack's slices, for deep stacks. */
const PEAK_SHARE = 0.08;
/** How much brighter than the first slice the peak must be. */
const PEAK_RATIO = 1.25;

/** True when the raw profile peaks well below its first slice and clearly brighter than it. */
export function startsAboveGel(raw: readonly (number | null)[]): boolean {
  const values = raw.map((v) => (v === null || !Number.isFinite(v) ? -Infinity : v));
  const first = values[0];
  if (first === undefined || first === -Infinity) return false;
  const peak = values.indexOf(Math.max(...values));
  return peak >= Math.max(PEAK_SLICES, Math.round(PEAK_SHARE * values.length)) && values[peak]! >= PEAK_RATIO * Math.max(first, 0);
}

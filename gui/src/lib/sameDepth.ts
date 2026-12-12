// The one same-depth rule of the app, the mirror of the engine's (`depth_contrasts.same_depth`, shared cases in
// tests/same_depth_cases.json): Experiment, the run's warnings, Methods and the board all read it here.

/** Depths within this share of the deeper are one depth (a slice's rounding), not stacks of different depths. */
export const SAME_DEPTH = 0.01;
/** Float rounding: 480 − 475.2 is 4.800000000000011, one 4.8 µm step and 1.0000000000000022 %. */
const ROUNDING = 1e-9;

/**
 * Whether every pair of stacks, each [depth, z-step] (z-step NaN when unknown), reaches one depth: they differ by
 * at most one z-step (the larger of the two) or by at most `SAME_DEPTH` of the deeper, up to float rounding.
 */
export function depthsAlike(stacks: readonly (readonly [number, number])[]): boolean {
  return stacks.every(([a, sa], i) =>
    stacks.slice(i + 1).every(([b, sb]) => {
      const allowed = Math.max(SAME_DEPTH * Math.max(a, b), ...[sa, sb].filter((s) => !Number.isNaN(s)));
      return Math.abs(a - b) <= allowed * (1 + ROUNDING);
    }),
  );
}

/** The same-depth rule in words, as the run applies it. */
export const SAME_DEPTH_RULE = `within one z-step or ${SAME_DEPTH * 100} % of the deeper`;

// Quality levels and the adaptive rule that keeps the 3D view smooth on modest
// lab PCs: if finished frames take longer than the budget, drop one level.

export type Quality = "fast" | "balanced" | "best";

export const QUALITIES: Quality[] = ["fast", "balanced", "best"];

export const QUALITY_LABEL: Record<Quality, string> = { fast: "Fast", balanced: "Balanced", best: "Best" };

/** Longest volume side fetched from the server, and samples across the box's longest side. */
export const QUALITY_SPEC: Record<Quality, { maxDim: number; steps: number }> = {
  fast: { maxDim: 128, steps: 160 },
  balanced: { maxDim: 192, steps: 288 },
  best: { maxDim: 256, steps: 448 },
};

/** Fraction of the samples used while the view is moving. */
export const INTERACTIVE_FRACTION = 0.4;
const MIN_STEPS = 64;

/** Ray-march samples across the longest side for a level, fewer while interacting. */
export function stepsFor(quality: Quality, interactive: boolean): number {
  const full = QUALITY_SPEC[quality].steps;
  return interactive ? Math.max(MIN_STEPS, Math.round(full * INTERACTIVE_FRACTION)) : full;
}

/** Frame-time budget for a finished frame. */
export const FRAME_BUDGET_MS = 40;

/** Consecutive slow finished frames that trigger a drop (one slow frame can be a hiccup). */
export const SLOW_FRAMES_TO_DROP = 2;

export interface AdaptiveState {
  slowFrames: number;
}

/** Feed one finished frame's time; returns the new state and the level to switch to, if any. */
export function adaptQuality(state: AdaptiveState, quality: Quality, frameMs: number): { state: AdaptiveState; drop: Quality | null } {
  if (frameMs <= FRAME_BUDGET_MS) return { state: { slowFrames: 0 }, drop: null };
  const slowFrames = state.slowFrames + 1;
  const i = QUALITIES.indexOf(quality);
  if (slowFrames >= SLOW_FRAMES_TO_DROP && i > 0) return { state: { slowFrames: 0 }, drop: QUALITIES[i - 1]! };
  return { state: { slowFrames }, drop: null };
}

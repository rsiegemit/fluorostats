// Transfer functions of the 3D view. The GPU shader (shaders.ts) implements the
// same formulas; these TypeScript twins document and test them. They stay twins
// rather than one source: the formulas are a line each, and generating GLSL from
// TypeScript (or evaluating GLSL strings in tests) would cost more than it saves.
// Only channelWindow feeds the shader; the rest exist to pin its maths in tests.

import { CHANNEL_COLORS, type ChannelDisplay } from "@/app/store";
import { hexToRgb } from "@/lib/color";

/** A channel's contrast window on 0–1 texture values, plus its display gamma. */
export interface Window {
  lo: number;
  hi: number;
  gamma: number;
}

/** The window of a channel's display settings (bytes 0–255 → 0–1). An empty or
    inverted window (max ≤ min) thresholds at max, as the 2D viewer does
    (viewer/maths.ts displayValue): bytes ≥ max are full brightness, the rest dark. */
export function channelWindow(ch: Pick<ChannelDisplay, "min" | "max" | "gamma">): Window {
  const hi = Math.min(Math.max(ch.max, 0), 255) / 255;
  const lo = Math.min(Math.min(Math.max(ch.min, 0), 255) / 255, hi - 1 / 255);
  return { lo, hi, gamma: ch.gamma > 0 ? ch.gamma : 1 };
}

/** Displayed brightness 0–1 of a texture value ``v`` (0–1) under window ``w``. */
export function applyWindow(v: number, w: Window): number {
  const t = Math.min(Math.max((v - w.lo) / (w.hi - w.lo), 0), 1);
  return t ** w.gamma;
}

/** Opacity of one sample in translucent mode: a smoothstep ramp scaled by density,
    so faint haze stays clear and bright structure turns solid smoothly. */
export function sampleAlpha(brightness: number, density: number): number {
  const b = Math.min(Math.max(brightness, 0), 1);
  return b * b * (3 - 2 * b) * density;
}

/** Opacity of a sample taken at ``step`` when ``alpha`` was defined for ``refStep``
    (keeps the look independent of the step count). */
export function correctAlpha(alpha: number, step: number, refStep: number): number {
  const a = Math.min(Math.max(alpha, 0), 0.9999);
  return 1 - (1 - a) ** (step / refStep);
}

/** The RGB of a channel's colour map. */
export const channelRgb = (ch: Pick<ChannelDisplay, "color">) => hexToRgb(CHANNEL_COLORS[ch.color] ?? "#ffffff");

/** Indices of the channels the 3D view draws: the visible ones, at most three. */
export function drawnChannels(channels: Pick<ChannelDisplay, "visible">[], max = 3): number[] {
  const out: number[] = [];
  channels.forEach((c, i) => {
    if (c.visible && out.length < max) out.push(i);
  });
  return out;
}

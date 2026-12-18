import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { colourName, hexToRgb, rampHex, RAMP_NAMES, SERIES_NAMES } from "./color";

// The colour a screen reader names is the colour drawn: ALMA 0.5% drawn green was spoken "Sky blue" (desktop r46 AX-1).
const palette = JSON.parse(readFileSync(join(process.cwd(), "../src/fluorostats/condition_colors.json"), "utf8")) as { series: string[]; ramp: string[] };

/** A colour's hue (°) and saturation (0–1), HSL. */
function hsl(hex: string): { hue: number; sat: number } {
  const [r, g, b] = hexToRgb(hex);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = max - min;
  const l = (max + min) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: (h * 60 + 360) % 360, sat };
}

/** The hues each name may be said of (°, from–to, wrapping past 360), and grey for a colour with almost no hue. */
const HUES: Record<string, [number, number]> = {
  "Sky blue": [185, 215],
  Green: [95, 150],
  "Reddish purple": [290, 345],
  Vermillion: [5, 30],
  Mustard: [40, 60],
  Gold: [35, 55],
  Olive: [60, 85],
  Crimson: [340, 360],
  Brown: [25, 45],
  Teal: [160, 185],
  Slate: [205, 235],
  Blue: [205, 235],
};

const within = (hue: number, [from, to]: [number, number]) => hue >= from && hue <= to;

describe("the colour names", () => {
  it("describe the colour each palette entry is drawn in", () => {
    const entries = [...palette.series.map((h, i) => [h, SERIES_NAMES[i]!] as const), ...palette.ramp.map((h, i) => [h, RAMP_NAMES[i]!] as const)];
    for (const [hex, name] of entries) {
      const { hue, sat } = hsl(hex);
      if (name === "Grey") expect(sat, hex).toBeLessThan(0.15);
      else expect(within(hue, HUES[name]!), `${name} ${hex}: hue ${hue.toFixed(0)}°`).toBe(true);
    }
  });

  it("say of every drawn colour the name of the palette colour nearest it: a slot its own, a ramp step its stop's", () => {
    palette.series.forEach((hex, i) => expect(colourName(hex, palette.series, palette.ramp)).toBe(SERIES_NAMES[i]));
    palette.ramp.forEach((hex, i) => expect(colourName(hex, palette.series, palette.ramp)).toBe(RAMP_NAMES[i]));
    // a four-condition ordered series is drawn gold, green, teal, blue: spoken so, never the slots' sky blue, green, purple
    const steps = [0, 1, 2, 3].map((i) => rampHex(palette.ramp, i, 4));
    expect(steps.map((h) => colourName(h, palette.series, palette.ramp))).toEqual(["Gold", "Green", "Teal", "Blue"]);
    expect(colourName("not a colour", palette.series, palette.ramp)).toBe("");
  });
});

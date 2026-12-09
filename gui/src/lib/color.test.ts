import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTROL_SERIES, conditionSeries, cssVar, figureSeriesHex, hexToRgb, seriesHex, seriesVar } from "./color";

const tokens = readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8");
const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(tokens)?.[1];

describe("hexToRgb", () => {
  it("parses six-digit hex", () => expect(hexToRgb("#ff40d0")).toEqual([1, 64 / 255, 208 / 255]));
  it("parses colours and falls back to white", () => {
    expect(hexToRgb("#ff4fc4")).toEqual([1, 79 / 255, 196 / 255]);
    expect(hexToRgb("nope")).toEqual([1, 1, 1]);
  });
});

describe("colors", () => {
  it("reads the token hex values and names the CSS variable", () => {
    expect(seriesHex()).toEqual(["--c-1", "--c-2", "--c-3", "--c-4", "--c-5", "--c-6", "--c-ctrl"].map(token));
    expect(seriesHex(null)).toEqual(Array(7).fill(""));
    // a manifest gives matplotlib the paper palette, never the colours lifted for the dark screen
    expect(figureSeriesHex()).toEqual(["--fig-c-1", "--fig-c-2", "--fig-c-3", "--fig-c-4", "--fig-c-5", "--fig-c-6", "--fig-c-ctrl"].map(token));
    expect(seriesVar(7)).toBe("var(--c-1)");
    expect(seriesVar(CONTROL_SERIES)).toBe("var(--c-ctrl)");
  });
  it("gives the control the neutral grey and the others the colours in turn", () => {
    expect(conditionSeries(["A", "B", "C"])).toEqual([0, 1, 2]);
    expect(conditionSeries(["GelMA", "A", "B"], "GelMA")).toEqual([CONTROL_SERIES, 0, 1]);
    expect(conditionSeries(["A", "GelMA", "B"], "GelMA")).toEqual([0, CONTROL_SERIES, 1]);
    expect(conditionSeries(["A", "B"], "missing")).toEqual([0, 1]);
  });
  it("reads the live variable", () => {
    const was = cssVar("--c-2");
    document.documentElement.style.setProperty("--c-2", "#123456");
    expect(seriesHex()[1]).toBe("#123456");
    document.documentElement.style.removeProperty("--c-2");
    expect(cssVar("--c-2")).toBe("");
    document.documentElement.style.setProperty("--c-2", was);
  });
});

// HSV hue in degrees; the grey's hue is its warm cast, held to the band like any other slot.
function hue(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => hexToRgb(hex).map(linear).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);

// Machado, Oliveira & Fernandes (2009), severity 1, applied to linear RGB
const CVD = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

/** CIELAB (D65) of a linear RGB colour, clipped to the gamut. */
function lab(rgb: number[]): number[] {
  const [r, g, b] = rgb.map((c) => Math.min(1, Math.max(0, c))) as [number, number, number];
  const xyz = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883];
  const [fx, fy, fz] = xyz.map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)) as [number, number, number];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const simulated = (hex: string, m: number[][]) => {
  const rgb = hexToRgb(hex).map(linear);
  return lab(m.map((row) => row.reduce((sum, k, i) => sum + k * rgb[i]!, 0)));
};

describe("the figure palette", () => {
  const SLOTS = ["1", "2", "3", "4", "5", "6", "ctrl"];
  const screen = SLOTS.map((slot) => token(`--c-${slot}`)!);
  const paper = SLOTS.map((slot) => token(`--fig-c-${slot}`)!);

  it("keeps each slot's screen hue, so a condition is one colour on the board and in print", () => {
    SLOTS.forEach((slot, i) => {
      const gap = Math.abs(hue(screen[i]!) - hue(paper[i]!));
      expect(Math.min(gap, 360 - gap), `slot ${slot}: ${screen[i]} on screen, ${paper[i]} in figures`).toBeLessThan(15);
    });
  });

  it("keeps every pair apart, the grey included, for readers with a colour-vision deficiency", () => {
    for (const [name, m] of Object.entries(CVD)) {
      paper.forEach((a, i) =>
        paper.slice(i + 1).forEach((b) => {
          const [p, q] = [simulated(a, m), simulated(b, m)];
          expect(Math.hypot(...p.map((v, k) => v - q[k]!)), `${a} and ${b} under ${name}`).toBeGreaterThanOrEqual(12);
        }),
      );
    }
  });

  it("draws the violet at 3:1 or more on white paper, and edges exported dots in ink while any colour is under 3:1", () => {
    const contrast = (hex: string) => 1.05 / (luminance(hex) + 0.05);
    expect(contrast(token("--fig-c-3")!)).toBeGreaterThanOrEqual(3);
    const dots = readFileSync(join(process.cwd(), "src/features/results/board/JournalDots.module.css"), "utf8");
    if (paper.some((hex) => contrast(hex) < 3)) expect(dots).toMatch(/\.figure \.dot \{[^}]*stroke: var\(--fig-ink\);/);
  });
});

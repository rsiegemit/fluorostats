import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hexToRgb } from "../lib/color";

// What an analysis found is drawn over images and next to charts of conditions: it must never
// be mistaken for a condition, and the two classes of a two-class finding (live, dead) must never
// be mistaken for each other, by any reader.

const tokens = readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8");
const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(tokens)?.[1];
// the thirteen condition colours, from their one palette (lib/conditionTokens.ts sets them as --c-*)
const CONDITIONS = (JSON.parse(readFileSync(join(process.cwd(), "../src/fluorostats/condition_colors.json"), "utf8")) as { series: string[] }).series;

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
// Machado, Oliveira & Fernandes (2009), severity 1, applied to linear RGB
const VIEWS: Record<string, number[][]> = {
  seen: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

/** CIELAB (D65) of a colour as a reader with ``view`` sees it, clipped to the gamut. */
function lab(hex: string, view: number[][]): number[] {
  const rgb = hexToRgb(hex).map(linear);
  const [r, g, b] = view.map((row) => Math.min(1, Math.max(0, row.reduce((sum, k, i) => sum + k * rgb[i]!, 0)))) as [number, number, number];
  const xyz = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883];
  const [fx, fy, fz] = xyz.map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)) as [number, number, number];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const deltaE = (a: string, b: string, view: number[][]) => {
  const [p, q] = [lab(a, view), lab(b, view)];
  return Math.hypot(...p.map((v, k) => v - q[k]!));
};

const rad = (deg: number) => (deg * Math.PI) / 180;

/** CIEDE2000 (Sharma, Wu & Dalal 2005) between two colours as a reader with ``view`` sees them: closer than CIE76 to how
    apart two hues look, which matters most for the yellows and greens CIE76 overrates (design r3 R3-6). */
function deltaE2000(a: string, b: string, view: number[][]): number {
  const [[l1, a1, b1], [l2, a2, b2]] = [lab(a, view), lab(b, view)] as [[number, number, number], [number, number, number]];
  const cBar = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const [p1, p2] = [(1 + g) * a1, (1 + g) * a2];
  const [c1, c2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
  const hue = (y: number, x: number) => ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const [h1, h2] = [hue(b1, p1), hue(b2, p2)];
  const dh = c1 * c2 === 0 ? 0 : Math.abs(h2 - h1) <= 180 ? h2 - h1 : h2 - h1 > 180 ? h2 - h1 - 360 : h2 - h1 + 360;
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin(rad(dh / 2));
  const [lBar, cpBar] = [(l1 + l2) / 2, (c1 + c2) / 2];
  const hBar = c1 * c2 === 0 ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  const t = 1 - 0.17 * Math.cos(rad(hBar - 30)) + 0.24 * Math.cos(rad(2 * hBar)) + 0.32 * Math.cos(rad(3 * hBar + 6)) - 0.2 * Math.cos(rad(4 * hBar - 63));
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2);
  const [sc, sh] = [1 + 0.045 * cpBar, 1 + 0.015 * cpBar * t];
  const rt = -Math.sin(rad(60 * Math.exp(-(((hBar - 275) / 25) ** 2)))) * 2 * Math.sqrt(cpBar ** 7 / (cpBar ** 7 + 25 ** 7));
  const [x, y, z] = [(l2 - l1) / sl, (c2 - c1) / sc, dH / sh];
  return Math.sqrt(x * x + y * y + z * z + rt * y * z);
}

describe("the found colours", () => {
  const found = [token("--found")!, token("--found-2")!];

  it("are read from tokens.css, beside all eleven condition colours (ten and the control's grey)", () => {
    expect(found.every(Boolean)).toBe(true);
    expect(CONDITIONS).toHaveLength(11);
  });

  it("keep 15 or more CIELAB ΔE from every condition colour, as seen and under each simulated deficiency", () => {
    for (const [name, view] of Object.entries(VIEWS))
      for (const f of found)
        for (const c of CONDITIONS) expect(deltaE(f, c, view), `${f} and ${c} under ${name}`).toBeGreaterThanOrEqual(15);
  });

  it("keep live and dead 50 or more apart for every reader, so the two classes never read as one", () => {
    for (const [name, view] of Object.entries(VIEWS)) expect(deltaE(found[0]!, found[1]!, view), name).toBeGreaterThanOrEqual(50);
  });

  it("leave the object inks five, every two 20 or more CIELAB ΔE apart as seen and under each deficiency, each light on a dark image", () => {
    const inks = [1, 2, 3, 4, 5].map((k) => token(`--object-${k}`)!);
    expect(inks.every(Boolean)).toBe(true);
    for (const [name, view] of Object.entries(VIEWS))
      for (const [i, a] of inks.entries()) for (const b of inks.slice(i + 1)) expect(deltaE(a, b, view), `${a} and ${b} under ${name}`).toBeGreaterThanOrEqual(20);
    for (const ink of inks) expect(lab(ink, VIEWS.seen!)[0]).toBeGreaterThanOrEqual(55);
  });

  it("keep the object inks 14 or more CIEDE2000 apart for every reader: olive and yellow, olive and salmon read as one at outline scale (design r3 R3-6)", () => {
    const inks = [1, 2, 3, 4, 5].map((k) => token(`--object-${k}`)!);
    for (const [name, view] of Object.entries(VIEWS))
      for (const [i, a] of inks.entries()) for (const b of inks.slice(i + 1)) expect(deltaE2000(a, b, view), `${a} and ${b} under ${name}`).toBeGreaterThanOrEqual(14);
    // a colour is no distance from itself
    expect(deltaE2000("#000000", "#000000", VIEWS.seen!)).toBe(0);
    // the old olive and salmon, 8.4 apart under deuteranopia (as an independent Python CIEDE2000 gives): the test would have caught them
    expect(deltaE2000("#aaaa00", "#ee8866", VIEWS.deuteranopia!)).toBeCloseTo(8.4, 0);
  });

  it("hold the found area to the found colour", () => {
    const [r, g, b] = hexToRgb(found[0]!).map((c) => Math.round(c * 255));
    expect(tokens).toContain(`--found-area: rgb(${r} ${g} ${b} / 0.22)`);
  });
});

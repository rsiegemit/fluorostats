import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONDITION_COLOURS, CONTROL_SERIES, MANY_SERIES, SERIES, SERIES_NAMES, conditionColors, conditionFigureColors, conditionSeries, cssVar, figureHexOf, figureRampStops, figureSeriesHex, hexToRgb, pickConditionColors, rampHex, rampStops, seriesHex, seriesName, seriesShape, seriesVar } from "./color";

const SLOTS = ["1", "2", "3", "4", "5", "6", "ctrl", "7", "8", "9", "10"];

const tokens = readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8");
// the condition colours' one palette, which lib/conditionTokens.ts sets as --c-* and --ramp-* (and colors.py reads)
const palette = JSON.parse(readFileSync(join(process.cwd(), "../src/fluorostats/condition_colors.json"), "utf8")) as { series: string[]; ramp: string[] };
const conditionToken = (name: string) =>
  /^--c-/.test(name) ? palette.series[SLOTS.indexOf(name.slice(4))] : /^--ramp-\d$/.test(name) ? palette.ramp[Number(name.slice(7)) - 1] : undefined;
const token = (name: string) => conditionToken(name) ?? new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(tokens)?.[1];

describe("hexToRgb", () => {
  it("parses six-digit hex", () => expect(hexToRgb("#ff40d0")).toEqual([1, 64 / 255, 208 / 255]));
  it("parses colours and falls back to white", () => {
    expect(hexToRgb("#ff4fc4")).toEqual([1, 79 / 255, 196 / 255]);
    expect(hexToRgb("nope")).toEqual([1, 1, 1]);
  });
});

describe("colors", () => {
  it("reads the token hex values and names the CSS variable", () => {
    expect(seriesHex()).toEqual(SLOTS.map((slot) => token(`--c-${slot}`)));
    expect(seriesHex(null)).toEqual(Array(11).fill(""));
    // a manifest gives matplotlib the board's colours: figures follow the screen (r15 desktop N5)
    expect(figureSeriesHex()).toEqual(SLOTS.map((slot) => token(`--c-${slot}`)));
    expect(seriesVar(7)).toBe("var(--c-7)");
    expect(seriesVar(10)).toBe("var(--c-10)");
    expect(seriesVar(11)).toBe("var(--c-1)"); // past the ten colours: the first again, as a square
    expect(figureHexOf(figureSeriesHex(), 11)).toBe(token("--c-1"));
    expect(seriesVar(CONTROL_SERIES)).toBe("var(--c-ctrl)");
  });
  it("gives the control the neutral grey and the others the colours in turn", () => {
    expect(conditionSeries(["A", "B", "C"])).toEqual([0, 1, 2]);
    expect(conditionSeries(["Glass", "A", "B"], "Glass")).toEqual([CONTROL_SERIES, 0, 1]);
    expect(conditionSeries(["A", "Glass", "B"], "Glass")).toEqual([0, CONTROL_SERIES, 1]);
    expect(conditionSeries(["A", "B"], "missing")).toEqual([0, 1]);
  });
  it("gives the grey only to the control: a seventh condition takes a colour of its own, and none repeats up to the tenth", () => {
    // Regression (H1): condition 7 was drawn in the control's grey, 8 and 9 in the sky blue and green again.
    const names = Array.from({ length: 10 }, (_, i) => `C${i + 1}`);
    const series = conditionSeries(names);
    expect(series).not.toContain(CONTROL_SERIES);
    expect(CONDITION_COLOURS).toBe(10);
    expect(new Set(series.map(seriesVar)).size).toBe(CONDITION_COLOURS);
    expect(series.map(seriesShape)).toEqual(Array(10).fill("circle"));
    expect(seriesName(series[6]!)).toBe("Crimson");
    expect(seriesShape(CONTROL_SERIES)).toBe("circle");
    // with a control, the ten others still have ten colours
    const withControl = conditionSeries([...names, "C11"], "C1");
    expect(withControl[0]).toBe(CONTROL_SERIES);
    expect(new Set(withControl.slice(1).map(seriesVar)).size).toBe(10);
  });
  it("past ten conditions draws every one but the control in one colour and one shape: the names tell them apart, not a cycle of shapes", () => {
    const names = Array.from({ length: 14 }, (_, i) => `C${i + 1}`);
    const series = conditionSeries(names);
    expect(new Set(series)).toEqual(new Set([MANY_SERIES]));
    expect(series.map(seriesShape)).toEqual(Array(14).fill("circle"));
    expect(seriesVar(MANY_SERIES)).toBe("var(--c-1)");
    // the control keeps its grey; ten others plus a control still take ten colours
    const withControl = conditionSeries(names, "C3");
    expect(withControl[2]).toBe(CONTROL_SERIES);
    expect(withControl.filter((s) => s !== CONTROL_SERIES).every((s) => s === MANY_SERIES)).toBe(true);
    expect(new Set(conditionSeries(names.slice(0, 11), "C1").slice(1)).size).toBe(10);
    // the run's order counts too: two conditions of a 20-condition run are drawn as the board draws them
    const order = Array.from({ length: 20 }, (_, i) => `C${i + 1}`);
    expect(conditionSeries(["C1", "C2"], null, order)).toEqual([MANY_SERIES, MANY_SERIES]);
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

describe("the condition palette", () => {
  const screen = SLOTS.map((slot) => token(`--c-${slot}`)!);

  it("keeps every pair apart, the grey included, for readers with a colour-vision deficiency", () => {
    for (const [name, m] of Object.entries(CVD)) {
      screen.forEach((a, i) =>
        screen.slice(i + 1).forEach((b) => {
          const [p, q] = [simulated(a, m), simulated(b, m)];
          expect(Math.hypot(...p.map((v, k) => v - q[k]!)), `${a} and ${b} under ${name}`).toBeGreaterThanOrEqual(12);
        }),
      );
    }
  });

  it("draws every slot, the yellow included, at 3:1 or more on white paper, so no dot fades into the page, and every ramp step too", () => {
    const contrast = (hex: string) => 1.05 / (luminance(hex) + 0.05);
    SLOTS.forEach((slot, i) => expect(contrast(screen[i]!), `slot ${slot} (${screen[i]}) on white`).toBeGreaterThanOrEqual(3));
    for (let i = 0; i < 30; i++) expect(contrast(rampHex(rampStops(), i, 30)), `ramp step ${i + 1} of 30 on white`).toBeGreaterThanOrEqual(3);
  });

  it("reads every slot on the dark panels too, at 3:1 or more", () => {
    const ratio = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
    SLOTS.forEach((slot, i) => expect(ratio(screen[i]!, token("--paper")!), `slot ${slot} (${screen[i]}) on --paper`).toBeGreaterThanOrEqual(3));
  });

  it("keeps the colours of conditions 7 to 10 apart from every slot, as seen and under each simulated deficiency, and readable", () => {
    const seen = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const extended = SLOTS.map((slot, i) => [slot, i] as const).filter(([slot]) => Number(slot) > 6);
    for (const palette of [screen])
      for (const [slot, i] of extended)
        palette.forEach((other, j) => {
          if (j === i) return;
          for (const [name, m] of Object.entries({ seen, ...CVD })) {
            const [p, q] = [simulated(palette[i]!, m), simulated(other, m)];
            expect(Math.hypot(...p.map((v, k) => v - q[k]!)), `slot ${slot} (${palette[i]}) and ${other} under ${name}`).toBeGreaterThanOrEqual(10);
          }
        });
    const ratio = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
    for (const [slot, i] of extended) {
      expect(ratio(screen[i]!, token("--paper")!), `screen slot ${slot} on --paper`).toBeGreaterThanOrEqual(3);
    }
  });

  it("gives every condition colour a hue family of its own, so ten conditions never read as pairs of one", () => {
    const labHue = (hex: string) => {
      const [, a, b] = simulated(hex, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
      return { chroma: Math.hypot(a!, b!), hue: ((Math.atan2(b!, a!) * 180) / Math.PI + 360) % 360 };
    };
    const chromatic = SLOTS.map((slot) => [slot, labHue(token(`--c-${slot}`)!)] as const).filter(([, c]) => c.chroma >= 15);
    expect(chromatic).toHaveLength(10);
    chromatic.forEach(([a, p], i) =>
      chromatic.slice(i + 1).forEach(([b, q]) => {
        const gap = Math.abs(p.hue - q.hue) % 360;
        expect(Math.min(gap, 360 - gap), `slots ${a} and ${b}`).toBeGreaterThanOrEqual(18);
      }),
    );
  });

  it("keeps every screen colour, the grey included, 20 or more CIELAB ΔE from every other as seen, so eleven conditions never show two greens or two blues alike", () => {
    const seen = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    screen.forEach((a, i) =>
      screen.slice(i + 1).forEach((b) => {
        const [p, q] = [simulated(a, seen), simulated(b, seen)];
        expect(Math.hypot(...p.map((v, k) => v - q[k]!)), `${a} and ${b}`).toBeGreaterThanOrEqual(20);
      }),
    );
  });

  it("keeps the analysis outline (--found) apart from every condition colour, as seen and under each simulated deficiency", () => {
    const found = token("--found")!;
    // the reddish purple (slot 3) is the documented exception: conditions are charted where no outline is (tokens.css)
    const near = token("--c-3");
    for (const [name, m] of Object.entries({ seen: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ...CVD }))
      for (const c of screen.filter((h) => h !== near)) {
        const [p, q] = [simulated(found, m), simulated(c, m)];
        expect(Math.hypot(...p.map((v, k) => v - q[k]!)), `--found and ${c} under ${name}`).toBeGreaterThanOrEqual(10);
      }
  });

  it("holds no violet or indigo, on screen or in print: the web's default accent reads as generated (T1)", () => {
    for (const hex of screen) {
      const [, a, b] = simulated(hex, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
      const h = ((Math.atan2(b!, a!) * 180) / Math.PI + 360) % 360;
      expect(Math.hypot(a!, b!) < 15 || h < 290 || h > 330, `${hex} at CIELAB hue ${h.toFixed(0)}°`).toBe(true);
    }
  });
});

describe("the series slots", () => {
  it("are one list of a token and its name, each token set from the palette and each name once", () => {
    expect(SERIES.map((s) => s.token)).toEqual(SLOTS.map((n) => `--c-${n}`));
    expect(palette.series).toHaveLength(SERIES.length);
    for (const { token: name } of SERIES) expect(cssVar(name)).toBe(token(name));
    expect(new Set(SERIES_NAMES).size).toBe(SERIES.length);
    expect(SERIES_NAMES[CONTROL_SERIES]).toBe("Grey");
  });
});

describe("the ordered-series ramp", () => {
  const cases = JSON.parse(readFileSync(join(process.cwd(), "../tests/ramp_cases.json"), "utf8")) as { steps: Record<string, string[]> };

  it("reads its stops from the palette, the same on screen and on paper", () => {
    expect(rampStops()).toEqual([1, 2, 3, 4].map((i) => token(`--ramp-${i}`)));
    expect(figureRampStops()).toEqual(rampStops());
    expect(rampStops(null)).toEqual(["", "", "", ""]);
  });

  it("computes the steps colors.py ordered_ramp draws in the run's figures", () => {
    const stops = figureRampStops();
    for (const [n, steps] of Object.entries(cases.steps)) expect(steps.map((_, i) => rampHex(stops, i, Number(n)))).toEqual(steps);
    expect(rampHex(stops, 3, 4)).toBe(stops[3]);
  });

  it("is empty when the stops are unread", () => {
    expect(rampHex(["", ""], 0, 2)).toBe("");
    expect(rampHex([], 0, 1)).toBe("");
  });

  it("keeps every screen step readable on the panels", () => {
    const paperLum = luminance(token("--paper")!);
    for (let i = 0; i < 12; i++) {
      const step = rampHex(rampStops(), i, 12);
      expect((luminance(step) + 0.05) / (paperLum + 0.05), step).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("conditionColors: one colour source for Experiment, the board, Sweep, Trend and the saved figures", () => {
  const cases = JSON.parse(readFileSync(join(process.cwd(), "../tests/condition_colors_cases.json"), "utf8")) as {
    cases: { names: string[]; ordered: boolean; control: string | null; colors: string[] }[];
  };
  const named = (n: number) => Array.from({ length: n }, (_, i) => `Cond ${i + 1}`);

  it("draws the categorical slots in turn, the control in the grey and the grey for no one else", () => {
    const [paper, screen] = [figureSeriesHex(), seriesHex()];
    expect(conditionFigureColors(["A", "B", "C"], false)).toEqual(paper.slice(0, 3));
    expect(conditionColors(["A", "Glass", "B"], false, "Glass")).toEqual([screen[0], screen[CONTROL_SERIES], screen[1]]);
    expect(conditionFigureColors(named(10), false)).toEqual(paper.filter((_, i) => i !== CONTROL_SERIES));
    expect(conditionFigureColors(["A", "B"], false, "missing")).toEqual(paper.slice(0, 2));
  });

  it("draws an ordered series as the ramp's steps in the given order, the control grey and no step", () => {
    expect(conditionFigureColors(["4 h", "12 h", "24 h", "72 h"], true)).toEqual(figureRampStops());
    const got = conditionColors(["Ctrl", "1 %", "2 %", "4 %"], true, "Ctrl");
    expect(got).toEqual([seriesHex()[CONTROL_SERIES], ...[0, 1, 2].map((i) => rampHex(rampStops(), i, 3))]);
  });

  it("never gives two conditions one colour up to ten, nor an ordered series at any length, on screen or on paper", () => {
    for (const n of [4, 10, 11, 12, 30, 60])
      for (const ordered of [false, true])
        for (const control of [null, "Cond 3"])
          for (const got of [conditionColors(named(n), ordered, control), conditionFigureColors(named(n), ordered, control)]) {
            expect(got.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
            const others = got.filter((_, i) => named(n)[i] !== control);
            const distinct = ordered || others.length <= CONDITION_COLOURS ? others.length : 1;
            expect(new Set(others).size, `${n} conditions, ordered ${ordered}, control ${control}`).toBe(distinct);
          }
  });

  it("past ten unordered conditions draws every one but the control in the first colour, their labels telling them apart", () => {
    for (const [got, palette] of [
      [conditionColors(named(14), false, "Cond 3"), seriesHex()],
      [conditionFigureColors(named(30), false), figureSeriesHex()],
    ] as const) {
      const control = got.length === 14 ? 2 : -1;
      got.forEach((c, i) => expect(c).toBe(i === control ? palette[CONTROL_SERIES] : palette[MANY_SERIES]));
    }
  });

  it("is empty strings when the stylesheet is unread, never a wrong colour", () => {
    expect(conditionColors(["A", "B"], false, null, null)).toEqual(["", ""]);
    expect(conditionFigureColors(named(20), true, null, null)).toEqual(Array(20).fill(""));
  });

  it("takes a palette given by hand, as a test or a manifest writer does", () => {
    const series = SLOTS.map((_, i) => `#0000${i.toString(16).padStart(2, "0")}`);
    expect(pickConditionColors(["A", "Ctrl"], false, "Ctrl", series, figureRampStops())).toEqual(["#000000", "#000006"]);
  });

  it("computes on paper the colours colors.py board_colors draws in the run's figures (4, 12, 13 and 30 names)", () => {
    expect(cases.cases.map((c) => c.names.length)).toEqual(expect.arrayContaining([4, 12, 13, 30]));
    for (const c of cases.cases) expect(conditionFigureColors(c.names, c.ordered, c.control), `${c.names.length}, ordered ${c.ordered}`).toEqual(c.colors);
  });
});

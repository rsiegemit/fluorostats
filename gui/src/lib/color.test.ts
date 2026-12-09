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

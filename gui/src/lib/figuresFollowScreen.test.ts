// r15 desktop N5: figures follow the screen. Every condition has the board's colour in every figure the interface asks
// for, for any number of conditions, and the engine draws from the same palette (src/fluorostats/condition_colors.json).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { conditionColors, conditionFigureColors, figureRampStops, figureSeriesHex, rampStops, seriesHex } from "./color";

const palette = JSON.parse(readFileSync(join(process.cwd(), "../src/fluorostats/condition_colors.json"), "utf8")) as { series: string[]; ramp: string[] };

describe("the figure palette", () => {
  it("is the board's, read from the palette the engine reads", () => {
    expect(seriesHex()).toEqual(palette.series);
    expect(rampStops()).toEqual(palette.ramp);
    expect(figureSeriesHex()).toEqual(seriesHex());
    expect(figureRampStops()).toEqual(rampStops());
  });

  it.each([1, 7, 12, 30])("gives each of %i conditions its screen colour on paper", (n) => {
    const names = Array.from({ length: n }, (_, i) => `Gel ${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
    expect(conditionFigureColors(names, false)).toEqual(conditionColors(names, false));
    expect(conditionFigureColors(["Ctrl", ...names], false, "Ctrl")).toEqual(conditionColors(["Ctrl", ...names], false, "Ctrl"));
    if (n === 12) expect(conditionFigureColors(names, false)[11]).toBe("#f63075");
  });

  it("draws an ordered series along the screen's ramp", () => {
    const days = ["4 h", "12 h", "24 h", "72 h"];
    expect(conditionFigureColors(days, true)).toEqual(conditionColors(days, true));
  });
});

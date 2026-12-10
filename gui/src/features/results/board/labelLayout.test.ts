import { describe, expect, it } from "vitest";
import { crowded, liftClear, meanPlace, nameLayout, shortCount, unclashed } from "./labelLayout";

describe("a mean's value clear of the dots", () => {
  const box = { x0: 90, x1: 110, y0: 40, y1: 50 };
  it("stays where it is when no dot is under it", () => {
    expect(liftClear(box, [{ x: 100, y: 80 }, { x: 140, y: 45 }], 4)).toBe(0);
  });
  it("rises past the dot it would cover, and past the next one that move puts it on", () => {
    // the first dot is under the box; lifted above it, the box lands on the second
    expect(liftClear(box, [{ x: 100, y: 48 }], 4)).toBe(50 - (48 - 4 - 1));
    expect(liftClear(box, [{ x: 100, y: 48 }, { x: 104, y: 38 }], 4)).toBe(50 - (38 - 4 - 1));
  });
});
import { startWidth, widerFigure } from "./figure";

const NINE = ["GelMA 1D", "GelMA 7D", "GelMA 14D", "Hybrid 1D", "Hybrid 7D", "Hybrid 14D", "Z-stacks µ 14D", "immuno 14D (100%)", "14 Days middle regions – new acquisition, 10 % w/v GelMA at 37 °C on µ-slide"];

describe("condition names under their columns", () => {
  it("stay on one line when every name fits", () => {
    expect(nameLayout(["GelMA", "Hybrid"], 200, 12)).toEqual({ mode: "flat", lines: [["GelMA"], ["Hybrid"]], cut: false, depth: 0 });
  });
  it("wrap to two lines between words when a column is narrow, and never overlap the next", () => {
    const l = nameLayout(["GelMA 14D middle", "Hybrid 7D"], 80, 12);
    expect(l.mode).toBe("wrap");
    expect(l.lines[0]).toEqual(["GelMA 14D", "middle"]);
    expect(l.depth).toBe(1);
    for (const line of l.lines.flat()) expect(line.length * 0.58 * 12).toBeLessThanOrEqual(80);
  });
  it("lean and cut a long unicode name, its whole text kept for its tooltip", () => {
    const l = nameLayout(NINE, 40, 12);
    expect(l.mode).toBe("angled");
    expect(l.cut).toBe(true);
    expect(l.lines[8]![0]!.endsWith("…")).toBe(true);
    expect(l.lines[7]).toEqual(["immuno 14D (100%)"]);
    expect(l.depth).toBeGreaterThan(0);
  });
  it("say a count in fewer words when the column is narrow", () => {
    expect(shortCount("2 samples", 200, 11)).toBe("2 samples");
    expect(shortCount("2 samples", 30, 11)).toBe("n = 2");
    expect(shortCount("4 of 5 samples", 30, 11)).toBe("n = 4/5");
    expect(shortCount("+1 extra", 20, 11)).toBe("+1 extra");
  });
  it("drop the \"n =\" past the first column when even that would run into the next", () => {
    expect(shortCount("2 samples", 30, 11, true)).toBe("2");
    expect(shortCount("4 of 5 samples", 30, 11, true)).toBe("4/5");
    expect(shortCount("2 samples", 40, 11, true)).toBe("n = 2");
    expect(shortCount("1 no value", 20, 11, true)).toBe("1 no value");
  });
  it("draw each value label that touches none drawn before it", () => {
    const at = (x0: number, y0: number) => ({ x0, x1: x0 + 30, y0, y1: y0 + 12 });
    // the second runs into the first; the third is clear of the first (the second is not drawn); the fourth sits lower
    expect(unclashed([at(0, 0), at(20, 5), at(34, 0), null, at(50, 40)])).toEqual([true, false, true, false, true]);
  });
  it("write a mean beside its bar when there is room, else above it", () => {
    expect(meanPlace("13.5", 120, 11, 20)).toBe("beside");
    expect(meanPlace("148,567", 60, 11, 18)).toBe("above");
  });
});

describe("the exported figure's width", () => {
  it("starts wider for many conditions and suggests a wider one while the names are crowded", () => {
    expect([startWidth(4), startWidth(7), startWidth(9)]).toEqual(["one", "wide", "two"]);
    expect(widerFigure(["A", "B"], { width: "one", pt: 7 })).toBeNull();
    expect(widerFigure(NINE, { width: "one", pt: 7 })).toEqual({ width: "two", label: "Two columns, 174 mm" });
    expect(widerFigure(NINE, { width: "two", pt: 7 })).toBeNull();
    expect(crowded(NINE, 40, 12)).toBe(true);
  });
});

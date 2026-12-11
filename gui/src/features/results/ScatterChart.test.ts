import { describe, expect, it } from "vitest";
import { symbol, symbolCircle, symbolCross, symbolDiamond, symbolSquare, symbolStar, symbolTriangle, symbolWye } from "d3-shape";
import { shapePath } from "./ScatterChart";

describe("a scatter's marker shapes (r10 huvec A-h)", () => {
  it("are the board's circle, square, triangle and diamond, in turn: never a three-bladed glyph, a cross or a star", () => {
    const path = (t: Parameters<typeof symbol>[0]) => symbol(t, 64)();
    expect([0, 1, 2, 3, 4].map((i) => shapePath(i))).toEqual([symbolCircle, symbolSquare, symbolTriangle, symbolDiamond, symbolCircle].map(path));
    const glyphs = [symbolWye, symbolCross, symbolStar].map(path);
    expect(Array.from({ length: 12 }, (_, i) => shapePath(i)).some((p) => glyphs.includes(p))).toBe(false);
  });
});

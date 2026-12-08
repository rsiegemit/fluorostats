import { describe, expect, it } from "vitest";
import { cssVar, hexToRgb, seriesHex, seriesVar } from "./color";

describe("hexToRgb", () => {
  it("parses six-digit hex", () => expect(hexToRgb("#ff40d0")).toEqual([1, 64 / 255, 208 / 255]));
  it("parses colours and falls back to white", () => {
    expect(hexToRgb("#ff4fc4")).toEqual([1, 79 / 255, 196 / 255]);
    expect(hexToRgb("nope")).toEqual([1, 1, 1]);
  });
});

describe("colors", () => {
  it("falls back to the token hex values and names the CSS variable", () => {
    expect(seriesHex(null)).toHaveLength(8);
    expect(seriesHex(null)[0]).toBe("#e69f00");
    expect(seriesVar(8)).toBe("var(--series-1)");
  });
  it("reads the live variable when it is a hex colour", () => {
    document.documentElement.style.setProperty("--series-2", "#123456");
    expect(seriesHex()[1]).toBe("#123456");
    expect(cssVar("--series-2")).toBe("#123456");
    document.documentElement.style.removeProperty("--series-2");
    expect(cssVar("--series-2")).toBe("");
  });
});

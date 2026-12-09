import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTROL_SERIES, cssVar, hexToRgb, seriesHex, seriesVar } from "./color";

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
  it("falls back to the token hex values and names the CSS variable", () => {
    expect(seriesHex(null)).toEqual(["--c-1", "--c-2", "--c-3", "--c-4", "--c-5", "--c-6", "--c-ctrl"].map(token));
    expect(seriesVar(7)).toBe("var(--c-1)");
    expect(seriesVar(CONTROL_SERIES)).toBe("var(--c-ctrl)");
  });
  it("reads the live variable when it is a hex colour", () => {
    document.documentElement.style.setProperty("--c-2", "#123456");
    expect(seriesHex()[1]).toBe("#123456");
    expect(cssVar("--c-2")).toBe("#123456");
    document.documentElement.style.removeProperty("--c-2");
    expect(cssVar("--c-2")).toBe("");
  });
});

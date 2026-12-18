import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { foundInks, vertexColours } from "./renderer";
import { THEME_TOKENS } from "./useVolumeRenderer";

// An undefined token reads as "" and the canvas then draws its µm labels in black on black.
describe("the 3D view's colours", () => {
  it("come from tokens the stylesheet defines", () => {
    const tokens = readFileSync(path.resolve(process.cwd(), "src/styles/tokens.css"), "utf8");
    for (const name of Object.values(THEME_TOKENS)) expect(tokens).toMatch(new RegExp(`^\\s*${name}:`, "m"));
  });
  it("draw each found surface in its class's ink: live in the second, dead in the first", () => {
    const theme = { found: "magenta-ink", found2: "mint-ink" };
    expect(foundInks(theme, ["--found-2", "--found"])).toEqual(["mint-ink", "magenta-ink"]);
    expect(foundInks(theme, ["--found"])).toEqual(["magenta-ink"]);
  });
  it("draw counted objects in the found ink when the theme has no object inks", () => {
    expect(Array.from(vertexColours(new Uint8Array([1, 2]), { objects: [], found: "#ffffff" }))).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

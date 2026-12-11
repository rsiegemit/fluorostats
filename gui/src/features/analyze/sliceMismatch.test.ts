import { describe, expect, it } from "vitest";
import { sliceMismatch } from "./requests";

const a = (id: string, title: string) => ({ id, title }) as Parameters<typeof sliceMismatch>[0];

describe("a preview of a stack the analysis cannot measure", () => {
  it("is said before the server is asked: one 2D image for an analysis of depth, a z-stack for 2D coverage", () => {
    expect(sliceMismatch(a("domains", "Bright regions in a material"), "flat.png", 1)).toEqual({
      message: "flat.png is a single 2D image, and Bright regions in a material measures z-stacks.",
      fix: "Choose 2D coverage for 2D images.",
    });
    expect(sliceMismatch(a("quant2d", "2D coverage"), "s.oib", 30)?.message).toBe("s.oib is a z-stack of 30 slices, and 2D coverage measures 2D images.");
    expect(sliceMismatch(a("depth", "Dye penetration"), "s.oib", 30)).toBeNull();
    expect(sliceMismatch(a("quant2d", "2D coverage"), "i.tif", 1)).toBeNull();
  });

  it("waits for the stack's slices, asks anyway when they cannot be read, and never holds back an analysis of any shape", () => {
    expect(sliceMismatch(a("quant3d", "3D network"), "s.oib", undefined)).toBeUndefined();
    expect(sliceMismatch(a("quant3d", "3D network"), "s.oib", null)).toBeNull();
    expect(sliceMismatch(a("viability", "Live/Dead"), "s.oib", undefined)).toBeNull();
  });
});

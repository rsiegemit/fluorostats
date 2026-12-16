import { describe, expect, it } from "vitest";
import { channelMismatch, sliceMismatch } from "./requests";

type A = Parameters<typeof sliceMismatch>[0];
const a = (title: string, planes?: "2d" | "3d", found_classes?: A["found_classes"]): A => ({ title, planes, found_classes });

describe("a preview of a stack the analysis cannot measure", () => {
  it("is said before the server is asked: one 2D image for an analysis of z-stacks, a z-stack for one of 2D images", () => {
    expect(sliceMismatch(a("Bright regions in a material", "3d"), "flat.png", 1)).toEqual({
      message: "flat.png is a single 2D image, and Bright regions in a material measures z-stacks.",
      fix: "Choose an analysis of 2D images.",
    });
    expect(sliceMismatch(a("2D coverage", "2d"), "s.oib", 30)).toEqual({ message: "s.oib is a z-stack of 30 slices, and 2D coverage measures 2D images.", fix: "Choose an analysis of z-stacks." });
    expect(sliceMismatch(a("Dye penetration", "3d"), "s.oib", 30)).toBeNull();
    expect(sliceMismatch(a("2D coverage", "2d"), "i.tif", 1)).toBeNull();
  });

  it("waits for the stack's slices, asks anyway when they cannot be read, and never holds back an analysis of either shape", () => {
    expect(sliceMismatch(a("3D network", "3d"), "s.oib", undefined)).toBeUndefined();
    expect(sliceMismatch(a("3D network", "3d"), "s.oib", null)).toBeNull();
    expect(sliceMismatch(a("Any shape"), "i.tif", 1)).toBeNull();
    // a live/dead count takes a 2D image or a z-stack, whatever planes the catalog gives it
    expect(sliceMismatch(a("Live/Dead", "3d", ["live", "dead"]), "i.tif", 1)).toBeNull();
    expect(sliceMismatch(a("Live/Dead", "3d", ["live", "dead"]), "s.oib", undefined)).toBeNull();
  });

  it("refuses one channel only for an analysis that counts live and dead apart", () => {
    expect(channelMismatch(a("Live/Dead", "3d", ["live", "dead"]), "one.tif", 1)?.message).toBe("one.tif has one channel, so it has no live and dead channels to count.");
    expect(channelMismatch(a("Live/Dead", "3d", ["live", "dead"]), "two.tif", 2)).toBeNull();
    expect(channelMismatch(a("3D network", "3d", ["found"]), "one.tif", 1)).toBeNull();
  });
});

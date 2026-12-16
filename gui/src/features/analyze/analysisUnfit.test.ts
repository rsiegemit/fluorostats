import type { Analysis } from "@/api/types";
import { analysisUnfit, stackMismatch } from "./requests";

const liveDead = { title: "Live/Dead viability", planes: "3d", found_classes: ["live", "dead"] } as unknown as Analysis;
const depth = { title: "Dye penetration", planes: "3d", found_classes: [] } as unknown as Analysis;
const coverage = { title: "2D coverage", planes: "2d", found_classes: [] } as unknown as Analysis;

describe("one rule for which analyses fit the stacks, in Explore and Experiment alike (r14 walk-6 N5)", () => {
  it("greys Live/Dead for stacks of one channel, with why", () => {
    expect(analysisUnfit(liveDead, 40, 1)).toBe("needs two channels");
    expect(analysisUnfit(liveDead, 40, 2)).toBeNull();
    // in 2D or 3D alike
    expect(analysisUnfit(liveDead, 1, 2)).toBeNull();
  });

  it("greys an analysis of the other shape of stack first", () => {
    expect(analysisUnfit(depth, 1, 1)).toBe("needs a z-stack");
    expect(analysisUnfit(coverage, 40, 1)).toBe("needs 2D images");
    expect(analysisUnfit(depth, 40, 1)).toBeNull();
  });

  it("greys Live/Dead for a single picture (PNG, JPEG, BMP), which only an analysis of 2D images reads (r15 Live/Dead R15-4)", () => {
    expect(analysisUnfit(liveDead, 1, 3, true)).toBe("needs TIFF, OIB, CZI, LIF or ND2 files");
    expect(analysisUnfit(liveDead, 1, 3, false)).toBeNull();
    expect(analysisUnfit(coverage, 1, 3, true)).toBeNull();
    expect(analysisUnfit(depth, 1, 1, true)).toBe("needs a z-stack");
    expect(stackMismatch(liveDead, "Ctl_1.png", 1, 3, true)).toEqual({
      message: "Ctl_1.png is a single picture, and Live/Dead viability reads TIFF, OIB, CZI, LIF or ND2 files.",
      fix: "Choose an analysis of 2D images.",
    });
  });

  it("greys nothing before the stack is read", () => {
    expect(analysisUnfit(liveDead, undefined, undefined)).toBeNull();
    expect(analysisUnfit(depth, null, null)).toBeNull();
  });
});

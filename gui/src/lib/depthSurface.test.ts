import { describe, expect, it } from "vitest";
import { startsAboveGel } from "./depthSurface";

describe("a depth profile from the first slice", () => {
  it("doubts the first slice when the stack starts above the gel: dim at first, its peak well below", () => {
    // Regression (H5): such a stack gave a full-depth AUC of 1021 against 312 with the surface detected
    const aboveGel = [10, 12, 15, 30, 80, 120, 110, 90, 70, 50, 40, 30];
    expect(startsAboveGel(aboveGel)).toBe(true);
  });
  it("trusts it when the profile decays from the top, peaks within a slice or two, or is flat", () => {
    expect(startsAboveGel([100, 90, 70, 50, 30, 20, 10])).toBe(false);
    expect(startsAboveGel([90, 100, 95, 80, 60, 40, 20])).toBe(false);
    expect(startsAboveGel([50, 50, 51, 52, 51, 50, 50])).toBe(false);
    // a deep stack must peak further down before the first slice is doubted
    expect(startsAboveGel([10, 10, 10, 10, 40, ...Array(60).fill(5)])).toBe(false);
  });
  it("says nothing without a first value", () => {
    expect(startsAboveGel([])).toBe(false);
    expect(startsAboveGel([null, 5, 50, 80, 90])).toBe(false);
  });
});

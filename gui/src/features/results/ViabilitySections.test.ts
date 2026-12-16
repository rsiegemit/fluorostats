import { describe, expect, it } from "vitest";
import { eachGap } from "./ViabilitySections";

describe("each condition's gap between two viability readings (paper 10)", () => {
  it("is unsigned after a sentence that says the direction, never a double negative", () => {
    expect(eachGap([{ group: "Day 1", diff: -0.089 }, { group: "Day 5", diff: -0.233 }], -0.161)).toBe("8.9 points in Day 1, 23.3 points in Day 5");
    expect(eachGap([{ group: "Day 1", diff: -0.089 }, { group: "Day 5", diff: -0.233 }], -0.161)).not.toMatch(/[-−]/);
  });

  it("says when one condition's gap runs the other way", () => {
    expect(eachGap([{ group: "A", diff: 0.05 }, { group: "B", diff: -0.2 }], -0.075)).toBe("5.0 points higher in A, 20.0 points lower in B");
    // the overall direction set by the smaller mean: every condition marked, none read against the sentence (r15 Live/Dead R14-5)
    expect(eachGap([{ group: "Ctrl", diff: -0.0186 }, { group: "Heat shock", diff: 0.0224 }], 0.0019)).toBe("1.9 points lower in Ctrl, 2.2 points higher in Heat shock");
  });
});

import { describe, expect, it } from "vitest";
import { eachGap } from "./ViabilitySections";

describe("each condition's gap between two viability readings (paper 10)", () => {
  it("is unsigned after a sentence that says the direction, never a double negative", () => {
    expect(eachGap([{ group: "Day 1", diff: -0.089 }, { group: "Day 5", diff: -0.233 }], -0.161)).toBe("8.9 points in Day 1, 23.3 points in Day 5");
    expect(eachGap([{ group: "Day 1", diff: -0.089 }, { group: "Day 5", diff: -0.233 }], -0.161)).not.toMatch(/[-−]/);
  });

  it("says when one condition's gap runs the other way", () => {
    expect(eachGap([{ group: "A", diff: 0.05 }, { group: "B", diff: -0.2 }], -0.075)).toBe("5.0 points higher in A, 20.0 points in B");
  });
});

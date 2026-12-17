import { describe, expect, it } from "vitest";
import { methodsParts, methodsText } from "./methodsParts";

// design review r2 N9c: the Methods was one block of about 2,000 characters
describe("a run's Methods in parts", () => {
  const text =
    "Three-dimensional structure was quantified on 4 z-stacks. Volume fraction was measured per stack. Conditions: Packed (n = 2) and Sparse (n = 2). Values are reported per stack and summarised per condition. Every pair of conditions was compared with Mann–Whitney U tests.";

  it("starts a part at the conditions and at the statistics", () => {
    expect(methodsParts(text)).toEqual([
      "Three-dimensional structure was quantified on 4 z-stacks. Volume fraction was measured per stack.",
      "Conditions: Packed (n = 2) and Sparse (n = 2).",
      "Values are reported per stack and summarised per condition. Every pair of conditions was compared with Mann–Whitney U tests.",
    ]);
  });

  it("copies them with a blank line between, and leaves a text with none of those sentences whole", () => {
    expect(methodsText(text).split("\n\n")).toHaveLength(3);
    expect(methodsParts("Scores were computed from a table.")).toEqual(["Scores were computed from a table."]);
    expect(methodsParts("")).toEqual([""]);
  });

  it("splits only at the start of a sentence", () => {
    expect(methodsParts("The conditions: A and B were compared. Values are reported per image, and tables give means.")).toHaveLength(2);
    expect(methodsParts("Each condition (Conditions: A) was run")).toHaveLength(1);
  });
});

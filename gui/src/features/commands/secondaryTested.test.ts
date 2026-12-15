// A trend or test sent from the board names only the measures it tests as corrected apart (r29 app-real N2).
import { describe, expect, it } from "vitest";
import { secondaryTested } from "./commandModel";

describe("secondaryTested", () => {
  it("keeps the measures corrected apart that the run tests, and none that it does not", () => {
    expect(secondaryTested({ metrics: ["auc", "lambda"], secondary: ["lambda", "retention"] }).secondary).toEqual(["lambda"]);
    expect(secondaryTested({ metrics: ["auc", "lambda"], secondary: ["retention"] }).secondary).toEqual([]);
  });

  it("leaves a form with no measures corrected apart as it is", () => {
    const values = { metrics: ["auc"] };
    expect(secondaryTested(values)).toBe(values);
  });
});

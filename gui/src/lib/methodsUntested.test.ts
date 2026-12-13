import { describe, expect, it } from "vitest";
import { untestedPairsSentence } from "./methodsUntested";

describe("the measures Methods says were tested for only some pairs", () => {
  it("says why in words, never the tests' shorthand 'n<2' (r13 corr L5)", () => {
    const text = untestedPairsSentence([{ metric: "nn_mean_distance_um", tested: 15, untested: 6, reasons: ["n<2"] }], undefined);
    expect(text).toBe(" Nearest-neighbour distance was tested for 15 of the 21 pairs; the other 6 were not tested (fewer than two samples with a value).");
    expect(text).not.toContain("n<");
  });
});

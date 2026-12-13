import { describe, expect, it } from "vitest";
import { untestedPairsSentence } from "./methodsUntested";

describe("the measures Methods says were tested for only some pairs", () => {
  it("says why in words, never the tests' shorthand 'n<2' (r13 corr L5)", () => {
    const text = untestedPairsSentence([{ metric: "nn_mean_distance_um", tested: 15, untested: 6, reasons: ["n<2"] }], undefined);
    expect(text).toBe(" Nearest-neighbour distance was tested for 15 of the 21 pairs; the other 6 were not tested (fewer than two samples with a value).");
    expect(text).not.toContain("n<");
  });

  it("names a measure whose label is a place by its noun (r15 depth walk N4)", () => {
    const text = untestedPairsSentence([{ metric: "largest_component_fraction", tested: 0, untested: 28, reasons: ["n<2"] }], undefined);
    expect(text).toBe(" Share of signal in the largest piece was not tested (fewer than two samples with a value).");
  });
});

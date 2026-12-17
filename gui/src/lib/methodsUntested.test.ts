import { describe, expect, it } from "vitest";
import { untestedPairsSentence } from "./methodsUntested";

describe("the measures Methods says were tested for only some pairs", () => {
  it("says why in words, never the tests' shorthand 'n<2' (r13 corr L5)", () => {
    const text = untestedPairsSentence([{ metric: "nn_mean_distance_um", tested: 15, untested: 6, reasons: ["n<2"] }], undefined);
    expect(text).toBe(" Nearest-neighbour distance was tested for 15 of the 21 pairs; the other 6 were not tested (fewer than two samples with a value).");
    expect(text).not.toContain("n<");
  });

  // r43 design M10: "Junctions was not tested", "Objects counted was not tested", a line each for one reason
  it("agrees its verb with a plural measure, and says the measures untested for one reason as one list sentence", () => {
    const tied = (metric: string) => ({ metric, tested: 0, untested: 3, reasons: ["n<2"] });
    expect(untestedPairsSentence([tied("n_junction_nodes")], undefined)).toBe(" Junctions were not tested (fewer than two samples with a value).");
    expect(untestedPairsSentence([tied("n_junction_nodes"), tied("n_objects")], undefined)).toBe(" Junctions and objects counted were not tested (fewer than two samples with a value).");
    // another reason, or a measure tested in part, keeps its own sentence, in the order given
    const mixed = [tied("n_junction_nodes"), { metric: "nn_mean_distance_um", tested: 15, untested: 6, reasons: ["n<2"] }, { metric: "n_objects", tested: 0, untested: 3, reasons: [] }, tied("n_branches")];
    expect(untestedPairsSentence(mixed, undefined)).toBe(
      " Junctions and number of branches were not tested (fewer than two samples with a value). Nearest-neighbour distance was tested for 15 of the 21 pairs; the other 6 were not tested (fewer than two samples with a value). Objects counted were not tested.",
    );
    // a singular measure keeps "was"
    expect(untestedPairsSentence([{ metric: "euler_number", tested: 0, untested: 1, reasons: [] }], undefined)).toMatch(/was not tested\.$/);
  });

  // r43 r1b L7: one sentence five times over, once per measure
  it("says the measures tested for the same pairs and not tested for the same reason in one sentence", () => {
    const part = (metric: string, tested = 15) => ({ metric, tested, untested: 6, reasons: ["n<2"] });
    expect(untestedPairsSentence([part("n_objects"), part("n_junction_nodes"), part("euler_number"), part("n_branches")], undefined)).toBe(
      " Objects counted, junctions, Euler number and number of branches were each tested for 15 of the 21 pairs; the other 6 were not tested (fewer than two samples with a value).",
    );
    // other counts, or another reason, are another sentence; the one measure alone keeps its own
    expect(untestedPairsSentence([part("n_objects"), part("n_junction_nodes", 14), part("euler_number")], undefined)).toBe(
      " Objects counted and Euler number were each tested for 15 of the 21 pairs; the other 6 were not tested (fewer than two samples with a value). Junctions were tested for 14 of the 20 pairs; the other 6 were not tested (fewer than two samples with a value).",
    );
  });

  it("names a measure whose label is a place by its noun (r15 depth walk N4)", () => {
    const text = untestedPairsSentence([{ metric: "largest_component_fraction", tested: 0, untested: 28, reasons: ["n<2"] }], undefined);
    expect(text).toBe(" Share of signal in the largest piece was not tested (fewer than two samples with a value).");
  });
});

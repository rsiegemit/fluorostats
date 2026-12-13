// A secondary family is named as Methods names it: the analysis's own secondary measure, or one switched on for the run,
// in the Comparisons tables and in a saved figure's caption (r13 walk-1 M-a, follow-up).

import { describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { cellText, familyText } from "./columnNames";
import { figureCaption } from "./board/figure";
import type { Contrast, MetricSpec, StripGroup } from "./summaryModel";

const builtIn = { id: "viability", secondary_metrics: ["dead_cov_frac"], secondary_built_in: true } as unknown as Analysis;
const optIn = { id: "quant3d", secondary_metrics: ["n_objects"] } as unknown as Analysis;

describe("familyText", () => {
  it("names an analysis's own secondary measure, never 'switched on'", () => {
    expect(familyText("secondary", builtIn, "dead_cov_frac")).toBe("Secondary measure (tested separately)");
  });
  it("names a measure a run switched on as such, and the main family as before", () => {
    expect(familyText("secondary", optIn, "n_objects")).toBe("Switched on for this run (tested separately)");
    expect(familyText("secondary")).toBe("Secondary (tested separately)");
    expect(familyText("main")).toBe("Main (corrected together)");
    expect(familyText("other")).toBe("other");
  });
  it("never says 'corrected together' of a family of one test (r15 paper T3)", () => {
    expect(familyText("main", undefined, "auc_normalized_0_200um", "none (single test; q = p)")).toBe("Main");
    expect(familyText("main", undefined, "auc_normalized_0_200um", "Benjamini-Hochberg FDR across 2 tests")).toBe("Main (corrected together)");
    const row = (name: string) => ({ correction: "none (single test; q = p)", metric: "lambda_um" })[name];
    expect(cellText("main", { name: "family", index: 0, type: "text", integer: false }, null, undefined, row)).toBe("Main");
  });
});

describe("figureCaption", () => {
  const metric = { column: "dead_cov_frac", label: "Dead coverage", unit: "%", format: "percent" } as unknown as MetricSpec;
  const group = (name: string) => ({ name, n: 3, nPrimary: 3, nAux: 0, mean: 1, points: [] }) as unknown as StripGroup;
  const test = { a: "A", b: "B", test: "", delta: 1, p: 0.1, q: 0.1, family: "secondary" } as unknown as Contrast;
  it("names the secondary family as Methods does", () => {
    const text = figureCaption(metric, [group("A"), group("B")], test, { n: 1 } as never, undefined, builtIn);
    expect(text).toContain("the analysis's secondary measure, tested separately from the main ones");
    expect(text).not.toMatch(/switched-on/);
  });
});

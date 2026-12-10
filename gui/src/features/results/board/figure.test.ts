import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { figureCaption, kindApplies } from "./figure";

const diameter: MetricSpec = { column: "median_eq_diameter_um", label: "Typical diameter", unit: "µm", format: "number", help: "" };
const g = (name: string, n: number, nPrimary = n, nAux = 0): StripGroup => ({ name, series: 0, points: [], mean: 1, n, nPrimary, nAux, missing: nPrimary - n });
const test: Contrast = { metric: "x", window: "", a: "ALMA 1.5%", b: "GelMA", nA: 4, nB: 2, p: 0.13, q: 0.4, delta: 1, test: "Mann-Whitney U, two-sided", correction: "Benjamini-Hochberg FDR across all tested rows", reason: "" };

describe("the caption saved beside a figure", () => {
  it("gives the unit, says a sample is a stack, and counts the stacks without a value and the extra fields drawn", () => {
    expect(figureCaption(diameter, [g("ALMA 1.5%", 4, 5), g("GelMA", 2, 3, 1)], null, { n: 18, ofRun: true })).toBe(
      "Typical diameter (µm). Each dot is one sample (one stack); bars are the condition means; hollow dots are extra fields, drawn but not in the means or tests. " +
        "ALMA 1.5%, 4 of 5 samples (1 without a value); GelMA, 2 of 3 samples (1 without a value), and 1 extra field.\n",
    );
  });

  it("states the marked pair's test and correction across the run's tests", () => {
    expect(figureCaption(diameter, [g("ALMA 1.5%", 4), g("GelMA", 2)], test, { n: 18, ofRun: true })).toMatch(
      /ALMA 1\.5% against GelMA: Mann-Whitney U, two-sided, Cliff's δ \+1\.00, p = 0\.13, q = 0\.4 \(Benjamini–Hochberg FDR across 18 tests\)\.\n$/,
    );
  });
});

describe("the kinds the figure sheet offers", () => {
  const forest = { required: ["label", "value", "low", "high"], defaults: { label: "label", value: "fold_change_median", low: "ci_low", high: "ci_high" } };
  const modality = { required: ["group", "modality", "metric"], defaults: { modality: "modality" } };
  const dots = { required: ["group", "metric"], defaults: {} };
  it("are those whose columns the table has, its group and measure given", () => {
    const perSample = ["condition", "stack", "role", "viability_area"];
    expect(kindApplies(dots, perSample, ["group", "metric"])).toBe(true);
    expect(kindApplies(forest, perSample, ["group", "metric"])).toBe(false);
    expect(kindApplies(modality, perSample, ["group", "metric"])).toBe(false);
    expect(kindApplies(modality, [...perSample, "modality"], ["group", "metric"])).toBe(true);
    expect(kindApplies(forest, ["label", "fold_change_median", "ci_low", "ci_high"], [])).toBe(true);
  });
});

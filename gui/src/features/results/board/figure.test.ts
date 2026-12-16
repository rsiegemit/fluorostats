import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { figureCaption, foldOn, kindApplies } from "./figure";

const diameter: MetricSpec = { column: "median_eq_diameter_um", label: "Typical diameter", unit: "µm", format: "number", help: "" };
const g = (name: string, n: number, nPrimary = n, nAux = 0): StripGroup => ({ name, series: 0, points: [], mean: 1, n, nPrimary, nAux, missing: nPrimary - n });
const test: Contrast = { metric: "x", window: "", a: "Gel B 1.5%", b: "Gel A", nA: 4, nB: 2, p: 0.13, q: 0.4, delta: 1, test: "Mann-Whitney U, two-sided", correction: "Benjamini-Hochberg FDR across all tested rows", reason: "" };

describe("the caption saved beside a figure", () => {
  it("gives the unit, says a sample is a stack, and counts the stacks without a value and the extra fields drawn", () => {
    expect(figureCaption(diameter, [g("Gel B 1.5%", 4, 5), g("Gel A", 2, 3, 1)], null, { n: 18, ofRun: true })).toBe(
      "Typical diameter (µm). Each dot is one sample (one stack); lines mark the condition means (a condition of one sample has its dot alone); hollow dots are extra fields, drawn but not in the means or tests. " +
        "Gel B 1.5%, 4 of 5 samples (1 without a value); Gel A, 2 of 3 samples (1 without a value), and 1 extra field.\n",
    );
  });

  it("states the marked pair's test and correction across the run's tests", () => {
    expect(figureCaption(diameter, [g("Gel B 1.5%", 4), g("Gel A", 2)], test, { n: 18, ofRun: true })).toMatch(
      /Gel B 1\.5% against Gel A: Mann–Whitney U, two-sided, Cliff's δ \+1\.00, p = 0\.13, q = 0\.4 \(Benjamini–Hochberg FDR across 18 tests\)\.\n$/,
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

describe("the caption of a box plot and of censored values", () => {
  it("says what a box plot draws, and counts values beyond the stack apart", () => {
    const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" };
    const cen: StripGroup = { name: "24 h", series: 0, points: [], mean: null, n: 0, nPrimary: 6, nAux: 0, missing: 6, censoredAbove: 6, censorBound: 475.2 };
    const rej: StripGroup = { name: "4 h", series: 1, points: [], mean: 126, n: 4, nPrimary: 7, nAux: 0, missing: 3 };
    const text = figureCaption(lambda, [rej, cen], null, { n: 18, ofRun: true }, { kind: "box", dots: true });
    expect(text).toContain("boxes span the first to third quartile with the median across");
    expect(text).not.toContain("lines mark the condition means");
    expect(text).toContain("4 h, 4 of 7 samples (3 without a value); 24 h, 0 of 6 samples (6 beyond the stack, λ > 475 µm)");
  });
});

describe("a figure as fold change (r9 paper main 6)", () => {
  it("divides every sample and mean by the control's mean, the axis named so", () => {
    const g = (name: string, values: number[]) => ({ name, series: 0, points: values.map((value) => ({ label: name, value, aux: false })), mean: values.reduce((a, b) => a + b, 0) / values.length, n: values.length, nPrimary: values.length, nAux: 0, missing: 0 });
    const m = { column: "v", label: "Volume fraction", format: "percent", unit: "", help: "" } as const;
    const out = foldOn(m, [g("Treated", [4, 8]), g("Control", [2, 2])], "Control")!;
    expect(out.metric.label).toBe("Volume fraction ÷ mean of Control");
    expect(out.metric.format).toBe("fold");
    expect(out.groups[0]!.points.map((p) => p.value)).toEqual([2, 4]);
    expect(out.groups[0]!.mean).toBe(3);
    expect(foldOn(m, [g("A", [0, 0]), g("B", [1, 2])], "A")).toBeNull();
  });
});

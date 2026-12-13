import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { compareFacts } from "./compare";
import { figureCaption } from "./figure";
import { planCorrections } from "./plan";
import { familyOf } from "./words";

// contrasts.csv of a depth run: the normalised AUC corrected in one family (18 window × pair
// tests), λ in another (one tested pair, the other five not tested).
const AUC_FIX = "Benjamini-Hochberg FDR across 18 window x group-pair tests";
const LAMBDA_FIX = "Benjamini-Hochberg FDR across 1 group pairs";
const row = (metric: string, window: string, correction: string, p: number | null, a = "Gel A", b = "Gel B 1%"): Contrast => ({
  metric,
  window,
  a,
  b,
  nA: 3,
  nB: 4,
  p,
  q: p,
  delta: 1,
  test: "Mann-Whitney U, two-sided",
  correction,
  reason: p === null ? "n<2" : "",
});
const WINDOWS = ["0_100um", "0_200um", "full"];
const PAIRS = [
  ["Gel A", "Gel B 0.5%"],
  ["Gel A", "Gel B 1%"],
  ["Gel A", "Gel B 1.5%"],
  ["Gel B 0.5%", "Gel B 1%"],
  ["Gel B 0.5%", "Gel B 1.5%"],
  ["Gel B 1%", "Gel B 1.5%"],
] as const;
const tests: Contrast[] = [
  ...WINDOWS.flatMap((w) => PAIRS.map(([a, b]) => row("auc_normalized", w, AUC_FIX, 0.03, a, b))),
  row("lambda_um", "", LAMBDA_FIX, 0.4, "Gel B 1%", "Gel B 1.5%"),
  ...PAIRS.slice(0, 5).map(([a, b]) => row("lambda_um", "", LAMBDA_FIX, null, a, b)),
];

const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" };
const g = (name: string): StripGroup => ({ name, series: 0, points: [], mean: 1, n: 3, nPrimary: 3, nAux: 0, missing: 0 });

describe("a measure's correction family", () => {
  it("counts only the tests corrected together with the measure's, never the whole run's", () => {
    expect(familyOf(tests, "auc_normalized_0_100um")).toEqual({ n: 18, ofRun: false, measure: "normalised AUC" });
    expect(familyOf(tests, "lambda_um")).toEqual({ n: 1, ofRun: false });
    expect(familyOf(tests, "no_such_column")).toEqual({ n: 0, ofRun: false });
    expect(familyOf(tests.slice(0, 18), "auc_normalized_full")).toEqual({ n: 18, ofRun: true, measure: "normalised AUC" });
  });

  it("puts the family's own size in Compare, the figure caption and Plan", () => {
    const lam = familyOf(tests, "lambda_um");
    const facts = compareFacts(lambda, g("Gel B 1%"), g("Gel B 1.5%"), tests.filter((t) => t.metric === "lambda_um"), lam);
    expect(facts[2]!.label).toBe("p = 0.4 from a single test");
    const auc = familyOf(tests, "auc_normalized_0_100um");
    const aucFacts = compareFacts(lambda, g("Gel A"), g("Gel B 1%"), tests.slice(0, 6), auc);
    // the run's own family named by its measure, never "the tests of the run that tested it" (walk-5 L8)
    expect(aucFacts[2]!.label).toBe("p = 0.03 before the Benjamini–Hochberg correction over this run's 18 normalised AUC tests");
    const caption = figureCaption(lambda, [g("Gel B 1%"), g("Gel B 1.5%")], tests[18]!, lam);
    expect(caption).toContain("(a single test, not corrected)");
    expect(caption).not.toMatch(/19|1 group pairs/);
    expect(figureCaption(lambda, [g("Gel A"), g("Gel B 1%")], tests[1]!, auc)).toContain("(Benjamini–Hochberg FDR across 18 tests)");
    expect(planCorrections(auc, 3)[0]).toMatchObject({ id: "run", label: "As in this run (Benjamini–Hochberg, 18 tests)", alpha: 0.05 / 18 });
    expect(planCorrections(lam, 3).map((o) => o.id)).toEqual(["single", "measures"]);
  });
});

import { describe, expect, it } from "vitest";
import type { Omnibus } from "@/api/types";
import type { StripGroup } from "../summaryModel";
import { omnibusFromTable, omnibusGroups, omnibusHow, omnibusRefusal, omnibusText } from "./omnibus";

const o = (over: Partial<Omnibus>): Omnibus => ({ measure: "m", h: 21.84, df: 6, p: 0.0013, q: 0.0041, p_method: "permutation", p_bound: false, n: 29, n_groups: 7, reason: "", ...over });

const g = (name: string, values: number[], over: Partial<StripGroup> = {}): StripGroup => ({
  name,
  series: 0,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })),
  mean: values.length ? values.reduce((a, v) => a + v, 0) / values.length : null,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
  ...over,
});

describe("the omnibus test beside the pairwise tests", () => {
  it("is one short line, p and q as the caption gives them; H and how p was found on request (r9 aesthetic A3)", () => {
    expect(omnibusText(o({}))).toBe("Kruskal–Wallis across 7 conditions · p = 0.0013 · q = 0.0041");
    // one style a line: never "p = 3.0×10⁻⁵ · q = 0.00015" (r15 quant walk S12)
    expect(omnibusText(o({ p: 3e-5, q: 1.5e-4 }))).toBe("Kruskal–Wallis across 7 conditions · p = 3.0×10⁻⁵ · q = 1.5×10⁻⁴");
    expect(omnibusHow(o({}))).toBe("Kruskal–Wallis H = 21.8 (df 6), permutation p, seeded; q corrected across the measures (Benjamini–Hochberg).");
    expect(omnibusHow(o({ n_groups: 3, df: 2, h: 7.2, p_method: "exact" }))).toContain("exact permutation p");
    expect(omnibusHow(o({ p_method: "chi-squared approximation" }))).toContain("χ² approximation");
  });

  it("says a p no random arrangement reached as a bound, never as a value (r9 correctness 3.5)", () => {
    const bound = o({ h: 21.77, p: 1 / 100001, q: 5 / 100001, p_bound: true });
    expect(omnibusText(bound)).toBe("Kruskal–Wallis across 7 conditions · p ≤ 1×10⁻⁵ · q ≤ 5×10⁻⁵");
    expect(omnibusHow(bound)).toContain("no one of 100,000 random arrangements reached H");
  });

  it("is said only for three or more conditions, and why it was not tested", () => {
    expect(omnibusText(o({ n_groups: 2 }))).toBeNull();
    expect(omnibusText(undefined)).toBeNull();
    expect(omnibusText(o({ h: null, p: null, q: null, p_method: "", reason: "all values tied" }))).toBe("Kruskal–Wallis across 7 conditions: not tested (all values tied).");
  });

  it("is not run on censored values, naming the conditions they are in (r9 correctness 3.4, OOD P6)", () => {
    const groups = [g("Cond 1", [10, 12]), g("Cond 2", [20, 22]), g("Cond 6", [], { nPrimary: 3, censoredAbove: 3 })];
    expect(omnibusRefusal(groups)).toBe("Kruskal–Wallis not tested: the values of Cond 6 lie beyond the depths sampled (censored), so they cannot be ranked.");
    expect(omnibusText(undefined, groups)).toBe("Kruskal–Wallis not tested: the values of Cond 6 lie beyond the depths sampled (censored), so they cannot be ranked.");
    // a condition with only some samples beyond is said by its count, never as a whole (r10 correctness L1)
    const some = [g("Cond 1", [10, 12]), g("Cond 5", [88], { nPrimary: 3, censoredAbove: 2 }), g("Cond 6", [], { nPrimary: 3, censoredAbove: 3 })];
    expect(omnibusRefusal(some)).toBe("Kruskal–Wallis not tested: the values of 2 of 3 Cond 5 samples and Cond 6 lie beyond the depths sampled (censored), so they cannot be ranked.");
  });

  it("is not run when each condition has one sample (r9 OOD P5)", () => {
    const ones = ["Alpha", "Beta", "Gamma"].map((n, i) => g(n, [i]));
    expect(omnibusRefusal(ones)).toBe("Kruskal–Wallis not tested: every condition has one sample.");
    const few = [g("A", [1]), g("B", [2]), g("C", [3, 4])];
    expect(omnibusRefusal(few)).toBe("Kruskal–Wallis not tested: fewer than two conditions have two samples.");
    expect(omnibusRefusal([g("A", [1, 2]), g("B", [2, 3]), g("C", [3])])).toBeNull();
    // two conditions: the pairwise test is the test, nothing to refuse
    expect(omnibusRefusal([g("A", [1]), g("B", [2])])).toBeNull();
  });

  it("reads each condition's primary samples, a condition with none left out", () => {
    const h = (name: string, values: [number, boolean][]): StripGroup =>
      ({ name, series: 0, points: values.map(([value, aux]) => ({ label: `${name} ${value}`, value, aux })), mean: null, n: 0, nPrimary: 0, nAux: 0 }) as unknown as StripGroup;
    expect(omnibusGroups([h("a", [[1, false], [9, true]]), h("b", []), h("c", [[2, false]])])).toEqual([[1], [2]]);
  });
});

describe("the omnibus test the run wrote (omnibus.csv)", () => {
  const columns = ["metric", "n", "n_groups", "H", "df", "p", "q", "p_is_upper_bound", "test", "correction", "reason"];
  const table = {
    columns,
    rows: [
      ["auc_0_100", 18, 6, 12.53, 5, 0.0004, 0.0008, false, "Kruskal-Wallis H, tie-corrected (exact permutation p)", "Benjamini-Hochberg FDR across 2 measures", ""],
      ["auc_full", 18, 6, 15.1, 5, 1e-5, 4e-5, "True", "Kruskal-Wallis H, tie-corrected (permutation p: 100,000 random arrangements, seed 0)", "Benjamini-Hochberg FDR across 2 measures", ""],
      ["lambda_um", 14, 5, null, 4, null, null, false, "", "Benjamini-Hochberg FDR across 2 measures", "some samples' λ lie beyond what their stack can measure, so they are right-censored"],
    ],
    truncated: false,
  };

  it("reads each measure's line as the run recorded it, so the screen equals the file (r9 correctness 3.2)", () => {
    const read = omnibusFromTable(table);
    expect(read.get("auc_0_100")).toEqual({ measure: "auc_0_100", h: 12.53, df: 5, p: 0.0004, q: 0.0008, p_method: "exact", p_bound: false, n: 18, n_groups: 6, reason: "" });
    expect(read.get("auc_full")).toMatchObject({ p_method: "permutation", p_bound: true });
    expect(omnibusText(read.get("auc_full"))).toBe("Kruskal–Wallis across 6 conditions · p ≤ 1×10⁻⁵ · q ≤ 4×10⁻⁵");
  });

  it("keeps a measure the run did not test with its reason, never a number", () => {
    const lam = omnibusFromTable(table).get("lambda_um")!;
    expect(lam.p).toBeNull();
    expect(omnibusText(lam)).toBe("Kruskal–Wallis across 5 conditions: not tested (some samples' λ lie beyond what their stack can measure, so they are right-censored).");
  });

  it("reads the χ² approximation, and nothing from a table without a metric column", () => {
    const chi = { ...table, rows: [["m", 80, 3, 9.2, 2, 0.01, 0.01, false, "Kruskal-Wallis H, tie-corrected (chi-squared approximation)", "", ""]] };
    expect(omnibusFromTable(chi).get("m")?.p_method).toBe("chi-squared approximation");
    expect(omnibusFromTable({ columns: ["x"], rows: [[1]] }).size).toBe(0);
  });
});

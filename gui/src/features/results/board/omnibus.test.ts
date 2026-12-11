import { describe, expect, it } from "vitest";
import type { Omnibus } from "@/api/types";
import type { StripGroup } from "../summaryModel";
import { omnibusGroups, omnibusHow, omnibusRefusal, omnibusText } from "./omnibus";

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
    expect(omnibusText(o({}))).toBe("Kruskal–Wallis across 7 conditions · p 0.0013 · q 0.0041");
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

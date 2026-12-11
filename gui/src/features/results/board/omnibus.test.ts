import { describe, expect, it } from "vitest";
import type { Omnibus } from "@/api/types";
import type { StripGroup } from "../summaryModel";
import { omnibusGroups, omnibusText } from "./omnibus";

const o = (over: Partial<Omnibus>): Omnibus => ({ measure: "m", h: 21.84, df: 6, p: 0.0013, q: 0.0041, p_method: "permutation", p_bound: false, n: 29, n_groups: 7, reason: "", ...over });

describe("the omnibus test beside the pairwise tests", () => {
  it("says H, its degrees of freedom, p, q and how p was found", () => {
    expect(omnibusText(o({}))).toBe("Across all 7 conditions: Kruskal–Wallis H = 21.8 (df 6), p = 0.0013, q = 0.0041 (permutation p, seeded).");
    expect(omnibusText(o({ n_groups: 3, df: 2, h: 7.2, p: 0.0036, q: 0.0036, p_method: "exact" }))).toBe("Across all 3 conditions: Kruskal–Wallis H = 7.2 (df 2), p = 0.0036, q = 0.0036 (exact permutation p).");
    expect(omnibusText(o({ p: 1e-12, q: 1e-12, p_method: "chi-squared approximation" }))).toContain("(χ² approximation)");
  });

  it("says a p no random arrangement reached as a bound, never as a value", () => {
    const text = omnibusText(o({ h: 21.77, p: 1 / 100001, q: 5 / 100001, p_bound: true }));
    expect(text).toBe("Across all 7 conditions: Kruskal–Wallis H = 21.8 (df 6), p < 1×10⁻⁵, q ≤ 5×10⁻⁵ (permutation p, seeded).");
  });

  it("is said only for three or more conditions, and why it was not tested", () => {
    expect(omnibusText(o({ n_groups: 2 }))).toBeNull();
    expect(omnibusText(undefined)).toBeNull();
    expect(omnibusText(o({ h: null, p: null, q: null, p_method: "", reason: "all values tied" }))).toBe("Across all 7 conditions: Kruskal–Wallis not tested (all values tied).");
  });

  it("reads each condition's primary samples, a condition with none left out", () => {
    const g = (name: string, values: [number, boolean][]): StripGroup =>
      ({ name, series: 0, points: values.map(([value, aux]) => ({ label: `${name} ${value}`, value, aux })), mean: null, n: 0, nPrimary: 0, nAux: 0 }) as unknown as StripGroup;
    expect(omnibusGroups([g("a", [[1, false], [9, true]]), g("b", []), g("c", [[2, false]])])).toEqual([[1], [2]]);
  });
});

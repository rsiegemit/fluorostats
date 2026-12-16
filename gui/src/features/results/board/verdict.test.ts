import { describe, expect, it } from "vitest";
import type { Contrast, StripGroup } from "../summaryModel";
import { gist, runCaveatParts, strongestMeasures } from "./findings";
import { sigText, uText } from "./words";

const test = (a: string, b: string, q: number | null, delta: number | null, n = 3, metric = "m"): Contrast => ({
  metric,
  window: "",
  a,
  b,
  nA: n,
  nB: n,
  p: q,
  q,
  delta,
  test: "Mann-Whitney U, two-sided",
  correction: "BH",
  reason: q === null ? "n<2" : "",
});

const group = (name: string, values: number[]): StripGroup => ({
  name,
  series: 0,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })),
  mean: values.length ? values.reduce((a, v) => a + v, 0) / values.length : null,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});

describe("the verdict agrees with the test across all conditions (r9 C1/I1/S1/P4)", () => {
  // 3 against 3 samples: no pair can reach p below 0.1, yet Kruskal–Wallis across 4 conditions can be clear
  const pairs = [test("A", "B", 0.3, 1), test("A", "C", 0.3, 1), test("C", "D", 0.6, 0.3)];

  it("says the conditions differ overall, and that no single pair can be resolved at this sample size", () => {
    const parts = runCaveatParts(pairs, [{ label: "Volume fraction", q: 0.0034 }]);
    expect(parts).toEqual({
      head: "The conditions differ overall in volume fraction (Kruskal–Wallis q = 0.0034), but no single pair can be resolved at this sample size (every pairwise q ≥ 0.05).",
      why: "The tests compare 3 samples per condition, so the smallest p any pair can reach before correction is 0.100.",
    });
  });

  it("counts the measures that differ overall, giving the largest of their q", () => {
    const overall = [
      { label: "Volume fraction", q: 0.0034 },
      { label: "Euler number", q: 0.02 },
      { label: "Length", q: 0.4 },
      { label: "Untested", q: null },
    ];
    expect(runCaveatParts(pairs, overall)?.head).toBe(
      "The conditions differ overall in volume fraction and Euler number (Kruskal–Wallis, largest q = 0.02), but no single pair can be resolved at this sample size (every pairwise q ≥ 0.05).",
    );
  });

  it("keeps the '≤' of a permutation bound, as its panel does, and writes every name in prose (r13 corr R2, R5)", () => {
    const bound = [
      { label: "Normalised AUC, 0–40 µm", q: 1e-5, bound: true },
      { label: "In the largest piece", q: 1e-5, bound: true },
    ];
    expect(runCaveatParts(pairs, bound)?.head).toMatch(/^The conditions differ overall in normalised AUC, 0–40 µm and share of signal in the largest piece \(Kruskal–Wallis, largest q ≤ 1×10⁻⁵\)/);
    expect(runCaveatParts(pairs, [bound[0]!])?.head).toMatch(/in normalised AUC, 0–40 µm \(Kruskal–Wallis q ≤ 1×10⁻⁵\)/);
    expect(runCaveatParts(pairs, [{ label: "Volume fraction", q: 0.01 }, { label: "Length", q: 0.001, bound: true }])?.head).toMatch(/largest q = 0\.01\)/);
  });

  it("keeps the plain caveat when nothing is clear across conditions either, and none when a pair is clear", () => {
    expect(runCaveatParts(pairs, [{ label: "Volume fraction", q: 0.2 }])?.head).toBe("No difference in this run is clear (every q ≥ 0.05).");
    expect(runCaveatParts([...pairs, test("B", "D", 0.01, 1)], [{ label: "Volume fraction", q: 0.001 }])).toBeNull();
  });

  it("gives the results list 'Differ overall', never 'No clear difference', for such a measure", () => {
    const groups = [group("A", [1, 2, 3]), group("B", [4, 5, 6]), group("C", [7, 8, 9]), group("D", [10, 11, 12])];
    expect(gist(groups, pairs, 0.0034)).toBe("Differ overall");
    expect(gist(groups, pairs, 0.2)).toBe("No clear difference");
    expect(gist(groups, pairs)).toBe("No clear difference");
  });

  it("ranks a measure by the stronger of its pairwise and its overall test", () => {
    const metrics = [{ column: "x" }, { column: "y" }, { column: "z" }];
    const tests: Record<string, Contrast[]> = { x: [test("A", "B", 0.04, 1, 3, "x")], y: [test("A", "B", 0.3, 1, 3, "y")], z: [] };
    const overall: Record<string, number | null> = { x: 0.04, y: 0.001, z: null };
    expect(strongestMeasures(metrics, (c) => tests[c]!, (c) => overall[c] ?? null).map((m) => m.column)).toEqual(["y", "x", "z"]);
    // without the overall test, as before
    expect(strongestMeasures(metrics, (c) => tests[c]!).map((m) => m.column)).toEqual(["x", "y", "z"]);
  });
});

describe("numbers in sentences group thousands as the axes do (r9 OOD P30)", () => {
  it("writes 3,581 and a U of 1,250, never 3581", () => {
    expect(sigText(3581)).toBe("3,581");
    expect(sigText(999)).toBe("999");
    expect(uText(1250)).toBe("1,250");
  });
});

describe("the board's last panel (r9 walk-5 P30, cells A8)", () => {
  it("takes what its row leaves, so no row ends half empty (aes A18)", async () => {
    const { boardSpans } = await import("../SummaryTab");
    const none = (n: number) => Array<boolean>(n).fill(false);
    expect(boardSpans(none(7), 2)).toEqual([1, 1, 1, 1, 1, 1, 2]);
    expect(boardSpans(none(5), 3)).toEqual([1, 1, 1, 1, 2]);
    expect(boardSpans(none(6), 3)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it("lays up to four panels two a row on a wide board, never a lone card beside a 2/3-wide hole (aes A18, ld A-d)", async () => {
    const { boardColumns } = await import("../SummaryTab");
    expect(boardColumns(1680, 4)).toBe(2);
    expect(boardColumns(1680, 6)).toBe(3);
    expect(boardColumns(1200, 6)).toBe(2);
  });

  it("gives a measure whose values can lie beyond the stack (λ) a whole row, wherever it falls, for its bound and arrows", async () => {
    const { boardSpans } = await import("../SummaryTab");
    expect(boardSpans([false, true, false, false], 2)).toEqual([1, 2, 1, 2]);
    expect(boardSpans([true, false, false], 3)).toEqual([3, 1, 2]);
    // the hole a whole-row λ leaves is filled by a later panel, as the grid fills it, or taken by the panel before it
    expect(boardSpans([false, false, true, false, false], 3)).toEqual([1, 1, 3, 1, 3]);
    expect(boardSpans([false, true], 2)).toEqual([2, 2]);
  });

  it("draws no panel for a measure with no value and no test, but keeps one whose values lie beyond the stack (r10 ood L1)", async () => {
    const { hasPanel } = await import("../SummaryTab");
    const g = (over: object) => ({ name: "A", series: 0, points: [], mean: null, n: 0, nPrimary: 3, nAux: 0, missing: 3, ...over }) as never;
    expect(hasPanel([g({}), g({ name: "B" })], [])).toBe(false);
    expect(hasPanel([g({ censoredAbove: 3 })], [])).toBe(true);
    expect(hasPanel([g({ points: [{ label: "a", value: 1, aux: false }] })], [])).toBe(true);
    expect(hasPanel([g({})], [{ q: 0.2 } as never])).toBe(true);
    // a test refused for want of values (every λ censored or failed) draws no empty panel (ood L1)
    expect(hasPanel([g({})], [{ q: null, reason: "values in fewer than 2 conditions" } as never])).toBe(false);
  });
});

describe("the results list for two conditions (r9 cells I8)", () => {
  it("says 'Higher in', keeping 'Highest' for three or more", () => {
    expect(gist([group("Day 1", [1, 2]), group("Day 5", [5, 6])], [test("Day 1", "Day 5", 0.01, -1)])).toBe("Higher in Day 5");
    expect(gist([group("A", [1, 2]), group("B", [3, 4]), group("C", [5, 6])], [test("A", "C", 0.01, -1)])).toBe("Highest in C");
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { SAME_DEPTH, depthsAlike } from "@/lib/sameDepth";
import { captionLine, comparesAcross, findingLead, findingPair, findingSentence, headlineTests, leadHasQ, mixedDepthNote, runCaveatParts, whyUntested } from "./findings";
import { statCeil } from "./words";
import { defaultPair } from "./compare";

/** The run's caveat as its banner says it: the head, then why. */
const caveat = (...args: Parameters<typeof runCaveatParts>) => {
  const parts = runCaveatParts(...args);
  return parts && [parts.head, parts.why].filter(Boolean).join(" ");
};

const metric: MetricSpec = { column: "m", label: "Network length", format: "number", unit: "µm", help: "" };
const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" };

const group = (name: string, values: number[], over: Partial<StripGroup> = {}): StripGroup => ({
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

const test = (a: string, b: string, q: number | null, delta: number | null): Contrast => ({
  metric: "m",
  window: "",
  a,
  b,
  nA: 3,
  nB: 3,
  p: q,
  q,
  delta,
  test: "Mann-Whitney U, two-sided",
  correction: "BH",
  reason: q === null ? "n<2" : "",
});
const plain = (s: string) => s.replace(/\u00a0/g, " ");

const h4 = group("4 h", [10, 11, 12]);
const h12 = group("12 h", [20, 21, 22]);
const h72 = group("72 h", [50, 52, 54]);

describe("a panel's lead: one line, the full sentence on request (r9 aesthetic A2, r10 aesthetic 3)", () => {
  it("says where the means lie, how the samples sit and the pair's q, in one line of about 70 characters", () => {
    const clear = findingLead(metric, [h4, h12, h72], [test("4 h", "72 h", 0.0019, -1)]);
    expect(plain(clear)).toBe("Highest in 72 h, lowest in 4 h · no overlap · clear, q = 0.0019 for highest vs lowest");
    const two = findingLead(metric, [group("A", [1, 5, 9]), group("B", [2, 6, 10])], [test("A", "B", 0.7, -0.2)]);
    expect(plain(two)).toBe("B higher · samples overlap · not resolved (n = 3), q = 0.7");
    expect(plain(findingLead(metric, [h4, h72], [test("4 h", "72 h", 0.1, -1)]))).toBe("72 h higher · no overlap · not resolved (n = 3), q = 0.1");
    // untested: its means, never a direction no test stands behind
    expect(plain(findingLead(metric, [h4, h72], []))).toBe("Means 52.0 µm in 72 h and 11.0 µm in 4 h");
    // conditions tied at the lowest mean are counted, never one named for them all
    expect(plain(findingLead(metric, [h72, group("A", [11, 11, 11]), group("B", [11, 11, 11])], []))).toMatch(/^Highest in 72 h, lowest in 2 conditions/);
    // a name of digits alone is said as a condition
    expect(plain(findingLead(metric, [group("1", [1, 2]), group("2", [5, 6])], []))).toBe("Means 5.50 µm in condition 2 and 1.50 µm in condition 1");
  });

  it("names the sample size only when no test of so few samples could be clear", () => {
    const five = [group("A", [1, 2, 3, 4, 5]), group("B", [6, 7, 8, 9, 10])];
    expect(plain(findingLead(metric, five, [{ ...test("A", "B", 0.06, -1), nA: 5, nB: 5 }]))).toBe("B higher · no overlap · not resolved, q = 0.06");
    expect(plain(findingLead(metric, [group("A", [1, 2]), group("B", [5, 6, 7])], [test("A", "B", 0.2, -1)]))).toBe("B higher · no overlap · not resolved (n = 3 and 2), q = 0.2");
  });

  it("says a pair that is not clear one way, 'not resolved', leaving 'not clear' to the board's header (r10 aesthetic N26, r13 walk-2 L18)", () => {
    expect(plain(findingLead(metric, [h4, h72], [test("4 h", "72 h", 0.1, -1)], null, true))).toBe("72 h higher · no overlap · not resolved, q = 0.1");
    const two = [group("A", [1, 5, 9]), group("B", [2, 6, 10])];
    expect(plain(findingLead(metric, two, [test("A", "B", 0.7, -0.2)], null, true))).toBe("B higher · samples overlap · not resolved, q = 0.7");
  });

  it("carries q whenever the pair it names was tested, so the panel needs no second statistics line", () => {
    expect(leadHasQ(metric, [h4, h72], [test("4 h", "72 h", 0.1, -1)])).toBe(true);
    expect(leadHasQ(metric, [h4, h72], [])).toBe(false);
    expect(leadHasQ(metric, [h4, h72], [test("4 h", "72 h", null, null)])).toBe(false);
    expect(leadHasQ(metric, [h4, group("B", [11, 11, 11])], [test("4 h", "B", 0.9, 0)])).toBe(false);
  });

  it("never calls a test chosen after the run clear: it is exploratory (carry-over cells N7)", () => {
    const after = { ...test("4 h", "72 h", 0.035, -1), afterRun: true };
    expect(plain(findingLead(metric, [h4, h72], [after]))).toBe("72 h higher · no overlap · q = 0.035, test chosen after the run");
    expect(findingSentence(metric, [h4, h72], [after])).toContain("in a test chosen after the run (exploratory).");
    expect(findingSentence(metric, [h4, h72], [after])).not.toMatch(/clear difference/);
  });

  it("says the measurable means with their n, never a ranking, and the censored ones by their bound (λ beyond the stack; r13 walk-2 L17)", () => {
    const beyond = (name: string) => group(name, [], { nPrimary: 6, censoredAbove: 6, censorBound: 475 });
    const lead = findingLead(lambda, [group("4 h", [80, 90]), group("12 h", [150, 160]), beyond("24 h"), beyond("72 h")], []);
    expect(plain(lead)).toBe("Means of the measurable: 12 h 155 µm (2), 4 h 85.0 µm (2) · 24 h and 72 h beyond 475 µm (censored)");
    expect(plain(findingLead(lambda, [group("4 h", [80, 90]), beyond("24 h")], []))).toBe("Measurable only in 4 h (85.0 µm) · 24 h beyond 475 µm (censored)");
    // only some of a condition's samples beyond: said by their count (r10 correctness L1)
    const some = group("24 h", [300], { nPrimary: 3, censoredAbove: 2, censorBound: 475 });
    expect(plain(findingLead(lambda, [group("4 h", [80, 90]), some], []))).toBe("Means of the measurable: 24 h 300 µm (1), 4 h 85.0 µm (2) · 2 of 3 24 h samples beyond 475 µm (censored)");
  });

  it("gives the bound as a range when the censored stacks reach different depths (r9 FC2)", () => {
    const mixed = group("24 h", [], { nPrimary: 3, censoredAbove: 3, censorBound: 139, censorBoundTop: 475 });
    expect(plain(findingLead(lambda, [group("4 h", [80, 90]), group("12 h", [100, 120]), mixed], []))).toBe("Means of the measurable: 12 h 110 µm (2), 4 h 85.0 µm (2) · 24 h beyond their stacks' depths, 139–475 µm (censored)");
  });

  it("never says the means are biased low when the censored condition has no measured sample (r9 FI6)", () => {
    const allBeyond = group("24 h", [], { nPrimary: 3, censoredAbove: 3, censorBound: 475 });
    expect(findingSentence(lambda, [group("4 h", [80, 90]), group("12 h", [100, 120]), allBeyond], [])).not.toContain("biased low");
    const someBeyond = group("24 h", [300], { nPrimary: 3, censoredAbove: 2, censorBound: 475 });
    expect(findingSentence(lambda, [group("4 h", [80, 90]), group("12 h", [100, 120]), someBeyond], [])).toContain("biased low");
  });
});

describe("a full-depth window over stacks of different depths (r9 FI2/FC1)", () => {
  it("says the window spans different depths, so its values do not compare", () => {
    const table = { columns: ["role", "window_covered_um_full"], rows: [["primary", 139.2], ["primary", 475.2], ["aux", 50]] };
    expect(plain(mixedDepthNote(table, "auc_normalized_full") ?? "")).toBe("The full depth spans 139.2–475.2 µm across the samples, and a deeper stack sums more: full-depth values are compared only between stacks that reach one depth (within one z-step or 1 % of the deeper), and not across all conditions at once.");
    expect(mixedDepthNote(table, "auc_normalized_0_100um")).toBeNull();
    expect(mixedDepthNote({ columns: ["window_covered_um_full"], rows: [[475], [475.2]] }, "auc_normalized_full")).toBeNull();
  });

  it("counts stacks one z-step apart as one depth, deciding as the engine does (shared cases)", () => {
    // Regression: 475.2 and 480.0 µm (one 4.8 µm step) differ by 1.0000000000000022 % by float rounding
    const cases = (JSON.parse(readFileSync(resolve(__dirname, "../../../../../tests/same_depth_cases.json"), "utf8")) as { cases: { stacks: [number, number | null][]; alike: boolean; why: string }[] }).cases;
    for (const c of cases) expect(depthsAlike(c.stacks.map(([d, s]) => [d, s ?? Number.NaN] as const)), c.why).toBe(c.alike);
    const oneStep = { columns: ["role", "voxel_z_um", "window_covered_um_full"], rows: [["primary", 4.8, 475.2], ["primary", 4.8, 480]] };
    expect(mixedDepthNote(oneStep, "auc_normalized_full")).toBeNull();
    const fiveSteps = { columns: ["role", "voxel_z_um", "window_covered_um_full"], rows: [["primary", 4.8, 475.2], ["primary", 4.8, 499.2]] };
    expect(mixedDepthNote(fiveSteps, "auc_normalized_full")).not.toBeNull();
    // the share is the engine's own constant (hc L8)
    expect(Number(/^SAME_DEPTH = (\S+)/m.exec(readFileSync(resolve(__dirname, "../../../../../src/fluorostats/depth_contrasts.py"), "utf8"))?.[1])).toBe(SAME_DEPTH);
  });

  it("leaves that window out of the run's headline, which only tests that compare can lead (r9 FC1, W45)", () => {
    const table = { columns: ["role", "window_covered_um_full"], rows: [["primary", 139.2], ["primary", 475.2]] };
    const full: Contrast = { metric: "auc_normalized", window: "full", a: "A", b: "B", nA: 3, nB: 3, p: 0.002, q: 0.012, delta: 1, test: "", correction: "", reason: "" };
    const shallow: Contrast = { ...full, window: "0_100um", q: 0.3 };
    expect(headlineTests([full, shallow], table)).toEqual([shallow]);
    expect(headlineTests([full, shallow], { columns: ["window_covered_um_full"], rows: [[475], [475]] })).toEqual([full, shallow]);
    expect(comparesAcross(table, "auc_normalized_full")).toBe(false);
    expect(comparesAcross(table, "auc_normalized_0_100um")).toBe(true);
  });
});

describe("a lead beside a clear test across all conditions (round-10 WALK MED)", () => {
  it("never says 'not clear' while the conditions differ overall", () => {
    const groups = [group("A", [1, 2, 3]), group("B", [4, 5, 6]), group("C", [9, 10, 11])];
    const t: Contrast = { metric: "m", window: "", a: "C", b: "A", nA: 3, nB: 3, p: 0.1, q: 0.12, delta: 1, test: "", correction: "", reason: "" };
    expect(plain(findingLead(metric, groups, [t], 0.0004))).toBe("Highest in C, lowest in A · no overlap · not resolved, q = 0.12 for highest vs lowest");
    expect(plain(findingLead(metric, groups, [t], 0.0004, true))).toBe("Highest in C, lowest in A · no overlap · not resolved, q = 0.12 for highest vs lowest");
    expect(plain(findingLead(metric, groups, [t], 0.3))).toBe("Highest in C, lowest in A · no overlap · not resolved (n = 3), q = 0.12 for highest vs lowest");
    expect(plain(findingLead(metric, groups, [t]))).toBe("Highest in C, lowest in A · no overlap · not resolved (n = 3), q = 0.12 for highest vs lowest");
  });

  it("rounds a q bound up, never down (0.0123 is at most 0.013)", () => {
    expect(statCeil(0.0123)).toBe("0.013");
    expect(statCeil(0.012)).toBe("0.012");
    expect(statCeil(0.00041)).toBe("0.00041");
    expect(statCeil(0.000412)).toBe("0.00042");
    // a bound in scientific form drops a trailing zero, as the fixed form does (r13 aes X10)
    expect(statCeil(1e-5)).toBe("1×10⁻⁵");
    expect(statCeil(1.96e-5)).toBe("2×10⁻⁵");
    expect(statCeil(1.25e-5)).toBe("1.3×10⁻⁵");
    // a bound that would round up to the clear level while every value is below it takes one more digit (corr L1)
    expect(statCeil(0.04912)).toBe("0.0492");
    expect(statCeil(0.0495)).toBe("0.0495");
    expect(statCeil(0.052)).toBe("0.052");
    expect(caveat([{ metric: "m", window: "", a: "A", b: "B", nA: 6, nB: 6, p: 0.2, q: 0.2, delta: 0.5, test: "", correction: "", reason: "" }], [{ label: "X", q: 0.004 }, { label: "Y", q: 0.0123 }])).toContain("largest q = 0.012");
  });
});

describe("the caption's fold change reads the pair the way its δ does (r9 C5, paper 16)", () => {
  it("divides the first named condition's mean by the second's", () => {
    // the run tested 4 h against 72 h: δ −1.00, so the means are ×0.212, never an unsigned ×4.73
    expect(plain(captionLine([test("4 h", "72 h", 0.01, -1)], [h4, h72]))).toBe("4 h vs 72 h · δ −1.00 · q = 0.01 · means ×0.212");
    expect(plain(captionLine([test("72 h", "4 h", 0.01, 1)], [h4, h72]))).toBe("72 h vs 4 h · δ +1.00 · q = 0.01 · means ×4.73");
    // among three or more, the footer names its pair
    expect(plain(captionLine([test("4 h", "72 h", 0.01, -1)], [h4, h12, h72]))).toBe("Highest vs lowest: 4 h vs 72 h · δ −1.00 · q = 0.01 · means ×0.212");
  });
});

describe("why a measure has no test", () => {
  it("says every condition has one sample, not that one of them does (r9 OOD P33)", () => {
    expect(whyUntested([group("Alpha", [1]), group("Beta", [2]), group("Gamma", [3])], test("Alpha", "Beta", null, null))).toBe("every condition has one sample");
  });

  it("gives a reason for every untested panel: one condition, or a run with no tests (r9 IA1, CA1)", () => {
    expect(captionLine([], [h4])).toBe("Not tested: there is only one condition.");
    expect(captionLine([], [h4, h72])).toBe("Not tested: this run saved no tests between conditions.");
    // one condition of one sample: the one condition is the reason, never its one sample (r15 quant walk S12)
    expect(captionLine([], [group("Alpha", [1])])).toBe("Not tested: there is only one condition.");
  });
});

describe("Compare opens on the pair the panel's finding names (r9 C6, walk-5 P1)", () => {
  it("prefers the finding's pair, highest against lowest, over another pair that ties on q", () => {
    const tests = [test("24 h", "4 h", 0.0019, 1), test("72 h", "4 h", 0.0019, 1)];
    const groups = [h4, group("24 h", [30, 31, 32]), h72];
    expect(defaultPair(tests, groups.map((g) => g.name), null, findingPair(groups))).toEqual({ a: "72 h", b: "4 h" });
    // with a control, the strongest test against it, as before
    expect(defaultPair(tests, groups.map((g) => g.name), "4 h", findingPair(groups))).toEqual({ a: "24 h", b: "4 h" });
    // a finding pair the run did not test: the strongest test
    expect(defaultPair([test("24 h", "4 h", 0.2, 1)], groups.map((g) => g.name), null, findingPair(groups))).toEqual({ a: "24 h", b: "4 h" });
  });
});

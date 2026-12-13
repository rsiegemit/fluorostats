import { describe, expect, it } from "vitest";
import { boardCaveat, sameCountText, testedMeasures, trendButtonText, trendTicked } from "./BoardBar";
import type { MetricSpec, StripGroup } from "./summaryModel";
import { TOOLS } from "./board/tools";
import type { Contrast } from "./summaryModel";
import type { Table } from "@/api/types";
import { metricInfo } from "@/lib/metrics";

describe("the board's trend offer (corr L2, paper 5, walk-5 L9, S8, aes N15)", () => {
  it("counts the measures the trend dialog will tick, in one label", () => {
    expect(trendButtonText(3)).toBe("Test a trend in 3 measures");
    expect(trendButtonText(4)).toBe("Test a trend in 4 measures");
  });

  // Regression (r14 paper T2): the header's and the results list's offers both read "Test a trend in 2 measures" and ticked different ones
  it("says the measures the run compared, apart from the results list's trend in the untested", () => {
    expect(trendButtonText(2, true)).toBe("Test a trend in the 2 compared measures");
    expect(trendButtonText(1, true)).toBe(TOOLS.trend.name);
  });

  // Regression (r14 paper T2, time-course walk N1): the header linked "See the trend tested" to the results list's trend of other measures
  it("counts a trend run as this offer's only when it tested the measures the offer ticks", () => {
    const ticked = ["auc_normalized_0_100um", "auc_normalized_0_200um"];
    expect(testedMeasures({ metrics: ["auc_normalized_0_200um", "auc_normalized_0_100um"] }, ticked)).toBe(true);
    expect(testedMeasures({ metrics: ["auc_absolute_0_100um", "auc_absolute_0_200um"] }, ticked)).toBe(false);
    expect(testedMeasures({ metrics: ["auc_normalized_0_100um"] }, ticked)).toBe(false);
    expect(testedMeasures({ metrics: [] }, ticked)).toBe(true); // none named: every measure
    expect(testedMeasures(null, ticked)).toBe(false);
    expect(testedMeasures({}, ticked)).toBe(false);
  });

  it("is the trend tool's one name for a single measure", () => {
    expect(trendButtonText(1)).toBe(TOOLS.trend.name);
    expect(TOOLS.trend.name).toBe("Test a trend");
  });

  it("never ticks a full-depth window over stacks of different depths (corr M2, paper M3)", () => {
    const table = {
      columns: ["group", "role", "window_covered_um_full", "voxel_z_um"],
      rows: [
        ["A", "primary", 475.2, 4.8],
        ["B", "primary", 499.2, 4.8],
      ],
    } as unknown as Table;
    expect(trendTicked(["auc_normalized_0_100um", "auc_normalized_full"], table)).toEqual(["auc_normalized_0_100um"]);
    expect(trendTicked(["auc_normalized_full"], table)).toEqual(["auc_normalized_full"]);
  });
});

const test = (metric: string, q: number, family = ""): Contrast =>
  ({ metric, window: "", a: "A", b: "B", p: q, q, delta: 0.5, u: 1, nA: 3, nB: 3, test: "Mann-Whitney U", correction: "BH", reason: "", family }) as unknown as Contrast;

describe("the run's headline reads the main family only (lead decision 1, corr H1, paper M1)", () => {
  const table = { columns: ["group"], rows: [] } as unknown as Table;
  const board = (tests: Contrast[], q: Record<string, number>) => ({
    all: Object.keys(q).map((column) => ({ column, label: metricInfo(column).label })),
    shown: [{ column: "x", label: "x" }],
    table,
    tests,
    omnibusOf: (c: string) => ({ q: q[c] ?? null }),
  });

  it("does not count a clear switched-on measure's test across the conditions", () => {
    const b = board([test("main", 0.2), test("extra", 0.3, "secondary")], { main: 0.3, extra: 0.001 });
    expect(boardCaveat(b as never)?.head).toBe("No difference in this run is clear (every q ≥ 0.05).");
  });

  it("keeps the caveat when only a switched-on pair is clear", () => {
    const b = board([test("main", 0.2), test("extra", 0.01, "secondary")], { main: 0.3, extra: 0.3 });
    expect(boardCaveat(b as never)?.head).toBe("No difference in this run is clear (every q ≥ 0.05).");
  });

  it("names up to three main measures, at the cards' rounding", () => {
    const b = board([test("volume_fraction", 0.2), test("euler_number", 0.2), test("extra", 0.3, "secondary")], { volume_fraction: 0.0123, euler_number: 0.01349, extra: 0.001 });
    expect(boardCaveat(b as never)?.head).toContain("differ overall in volume fraction and Euler number (Kruskal–Wallis, largest q = 0.013)");
  });
});

describe("a count every panel shares (r12 aes N11)", () => {
  const g = (name: string, n: number, extra = 0): StripGroup => ({ name, series: 0, points: [], mean: 1, n, nPrimary: n, nAux: extra, missing: 0 });
  const metric = (column: string) => ({ column, label: column, format: "number", help: "" }) as MetricSpec;
  const board = (groups: Record<string, StripGroup[]>) => ({ shown: Object.keys(groups).map(metric), groupsOf: (c: string) => groups[c]! });

  it("is said once when every panel has the same plain count", () => {
    expect(sameCountText(board({ a: [g("A", 2), g("B", 2)], b: [g("A", 2), g("B", 2)] }))).toBe("2 samples in each condition");
  });

  it("is left to each panel when the counts differ, say more, or there is one panel", () => {
    expect(sameCountText(board({ a: [g("A", 2), g("B", 2)], b: [g("A", 2), g("B", 3)] }))).toBeNull();
    expect(sameCountText(board({ a: [g("A", 2, 1), g("B", 2)], b: [g("A", 2, 1), g("B", 2)] }))).toBeNull();
    expect(sameCountText(board({ a: [g("A", 2), g("B", 2)] }))).toBeNull();
  });

  it("is left to each panel when the rows are time points of files, never called samples (r13 corr R3)", () => {
    const lapse = (name: string) => ({ ...g(name, 10), files: 2 });
    expect(sameCountText(board({ a: [lapse("A"), lapse("B")], b: [lapse("A"), lapse("B")] }))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec } from "../summaryModel";
import { toolFromAddress } from "./useBoard";

const m = (column: string) => ({ column }) as MetricSpec;
const shown = [m("count"), m("area"), m("lambda")];
const test = (metric: string, q: number, delta: number) => ({ metric, window: "", a: "A", b: "B", nA: 6, nB: 6, p: q, q, delta, test: "", correction: "" }) as Contrast;
// count untested; area tested, lambda tested more strongly (smaller q): the board lists lambda first
const TESTS: Record<string, Contrast[]> = { area: [test("area", 0.04, 0.5)], lambda: [test("lambda", 0.001, 0.9)] };
const testsOf = (c: string) => TESTS[c] ?? [];

describe("a tool asked for in the board's address (?tool=, from the palette)", () => {
  it("opens Compare or Plan on the board's strongest measure, as its results list orders them", () => {
    expect(toolFromAddress("compare", shown, testsOf)).toEqual({ open: { column: "lambda", tool: "compare" }, figure: null });
    expect(toolFromAddress("plan", shown, testsOf)).toEqual({ open: { column: "lambda", tool: "plan" }, figure: null });
  });

  it("ranks by the test across all conditions too, when its q is the smaller", () => {
    expect(toolFromAddress("compare", shown, testsOf, (c) => (c === "area" ? 1e-6 : null)).open).toEqual({ column: "area", tool: "compare" });
  });

  it("makes a figure of that measure", () => {
    expect(toolFromAddress("figure", shown, testsOf)).toEqual({ open: null, figure: "lambda" });
  });

  it("takes the first measure shown when the run tested none, and nothing on a board with none or an unknown tool", () => {
    expect(toolFromAddress("plan", shown, () => []).open).toEqual({ column: "count", tool: "plan" });
    expect(toolFromAddress("plan", [], testsOf)).toEqual({ open: null, figure: null });
    expect(toolFromAddress("sweep", shown, testsOf)).toEqual({ open: null, figure: null });
    expect(toolFromAddress(null, shown, testsOf)).toEqual({ open: null, figure: null });
  });
});

import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec } from "../summaryModel";
import { summarySpec } from "@/lib/analyses";
import { TEST_CATALOG } from "@/test/catalog";
import { planCorrections, planNames } from "./plan";
import { canonicalPair, powerJob } from "./usePowerPlan";

const contrast = (metric: string, a: string, b: string): Contrast => ({ metric, window: "", a, b, nA: 3, nB: 3, p: 0.1, q: 0.2, delta: 1, test: "", correction: "Benjamini-Hochberg FDR across all tested rows", reason: "" });

const board = {
  tests: [contrast("lambda_um", "GelMA", "ALMA 1%"), contrast("auc_normalized_0_100um", "GelMA", "ALMA 1%")],
  table: { columns: ["group", "stack", "role", "lambda_um", "lambda_fit_ok", "auc_normalized_0_100um"], rows: [], truncated: false },
  order: ["GelMA", "ALMA 0.5%", "ALMA 1%"],
  perSamplePath: "/runs/R/auc_per_stack.csv",
  spec: summarySpec("depth", TEST_CATALOG)!,
};
const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", format: "number", unit: "µm", help: "" };
const [run, single, measures] = planCorrections({ n: 2, ofRun: true }, 2);

describe("the power job Plan runs", () => {
  it("is one simulation whichever way round the pair is chosen", () => {
    expect(canonicalPair(board.order, { a: "ALMA 1%", b: "GelMA" })).toEqual({ a: "GelMA", b: "ALMA 1%" });
    expect(canonicalPair(board.order, { a: "GelMA", b: "ALMA 1%" })).toEqual({ a: "GelMA", b: "ALMA 1%" });
    expect(canonicalPair([], { a: "B", b: "A" })).toEqual({ a: "A", b: "B" });
    const one = powerJob(board, lambda, { a: "ALMA 1%", b: "GelMA" }, single!);
    const other = powerJob(board, lambda, { a: "GelMA", b: "ALMA 1%" }, single!);
    expect(one).toEqual(other);
    expect(one.params).toMatchObject({ reference: "GelMA" });
  });

  it("resamples only what the run's tests count: no extra field, no λ from a rejected fit", () => {
    expect(powerJob(board, lambda, { a: "GelMA", b: "ALMA 1%" }, single!).params!.where).toEqual(["role=primary", "lambda_fit_ok=1", "group!=ALMA 0.5%"]);
  });

  it("simulates the chosen pair alone, so a group with too few values elsewhere cannot stop it", () => {
    const withRows = { ...board, table: { ...board.table, rows: [["Blank", "s9", "aux", null, 0, null]] } };
    const where = powerJob(withRows, lambda, { a: "ALMA 1%", b: "GelMA" }, single!).params!.where as string[];
    expect(where.filter((w) => w.startsWith("group!="))).toEqual(["group!=ALMA 0.5%", "group!=Blank"]);
  });

  it("sends the correction's level and switch, and every setting it states, from named constants", () => {
    expect(powerJob(board, lambda, { a: "GelMA", b: "ALMA 1%" }, run!).params).toMatchObject({ alpha: 0.025, fdr: false, metrics: ["lambda_um"], n_boot: 1000, target: 0.8 });
    expect(powerJob(board, lambda, { a: "GelMA", b: "ALMA 1%" }, measures!).params).toMatchObject({ alpha: 0.05, fdr: true, metrics: ["lambda_um", "auc_normalized_0_100um"] });
  });
});

describe("the conditions Plan offers", () => {
  it("are those with a sample that has a value: a pilot with no accepted fit cannot be resampled", () => {
    const g = (name: string, n: number) => ({ name, n }) as never;
    expect(planNames([g("4 h", 4), g("12 h", 6), g("24 h", 0), g("72 h", 0)])).toEqual(["4 h", "12 h"]);
  });
});

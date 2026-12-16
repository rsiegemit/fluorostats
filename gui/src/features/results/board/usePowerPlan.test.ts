import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec } from "../summaryModel";
import { summarySpec } from "@/lib/analyses";
import { TEST_CATALOG } from "@/test/catalog";
import { planCorrections, planNames, planSizes } from "./plan";
import { canonicalPair, familyColumns, powerJob } from "./usePowerPlan";

describe("the measures Plan's 'across measures' correction counts", () => {
  it("are those of the measure's own family: the main ones, or those switched on for the run (r13 corr L13)", () => {
    const of = (metric: string, family = "main"): Contrast => ({ metric, window: "", a: "A", b: "B", nA: 3, nB: 3, p: 0.1, q: 0.2, delta: 1, test: "", correction: "", reason: "", family });
    const tests = [of("area_fraction"), of("n_components"), of("n_objects", "secondary")];
    const b = { tests, table: { columns: ["area_fraction", "n_components", "n_objects"], rows: [], truncated: false }, testsOf: (c: string) => tests.filter((t) => t.metric === c) };
    expect(familyColumns(b, "area_fraction")).toEqual(["area_fraction", "n_components"]);
    expect(familyColumns(b, "n_objects")).toEqual(["n_objects"]);
  });
});

const contrast = (metric: string, a: string, b: string): Contrast => ({ metric, window: "", a, b, nA: 3, nB: 3, p: 0.1, q: 0.2, delta: 1, test: "", correction: "Benjamini-Hochberg FDR across all tested rows", reason: "" });

const board = {
  tests: [contrast("lambda_um", "Gel A", "Gel B 1%"), contrast("auc_normalized_0_100um", "Gel A", "Gel B 1%")],
  table: { columns: ["group", "stack", "role", "lambda_um", "lambda_fit_ok", "auc_normalized_0_100um"], rows: [], truncated: false },
  order: ["Gel A", "Gel B 0.5%", "Gel B 1%"],
  perSamplePath: "/runs/R/auc_per_stack.csv",
  spec: summarySpec("depth", TEST_CATALOG)!,
};
const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", format: "number", unit: "µm", help: "" };
const [run, single, measures] = planCorrections({ n: 2, ofRun: true }, 3);

describe("the power job Plan runs", () => {
  it("is one simulation whichever way round the pair is chosen", () => {
    expect(canonicalPair(board.order, { a: "Gel B 1%", b: "Gel A" })).toEqual({ a: "Gel A", b: "Gel B 1%" });
    expect(canonicalPair(board.order, { a: "Gel A", b: "Gel B 1%" })).toEqual({ a: "Gel A", b: "Gel B 1%" });
    expect(canonicalPair([], { a: "B", b: "A" })).toEqual({ a: "A", b: "B" });
    const one = powerJob(board, lambda, { a: "Gel B 1%", b: "Gel A" }, single!);
    const other = powerJob(board, lambda, { a: "Gel A", b: "Gel B 1%" }, single!);
    expect({ ...one, label: "" }).toEqual({ ...other, label: "" });
    expect(one.params).toMatchObject({ reference: "Gel A" });
    // named as the panel reads the pair, the simulation the same
    expect(one.label).toBe("Plan sample size: Penetration constant λ, Gel B 1% against Gel A");
  });

  it("resamples only what the run's tests count: no extra field, no λ from a rejected fit", () => {
    expect(powerJob(board, lambda, { a: "Gel A", b: "Gel B 1%" }, single!).params!.where).toEqual(["role=primary", "lambda_fit_ok=1", "group!=Gel B 0.5%"]);
  });

  it("simulates the chosen pair alone, so a group with too few values elsewhere cannot stop it", () => {
    const withRows = { ...board, table: { ...board.table, rows: [["Blank", "s9", "aux", null, 0, null]] } };
    const where = powerJob(withRows, lambda, { a: "Gel B 1%", b: "Gel A" }, single!).params!.where as string[];
    expect(where.filter((w) => w.startsWith("group!="))).toEqual(["group!=Gel B 0.5%", "group!=Blank"]);
  });

  it("sends the correction's level and switch, and every setting it states, from named constants", () => {
    expect(powerJob(board, lambda, { a: "Gel A", b: "Gel B 1%" }, run!).params).toMatchObject({ alpha: 0.025, fdr: false, metrics: ["lambda_um"], n_boot: 1000, target: 0.8 });
    expect(powerJob(board, lambda, { a: "Gel A", b: "Gel B 1%" }, measures!).params).toMatchObject({ alpha: 0.05, fdr: true, metrics: ["lambda_um", "auc_normalized_0_100um"] });
  });

  it("simulates 3 to 12 per condition, or further for a noisy measure that needs 15 (gen-gui 12)", () => {
    expect(powerJob(board, lambda, { a: "Gel A", b: "Gel B 1%" }, single!).params!.ns).toBe("3,4,5,6,7,8,9,10,11,12");
    expect(powerJob(board, lambda, { a: "Gel A", b: "Gel B 1%" }, single!, 20).params!.ns).toBe("3,4,5,6,7,8,9,10,11,12,15,20");
    expect(planSizes(50).at(-1)).toBe(50);
  });
});

describe("the conditions Plan offers", () => {
  it("are those with a sample that has a value: a pilot with no accepted fit cannot be resampled", () => {
    const g = (name: string, n: number) => ({ name, n }) as never;
    expect(planNames([g("4 h", 4), g("12 h", 6), g("24 h", 0), g("72 h", 0)])).toEqual(["4 h", "12 h"]);
  });
});

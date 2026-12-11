import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { orderTested, trends } from "./methodsModel";

const table = (rows: [string, string][]): Table => ({
  truncated: false,
  columns: ["metric", "order", "n", "statistic", "z", "p", "q", "test", "reason"],
  rows: rows.flatMap(([metric, order]) => [
    [metric, order, 12, 0.5, null, 0.1, 0.2, "Spearman rank correlation with the group order, two-sided", ""],
    [metric, order, 12, 40, 1.2, 0.2, 0.3, "Jonckheere-Terpstra, two-sided (exact permutation, ties included)", ""],
  ]),
});
const label = (m: string) => m.toUpperCase();

describe("the order a trend was tested in", () => {
  it("is said once, first to last, when every measure ran in it", () => {
    const found = trends(table([["a", "Base < Dose 0.5 < Dose 1.0"], ["b", "Base < Dose 0.5 < Dose 1.0"]]));
    expect(orderTested(found, label)).toBe("Order tested, first to last: Base → Dose 0.5 → Dose 1.0.");
  });

  it("is said per measure when a measure left a group out", () => {
    expect(orderTested(trends(table([["a", "d1 < d2 < d3"], ["b", "d1 < d3"]])), label)).toBe("Orders tested, first to last: A: d1 → d2 → d3; B: d1 → d3.");
  });

  it("leaves out a measure that was not tested (its row gives a reason and no p)", () => {
    const t = table([["a", "4 h < 12 h < 24 h"]]);
    const untested: Table = { ...t, rows: [...t.rows, ["lambda_um", "4 h < 12 h", 6, null, null, null, null, "Spearman rank correlation with the group order, two-sided", "values in fewer than 3 groups"]] };
    expect(orderTested(trends(untested), label)).toBe("Order tested, first to last: 4 h → 12 h → 24 h.");
  });

  it("is not said without one", () => {
    expect(orderTested([], label)).toBe("");
  });
});

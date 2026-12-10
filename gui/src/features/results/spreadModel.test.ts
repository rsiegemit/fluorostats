import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { spearman, spreadCorrelations } from "./spreadModel";

describe("spread statistics against the Gini", () => {
  it("ranks with ties averaged, as scipy's spearmanr", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBe(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBe(-1);
    // scipy.stats.spearmanr([1, 2, 2, 3], [1, 3, 2, 4]).statistic
    expect(spearman([1, 2, 2, 3], [1, 3, 2, 4])).toBeCloseTo(0.9486833, 6);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(spearman([1, 2], [1, 2])).toBeNull();
  });

  it("gives each statistic's ρ with the reference over the samples that have both", () => {
    const t: Table = {
      columns: ["condition", "gini", "morisita", "vmr", "empty"],
      rows: [
        ["a", 0.2, 1.0, 0.5, null],
        ["a", 0.4, 1.5, null, null],
        ["b", 0.6, 2.0, 0.4, null],
        ["b", 0.8, 3.0, 0.1, null],
      ],
      truncated: false,
    };
    expect(spreadCorrelations(t, "gini", ["morisita", "vmr", "empty", "absent"])).toEqual([
      { column: "morisita", rho: 1, n: 4 },
      { column: "vmr", rho: -1, n: 3 },
      { column: "empty", rho: null, n: 0 },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { CONSENSUS, separations, spearman, spreadCorrelations, withConsensus } from "./spreadModel";
import { rhoNote } from "./SpreadSection";
import { alignedRho } from "@/lib/clustering";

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

  const t: Table = {
    columns: ["condition", "gini", "morisita_index", "clark_evans_field"],
    rows: [
      ["regular", 0.2, 0.6, 1.8],
      ["regular", 0.25, 0.7, 1.9],
      ["clustered", 0.8, 2.0, 0.7],
      ["clustered", 0.85, 2.4, 0.6],
      ["clustered", 0.9, null, 0.5],
    ],
    truncated: false,
  };

  it("scores each sample's clustering as the mean z of the statistics, a Clark–Evans ratio turned, over samples with all", () => {
    const { table, used } = withConsensus(t, ["morisita_index", "clark_evans_field", "absent"]);
    expect(used).toEqual(["morisita_index", "clark_evans_field"]);
    const z = table.rows.map((r) => r[table.columns.indexOf(CONSENSUS)] as number | null);
    expect(z[4]).toBeNull();
    // clustered samples score above regular ones, and the scores centre on zero
    expect(Math.min(z[2]!, z[3]!)).toBeGreaterThan(Math.max(z[0]!, z[1]!));
    expect(z.slice(0, 4).reduce((a, b) => a! + b!, 0)).toBeCloseTo(0, 9);
    expect(withConsensus(t, ["morisita_index"]).used).toEqual([]);
    expect(withConsensus({ ...t, rows: t.rows.slice(0, 2) }, ["morisita_index", "clark_evans_field"]).used).toEqual([]);
    // a statistic constant over the samples adds nothing
    const flat = withConsensus({ ...t, rows: t.rows.map((r) => [r[0]!, r[1]!, r[2]!, 1]) }, ["morisita_index", "clark_evans_field"]);
    expect(flat.used).toHaveLength(2);
  });

  it("gives each statistic's AUC at telling two conditions apart, never for another number of them", () => {
    expect(separations(t, ["gini", "clark_evans_field", "absent"], "condition", ["regular", "clustered"])).toEqual([
      { column: "gini", auc: 1, n: 5 },
      { column: "clark_evans_field", auc: 1, n: 5 },
    ]);
    const tied = { ...t, rows: [["a", 1], ["a", 2], ["b", 1], ["b", 2]] as Table["rows"], columns: ["condition", "gini"] };
    expect(separations(tied, ["gini"], "condition", ["a", "b"])[0]!.auc).toBe(0.5);
    expect(separations(t, ["gini"], "condition", ["regular", "gone"])).toEqual([{ column: "gini", auc: null, n: 2 }]);
    expect(separations(t, ["gini"], "condition", ["regular"])).toEqual([]);
    expect(separations(t, ["gini"], "nope", ["a", "b"])).toEqual([]);
  });
});

describe("a signed ρ with its sign-aligned value beside it (paper 4)", () => {
  it("turns a statistic that falls as objects cluster, and leaves the others", () => {
    expect(alignedRho("clark_evans_r", -0.9)).toBe(0.9);
    expect(alignedRho("morisita_index", -0.4)).toBe(-0.4);
    expect(alignedRho("clark_evans_r", null)).toBeNull();
    expect(rhoNote("clark_evans_r", -0.913, 12)).toBe("ρ −0.91 (aligned +0.91), n = 12");
    expect(rhoNote("morisita_index", 0.5, 12)).toBe("ρ +0.50, n = 12");
  });
});

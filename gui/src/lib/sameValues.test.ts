import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { omnibusOf, omnibusSentence, testedOf } from "./methods";
import { reasonInWords, sameValuesColumn } from "./sameValues";
import { untestedPairsSentence } from "./methodsUntested";
import type { Sweep } from "@/api/types";
import { notTested } from "@/features/results/ContrastsTable";
import { trends } from "@/features/results/methodsModel";
import { welchEffects, welchText } from "@/features/results/statsRows";
import { trendCell } from "@/features/results/sweep/SweepTable";

const MW = "Mann-Whitney U, two-sided";
const KW = "Kruskal-Wallis H, tie-corrected (exact permutation p)";
const CORRECTION = "Benjamini-Hochberg FDR across all tested rows";
const TWIN = "same values as n_junctions";

describe("a measure with the very values of one before it, tested once (r15 correctness N4)", () => {
  it("names the measure the run tested in its place: a column, or a window of the same measure", () => {
    expect(sameValuesColumn(TWIN, "n_junction_nodes")).toBe("n_junctions");
    expect(sameValuesColumn("same values as 0_200um", "auc_normalized", true)).toBe("auc_normalized_0_200um");
    expect(sameValuesColumn("n<2", "n_junction_nodes")).toBeNull();
    expect(sameValuesColumn(undefined, "x")).toBeNull();
  });

  it("says the reason in words, by the measure's label; any other reason as the run wrote it", () => {
    expect(reasonInWords(TWIN, "n_junction_nodes", "quant3d")).toMatch(/^the same values as .+ in every sample, which is tested in its place$/);
    expect(reasonInWords(TWIN, "n_junction_nodes", "quant3d")).not.toContain("n_junctions");
    expect(reasonInWords("all values tied", "m")).toBe("all values tied");
  });

  // a quant run's pvalues.csv and omnibus.csv where n_junction_nodes == n_junctions in every sample
  const pairs = ["volume_fraction", "n_junctions", "n_junction_nodes"].flatMap((metric) =>
    ["KO1 KO2", "KO1 WT", "KO2 WT"].map((_, i) => ({ metric, test: MW, correction: CORRECTION, p: metric === "n_junction_nodes" ? null : 0.1 * (i + 1), reason: metric === "n_junction_nodes" ? TWIN : "" })),
  );

  it("leaves it out of the family Methods counts, and says why, naming the measure tested", () => {
    const tested = testedOf(pairs)!;
    expect(tested.families.map((f) => f.n)).toEqual([6]);
    const text = methodsParagraph({ tool: "quant3d", status: "complete", condition_from: "parent", files_read: { files: ["/d/KO1/a.tif", "/d/KO2/b.tif", "/d/WT/c.tif"] } }, undefined, tested);
    expect(text).toContain("across the 6 tests");
    expect(text).toMatch(/was not tested \(the same values as .+ in every sample, which is tested in its place\)\./);
    expect(text).not.toContain("same values as n_junctions");
  });

  it("says so of a depth window, by its window's label", () => {
    const text = untestedPairsSentence([{ metric: "auc_normalized", tested: 3, untested: 1, reasons: ["same values as 0_200um"] }], { id: "depth" } as never);
    expect(text).toMatch(/the other 1 was not tested \(the same values as .*0.200.* in every sample, which is tested in its place\)\./);
  });

  it("says it in words wherever a side run's tables, trends or a sweep give the reason", () => {
    const WORDS = /^the same values as .+ in every sample, which is tested in its place$/;
    const table = (columns: string[], rows: (string | number | null)[][]) => ({ columns, rows, truncated: false });
    // trend.csv (a trend side run, Methods and the Record read it)
    const [twin] = trends(table(["metric", "order", "n", "test", "statistic", "p", "q", "reason"], [["twin", "A < B < C", 9, "Spearman", null, null, null, "same values as m1"]]));
    expect(twin!.reason).toMatch(WORDS);
    // welch.csv
    const [w] = welchEffects(table(["metric", "group_a", "group_b", "mean_difference", "q", "reason"], [["twin", "A", "B", null, null, "same values as m1"]]));
    expect(welchText(w!)).toMatch(/not tested \(the same values as .+ in every sample, which is tested in its place\)$/);
    // a side run's pairwise.csv in the Tests table
    const pair = { metric: "twin", window: "", a: "A", b: "B", nA: 3, nB: 3, p: null, q: null, delta: null, test: "", correction: "", reason: "same values as m1" };
    expect(notTested(pair)).toMatch(/^not tested: the same values as .+ in its place$/);
    // a sweep's trend at one value
    const means = ["A", "B", "C"].map((condition, i) => ({ value: 1, measure: "auc_normalized_full", condition, mean: i + 1, sem: null, n: 2 }));
    const sweep = { means, conditions: ["A", "B", "C"] } as unknown as Sweep;
    expect(trendCell(sweep, "auc_normalized_full", 1, { value: 1, measure: "auc_normalized_full", rho: null, p: null, q: null, n: 4, reason: "same values as auc_normalized_0_100um" })).toMatch(/^— \(not tested: the same values as .*0.100.* in every sample, which is tested in its place\)$/);
  });

  it("says so in the omnibus sentence too, the family counted without it", () => {
    const rows = [
      { metric: "volume_fraction", test: KW, p: 0.01 },
      { metric: "n_junctions", test: KW, p: 1 },
      { metric: "n_junction_nodes", test: "", p: null, reason: TWIN },
    ];
    const o = omnibusOf(rows)!;
    expect(o.n).toBe(2);
    const text = omnibusSentence(o, "quant3d");
    expect(text).toContain("two measures were also tested");
    expect(text).toMatch(/Not tested across all conditions: .+ \(the same values as .+ in every sample, which is tested in its place\)\./);
  });
});

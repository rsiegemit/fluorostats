import type { Table } from "@/api/types";
import type { Contrast } from "../summaryModel";
import { twinTests } from "./twinTests";

const test = (metric: string): Contrast => ({ metric, window: "", a: "A", b: "B", nA: 3, nB: 3, p: 0.04, q: 0.08, delta: 1, test: "mann-whitney", correction: "bh", reason: "" });
const table = (rows: Table["rows"]): Table => ({ columns: ["condition", "mean_cluster_area_px", "mean_cluster_area_um2"], rows, truncated: false });
const tests = [test("mean_cluster_area_px")];

describe("twinTests (r13 ood M3)", () => {
  it("gives a µm² measure the tests of its pixel twin when one pixel size scales every sample", () => {
    const one = table([["A", 10, 2.5], ["A", 12, 3], ["B", 20, 5], ["B", null, null]]);
    expect(twinTests(tests, one, "mean_cluster_area_um2")).toEqual([{ ...tests[0], metric: "mean_cluster_area_um2" }]);
  });

  it("gives none when the samples differ in pixel size, the twin was not tested, or the measure is no µm² twin", () => {
    expect(twinTests(tests, table([["A", 10, 2.5], ["B", 20, 20]]), "mean_cluster_area_um2")).toEqual([]);
    expect(twinTests([], table([["A", 10, 2.5]]), "mean_cluster_area_um2")).toEqual([]);
    expect(twinTests(tests, table([["A", 10, 2.5]]), "area_fraction")).toEqual([]);
    expect(twinTests(tests, { ...table([]), columns: ["condition", "mean_cluster_area_um2"] }, "mean_cluster_area_um2")).toEqual([]);
    expect(twinTests(tests, table([["A", 0, 0]]), "mean_cluster_area_um2")).toEqual([]);
  });
});

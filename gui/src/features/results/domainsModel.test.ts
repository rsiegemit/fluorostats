import type { Table } from "@/api/types";
import { beyondAxis, binCounts, binEdges, binTarget, histogramCount, largeThreshold, leftOut, partitionCompartments, partitionSeries, sizeGroups } from "./domainsModel";
import { DASHES } from "./summaryModel";

describe("what each structure count counts", () => {
  it("names the things a histogram row counts, never a bare n", () => {
    expect(histogramCount(30, 14, "structures")).toBe("30 structures (14 large)");
    expect(histogramCount(1, null, "objects")).toBe("1 object");
    expect(histogramCount(0, 0, "structures")).toBe("0 structures (0 large)");
  });

  it("says how many of how many are left out and why, and flags it when more than half are", () => {
    const g = (values: number, excluded: number) => ({ name: "A", series: 0, values: Array<number>(values).fill(1), excluded });
    expect(leftOut([g(374, 0)], "structures")).toBeNull();
    const many = leftOut([g(200, 400), g(174, 293)], "structures")!;
    expect(many.text).toBe("693 of 1,067 structures are left out, as in the per-stack medians: cut by the edge of a stack, in an extra field, or without a value.");
    expect(many.most).toBe(true);
    expect(leftOut([g(10, 3)], "structures")!.most).toBe(false);
    expect(leftOut([g(1, 1)], "structures")!.text).toMatch(/^1 of 2 structures is left out/);
  });
});

describe("sizeGroups", () => {
  const perDomain: Table = {
    columns: ["group", "stack", "role", "label", "eq_diameter_um", "truncated"],
    rows: [
      ["Treated", "t1", "primary", 1, 58.9, "False"],
      ["Treated", "t1", "primary", 2, 12, "True"],
      ["Treated", "t1b", "aux", 1, 40, "False"],
      ["Control", "c1", "primary", 1, 20, "False"],
      ["Control", "c1", "primary", 2, null, "False"],
    ],
    truncated: false,
  };

  it("keeps structures fully inside primary stacks, per condition in manifest order, counting the rest", () => {
    expect(sizeGroups(perDomain, ["Control", "Treated"])).toEqual([
      { name: "Control", series: 0, values: [20], excluded: 1 },
      { name: "Treated", series: 1, values: [58.9], excluded: 2 },
    ]);
  });

  it("keeps a condition with no structure, so it shows as none found", () => {
    expect(sizeGroups(perDomain, ["Empty", "Control", "Treated"])[0]).toEqual({ name: "Empty", series: 0, values: [], excluded: 0 });
  });

  it("gives nothing without a diameter column", () => {
    expect(sizeGroups({ ...perDomain, columns: ["group", "stack"] })).toEqual([]);
  });
});

describe("histogram bins", () => {
  const groups = [
    { name: "A", series: 0, values: [5, 12, 18, 50], excluded: 0 },
    { name: "B", series: 1, values: [], excluded: 0 },
  ];

  it("shares round-number bins from 0 that cover every value and the threshold", () => {
    const edges = binEdges(groups, 50, 5);
    expect(edges[0]).toBe(0);
    expect(edges[edges.length - 1]).toBeGreaterThanOrEqual(50);
    expect(binEdges(groups, 80, 5).at(-1)).toBeGreaterThanOrEqual(80);
    expect(binEdges([{ ...groups[1]! }], null)).toEqual([]);
  });

  it("starts the bins where the measure starts (elongation from 1), below the first value", () => {
    const edges = binEdges([{ name: "A", series: 0, values: [1.05, 1.4, 2.9], excluded: 0 }], null, 8, 1);
    expect(edges[0]).toBeLessThanOrEqual(1);
    expect(edges[0]).toBeGreaterThan(0);
    expect(edges.at(-1)).toBeGreaterThanOrEqual(2.9);
    expect(binEdges([{ name: "A", series: 0, values: [1], excluded: 0 }], null, 8, 1)).toEqual([]);
    // a step that skips the start: the first edge is one step below the first tick
    expect(binEdges([{ name: "A", series: 0, values: [3, 19], excluded: 0 }], null, 4, 3)[0]).toBe(0);
  });

  it("takes as many bins as the values hold (Rice's rule), from 8 to 40 (r10 cells A-q)", () => {
    expect([1, 30, 1000, 1e6].map(binTarget)).toEqual([8, 8, 20, 40]);
  });

  it("clips a long tail's axis at the 99th percentile, the values past it counted in the last bar (r10 cells A-q)", () => {
    const values = [...Array.from({ length: 300 }, (_, i) => i / 3), 5000];
    const g = [{ name: "A", series: 0, values, excluded: 0 }];
    const edges = binEdges(g, null, 10, 0, true);
    expect(edges.at(-1)).toBeLessThan(200);
    expect(beyondAxis(g, edges)).toBe(1);
    expect(binCounts(values, edges).reduce((a, c) => a + c, 0)).toBe(values.length);
    // unclipped, and for a few values, the axis reaches the largest
    expect(binEdges(g, null, 10, 0).at(-1)).toBeGreaterThanOrEqual(5000);
    expect(binEdges([{ name: "A", series: 0, values: [1, 2, 500], excluded: 0 }], null, 10, 0, true).at(-1)).toBeGreaterThanOrEqual(500);
  });

  it("counts values per bin, the top edge in the last bin", () => {
    expect(binCounts([5, 12, 18, 50], [0, 10, 20, 30, 40, 50])).toEqual([1, 2, 0, 0, 1]);
    expect(binCounts([], [0, 10])).toEqual([0]);
  });

  it("reads the run's large-structure size from its record", () => {
    expect(largeThreshold({ resolved: { large_diameter_um: 50 } })).toBe(50);
    expect(largeThreshold({ resolved: {} })).toBeNull();
    expect(largeThreshold(null)).toBeNull();
  });
});

describe("partitionSeries", () => {
  const part: Table = {
    columns: ["group", "stack", "role", "depth_um", "mean_domain", "mean_matrix", "mean_depleted", "n_domain", "n_matrix", "n_depleted"],
    rows: [
      ["Control", "c1", "primary", 0, null, 1000, null, 0, 10, 0],
      ["Control", "c2", "primary", 0, null, 900, null, 0, 10, 0],
      ["Control", "c3", "aux", 0, null, 5000, null, 0, 10, 0],
      ["Treated", "t1", "primary", 0, 2000, 700, null, 5, 10, 0],
      ["Treated", "t1", "primary", 4.8, 1800, 650, null, 5, 10, 0],
    ],
    truncated: false,
  };
  const words = (c: string) => ({ mean_domain: "inside", mean_matrix: "gel", mean_depleted: "darker" })[c]!;

  it("keeps only compartments with a value somewhere, each with its own line pattern", () => {
    expect(partitionCompartments(part)).toEqual([
      { column: "mean_domain", dash: DASHES[0] },
      { column: "mean_matrix", dash: DASHES[1] },
    ]);
  });

  it("leaves out the compartments not kept, each kept one keeping its line pattern", () => {
    const series = partitionSeries(part, words, ["Control", "Treated"], null, (c) => c !== "mean_domain");
    expect(series.map((sr) => [sr.name, sr.dash])).toEqual([
      ["Control, gel", DASHES[1]],
      ["Treated, gel", DASHES[1]],
    ]);
  });

  it("averages a condition's primary stacks at each depth, with the standard error", () => {
    const series = partitionSeries(part, words, ["Control", "Treated"]);
    expect(series.map((sr) => [sr.name, sr.series, sr.n, sr.dash])).toEqual([
      ["Control, gel", 0, 2, DASHES[1]],
      ["Treated, inside", 1, 1, DASHES[0]],
      ["Treated, gel", 1, 1, DASHES[1]],
    ]);
    const control = series[0]!.points[0]!;
    expect(control.depth).toBe(0);
    expect(control.mean).toBe(950);
    expect(control.sem).toBeCloseTo(50);
    expect(series[1]!.points).toEqual([
      { depth: 0, mean: 2000, sem: null },
      { depth: 4.8, mean: 1800, sem: null },
    ]);
  });
});

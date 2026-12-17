import type { Table } from "@/api/types";
import { conditionSeries } from "@/lib/color";
import { circularBins, extent, groupSummaries, meanNote, paddedDomain, scatterGroups, smallSampleSpread, withinShare } from "./chartModel";

describe("a condition mean's note", () => {
  it("says the spread when there is one, and never \"± —\" when there is not", () => {
    expect(meanNote("1542", "210", "3 samples")).toBe("1542 ± 210, 3 samples");
    expect(meanNote("1542", null, "1 sample")).toBe("1542 (1 sample)");
  });
});
import { binEdges } from "./domainsModel";

describe("round bins for angles", () => {
  it("cuts an axis (0–180°) into 15° slices and counts each angle once", () => {
    const bins = circularBins([0, 14.9, 15, 90, 179.9], 180);
    expect(bins).toHaveLength(12);
    expect(bins[0]).toEqual({ start: 0, end: 15, count: 2 });
    expect(bins[1]!.count).toBe(1);
    expect(bins[6]).toEqual({ start: 90, end: 105, count: 1 });
    expect(bins[11]!.count).toBe(1);
    expect(bins.reduce((a, b) => a + b.count, 0)).toBe(5);
  });

  it("wraps angles round the period: on an axis 190° is the line at 10°, and −10° the line at 170°", () => {
    const bins = circularBins([190, -10, 180], 180);
    expect(bins[0]!.count).toBe(2); // 190 → 10, 180 → 0
    expect(bins[11]!.count).toBe(1); // −10 → 170
  });

  it("keeps a direction (0–360°) whole, in 24 slices, and skips values that are not numbers", () => {
    const bins = circularBins([10, 190, 350, NaN], 360);
    expect(bins).toHaveLength(24);
    expect(bins[0]!.count).toBe(1);
    expect(bins[12]!.count).toBe(1);
    expect(bins[23]!.count).toBe(1);
  });
});

describe("histogram bins", () => {
  const groups = [{ name: "A", series: 0, values: [-2.5, -1, 0.5, 3], excluded: 0 }];
  it("start at 0 for sizes, and at the smallest value when told (values can be negative)", () => {
    expect(binEdges(groups, null, 16, 0)[0]).toBe(0);
    const edges = binEdges(groups, null, 16, null);
    expect(edges[0]!).toBeLessThanOrEqual(-2.5);
    expect(edges[edges.length - 1]!).toBeGreaterThanOrEqual(3);
  });

  it("take every value of a large run (hundreds of thousands of objects), not too many for the engine", () => {
    const values = Array.from({ length: 400_000 }, (_, i) => 1 + (i % 997) / 10);
    const edges = binEdges([{ name: "A", series: 0, values, excluded: 0 }], null, 16, null);
    expect(edges[0]!).toBeLessThanOrEqual(1);
    expect(edges.at(-1)!).toBeGreaterThanOrEqual(100.6);
    const [lo, hi] = paddedDomain(values);
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThanOrEqual(100.6);
    expect(extent(values)).toEqual([1, 100.6]);
    expect(extent([])).toEqual([Infinity, -Infinity]);
  });
});

describe("scatter", () => {
  const table: Table = {
    columns: ["condition", "file", "eq_diameter_um", "elongation"],
    rows: [
      ["B", "b1", 10, 1.5],
      ["A", "a1", 8, 1.1],
      ["A", "a2", null, 1.2],
      ["B", "b2", 12, 2],
    ],
    truncated: false,
  };

  it("makes one group of points per condition, the manifest's order first, rows missing either value left out", () => {
    const groups = scatterGroups(table, { x: "eq_diameter_um", y: "elongation", group: "condition", label: "file" }, ["A", "B"]);
    expect(groups.map((g) => [g.name, g.series, g.points.length])).toEqual([
      ["A", 0, 1],
      ["B", 1, 2],
    ]);
    expect(groups[1]!.points[0]).toEqual({ x: 10, y: 1.5, label: "b1" });
  });

  it("puts every row in one group without a group column, labelled by row number", () => {
    const [all] = scatterGroups(table, { x: "eq_diameter_um", y: "elongation", group: null, label: null });
    expect(all!.name).toBe("All rows");
    expect(all!.points.map((p) => p.label)).toEqual(["Row 1", "Row 2", "Row 4"]);
  });

  it("pads the axis round the values on round numbers, keeping 0 when the values come close to it", () => {
    const [lo, hi] = paddedDomain([8, 12]);
    expect(lo).toBeLessThanOrEqual(8);
    expect(hi).toBeGreaterThanOrEqual(12);
    expect(paddedDomain([0.1, 10])[0]).toBe(0);
    expect(paddedDomain([-5, 5])[0]).toBeLessThan(-5);
    expect(paddedDomain([])).toEqual([0, 1]);
    expect(paddedDomain([15.4])[0]).toBe(0); // one value: from 0 (r15 quant walk S12)
  });

  it("holds a share's axis to 0–100 % when every value is a share, and leaves any other mix alone", () => {
    expect(withinShare(paddedDomain([0.9, 1]), [0.9, 1])[1]).toBe(1);
    expect(withinShare([-0.05, 1.1], [0, 0.5])).toEqual([0, 1]);
    expect(withinShare([-0.2, 0.4], [-0.1, 0.3])).toEqual([-0.2, 0.4]);
    expect(withinShare([0, 1.2], [0.5, 1.1])).toEqual([0, 1.2]);
  });
});

describe("the spread of a few samples", () => {
  const point = (n: number | null, spread: number | null) => ({ group: "A", series: 0, n, mean: 1, spread, median: null });
  it("reads as SD (the run's SEM × √n) when every condition has fewer than ten samples", () => {
    const got = smallSampleSpread({ metric: "m", spread: "SEM", points: [point(4, 0.5), point(9, null)] });
    expect(got.spread).toBe("SD");
    expect(got.points.map((p) => p.spread)).toEqual([1, null]);
  });
  it("is decided by the conditions with a value: a condition of 0 samples does not keep the SEM (r14 corr M-A)", () => {
    const got = smallSampleSpread({ metric: "m", spread: "SEM", points: [point(3, 747), point(0, null), point(0, null)] });
    expect(got.spread).toBe("SD");
    expect(got.points[0]!.spread).toBeCloseTo(747 * Math.sqrt(3));
    expect(got.points.slice(1).map((p) => p.spread)).toEqual([null, null]);
    const none = { metric: "m", spread: "SEM" as const, points: [point(0, null)] };
    expect(smallSampleSpread(none)).toBe(none);
  });
  it("stays as written for large samples, an unknown n, or a table that gives SD already", () => {
    const big = { metric: "m", spread: "SEM" as const, points: [point(4, 0.5), point(12, 0.2)] };
    expect(smallSampleSpread(big)).toBe(big);
    const unknown = { metric: "m", spread: "SEM" as const, points: [point(null, 0.5)] };
    expect(smallSampleSpread(unknown)).toBe(unknown);
    const sd = { metric: "m", spread: "SD" as const, points: [point(3, 0.5)] };
    expect(smallSampleSpread(sd)).toBe(sd);
  });
});

describe("condition summaries as the run wrote them", () => {
  it("reads a long group table (group, n, metric, mean, sem) as mean ± SEM per condition", () => {
    const table: Table = {
      columns: ["group", "n", "metric", "mean", "sem"],
      rows: [
        ["Day5", 2, "viability_area", 0.8, 0.05],
        ["Day1", 2, "viability_area", 0.95, 0.01],
        ["Day1", 2, "px_um", 2.5, 0],
        ["Day5", 1, "px_um", 2.5, null],
      ],
      truncated: false,
    };
    const [viability, px] = groupSummaries(table, ["Day1", "Day5"]);
    expect(viability).toEqual({
      metric: "viability_area",
      spread: "SEM",
      points: [
        { group: "Day1", series: 0, n: 2, mean: 0.95, spread: 0.01, median: null },
        { group: "Day5", series: 1, n: 2, mean: 0.8, spread: 0.05, median: null },
      ],
    });
    expect(px!.points[1]!.spread).toBeNull();
  });

  it("reads per_condition.csv's wide columns as mean ± SD with the median", () => {
    const table: Table = {
      columns: ["condition", "area_fraction_count", "area_fraction_mean", "area_fraction_std", "area_fraction_median", "empty_mean"],
      rows: [["A", 3, 0.2, 0.02, 0.21, null]],
      truncated: false,
    };
    expect(groupSummaries(table)).toEqual([{ metric: "area_fraction", spread: "SD", points: [{ group: "A", series: 0, n: 3, mean: 0.2, spread: 0.02, median: 0.21 }] }]);
    // an angle is never drawn as a mean ± SD on a straight axis (r14 corr M-B)
    const angles: Table = { ...table, columns: [...table.columns, "object_mean_orientation_deg_mean", "texture_orientation_deg_mean"], rows: [["A", 3, 0.2, 0.02, 0.21, null, 0, 15]] };
    expect(groupSummaries(angles).map((s) => s.metric)).toEqual(["area_fraction"]);
  });

  it("finds no summaries in another layout", () => {
    expect(groupSummaries({ columns: ["a", "b"], rows: [[1, 2]], truncated: false })).toEqual([]);
  });

  it("draws each condition in its board colour, the control's grey kept for the control, past seven conditions too", () => {
    const names = Array.from({ length: 9 }, (_, i) => `Group ${i + 1}`);
    const table: Table = { columns: ["condition", "n_mean"], rows: names.map((n, i) => [n, i]), truncated: false };
    expect(groupSummaries(table, names)[0]!.points.map((p) => p.series)).toEqual(conditionSeries(names, null, names));
    expect(groupSummaries(table, names, "Group 3")[0]!.points.map((p) => p.series)).toEqual(conditionSeries(names, "Group 3", names));
  });
});

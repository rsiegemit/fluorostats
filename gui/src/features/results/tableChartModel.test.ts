import type { Table } from "@/api/types";
import { chartKind, defaultChoice, lineSeries, numericColumns, textColumns } from "./tableChartModel";

const profiles: Table = {
  columns: ["group", "n_primary_stacks", "depth_um", "normalized_mean"],
  rows: [
    ["Control", 2, 0, 1],
    ["Control", 2, 4.8, 0.9],
    ["Control", 2, 9.6, 0.8],
    ["Treated", 2, 0, 1],
    ["Treated", 2, 4.8, 0.95],
    ["Treated", 2, 9.6, 0.9],
  ],
  truncated: false,
};

const objects: Table = {
  columns: ["file", "condition", "replicate", "object", "eq_diameter_um", "elongation"],
  rows: [
    ["c1.tif", "Control", 1, 1, 8, 1.2],
    ["t1.tif", "Treated", 1, 1, 12, 1.1],
    ["c1.tif", "Control", 1, 2, 9, 1.5],
  ],
  truncated: false,
};

describe("the chart a table choice makes", () => {
  it("is a histogram with nothing across, and a strip with a text column across", () => {
    expect(chartKind(objects, { x: null, ys: ["eq_diameter_um"], group: "condition" })).toBe("histogram");
    expect(chartKind(objects, { x: "condition", ys: ["eq_diameter_um"], group: "condition" })).toBe("strip");
  });

  it("is a line across depth or n when each group's rows are in order, else a scatter", () => {
    expect(chartKind(profiles, { x: "depth_um", ys: ["normalized_mean"], group: "group" })).toBe("line");
    // without the group, depth restarts at each condition: not one ordered line
    expect(chartKind(profiles, { x: "depth_um", ys: ["normalized_mean"], group: null })).toBe("scatter");
    expect(chartKind(objects, { x: "eq_diameter_um", ys: ["elongation"], group: "condition" })).toBe("scatter");
  });

  it("is a line across any sorted column the groups share (a grid), even unnamed", () => {
    const grid: Table = { columns: ["metric", "size", "power"], rows: [["a", 3, 0.1], ["a", 5, 0.4], ["b", 3, 0.2], ["b", 5, 0.6]], truncated: false };
    expect(chartKind(grid, { x: "size", ys: ["power"], group: "metric" })).toBe("line");
  });
});

describe("the first chart of a table", () => {
  it("charts a depth table as lines across depth, by group", () => {
    expect(defaultChoice(profiles)).toEqual({ x: "depth_um", ys: ["normalized_mean"], group: "group" });
  });

  it("charts a per-object table's first measure per condition, not its numbering columns", () => {
    expect(defaultChoice(objects)).toEqual({ x: "condition", ys: ["eq_diameter_um"], group: "condition" });
  });

  it("puts depth across a table of every stack's profile (a scatter), and skips run records such as pixel size", () => {
    const t: Table = {
      columns: ["group", "stack", "px_um", "depth_um", "normalized"],
      rows: [["C", "c1", 2.5, 0, 1], ["C", "c1", 2.5, 5, 0.9], ["C", "c2", 2.5, 0, 1], ["C", "c2", 2.5, 5, 0.8], ["T", "t1", 2.5, 10, 0.7]],
      truncated: false,
    };
    const choice = defaultChoice(t);
    expect(choice).toEqual({ x: "depth_um", ys: ["normalized"], group: "group" });
    expect(chartKind(t, choice)).toBe("scatter");
  });

  it("does not put a column with one value across (bootstrap_mean.csv's n)", () => {
    const t: Table = { columns: ["group", "n", "mean"], rows: [["C", 8, 1], ["T", 8, 2]], truncated: false };
    expect(defaultChoice(t)).toEqual({ x: "group", ys: ["mean"], group: "group" });
    expect(chartKind(t, { x: "n", ys: ["mean"], group: "group" })).toBe("scatter");
  });

  it("charts how the values spread when there is no group column", () => {
    const t: Table = { columns: ["value", "weight"], rows: [[1, 2], [3, 4]], truncated: false };
    expect(defaultChoice(t)).toEqual({ x: null, ys: ["value"], group: null });
  });

  it("finds the numeric and few-valued text columns", () => {
    expect(numericColumns(objects)).toEqual(["replicate", "object", "eq_diameter_um", "elongation"]);
    expect(textColumns(objects, 12)).toEqual(["file", "condition"]);
    expect(textColumns(objects, 1)).toEqual([]);
  });
});

describe("lines from a table", () => {
  it("draws each group's rows in x order, without averaging", () => {
    const series = lineSeries({ ...profiles, rows: [...profiles.rows].reverse() }, "depth_um", "normalized_mean", "group");
    expect(series.map((s) => [s.name, s.points.map((p) => [p.depth, p.mean])])).toEqual([
      ["Treated", [[0, 1], [4.8, 0.95], [9.6, 0.9]]],
      ["Control", [[0, 1], [4.8, 0.9], [9.6, 0.8]]],
    ]);
  });
});

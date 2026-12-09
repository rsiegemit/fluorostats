import type { Table } from "@/api/types";
import { objectGroups, objectMeasures, shellColumns, shellSeries } from "./objectsModel";
import { summarySpec } from "@/lib/analyses";
import { TEST_CATALOG } from "@/lib/testCatalog";

describe("objects.csv", () => {
  const objects: Table = {
    columns: ["file", "condition", "replicate", "object", "eq_diameter_um", "elongation"],
    rows: [
      ["t1.tif", "Treated", 1, 1, 8.2, 1.4],
      ["t1.tif", "Treated", 1, 2, 10.1, 2.2],
      ["c1.tif", "Control", 1, 1, 6.5, null],
    ],
    truncated: false,
  };

  it("offers every measured column, not the columns that name or number an object", () => {
    expect(objectMeasures(objects)).toEqual(["eq_diameter_um", "elongation"]);
    const domains: Table = {
      columns: ["group", "stack", "role", "label", "volume_um3", "eq_diameter_um", "truncated", "enrichment", "empty"],
      rows: [["A", "a1", "primary", 1, 900, 12, "False", 2.5, null]],
      truncated: false,
    };
    expect(objectMeasures(domains)).toEqual(["volume_um3", "eq_diameter_um", "enrichment"]);
    const noShape = { ...objects, columns: objects.columns.slice(0, 5), rows: objects.rows.map((r) => r.slice(0, 5)) };
    expect(objectMeasures(noShape)).toEqual(["eq_diameter_um"]);
  });

  it("groups every object's value by condition, counting the objects without one", () => {
    expect(objectGroups(objects, "eq_diameter_um", ["Control", "Treated"])).toEqual([
      { name: "Control", series: 0, values: [6.5], excluded: 0 },
      { name: "Treated", series: 1, values: [8.2, 10.1], excluded: 0 },
    ]);
    expect(objectGroups(objects, "elongation", ["Control", "Treated"])[0]).toEqual({ name: "Control", series: 0, values: [], excluded: 1 });
  });
});

describe("rings round a centre", () => {
  const perFile: Table = {
    columns: ["file", "condition", "radial_fraction_shell_2", "radial_fraction_shell_1", "n_objects"],
    rows: [
      ["c1.tif", "Control", 0.6, 0.4, 10],
      ["c2.tif", "Control", 0.8, 0.2, 12],
      ["t1.tif", "Treated", 0.5, 0.5, 9],
      ["t2.tif", "Treated", null, null, 0],
    ],
    truncated: false,
  };

  it("finds the share-per-ring columns, innermost first", () => {
    expect(shellColumns(perFile.columns)).toEqual([
      { column: "radial_fraction_shell_1", ring: 1 },
      { column: "radial_fraction_shell_2", ring: 2 },
    ]);
  });

  it("averages each ring's share over a condition's files, ± SEM, one line per condition", () => {
    const [control, treated] = shellSeries(perFile, summarySpec("quant2d", TEST_CATALOG)!, ["Control", "Treated"]);
    expect(control!.points.map((p) => p.depth)).toEqual([1, 2]);
    expect(control!.points[0]!.mean).toBeCloseTo(0.3);
    expect(control!.points[1]!.sem).toBeCloseTo(0.1);
    expect(control!.n).toBe(2);
    // a file with no objects has no shares: the condition's mean is over the file that has them
    expect(treated!.points).toEqual([
      { depth: 1, mean: 0.5, sem: null },
      { depth: 2, mean: 0.5, sem: null },
    ]);
    expect(shellSeries({ ...perFile, columns: ["file", "condition", "a", "b", "n_objects"] }, summarySpec("quant2d", TEST_CATALOG)!)).toEqual([]);
  });
});

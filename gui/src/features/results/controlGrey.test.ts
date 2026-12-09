// The analysis's own sections colour conditions as the board does: the control in the
// neutral grey, the others in turn from the first colour.

import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { CONTROL_SERIES } from "@/lib/color";
import { scatterGroups } from "./chartModel";
import { stackCurves } from "./depthModel";
import { partitionSeries, sizeGroups } from "./domainsModel";
import { objectGroups, shellSeries } from "./objectsModel";
import { profileSeries } from "./summaryModel";
import { pairedRows } from "./viabilityModel";

const table: Table = {
  columns: ["group", "condition", "stack", "role", "depth_um", "normalized", "normalized_mean", "eq_diameter_um", "a", "b", "mean_domain", "radial_fraction_shell_1"],
  rows: [
    ["Control", "Control", "c1", "primary", 0, 1, 1, 30, 0.5, 0.6, 10, 0.2],
    ["Treated", "Treated", "t1", "primary", 0, 0.9, 0.9, 40, 0.7, 0.8, 12, 0.3],
  ],
  truncated: false,
};
const order = ["Control", "Treated"];

/** Each condition's colour index, by name. */
const colours = (items: { series: number }[], names: string[]) => Object.fromEntries(items.map((it, i) => [names[i], it.series]));
const GREY = { Control: CONTROL_SERIES, Treated: 0 };
const BY_ORDER = { Control: 0, Treated: 1 };

describe("the control in grey in every section", () => {
  it("depth profiles, each stack's curve and the compartments by depth", () => {
    expect(colours(profileSeries(table, "normalized", order, "Control"), order)).toEqual(GREY);
    expect(colours(stackCurves(table, "normalized", order, "Control"), order)).toEqual(GREY);
    expect(colours(partitionSeries(table, (c) => c, order, "Control"), order)).toEqual(GREY);
  });

  it("sizes, objects and the rings round a centre", () => {
    expect(colours(sizeGroups(table, order, undefined, false, "Control"), order)).toEqual(GREY);
    expect(colours(objectGroups(table, "eq_diameter_um", order, "condition", "Control"), order)).toEqual(GREY);
    expect(colours(shellSeries(table, { groupColumn: "group", labelColumn: "stack" }, order, "Control"), order)).toEqual(GREY);
  });

  it("paired readouts (still in condition order) and the scatter of two measures", () => {
    const pairs = pairedRows(table, ["a", "b"], order, "Control");
    expect(pairs.map((r) => r.group)).toEqual(order);
    expect(colours(pairs, order)).toEqual(GREY);
    expect(colours(scatterGroups(table, { x: "a", y: "b", group: "group", label: "stack" }, order, undefined, "Control"), order)).toEqual(GREY);
  });

  it("with no control named, every condition keeps its colour by order", () => {
    expect(colours(profileSeries(table, "normalized", order), order)).toEqual(BY_ORDER);
    expect(colours(sizeGroups(table, order), order)).toEqual(BY_ORDER);
    expect(colours(pairedRows(table, ["a", "b"], order), order)).toEqual(BY_ORDER);
  });
});

import { describe, expect, it } from "vitest";
import { CONTROL_SERIES } from "@/lib/color";
import { stripGroups } from "../summaryModel";
import { conditionOrder, controlColor, controlOf, stackPaths } from "./runFacts";

const stack = (label: string) => ({ label, path: `/d/${label}.tif`, role: "primary" });
const record = (control: Record<string, unknown> = {}) => ({
  resolved: {
    groups: [
      { name: "ALMA 1%", color: "#62b6e8", stacks: [stack("a1")] },
      { name: "GelMA", ...control, stacks: [stack("g1")] },
    ],
  },
});

describe("the run's conditions", () => {
  it("finds the control the run record marks, and none in a folder run", () => {
    expect(controlOf(record({ control: true }))).toBe("GelMA");
    expect(controlOf(record())).toBeNull();
    expect(controlOf({ tool: "quant3d" })).toBeNull();
    expect(controlOf(null)).toBeNull();
    expect(conditionOrder(record())).toEqual(["ALMA 1%", "GelMA"]);
    expect(stackPaths(record()).get("g1")).toBe("/d/g1.tif");
  });

  it("gives the control the grey unless the user recoloured it", () => {
    expect(controlColor(record({ control: true }))).toBeNull();
    expect(controlColor(record({ control: true, color: "#c9c4bb" }))).toBeNull();
    expect(controlColor(record({ control: true, color: "#a39e95" }))).toBeNull(); // the grey of runs before the palette changed
    expect(controlColor(record({ control: true, color: "#E3743C" }))).toBe("#E3743C");
    expect(controlColor(record({ color: "#e3743c" }))).toBeNull();
    const table = { columns: ["group", "stack", "x"], rows: [["GelMA", "g1", 1], ["ALMA 1%", "a1", 2]], truncated: false };
    const groups = stripGroups(table, { groupColumn: "group", labelColumn: "stack" }, "x", ["GelMA", "ALMA 1%"], "GelMA");
    expect(groups.map((g) => g.series)).toEqual([CONTROL_SERIES, 0]);
  });
});

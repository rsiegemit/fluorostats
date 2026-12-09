import { describe, expect, it } from "vitest";
import { CONTROL_SERIES } from "@/lib/color";
import { stripGroups } from "../summaryModel";
import { conditionOrder, controlColor, controlOf, stackNotes, stackPaths, stackWarnings } from "./runFacts";

describe("what a run says about the stacks it counted and left out", () => {
  it("names the possible extra fields counted as samples, and the stacks left out", () => {
    expect(stackNotes({ flagged: ["ALMA 1% dextran 3 better", "ALMA 1.5% dextran 1_2"], left_out: ["/d/ALMA 1.5%/dextran 2_2.oib"] })).toEqual([
      "2 samples looked like extra fields but were counted as samples: ALMA 1% dextran 3 better, ALMA 1.5% dextran 1_2.",
      "1 stack was left out: ALMA 1.5%/dextran 2_2.",
    ]);
    expect(stackNotes({ flagged: ["A a1"], left_out: ["/x/a.tif", "/x/b.tif"] })).toEqual(["1 sample looked like an extra field but was counted as a sample: A a1.", "2 stacks were left out: x/a, x/b."]);
    expect(stackWarnings({ flagged: ["A a1", "A a2"], left_out: ["/x/a.tif"] })).toEqual([
      { summary: "2 possible extra fields counted as samples", detail: "A a1, A a2" },
      { summary: "1 stack left out", detail: "x/a" },
    ]);
    expect(stackWarnings({})).toEqual([]);
    expect(stackNotes({})).toEqual([]);
  });
});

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
    expect(controlColor(record({ control: true, color: "#5e5a54" }))).toBeNull(); // the paper grey runs now write (--fig-c-ctrl)
    expect(controlColor(record({ control: true, color: "#E3743C" }))).toBe("#E3743C");
    expect(controlColor(record({ color: "#e3743c" }))).toBeNull();
    const table = { columns: ["group", "stack", "x"], rows: [["GelMA", "g1", 1], ["ALMA 1%", "a1", 2]], truncated: false };
    const groups = stripGroups(table, { groupColumn: "group", labelColumn: "stack" }, "x", ["GelMA", "ALMA 1%"], "GelMA");
    expect(groups.map((g) => g.series)).toEqual([CONTROL_SERIES, 0]);
  });
});

import { describe, expect, it } from "vitest";
import type { Run, Scalar, Table } from "@/api/types";
import { CONTROL_SERIES } from "@/lib/color";
import { conditionOrder, controlOf } from "./board/runFacts";
import { figureCommandColors } from "./board/figure";
import { scatterGroups } from "./chartModel";
import { sizeGroups } from "./domainsModel";
import { boardColour } from "./GroupSummarySection";
import { boardColours } from "./board/useBoard";
import { conditionColors } from "@/lib/color";
import { trendMeans } from "./methodsModel";
import { profileSeries, stripGroups } from "./summaryModel";
import { lineSeries } from "./tableChartModel";

// A run with a control named second: the board colours Control grey, A the first colour, B the second.
const config: Run["config"] = {
  manifest: {
    control: "Control",
    groups: [
      { name: "A", stacks: [] },
      { name: "Control", stacks: [] },
      { name: "B", stacks: [] },
    ],
  },
};
const order = conditionOrder(config);
const control = controlOf(config);
const table = (columns: string[], rows: Scalar[][]): Table => ({ columns, rows, truncated: false });
const slots = (groups: readonly { name: string; series: number }[]) => Object.fromEntries(groups.map((g) => [g.name, g.series]));

describe("one colour per condition on every surface", () => {
  // the board's own map, the one every other surface must match
  const board = slots(stripGroups(table(["group", "label", "v"], [["A", "a1", 1], ["Control", "c1", 2], ["B", "b1", 3]]), { groupColumn: "group", labelColumn: "label" }, "v", order, control));

  it("gives the board the control's grey and the others their slots", () => {
    expect(board).toEqual({ A: 0, Control: CONTROL_SERIES, B: 1 });
  });

  it("keeps each condition's slot on a chart that lists them in another order or lacks one", () => {
    // B first and no A: B must still be the second colour, not the first
    const strips = stripGroups(table(["group", "label", "v"], [["B", "b1", 3], ["Control", "c1", 2]]), { groupColumn: "group", labelColumn: "label" }, "v", order, control);
    expect(slots(strips)).toEqual({ B: board.B, Control: board.Control });
    const profiles = profileSeries(table(["group", "depth_um", "m_mean"], [["B", 0, 1], ["Control", 0, 2]]), "m", order, control);
    expect(slots(profiles)).toEqual({ B: board.B, Control: board.Control });
    const scatter = scatterGroups(table(["x", "y", "group"], [[1, 2, "B"], [2, 3, "A"]]), { x: "x", y: "y", group: "group", label: null }, order, undefined, control);
    expect(slots(scatter)).toEqual({ B: board.B, A: board.A });
    const sizes = sizeGroups(table(["group", "d"], [["B", 4], ["A", 5]]), order, { group: "group", value: "d" }, true, control);
    expect(slots(sizes.filter((g) => g.name !== "Control"))).toEqual({ B: board.B, A: board.A });
    const lines = lineSeries(table(["x", "y", "group"], [[1, 2, "B"], [1, 3, "Control"]]), "x", "y", "group", order, control);
    expect(slots(lines)).toEqual({ B: board.B, Control: board.Control });
  });

  it("colours the trend by the condition, not its place in the trend's order", () => {
    // the trend runs Control → B → A: positions 1, 2, 3
    const means = table(
      ["metric", "group", "position", "mean", "sem", "n"],
      [
        ["v", "Control", 1, 2, 0.1, 3],
        ["v", "B", 2, 3, 0.1, 3],
        ["v", "A", 3, 1, 0.1, 3],
      ],
    );
    const rows = trendMeans(means, order, control)[0]!.rows;
    expect(Object.fromEntries(rows.map((r) => [r.label.replace(/^\d+\. /, ""), r.series]))).toEqual(board);
    expect(rows[0]!.note).toBe("n = 3");
  });

  it("gives the figure command each condition's paper colour from the same slots", () => {
    const paper = ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777"];
    const groups = stripGroups(table(["group", "label", "v"], [["A", "a1", 1], ["Control", "c1", 2], ["B", "b1", 3]]), { groupColumn: "group", labelColumn: "label" }, "v", order, control);
    expect(figureCommandColors(groups, paper)).toEqual({
      order: "A, Control, B",
      colors: `A=${paper[board.A!]}, Control=${paper[CONTROL_SERIES]}, B=${paper[board.B!]}`,
    });
    // a recoloured control keeps the user's colour; a name with a comma is quoted, as the command reads it
    expect(figureCommandColors([{ ...groups[1]!, color: "#abcdef" }, { ...groups[0]!, name: "A, B" }], paper)).toEqual({
      order: 'Control, "A, B"',
      colors: `Control=#abcdef, "A, B"=${paper[board.A!]}`,
    });
  });

  it("colours an ordered series' trend in the board's ramp steps, whatever the trend's own order (r13 walk-6 M1)", () => {
    const series = ["2 h", "6 h", "12 h", "48 h"];
    const board = Object.fromEntries(boardColours(series.map((name) => ({ name, series: 0, points: [] }) as unknown as Parameters<typeof boardColours>[0][number]), series, null, null, conditionColors).map((g) => [g.name, g.color]));
    const means = table(
      ["metric", "group", "position", "mean", "sem", "n"],
      [...series].reverse().map((g, i) => ["v", g, i + 1, i, 0.1, 3]),
    );
    const rows = trendMeans(means, series, null, boardColour(series, null, null))[0]!.rows;
    expect(new Set(Object.values(board)).size).toBe(4);
    expect(Object.fromEntries(rows.map((r) => [r.label.replace(/^\d+\. /, ""), r.color]))).toEqual(board);
  });
});

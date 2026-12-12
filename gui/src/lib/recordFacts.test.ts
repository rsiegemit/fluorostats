import { describe, expect, it } from "vitest";
import { readRecord } from "./record";

describe("facts of a run beside its settings", () => {
  it("counts the figures saved once, names the conditions file in words, a grid as rows × columns, and hides an unused branch length", () => {
    const r = readRecord({ tool: "viability", resolved: { figures: true, groups: [] }, figures: ["a.png", "b.png"], figure_labels: {}, mip_columns: [] })!;
    expect(r.settings.filter((s) => s.key === "figures").map((s) => [s.label, s.value])).toEqual([["Figures", "Drawn for every stack"], ["Figures saved", "2 files"]]);
    const q = readRecord({ tool: "quant3d", conditions: "/tmp/x/conditions.json", tile_grid: "5,5", prune: false, min_branch_length: 5 })!;
    const by = new Map(q.settings.map((s) => [s.key, s.value]));
    expect([by.get("conditions"), by.get("tile_grid"), by.has("min_branch_length")]).toEqual(["As set in the experiment (below)", "5 × 5", false]);
  });
});

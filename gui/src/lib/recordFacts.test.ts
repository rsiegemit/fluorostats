import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { flatten, readRecord } from "./record";

describe("facts of a run beside its settings", () => {
  it("counts the figures saved once, names the conditions file in words, a grid as rows × columns, and hides an unused branch length", () => {
    const r = readRecord({ tool: "viability", resolved: { figures: true, groups: [] }, figures: ["a.png", "b.png"], figure_labels: {}, mip_columns: [] })!;
    expect(r.settings.filter((s) => s.key === "figures").map((s) => [s.label, s.value])).toEqual([["Figures", "Drawn for every stack"], ["Figures saved", "2 files"]]);
    const q = readRecord({ tool: "quant3d", conditions: "/tmp/x/conditions.json", tile_grid: "5,5", prune: false, min_branch_length: 5 })!;
    const by = new Map(q.settings.map((s) => [s.key, s.value]));
    expect([by.get("conditions"), by.get("tile_grid"), by.has("min_branch_length")]).toEqual(["As set in the experiment (below)", "5 × 5", false]);
  });

  it("hides an unused branch length beside the experiment's conditions too (r15 quant walk S7)", () => {
    const r = readRecord({ tool: "quant3d", resolved: { groups: [], output_dir: "/o" }, prune: false, pruning: false, min_branch_length: 5 })!;
    expect(r.settings.some((s) => s.key === "min_branch_length")).toBe(false);
  });

  it("names a run of single planes' files images, and lists no setting that acts only across slices (r14 walk-3 R14-4)", () => {
    const config = (max: number) => ({ tool: "viability", resolved: { seg: { opening: "3d" }, shortcuts_2d: true, n_workers: 2, groups: [] }, files_read: { stacks: ["/d/a.tif"] }, n_slices: { min: 1, max } });
    const catalog = [{ id: "viability", title: "Live/Dead", params: [{ name: "n_workers", label: "Stacks at once", help: "", kind: "integer", default: 1 } as Param] }];
    const flat = readRecord(config(1), catalog)!;
    expect(flat.settings.map((s) => s.key)).not.toContain("shortcuts_2d");
    expect(flat.settings.some((s) => s.key.endsWith("opening"))).toBe(false);
    expect(flat.inputs.map((i) => i.label)).toEqual(["Images"]);
    expect(flat.settings.find((s) => s.key === "n_workers")?.label).toBe("Images at once");
    // one z-stack among them: as before
    const deep = readRecord(config(12))!;
    expect(deep.settings.map((s) => s.key)).toContain("shortcuts_2d");
    expect(deep.inputs.map((i) => i.label)).toEqual(["Stacks"]);
  });

  it("names a trend's measures corrected apart by their labels, never their column ids (r15 paper N25)", () => {
    const catalog = [{ id: "stats", title: "Test a trend", params: [{ name: "secondary", label: "Measures corrected apart", help: "", kind: "metrics", default: [] } as unknown as Param] }];
    const r = readRecord({ tool: "stats", secondary: ["retention_240um", "auc_normalized_0_200um"] }, catalog)!;
    expect(r.settings.find((s) => s.key === "secondary")).toMatchObject({ label: "Measures corrected apart", value: "Signal left at 240 µm; Normalised AUC, 0–200 µm" });
  });

  it("states a figure's n per group by measure and group, never splitting a group name at its dots (r38 real-data R1)", () => {
    const n_per_group = { nn_dist_um: { Vehicle: 3, "X 0.5": 5, "Dose (a)": 2 }, nucleus_vol_cv: { Vehicle: 3, "X 0.5": 4, "Dose (a)": 2 } };
    const r = readRecord({ tool: "figure", kind: "strip", options: { group: "formulation", metric: ["nn_dist_um", "nucleus_vol_cv"] }, n_per_group })!;
    expect(r.settings.filter((s) => s.key.startsWith("n_per_group")).map((s) => [s.label, s.value])).toEqual([
      ["Samples per group: NN distance (µm)", "Vehicle (n = 3), X 0.5 (n = 5), “Dose (a)” (n = 2)"],
      ["Samples per group: Nucleus volume CV", "Vehicle (n = 3), X 0.5 (n = 4), “Dose (a)” (n = 2)"],
    ]);
    expect(r.settings.some((s) => s.label.includes("n_per_group") || s.label.includes("(n_per_group)"))).toBe(false);
  });

  it("flattens nested settings by their keys, leaving a map whose keys hold a dot as one value (r38 real-data R1)", () => {
    expect(flatten({ seg: { sigma: 2 }, by: { "X 0.5": 3, Vehicle: 1 } })).toEqual([["seg.sigma", 2], ["by", { "X 0.5": 3, Vehicle: 1 }]]);
  });
});

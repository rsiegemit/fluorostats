import { describe, expect, it } from "vitest";
import labelsJson from "@/test/catalogLabels.json";
import { CATALOG } from "@/test/catalog";
import { switchOf } from "@/components/settingsModel";
import type { Param } from "@/api/types";
import { FOLD_AT_LEAST, rowCount, settingLayout } from "./settingLayout";

type Entry = { id: string; params: { name: string; label: string; kind: string; advanced: boolean; needs?: string | null }[] };
const analyses = (labelsJson as Entry[]).filter((e) => CATALOG.some((a) => a.id === e.id));

// one rule for where a setting sits, the same in every analysis (the rule is in settingGroups.ts' header).
// Commands (tables, figures) keep their one "N more settings": they have no groups.
describe("the layout of the advanced settings", () => {
  const rest = (a: Entry) => a.params.filter((p) => p.advanced && !switchOf(p, a.params));

  it.each(analyses.map((a) => [a.id, a] as const))("%s: has a header only over a group of three rows or more, and shows the rows of a smaller one flat", (_id, a) => {
    const layout = settingLayout(rest(a));
    // a group is a fold exactly when it has three rows or more
    for (const g of layout) expect(g.fold, `${g.label}: ${rowCount(g.params)} rows`).toBe(rowCount(g.params) >= FOLD_AT_LEAST);
    // every advanced setting is in exactly one place
    expect(layout.flatMap((g) => g.params).map((p) => p.name).sort()).toEqual(rest(a).map((p) => p.name).sort());
  });

  // Sensitivity was at the top in 3D network and behind a header on Live/Dead
  it("puts a setting at the same level in every analysis that has it", () => {
    const where = new Map<string, Set<boolean>>();
    for (const a of analyses) for (const p of a.params) where.set(p.name, new Set([...(where.get(p.name) ?? []), p.advanced]));
    expect([...where].filter(([, levels]) => levels.size > 1).map(([name]) => name)).toEqual([]);
  });

  it("hangs the settings of a switch under it, and counts a size in two units as one row", () => {
    const three = analyses.find((a) => a.id === "quant3d")!;
    expect(three.params.filter((p) => switchOf(p, three.params) === "no_skeleton").map((p) => p.name)).toEqual(["prune", "min_branch_length"]);
    expect(rowCount([{ name: "bg_radius" }, { name: "bg_radius_um" }, { name: "sigma" }])).toBe(2);
    expect(rowCount([{ name: "bg_radius_um" }, { name: "sigma" }])).toBe(2);
  });

  // a loose row under a collapsed header reads as one of its members: the flat rows are all above the first header
  it.each(analyses.map((a) => [a.id, a] as const))("%s: no flat row follows a group header", (_id, a) => {
    const layout = settingLayout(rest(a));
    const firstFold = layout.findIndex((g) => g.fold);
    if (firstFold >= 0) expect(layout.slice(firstFold).every((g) => g.fold), layout.map((g) => `${g.fold ? "fold" : "flat"} ${g.label}`).join(", ")).toBe(true);
  });

  it("folds a group of three and shows a group of two flat, above the first header, each group in its own order", () => {
    const some = ["sigma", "bg_radius", "bg_radius_um", "downsample_xy", "opening", "local_block_um", "attenuation_correction"].map((name) => ({ name }) as Pick<Param, "name">);
    expect(settingLayout(some).map((g) => [g.label, g.fold, g.params.map((p) => p.name)])).toEqual([
      ["Threshold", false, ["local_block_um", "opening"]],
      ["Profile and fit", false, ["attenuation_correction"]],
      ["Image preparation", true, ["sigma", "bg_radius", "bg_radius_um", "downsample_xy"]],
    ]);
  });
});

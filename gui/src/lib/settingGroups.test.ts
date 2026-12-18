import { describe, expect, it } from "vitest";
import labelsJson from "@/test/catalogLabels.json";
import { CATALOG } from "@/test/catalog";
import { switchOf } from "@/components/settingsModel";
import { groupedSettings, OTHER_SETTINGS, SETTING_GROUPS } from "./settingGroups";
import { UNIT_PAIRS } from "./unitPairs";

type Entry = { id: string; params: { name: string; label: string; kind: string; advanced: boolean; needs?: string | null }[] };
const analyses = (labelsJson as Entry[]).filter((e) => CATALOG.some((a) => a.id === e.id));

// The catalog says which settings are advanced; only their grouping is the interface's. A setting added to the catalog and left out
// of every group would show under "More settings": this says so, so the person who adds one places it.
describe("the groups of advanced settings", () => {
  it.each(analyses.map((a) => [a.id, a] as const))("%s: every advanced setting is in a group, and no group repeats a name", (_id, a) => {
    const named = SETTING_GROUPS.flatMap((g) => g.names);
    // a setting under its switch is drawn there, never in a group
    expect(a.params.filter((p) => p.advanced && !switchOf(p, a.params) && !named.includes(p.name)).map((p) => p.name)).toEqual([]);
    expect(named.filter((n, i) => named.indexOf(n) !== i)).toEqual([]);
  });
  it("name only settings some analysis has", () => {
    const known = new Set(analyses.flatMap((a) => a.params.map((p) => p.name)));
    expect(SETTING_GROUPS.flatMap((g) => g.names).filter((n) => !known.has(n))).toEqual([]);
  });
  it("hold how the split's objects are redrawn with the split, after its seeds, in the order the steps run", () => {
    const splitting = SETTING_GROUPS.find((g) => g.id === "splitting")!.names;
    expect(splitting.slice(splitting.indexOf("seed_h") + 1)).toEqual(["split_flood", "split_core_fraction", "extent_local_otsu_um", "object_opening", "z_trim"]);
    // the quant3d form folds them under the split, in that order, and the 2D one without the z-trim it lacks
    const advanced = (id: string) => (labelsJson as Entry[]).find((e) => e.id === id)!.params.filter((p) => p.advanced);
    const fold = (id: string) => groupedSettings(advanced(id)).find((f) => f.id === "splitting")!.params.map((p) => p.name);
    expect(fold("quant3d").slice(-5)).toEqual(["split_flood", "split_core_fraction", "extent_local_otsu_um", "object_opening", "z_trim"]);
    expect(fold("quant2d")).not.toContain("z_trim");
  });
  it("have each size set in two units, which one row shows, in one group", () => {
    for (const pair of UNIT_PAIRS) {
      const group = (n: string) => SETTING_GROUPS.find((g) => g.names.includes(n))?.id;
      expect(group(pair.um)).toBe(group(pair.px));
    }
  });
  it("list a group's settings in its own order, leave out the groups with none shown, and put the rest last", () => {
    const some = ["split_min_distance_um", "pixel_size_um", "unheard_of", "split_seeds", "sigma"].map((name) => ({ name }));
    const folds = groupedSettings(some);
    expect(folds.map((f) => [f.label, f.params.map((p) => p.name)])).toEqual([
      ["Image preparation", ["sigma"]],
      ["Splitting touching objects", ["split_seeds", "split_min_distance_um"]],
      ["Reading and running", ["pixel_size_um"]],
      [OTHER_SETTINGS, ["unheard_of"]],
    ]);
    expect(groupedSettings([])).toEqual([]);
  });
});

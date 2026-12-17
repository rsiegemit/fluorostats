import type { AnalysisPreset } from "@/api/presets";
import { scaledNames, scaledSettings } from "./presetScaling";

// dense_nuclei as the catalog serves it (`catalog_model.PresetEntry`), quant3d's and quant2d's size-dependent settings
const settings = { threshold: "consensus", bg_radius: 0, bg_radius_um: 8.0, split_min_distance_um: 1.0, min_size_um3: 50.0 };
const DENSE: AnalysisPreset = { label: "Dense nuclei", settings, evidence: "", summary: "", diameter_um: 12.3, scales: { bg_radius_um: 1, split_min_distance_um: 1, min_size_um3: 3 } };
const DENSE_2D: AnalysisPreset = { ...DENSE, settings: { ...settings, min_size_um3: undefined, min_size_um2: 16.4 }, scales: { bg_radius_um: 1, split_min_distance_um: 1, min_size_um2: 2 } };

describe("a preset scaled to a nucleus diameter", () => {
  it("is the preset's own at the diameter it was chosen at, and when no diameter is given", () => {
    expect(scaledSettings(DENSE, 12.3)).toEqual(settings);
    for (const none of [null, undefined, "", 0, -4, Number.NaN, Number.POSITIVE_INFINITY]) expect(scaledSettings(DENSE, none)).toBe(settings);
    expect(scaledSettings({ ...DENSE, diameter_um: null }, 20)).toBe(settings);
  });

  it("scales lengths with the ratio, an area with its square and a volume with its cube, the rest as they are", () => {
    expect(scaledSettings(DENSE, 24.6)).toEqual({ ...settings, bg_radius_um: 16, split_min_distance_um: 2, min_size_um3: 400 });
    expect(scaledSettings(DENSE_2D, 24.6)).toMatchObject({ bg_radius_um: 16, split_min_distance_um: 2, min_size_um2: 65.6, threshold: "consensus", bg_radius: 0 });
    expect(scaledNames(DENSE)).toEqual(["bg_radius_um", "split_min_distance_um", "min_size_um3"]);
    expect(scaledNames({ ...DENSE, scales: undefined })).toEqual([]);
  });

  it("comes to Python's `presets.scaled` to the last bit", () => {
    // printed by `presets.scaled("dense_nuclei", command, d)`
    expect(scaledSettings(DENSE, 7.3)).toMatchObject({ bg_radius_um: 4.747967479674796, split_min_distance_um: 0.5934959349593495, min_size_um3: 10.452573988361333 });
    expect(scaledSettings(DENSE, 19.9)).toMatchObject({ bg_radius_um: 12.943089430894307, split_min_distance_um: 1.6178861788617884, min_size_um3: 211.74535848075112 });
    expect(scaledSettings(DENSE_2D, 7.3)).toMatchObject({ min_size_um2: 5.776693766937667 });
    expect(scaledSettings(DENSE_2D, 19.9)).toMatchObject({ min_size_um2: 42.927913279132774 });
  });
});

// The form's unit pairs and zero-is-off settings are the engine's: both held to tests/setting_units_cases.json
// (tests/test_setting_units.py).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { OFF, ZERO_IS_OFF } from "./offAtZero";
import { settingValue } from "./record";
import { sizeLimitUnused } from "./recordCompute";
import { REPLACED_BY, UNIT_PAIRS } from "./unitPairs";

interface Cases {
  unit_pairs: { px: string; um: string; exclusive: boolean; dims: "length" | "area" | "volume" }[];
  zero_is_off: string[];
}
const shared = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/setting_units_cases.json"), "utf8")) as Cases;

describe("the settings' units, as the shared cases have them", () => {
  it("pairs a size in pixels with one in µm, refused together or replaced, as the engine does", () => {
    const DIMS = { 1: "length", 2: "area", 3: "volume" } as const;
    expect(UNIT_PAIRS.map(({ px, um, exclusive, dims }) => ({ px, um, exclusive, dims: DIMS[dims] }))).toEqual(shared.unit_pairs);
    // the settings a request never carries beside their µm twin are the pairs the command refuses together
    expect(REPLACED_BY).toEqual(Object.fromEntries(shared.unit_pairs.filter((p) => p.exclusive).map((p) => [p.px, p.um])));
  });
  it("says Off for the settings a 0 switches off", () => {
    expect([...ZERO_IS_OFF].sort()).toEqual([...shared.zero_is_off].sort());
  });
  it("never says Off for a size limit in µm left at 0: the limit in voxels applies, and that row says it", () => {
    for (const key of ["min_size_um3", "min_size_um2"]) {
      expect(settingValue(key, 0)).not.toBe(OFF);
      expect(sizeLimitUnused({ [key]: 0 }, key)).toBe(true);
      expect(sizeLimitUnused({ [key]: 50 }, key)).toBe(false);
    }
  });
});

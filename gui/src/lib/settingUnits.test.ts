// The form's unit pairs and zero-is-off settings are the engine's: both held to tests/setting_units_cases.json
// (tests/test_setting_units.py).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ZERO_IS_OFF } from "./offAtZero";
import { REPLACED_BY, UNIT_PAIRS } from "./unitPairs";

interface Cases {
  unit_pairs: { px: string; um: string; exclusive: boolean }[];
  zero_is_off: string[];
}
const shared = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/setting_units_cases.json"), "utf8")) as Cases;

describe("the settings' units, as the shared cases have them", () => {
  it("pairs a size in pixels with one in µm, refused together or replaced, as the engine does", () => {
    expect(UNIT_PAIRS.map(({ px, um, exclusive }) => ({ px, um, exclusive }))).toEqual(shared.unit_pairs);
    // the settings a request never carries beside their µm twin are the pairs the command refuses together
    expect(REPLACED_BY).toEqual(Object.fromEntries(shared.unit_pairs.filter((p) => p.exclusive).map((p) => [p.px, p.um])));
  });
  it("says Off for the settings a 0 switches off", () => {
    expect([...ZERO_IS_OFF].sort()).toEqual([...shared.zero_is_off].sort());
  });
});

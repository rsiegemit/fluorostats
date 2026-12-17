import { describe, expect, it } from "vitest";
import { pairOf, switchUnit, UNIT_PAIRS, unitInForce, withoutReplaced } from "./unitPairs";

const bg = UNIT_PAIRS[0]!;
const size = UNIT_PAIRS[1]!;
const INT = { kind: "integer", lowest: 0, highest: null, min: 0, max: 100 } as const;
const NUM = { kind: "number", lowest: 0, highest: 50, min: 0, max: 50 } as const;

describe("a size set in pixels or in µm", () => {
  it("is a pair only where the form has both settings", () => {
    expect(pairOf("bg_radius", new Set(["bg_radius", "bg_radius_um"]))).toBe(bg);
    expect(pairOf("bg_radius_um", new Set(["bg_radius", "bg_radius_um"]))).toBe(bg);
    expect(pairOf("bg_radius_um", new Set(["bg_radius_um"]))).toBeUndefined();
    expect(pairOf("sigma", new Set(["sigma"]))).toBeUndefined();
  });

  it("is in force in µm when that is above 0, else in pixels when that is, else neither", () => {
    expect(unitInForce(size, { min_size: 64, min_size_um3: 50 })).toBe("um");
    expect(unitInForce(size, { min_size: 64, min_size_um3: 0 })).toBe("px");
    expect(unitInForce(size, { min_size: 0, min_size_um3: 0 })).toBeNull();
    expect(unitInForce(size, {})).toBeNull();
  });

  it("changes unit by carrying the number, rounded and held within what the command accepts", () => {
    expect(switchUnit(bg, "px", { bg_radius: 0, bg_radius_um: 8.4 }, { px: INT, um: NUM })).toEqual({ bg_radius: 8, bg_radius_um: 0 });
    expect(switchUnit(bg, "um", { bg_radius: 80, bg_radius_um: 0 }, { px: INT, um: NUM })).toEqual({ bg_radius_um: 50, bg_radius: 0 });
    // its own value, when it has one, is the number it shows
    expect(switchUnit(bg, "um", { bg_radius: 5, bg_radius_um: 12 }, { px: INT, um: NUM })).toEqual({ bg_radius_um: 12, bg_radius: 0 });
    // off in both: off in the unit chosen
    expect(switchUnit(bg, "px", { bg_radius: 0, bg_radius_um: 0 }, { px: INT, um: NUM })).toEqual({ bg_radius: 0, bg_radius_um: 0 });
  });

  it("clears the µm size limit going to voxels, and leaves the voxel one going to µm, which replaces it", () => {
    expect(switchUnit(size, "px", { min_size: 64, min_size_um3: 50 }, { px: INT, um: NUM })).toEqual({ min_size: 64, min_size_um3: 0 });
    expect(switchUnit(size, "um", { min_size: 64, min_size_um3: 0 }, { px: INT, um: NUM })).toEqual({ min_size_um3: 50 });
  });

  it("is sent in one unit: a radius in pixels beside one in µm is left out, as the command refuses both", () => {
    expect(withoutReplaced({ bg_radius: 5, bg_radius_um: 8, sigma: 1 })).toEqual({ bg_radius_um: 8, sigma: 1 });
    expect(withoutReplaced({ bg_radius: 5, bg_radius_um: 0, sigma: 1 })).toEqual({ bg_radius: 5, bg_radius_um: 0, sigma: 1 });
    // one off is no conflict: it goes as it is
    expect(withoutReplaced({ bg_radius: 0, bg_radius_um: 8 })).toEqual({ bg_radius: 0, bg_radius_um: 8 });
    // the size limit in µm³ replaces the voxel one in the command itself: both are sent
    expect(withoutReplaced({ min_size: 64, min_size_um3: 50 })).toEqual({ min_size: 64, min_size_um3: 50 });
  });
});

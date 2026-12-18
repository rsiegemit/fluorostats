import { describe, expect, it } from "vitest";
import { pairOf, rowLabel, switchUnit, typedSize, UNIT_PAIRS, unitInForce, unitOfWord, withoutReplaced } from "./unitPairs";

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

  // "64 voxels" became "64 µm³", a different size
  describe("where the pixel size is known", () => {
    const cal = { xy: 0.5, z: 2 };
    const area = UNIT_PAIRS[2]!;

    it("converts the size, so it means the same in the other unit, in both directions", () => {
      expect(switchUnit(bg, "px", { bg_radius: 0, bg_radius_um: 3 }, { px: INT, um: NUM }, cal)).toEqual({ bg_radius: 6, bg_radius_um: 0 });
      expect(switchUnit(bg, "um", { bg_radius: 6, bg_radius_um: 0 }, { px: INT, um: NUM }, cal)).toEqual({ bg_radius_um: 3, bg_radius: 0 });
      // a voxel is 0.5 x 0.5 x 2 = 0.5 µm³; a pixel 0.25 µm²
      expect(switchUnit(size, "um", { min_size: 64, min_size_um3: 0 }, { px: INT, um: NUM }, cal)).toEqual({ min_size_um3: 32 });
      expect(switchUnit(size, "px", { min_size: 0, min_size_um3: 32 }, { px: INT, um: NUM }, cal)).toEqual({ min_size: 64, min_size_um3: 0 });
      expect(switchUnit(area, "um", { min_size: 100, min_size_um2: 0 }, { px: INT, um: NUM }, cal)).toEqual({ min_size_um2: 25 });
      expect(switchUnit(area, "px", { min_size: 0, min_size_um2: 25 }, { px: INT, um: NUM }, cal)).toEqual({ min_size: 100, min_size_um2: 0 });
    });

    it("takes the size in force, not a stale value of the unit chosen", () => {
      expect(switchUnit(size, "px", { min_size: 64, min_size_um3: 50 }, { px: INT, um: NUM }, cal)).toEqual({ min_size: 100, min_size_um3: 0 });
    });

    it("rounds to 4 significant figures, a count to a whole number of at least 1, and holds to what the command accepts", () => {
      expect(switchUnit(bg, "um", { bg_radius: 7, bg_radius_um: 0 }, { px: INT, um: NUM }, { xy: 0.3333, z: null })).toEqual({ bg_radius_um: 2.333, bg_radius: 0 });
      expect(switchUnit(bg, "px", { bg_radius: 0, bg_radius_um: 0.1 }, { px: INT, um: NUM }, { xy: 0.65, z: null })).toEqual({ bg_radius: 1, bg_radius_um: 0 });
      expect(switchUnit(bg, "um", { bg_radius: 100, bg_radius_um: 0 }, { px: INT, um: NUM }, { xy: 2, z: null })).toEqual({ bg_radius_um: 50, bg_radius: 0 });
    });

    // r45 E45-1: 64 voxels at 2.48 × 2.48 × 4.8 µm (≈1,893 µm³) became the slider's 500 µm³ end, ~7 voxels back
    it("is never held to the slider's range, only to what the command accepts, so it comes back as it went", () => {
      const coarse = { xy: 2.48, z: 4.8 };
      const um3 = { kind: "number", lowest: 0, highest: null, min: 0, max: 500 } as const;
      const there = switchUnit(size, "um", { min_size: 64, min_size_um3: 0 }, { px: INT, um: um3 }, coarse);
      expect(there.min_size_um3).toBeGreaterThan(500);
      expect(switchUnit(size, "px", { min_size: 0, ...there }, { px: INT, um: um3 }, coarse)).toEqual({ min_size: 64, min_size_um3: 0 });
      // a count past its slider's end, with no highest, stays as it is
      expect(switchUnit(size, "px", { min_size: 0, min_size_um3: 1000 }, { px: INT, um: um3 }, cal)).toEqual({ min_size: 2000, min_size_um3: 0 });
      expect(switchUnit(bg, "um", { bg_radius: 80, bg_radius_um: 0 }, { px: INT, um: { ...NUM, highest: null } }, { xy: 1, z: null })).toEqual({ bg_radius_um: 80, bg_radius: 0 });
    });

    it("converts a volume only with a z-step, and leaves off as off", () => {
      expect(switchUnit(size, "um", { min_size: 40, min_size_um3: 0 }, { px: INT, um: NUM }, { xy: 0.5, z: null })).toEqual({ min_size_um3: 40 });
      expect(switchUnit(bg, "px", { bg_radius: 0, bg_radius_um: 0 }, { px: INT, um: NUM }, cal)).toEqual({ bg_radius: 0, bg_radius_um: 0 });
    });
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

describe("a unit typed after a size", () => {
  it("names a unit of the row by the words people write", () => {
    for (const w of ["px", "PX", "pixel", "pixels", "voxel", "voxels", "px²", "voxels³"]) expect(unitOfWord(w), w).toBe("px");
    for (const w of ["um", "µm", "μm", "µm²", "um³", "µm 3"]) expect(unitOfWord(w), w).toBe("um");
    for (const w of ["", "furlongs", "mm", "pxx"]) expect(unitOfWord(w), w).toBeNull();
  });

  it("is the size as typed, in that unit, with the other cleared where it would still apply", () => {
    expect(typedSize(bg, "px", 12, { px: INT, um: NUM })).toEqual({ bg_radius: 12, bg_radius_um: 0 });
    expect(typedSize(bg, "um", 7.5, { px: INT, um: NUM })).toEqual({ bg_radius_um: 7.5, bg_radius: 0 });
    // the µm size limit replaces the voxel one in the command: choosing voxels clears it, choosing µm³ leaves the voxel one
    expect(typedSize(size, "px", 64, { px: INT, um: NUM })).toEqual({ min_size: 64, min_size_um3: 0 });
    expect(typedSize(size, "um", 50, { px: INT, um: NUM })).toEqual({ min_size_um3: 50 });
  });
});

// the Repeat menu and "This run" name a size by its row, the value or the menu's "(µm³)" saying the unit: never "(volume)" beside "µm³"
describe("a setting's name as its form row has it", () => {
  const params = [
    { name: "min_size", label: "Ignore specks smaller than" },
    { name: "min_size_um3", label: "Ignore specks smaller than (volume)" },
    { name: "bg_radius", label: "Uneven background correction" },
    { name: "bg_radius_um", label: "Background correction radius" },
    { name: "sigma", label: "Smoothing" },
  ];

  it("is the one row's name for either setting of a size in two units", () => {
    expect(rowLabel(params[0]!, params)).toBe("Ignore specks smaller than");
    expect(rowLabel(params[1]!, params)).toBe("Ignore specks smaller than");
    // the radius's row is named for its µm setting
    expect(rowLabel(params[2]!, params)).toBe("Background correction radius");
    expect(rowLabel(params[3]!, params)).toBe("Background correction radius");
  });

  it("is the label of any other setting, and of a size whose other unit is not in the form", () => {
    expect(rowLabel(params[4]!, params)).toBe("Smoothing");
    expect(rowLabel(params[1]!, [params[1]!])).toBe("Ignore specks smaller than (volume)");
  });
});

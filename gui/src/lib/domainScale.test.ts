import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { fieldOf, narrowest, sizeNotes, wideStructureNote } from "./domainScale";
import { setPixelUnits, shownUnits } from "./metrics";

// the analysis's defaults (`domains.segment_domains`, `domains_batch.DEFAULTS`); the fit itself is the engine's
// (`fit_defaults.fit_sizes`, tests/test_fit_defaults.py), here as it serves it for a 12.8 µm field of 0.1 µm pixels
const DEFAULTS = { min_diameter_um: 20, background_sigma_um: 150, split_min_distance_um: 16, large_diameter_um: 50, smooth_sigma_um: [5, 7.5, 7.5], downsample_xy: 2, enrich: 1.5 };
const FITTED = { min_diameter_um: 0.8, background_sigma_um: 3.2, split_min_distance_um: 0.64, large_diameter_um: 2, smooth_sigma_um: [0.2, 0.3, 0.3], downsample_xy: 1, enrich: 1.5 };
const geometry = (px: number, um: number, z = 2) => fieldOf({ shape: [1, 10, px, px], voxel_size_um: [z, um, um] })!;
const PARAMS = [{ name: "min_diameter_um", label: "Smallest structure" }] as Param[];

describe("what the structure sizes' fit to the stacks says", () => {
  it("nothing where the defaults fit, the fit served as a new object", () => {
    const g = geometry(512, 2.48, 4.8); // 1.27 mm field of 2.48 µm pixels
    expect(sizeNotes(PARAMS, DEFAULTS, { ...DEFAULTS }, DEFAULTS, g)).toEqual([]);
  });

  it("the size set and why, while the smallest structure is still the fitted one", () => {
    const g = geometry(128, 0.1, 5); // 12.8 µm field, 50:1 anisotropic
    expect(wideStructureNote(FITTED, g, "Smallest structure")).toBeNull();
    expect(sizeNotes(PARAMS, DEFAULTS, FITTED, FITTED, g)).toEqual(["Smallest structure is set to 0.8 µm for the 0.1 µm pixels and 12.8 µm field. Set it to the size you look for."]);
  });

  // Regression (r21 N13): files with no pixel size are measured in pixels, where the pixel is the unit: "the 1 px pixels" said nothing
  it("in pixels, names the field only", () => {
    const g = geometry(48, 1, 1);
    try {
      setPixelUnits(true);
      expect(sizeNotes(PARAMS, DEFAULTS, FITTED, FITTED, g).map(shownUnits)).toEqual(["Smallest structure is set to 0.8 px for the 48 px field. Set it to the size you look for."]);
    } finally {
      setPixelUnits(false);
    }
  });

  it("that a smallest structure set by hand is wider than the field", () => {
    const g = geometry(128, 0.1);
    expect(wideStructureNote(DEFAULTS, g, "Smallest structure")).toBe(
      "Smallest structure (20 µm) is wider than the field (12.8 µm across), so no structure can be found. Set it to the size of what you look for.",
    );
    expect(sizeNotes(PARAMS, DEFAULTS, FITTED, DEFAULTS, g)).toHaveLength(1); // set by hand: wide, not "fitted"
    expect(sizeNotes([], DEFAULTS, FITTED, DEFAULTS, g)).toEqual([]);
  });

  it("fits several stacks by the narrowest field and the coarsest pixel", () => {
    expect(narrowest([geometry(512, 1), null, geometry(256, 2)])).toEqual({ fieldUm: 512, fieldPx: 256, pixelUm: 2 });
    expect(narrowest([null])).toBeNull();
    expect(fieldOf({ shape: [1, 1, 0, 0], voxel_size_um: [1, 1, 1] })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { fieldOf, narrowest, sizeNotes, wideStructureNote, withFieldScale } from "./domainScale";

// the analysis's defaults (`domains.segment_domains`, `domains_batch.DEFAULTS`)
const DEFAULTS = { min_diameter_um: 20, background_sigma_um: 150, split_min_distance_um: 16, large_diameter_um: 50, smooth_sigma_um: [5, 7.5, 7.5], downsample_xy: 2, enrich: 1.5 };
const geometry = (px: number, um: number, z = 2) => fieldOf({ shape: [1, 10, px, px], voxel_size_um: [z, um, um] })!;
const PARAMS = [{ name: "min_diameter_um", label: "Smallest structure" }] as Param[];

describe("structure sizes fitted to the stacks' pixels and field", () => {
  it("keeps the defaults where they fit: structures a few pixels across, well inside the field", () => {
    const g = geometry(512, 2.48, 4.8); // 1.27 mm field of 2.48 µm pixels
    expect(withFieldScale(DEFAULTS, g)).toBe(DEFAULTS);
    expect(sizeNotes(PARAMS, DEFAULTS, DEFAULTS, g)).toEqual([]);
  });

  it("scales every length by one factor on a small field of fine pixels, and drops the pooling", () => {
    const g = geometry(128, 0.1, 5); // 12.8 µm field, 50:1 anisotropic
    const v = withFieldScale(DEFAULTS, g);
    expect(v).toMatchObject({ min_diameter_um: 0.8, split_min_distance_um: 0.64, large_diameter_um: 2, smooth_sigma_um: [0.2, 0.3, 0.3], downsample_xy: 1, enrich: 1.5 });
    expect(v.background_sigma_um).toBe(3.2); // at most a quarter of the field
    expect(wideStructureNote(v, g, "Smallest structure")).toBeNull();
    expect(sizeNotes(PARAMS, DEFAULTS, v, g)).toEqual(["Smallest structure is set to 0.8 µm to fit the pixel size (0.1 µm) and the 12.8 µm field. Set it to the size of the structures you are looking for."]);
  });

  it("scales up for coarse pixels (a millimetre scan), never below a few pixels across", () => {
    const v = withFieldScale(DEFAULTS, geometry(128, 50, 200)); // 6.4 mm field of 50 µm pixels
    expect(v).toMatchObject({ min_diameter_um: 400, background_sigma_um: 1600, downsample_xy: 1 });
    expect(withFieldScale(DEFAULTS, geometry(16, 0.5)).min_diameter_um).toBe(1.5); // a 16-pixel field: 3 pixels
  });

  it("only caps the surroundings when the structures fit but the field is narrow", () => {
    const v = withFieldScale(DEFAULTS, geometry(800, 0.62));
    expect(v).toMatchObject({ min_diameter_um: 20, background_sigma_um: 120, downsample_xy: 2 });
  });

  it("keeps sizes the user set, and says when the smallest structure is wider than the field", () => {
    const g = geometry(128, 0.1);
    expect(withFieldScale(DEFAULTS, g, { min_diameter_um: 20 })).toBe(DEFAULTS);
    expect(withFieldScale(DEFAULTS, null)).toBe(DEFAULTS);
    expect(wideStructureNote(DEFAULTS, g, "Smallest structure")).toBe(
      "Smallest structure (20 µm) is wider than the field (12.8 µm across), so no structure can be found. Set it to the size of what you look for.",
    );
    expect(sizeNotes(PARAMS, DEFAULTS, DEFAULTS, g)).toHaveLength(1); // set by hand: wide, not "fitted"
    expect(sizeNotes([], DEFAULTS, DEFAULTS, g)).toEqual([]);
  });

  it("fits several stacks by the narrowest field and the coarsest pixel", () => {
    expect(narrowest([geometry(512, 1), null, geometry(256, 2)])).toEqual({ fieldUm: 512, fieldPx: 256, pixelUm: 2 });
    expect(narrowest([null])).toBeNull();
    expect(fieldOf({ shape: [1, 1, 0, 0], voxel_size_um: [1, 1, 1] })).toBeNull();
  });
});

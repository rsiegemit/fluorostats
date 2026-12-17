import { describe, expect, it } from "vitest";
import { optionLabel } from "./sweepModel";

const PARAMS = [
  { name: "bg_radius", label: "Uneven background correction", unit: "px" },
  { name: "bg_radius_um", label: "Background correction radius", unit: "µm" },
  { name: "min_size", label: "Ignore specks smaller than", unit: "voxels" },
  { name: "min_size_um3", label: "Ignore specks smaller than (volume)", unit: "µm³" },
  { name: "sigma", label: "Smoothing", unit: "px" },
];

// review r44 HLP-1: the Repeat menu listed the radius twice, under two names
describe("a setting's name in the Repeat menu", () => {
  it("is its row's name and the unit it is typed in, for a size in two units", () => {
    expect(optionLabel(PARAMS[0]!, PARAMS)).toBe("Background correction radius (px)");
    expect(optionLabel(PARAMS[1]!, PARAMS)).toBe("Background correction radius (µm)");
    expect(optionLabel(PARAMS[2]!, PARAMS)).toBe("Ignore specks smaller than (voxels)");
    expect(optionLabel(PARAMS[3]!, PARAMS)).toBe("Ignore specks smaller than (µm³)");
  });

  it("is its label for any other setting", () => {
    expect(optionLabel(PARAMS[4]!, PARAMS)).toBe("Smoothing");
  });
});

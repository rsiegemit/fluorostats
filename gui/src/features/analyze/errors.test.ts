import { ApiError } from "@/api/client";
import type { Param } from "@/api/types";
import { plainSettingNames, previewErrorText } from "./errors";

const param = (name: string, label: string, choice_labels: Record<string, string> | null = null) => ({ name, label, choice_labels }) as Param;
const PARAMS = [
  param("surface", "Gel surface", { detect: "Detect automatically", first_slice: "First slice" }),
  param("reducer", "Slice average"),
  param("enrich", "Brighter than surroundings by"),
  param("min_diameter_um", "Smallest structure"),
];

describe("preview errors", () => {
  it("says settings by their form labels, never their code names", () => {
    expect(plainSettingNames("surface 'detect' supports only reducer 'mean'", PARAMS)).toBe("Gel surface “Detect automatically” supports only Slice average “mean”");
    expect(plainSettingNames("params.enrich must be a positive number, got 0", PARAMS)).toBe("Brighter than surroundings by must be a positive number, got 0");
    expect(plainSettingNames("min_diameter_um is too small", PARAMS)).toBe("Smallest structure is too small");
    expect(plainSettingNames("the surface could not be found", PARAMS)).toBe("the surface could not be found");
  });

  it("turns a server error into a sentence with a fix", () => {
    const t = previewErrorText(new ApiError(422, "surface 'detect' supports only reducer 'mean'"), PARAMS);
    expect(t.message).toBe("Gel surface “Detect automatically” supports only Slice average “mean”.");
    expect(t.fix).toMatch(/Change the settings/);
  });

  it("says a depth-range problem in words", () => {
    const t = previewErrorText(new ApiError(422, "AUC window [100, 50] must be [z0, z1] with 0 <= z0 < z1 (µm)"), PARAMS);
    expect(t.message).toBe("The depth range 100–50 µm must start at 0 or deeper and end deeper than it starts.");
  });
});

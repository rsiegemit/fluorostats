import type { Param } from "@/api/types";
import { setPixelUnits } from "./metrics";
import { describeSetting } from "./record";

describe("a recorded setting's unit", () => {
  it("says a setting's unit in pixels for a run of files with no pixel size, as its Methods paragraph does (r35 prep nedge)", () => {
    const params = new Map([["large_diameter_um", { name: "large_diameter_um", label: "Count as large from", kind: "number", unit: "µm" } as Param]]);
    setPixelUnits(true);
    try {
      expect(describeSetting("large_diameter_um", 10, params).value).toBe("10 px");
    } finally {
      setPixelUnits(false);
    }
    expect(describeSetting("large_diameter_um", 10, params).value).toBe("10 µm");
  });

  it("keeps the sizes given for files without one in µm, whatever the run measured in (r35 real-data D1)", () => {
    const params = new Map([["pixel_size_um", { name: "pixel_size_um", label: "Pixel size, for files without one", kind: "number", unit: "µm" } as Param]]);
    for (const units of ["slices", true] as const) {
      setPixelUnits(units);
      try {
        expect(describeSetting("pixel_size_um", 0.5, params).value).toBe("0.5 µm");
        expect(describeSetting("z_step_um", 2, new Map()).value).toBe("2 µm");
      } finally {
        setPixelUnits(false);
      }
    }
  });
});

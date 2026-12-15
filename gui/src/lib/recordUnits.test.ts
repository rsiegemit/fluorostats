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
});

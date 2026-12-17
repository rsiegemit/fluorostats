// review r1b M1: Explore read 0 % and 0 pieces with no word of the size limit that removed what the threshold found.
import { afterEach, describe, expect, it } from "vitest";
import { setPixelUnits } from "@/lib/metrics";
import { sizeLimitSaid } from "./labels";

afterEach(() => setPixelUnits(false));

describe("the size limit that removed what the threshold found", () => {
  it("is said beside the readout, with the limit as given and the share it removed", () => {
    expect(sizeLimitSaid({ min_size_px: 64, removed: 1 }, false)).toBe("Everything the threshold found was smaller than the size limit (64 px) and was removed: lower “Ignore specks smaller than” if those are the cells.");
    expect(sizeLimitSaid({ min_size_px: 64, removed: 0.91 }, true)).toBe("91 % of what the threshold found was smaller than the size limit (64 voxels) and was removed: lower “Ignore specks smaller than” if those are the cells.");
    expect(sizeLimitSaid({ min_size_px: 13, removed: 0.8, size_um3: 50 }, true)).toContain("the size limit (50 µm³)");
    // in pixels on images with no pixel size, as every unit of the view is
    setPixelUnits(true);
    expect(sizeLimitSaid({ min_size_px: 17, removed: 0.7, size_um2: 16.4 }, false)).toContain("the size limit (16.4 px²)");
  });
});

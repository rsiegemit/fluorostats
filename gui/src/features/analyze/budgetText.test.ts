import { describe, expect, it } from "vitest";
import type { PreviewEstimate } from "@/api/types";
import { memoryText } from "./budgetText";

const MB = 2 ** 20;
const SMALL: PreviewEstimate = { peak_bytes: 318 * MB, analysis_bytes: 3 * MB, limit_bytes: 8192 * MB, seconds: 0.1, fits: true, downsample_xy: 1, region: null, region_seconds: null };

describe("the memory a preview needs, in words", () => {
  it("says what a small stack adds, not the program's own memory", () => {
    expect(memoryText(SMALL)).toMatch(/^about 3(\.\d)? MB of memory$/);
  });

  it("says the whole peak against the limit when it does not fit", () => {
    const big = { ...SMALL, peak_bytes: 9000 * MB, analysis_bytes: 8700 * MB, fits: false };
    expect(memoryText(big)).toMatch(/^about 9(\.\d)? GB of memory, more than the 8(\.\d)? GB this computer allows$/);
  });
});

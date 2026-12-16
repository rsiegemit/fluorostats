import { describe, expect, it } from "vitest";
import type { PreviewEstimate } from "@/api/types";
import { costLine, memoryText } from "./budgetText";

const MB = 2 ** 20;
const SMALL: PreviewEstimate = { peak_bytes: 318 * MB, analysis_bytes: 3 * MB, limit_bytes: 8192 * MB, seconds: 0.1, fits: true, downsample_xy: 1, region: null, region_seconds: null };

describe("the memory a preview needs, in words", () => {
  it("says what a small stack adds, not the program's own memory", () => {
    expect(memoryText(SMALL)).toMatch(/^about 3(\.\d)? MB of memory$/);
  });

  it("gives the run line a short memory, whole from 10 units up, short enough for the 90 px beside its button (r38 app-real R2)", () => {
    expect(costLine({ ...SMALL, analysis_bytes: 471.9e6 })).toBe("472 MB");
    expect(costLine({ ...SMALL, analysis_bytes: 3.4e6 })).toBe("3.4 MB");
    expect(costLine({ ...SMALL, peak_bytes: 34e9, fits: false })).toBe("34 GB, too big");
  });

  it("says the whole peak against the limit when it does not fit", () => {
    const big = { ...SMALL, peak_bytes: 9000 * MB, analysis_bytes: 8700 * MB, fits: false };
    expect(memoryText(big)).toMatch(/^about 9(\.\d)? GB of memory, more than the 8(\.\d)? GB this computer allows$/);
  });
});

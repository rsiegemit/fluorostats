import { describe, expect, it } from "vitest";
import { trendButtonText } from "./BoardBar";
import { TOOLS } from "./board/tools";

describe("the board's trend offer (corr L2, paper 5, tc L9, feng S8)", () => {
  it("counts the measures the trend dialog will tick, and says when it leaves some out", () => {
    expect(trendButtonText(3, 4)).toBe("Test a trend in the 3 comparable measures");
    expect(trendButtonText(4, 4)).toBe("Test a trend in the 4 measures");
  });

  it("is the trend tool's one name for a single measure", () => {
    expect(trendButtonText(1, 2)).toBe(TOOLS.trend.name);
    expect(TOOLS.trend.name).toBe("Test a trend");
  });
});

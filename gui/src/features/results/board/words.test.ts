import { describe, expect, it } from "vitest";
import { sampleName, valueWithUnit } from "./words";

describe("a sample in a tooltip or table", () => {
  it("drops the condition the row already names", () => {
    expect(sampleName("ALMA 1% dextran 1", "ALMA 1%")).toBe("dextran 1");
    expect(sampleName("dextran 1", "ALMA 1%")).toBe("dextran 1");
    expect(sampleName("ALMA 1%", "ALMA 1%")).toBe("ALMA 1%");
  });

  it("always gives the value's unit, a per-volume one from the measure's name", () => {
    expect(valueWithUnit(112, { label: "Structures per mm³", format: "number" })).toBe("112 per mm³");
    expect(valueWithUnit(36.54, { label: "Typical diameter", format: "number", unit: "µm" })).toBe("36.5 µm");
    expect(valueWithUnit(0.081, { label: "Share of gel volume", format: "percent" })).toBe("8.10 %");
    expect(valueWithUnit(null, { label: "Structures per mm³", format: "number" })).toBe("—");
  });
});

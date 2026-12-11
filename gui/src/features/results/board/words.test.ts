import { describe, expect, it } from "vitest";
import { sampleName, sampleValue, uText, valueWithUnit } from "./words";
import { cellText } from "../columnNames";

describe("Mann–Whitney U", () => {
  it("is a whole number or a half, never with trailing zeros, in the caption and the tables alike", () => {
    expect([0, 2, 2.5, 12, 1250, 12500].map(uText)).toEqual(["0", "2", "2.5", "12", "1,250", "12,500"]);
    expect(uText(2.37)).toBe("2.37"); // not a count of pairs: as any measured value
    const column = { index: 0, name: "U", type: "number", integer: false } as const;
    // a column holding 0 and 2.5 is not whole numbers, yet 0 reads "0" beside "2.5", not "0.00"
    expect([0, 2, 2.5].map((u) => cellText(u, column, null))).toEqual(["0", "2", "2.5"]);
  });
});

describe("a sample's value in its tooltip (r9 C6)", () => {
  it("writes a count as a whole number", () => {
    expect(sampleValue(72, { format: "number", unit: "", label: "Separate pieces" })).toBe("72");
    expect(sampleValue(71.6, { format: "number", unit: "", label: "Length" })).toBe("71.6");
    expect(sampleValue(0.5, { format: "percent", unit: "", label: "Share" })).toBe("50.0\u202f%");
  });
});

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

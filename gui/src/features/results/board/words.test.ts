import { describe, expect, it } from "vitest";
import { sampleName, sampleValue, sigText, uText, valueText, valueWithUnit } from "./words";
import { meanText } from "./dotScales";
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

describe("one number style (r10 aesthetic 10, huvec A-b, dextran A4)", () => {
  it("writes a value from a million with its SI multiple, three significant figures", () => {
    expect(sigText(1_148_979)).toBe("1.15\u202fM");
    expect(sigText(-2_500_000_000)).toBe("−2.5\u202fG");
    expect(sigText(999_999)).toBe("999,999");
    expect(valueText(1_148_979, { format: "number", unit: "a.u. × µm" })).toBe("1.15\u202fM\u202fa.u.\u00a0×\u00a0µm");
  });

  it("never breaks a unit of several words from its value or across lines", () => {
    expect(valueText(37518, { format: "number", unit: "a.u. × µm" })).toBe("37,518\u202fa.u.\u00a0×\u00a0µm");
  });

  it("writes the mean of counts to one decimal at most, any other mean to three significant figures", () => {
    const g = (values: number[]) => ({ mean: values.reduce((a, v) => a + v, 0) / values.length, points: values.map((value) => ({ label: "", value, aux: false })) });
    expect(meanText(g([4, 5]), "number")).toBe("4.5");
    expect(meanText(g([5, 5]), "number")).toBe("5");
    expect(meanText(g([1, 2, 2]), "number")).toBe("1.7");
    expect(meanText(g([1.5, 2]), "number")).toBe("1.75");
    expect(meanText(g([1, 0]), "percent")).toBe("50.0");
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
    expect(sampleName("Gel B 1% dye 1", "Gel B 1%")).toBe("dye 1");
    expect(sampleName("dye 1", "Gel B 1%")).toBe("dye 1");
    expect(sampleName("Gel B 1%", "Gel B 1%")).toBe("Gel B 1%");
  });

  it("always gives the value's unit, a per-volume one from the measure's name", () => {
    expect(valueWithUnit(112, { label: "Structures per mm³", format: "number" })).toBe("112 per mm³");
    expect(valueWithUnit(36.54, { label: "Typical diameter", format: "number", unit: "µm" })).toBe("36.5 µm");
    expect(valueWithUnit(0.081, { label: "Share of gel volume", format: "percent" })).toBe("8.10 %");
    expect(valueWithUnit(null, { label: "Structures per mm³", format: "number" })).toBe("—");
  });
});

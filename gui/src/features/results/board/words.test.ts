import { isClear } from "@/lib/format";
import { describe, expect, it } from "vitest";
import { qLabel, sampleName, statCeil, sampleValue, sigText, uText, valueText, valueWithUnit } from "./words";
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

describe("one number style (r10 aesthetic 10, cells A-b, walk-1 A4)", () => {
  it("writes a large mean to three significant figures in full, never with an SI multiple beside full numbers (D7)", () => {
    expect(sigText(367_770.9)).toBe("368,000");
    expect(sigText(51_198.4)).toBe("51,200");
    expect(sigText(1_148_979.5)).toBe("1,150,000");
    // a whole number (a count) exact
    expect(sigText(1_148_979)).toBe("1,148,979");
    expect(sigText(-2_500_000_000)).toBe("−2.50×10⁹");
    expect(valueText(1_148_979.5, { format: "number", unit: "a.u. × µm" })).toBe("1,150,000\u00a0a.u.\u00a0×\u00a0µm");
  });

  it("never breaks a unit of several words from its value or across lines", () => {
    expect(valueText(37518, { format: "number", unit: "a.u. × µm" })).toBe("37,500\u00a0a.u.\u00a0×\u00a0µm");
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
    expect(sampleValue(0.5, { format: "percent", unit: "", label: "Share" })).toBe("50.0\u00a0%");
  });

  it("rounds a whole value of a measure with a unit as any other, never as an exact count (r13 walk-6 M6)", () => {
    const auc = { format: "number", unit: "a.u. × µm", label: "Absolute AUC" } as const;
    expect(sampleValue(60087, auc)).toBe("60,100\u00a0a.u.\u00a0×\u00a0µm");
    expect(sampleValue(42417.8, auc)).toBe("42,400\u00a0a.u.\u00a0×\u00a0µm");
    expect(sampleValue(39, { format: "number", unit: "µm", label: "Length" })).toBe("39.0\u00a0µm");
    expect(sampleValue(1_167_100, auc)).toBe("1,170,000\u00a0a.u.\u00a0×\u00a0µm");
  });
});

describe("a sample in a tooltip or table", () => {
  it("drops the condition the row already names", () => {
    expect(sampleName("Gel B 1% dye 1", "Gel B 1%")).toBe("dye 1");
    expect(sampleName("dye 1", "Gel B 1%")).toBe("dye 1");
    expect(sampleName("Gel B 1%", "Gel B 1%")).toBe("Gel B 1%");
  });

  // r15 walk-6 P15: "(1), 12 h" beside "4h_1, 4h": one rule for every way a file adds its number
  it("drops it whatever joins the number to it, and gives that number as the Experiment's captions do", () => {
    expect(sampleName("12 h (1)", "12 h")).toBe("1");
    expect(sampleName("4h_1", "4h")).toBe("1");
    expect(sampleName("Ctrl-2", "Ctrl")).toBe("2");
    expect(sampleName("4h_", "4h")).toBe("4h_");
    expect(sampleName("Gel-like 1", "Gel")).toBe("Gel-like 1");
  });

  it("always gives the value's unit, a per-volume one from the measure's name", () => {
    expect(valueWithUnit(112, { label: "Structures per mm³", format: "number" })).toBe("112 per mm³");
    expect(valueWithUnit(36.54, { label: "Typical diameter", format: "number", unit: "µm" })).toBe("36.5 µm");
    expect(valueWithUnit(0.081, { label: "Share of gel volume", format: "percent" })).toBe("8.10 %");
    expect(valueWithUnit(null, { label: "Structures per mm³", format: "number" })).toBe("—");
  });
});

describe("a q on a chart or a panel's line (r13 aes X7)", () => {
  it("is written one way, its value never parted from it", () => {
    expect(qLabel(0.0012)).toBe("q\u00a00.0012");
    expect(qLabel(0)).toBe("q\u00a0< 10⁻¹⁵");
  });
});

describe("a clear result", () => {
  it("is q < 0.05: a q of exactly 0.05 (BH of p = 1/70, 7 measures, rank 2) is not clear, 0.0499 is, 0.0501 is not (r14 corr H-A)", () => {
    const q = ((1 / 70) * 7) / 2;
    expect(isClear(q)).toBe(false);
    expect(isClear(0.0499)).toBe(true);
    expect(isClear(0.0501)).toBe(false);
    expect(isClear(null)).toBe(false);
    // a largest q of exactly 0.05 is bounded by the level itself, never by a figure below it
    expect(statCeil(q)).toBe("0.05");
  });
});

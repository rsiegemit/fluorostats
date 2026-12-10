import type { Table } from "@/api/types";
import { meanDifference, methodWords, pairedRows, regimeRows, shortcutRows, shortcutVerdict } from "./viabilityModel";

const perStack: Table = {
  columns: ["group", "stack", "viability_area", "viability_count_consensus", "regime_snr", "regime_crowding", "regime_method", "viability_count_spread"],
  rows: [
    ["Day 5", "d5a", 0.7, 0.6, 9.5, 1.4, "watershed", 0.2],
    ["Day 1", "d1a", 0.9, 0.85, 12, 1.05, "cc", 0.05],
    ["Day 1", "d1b", 0.8, null, 3, null, "", null],
  ],
  truncated: false,
};

describe("pairedRows", () => {
  it("puts two readouts of each stack side by side, conditions in manifest order", () => {
    expect(pairedRows(perStack, ["viability_area", "viability_count_consensus"], ["Day 1", "Day 5"])).toEqual([
      { group: "Day 1", series: 0, stack: "d1a", a: 0.9, b: 0.85 },
      { group: "Day 1", series: 0, stack: "d1b", a: 0.8, b: null },
      { group: "Day 5", series: 1, stack: "d5a", a: 0.7, b: 0.6 },
    ]);
  });

  it("gives nothing when either column is missing", () => {
    expect(pairedRows(perStack, ["viability_area", "live_frac_3d"])).toEqual([]);
  });

  it("averages the difference over stacks with both values", () => {
    const rows = pairedRows(perStack, ["viability_area", "viability_count_consensus"]);
    expect(meanDifference(rows)).toBeCloseTo(-0.075);
    expect(meanDifference([])).toBeNull();
  });
});

describe("counting regime", () => {
  it("names counting methods in the dictionary's words", () => {
    expect(methodWords("cc")).toBe("separate blobs");
    expect(methodWords("watershed")).toBe("blobs split");
    expect(methodWords("maxima")).toBe("bright peaks");
    expect(methodWords("")).toBe("—");
  });

  it("reads each stack's regime, in condition order", () => {
    expect(regimeRows(perStack, ["Day 1", "Day 5"]).map((r) => [r.stack, r.method, r.snr, r.crowding, r.spread])).toEqual([
      ["d1a", "cc", 12, 1.05, 0.05],
      ["d1b", "", 3, null, null],
      ["d5a", "watershed", 9.5, 1.4, 0.2],
    ]);
    expect(regimeRows({ ...perStack, columns: ["group", "stack"] })).toEqual([]);
  });
});

describe("2D shortcuts against 3D", () => {
  const table: Table = {
    columns: ["group", "stack", "live_frac_3d", "live_frac_mip", "live_frac_midplane", "live_frac_brightest"],
    rows: [
      ["Day 5", "a", 0.1, 0.4, 0.15, 0.2],
      ["Day 5", "b", 0.3, 0.6, 0.25, 0.4],
      ["Day 1", "c", 0.05, 0.1, null, 0.1],
    ],
    truncated: false,
  };

  it("lists each condition's mean live fraction by every readout the run has, 3D first, ± SEM", () => {
    const rows = shortcutRows(table, ["Day 1", "Day 5"]);
    expect(rows.map((r) => [r.label, r.sub, r.value])).toEqual([
      ["Live volume fraction (3D)", "Day 1", 0.05],
      ["Live coverage, 3D then projected", "Day 1", 0.1],
      ["Live fraction, middle slice", "Day 1", null],
      ["Live fraction, brightest slice", "Day 1", 0.1],
      ["Live volume fraction (3D)", "Day 5", 0.2],
      ["Live coverage, 3D then projected", "Day 5", 0.5],
      ["Live fraction, middle slice", "Day 5", 0.2],
      ["Live fraction, brightest slice", "Day 5", 0.30000000000000004],
    ]);
    const mip = rows[5]!;
    expect([mip.low, mip.high]).toEqual([0.4, 0.6]); // mean ± SEM: 0.5 ± 0.1
    expect(shortcutRows({ ...table, columns: ["group", "stack", "live_frac_mip"] })).toEqual([]);
  });

  it("says how far the flattened readout overstates the 3D one", () => {
    expect(shortcutVerdict(table)).toBe("Flattening overstates live coverage: the projection reads 2.67× the 3D live fraction on average (3 stacks).");
    expect(shortcutVerdict({ ...table, rows: [] })).toBe("");
  });
});

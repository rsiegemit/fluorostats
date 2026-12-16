import type { Table } from "@/api/types";
import { groupDifferences, meanDifference, methodWords, pairedRows, regimeRows, shortcutBias, shortcutRows, shortcutVerdict, stacksOnly, VIABILITY_SHORTCUTS } from "./viabilityModel";

const perStack: Table = {
  columns: ["group", "stack", "viability_area", "viability_count_consensus", "regime_snr", "regime_crowding", "regime_method", "viability_count_spread"],
  rows: [
    ["Day 5", "d5a", 0.7, 0.6, 9.5, 1.4, "watershed", 0.2],
    ["Day 1", "d1a", 0.9, 0.85, 12, 1.05, "cc", 0.05],
    ["Day 1", "d1b", 0.8, null, 3, null, "", null],
  ],
  truncated: false,
};

describe("an extra field kept out of the means (carry-over corr-r8 H2)", () => {
  it("feeds none of the counting or projection checks", () => {
    const t: Table = {
      columns: ["group", "stack", "role", "live_frac_3d", "live_frac_mip", "viability_area", "viability_count_consensus"],
      rows: [
        ["A", "s1", "primary", 0.4, 0.8, 0.5, 0.5],
        ["A", "x1", "aux", 0.1, 0.9, 0.1, 0.9],
      ],
      truncated: false,
    };
    expect(shortcutVerdict(t)).toContain("(1 stack)");
    expect(pairedRows(t, ["viability_area", "viability_count_consensus"]).length).toBe(1);
    expect(shortcutRows(t, ["A"]).find((r) => r.label.includes("3D"))?.value).toBe(0.4);
  });
});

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

  it("gives the gap per condition too (paper #7: 8.9 points on day 1, 24.4 on day 5)", () => {
    const rows = pairedRows(perStack, ["viability_area", "viability_count_consensus"], ["Day 1", "Day 5"]);
    const each = groupDifferences(rows);
    expect(each.map((g) => g.group)).toEqual(["Day 1", "Day 5"]);
    expect(each[0]!.diff).toBeCloseTo(-0.05);
    expect(each[1]!.diff).toBeCloseTo(-0.1);
    expect(groupDifferences([])).toEqual([]);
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

  it("gives the library's reason for each stack's counting, once when live and dead agree (r10 cells I-g)", () => {
    const table: Table = { ...perStack, columns: ["group", "stack", "role", "regime_method", "count_reason_live", "count_reason_dead"], rows: [
      ["A", "s1", "primary", "cc", "low noise, few touching cells", "low noise, few touching cells"],
      ["A", "s2", "primary", "watershed", "crowded", "sparse"],
      ["A", "s3", "primary", "cc", null, null],
    ] };
    expect(regimeRows(table).map((r) => r.reason)).toEqual(["low noise, few touching cells", "live: crowded; dead: sparse", ""]);
  });

  it("gives each stack's own reason for the method its images call for, not the run's mode said on every row (r11 M5)", () => {
    const mode = "every counting method run; the viability is their median";
    const table: Table = { ...perStack, columns: ["group", "stack", "role", "regime_method", "regime_reason", "count_reason_live", "count_reason_dead"], rows: [
      ["Day 1", "a", "primary", "cc", "defaulting to robust CC (SNR 6.1, crowding 1.20)", mode, mode],
      ["Day 5", "b", "primary", "cc", "low SNR (2.2) — CC is noise-robust", mode, mode],
      ["Day 5", "c", "primary", "cc", null, mode, mode],
    ] };
    expect(regimeRows(table).map((r) => r.reason)).toEqual(["defaulting to robust CC (SNR 6.1, crowding 1.20)", "low SNR (2.2) — CC is noise-robust", mode]);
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
    // and in each condition, in the run's order: Day 5 (4×, 2×) and Day 1 (2×)
    expect(shortcutVerdict(table, ["Day 1", "Day 5"])).toBe("Flattening overstates live coverage: the projection reads 2.67× the 3D live fraction on average (3 stacks): 2.00× in Day 1, 3.00× in Day 5.");
    expect(shortcutVerdict({ ...table, rows: table.rows.slice(0, 2) })).toBe("Flattening overstates live coverage: the projection reads 3.00× the 3D live fraction on average (2 stacks).");
    expect(shortcutVerdict({ ...table, rows: [] })).toBe("");
  });

  const viab: Table = {
    columns: ["group", "stack", "viability_3d", "viability_mip", "viability_midplane", "viability_brightest", "viability_mean_slices"],
    rows: [
      ["Day 1", "a", 0.5, 0.6, 0.45, 0.55, 0.5],
      ["Day 1", "b", 0.6, 0.6, 0.65, null, 0.62],
    ],
    truncated: false,
  };

  it("charts viability, live / (live + dead), by each reduction against 3D, the mean of slices included", () => {
    const rows = shortcutRows(viab, ["Day 1"], null, VIABILITY_SHORTCUTS);
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Viability (3D, voxelwise)", 0.55],
      ["Viability, 3D masks projected", 0.6],
      ["Viability, middle slice", 0.55],
      ["Viability, brightest slice", 0.55],
      ["Viability, mean of slices", 0.56],
    ]);
  });

  it("gives each reduction's bias against 3D in points, over the stacks with both", () => {
    expect(shortcutBias(viab, VIABILITY_SHORTCUTS)).toBe("Against 3D viability (55.0 %, 2 stacks): 3D masks projected +5.0 points, middle slice 0.0 points, brightest slice +5.0 points (1 stack), mean of slices +1.0 points.");
    expect(shortcutBias({ ...viab, rows: [] }, VIABILITY_SHORTCUTS)).toBe("");
  });

  it("gives each condition's 3D value beside the pooled one (carry-over cells M3)", () => {
    const two = { ...viab, rows: [...viab.rows, ["Day 5", "c", 0.9, 0.9, 0.9, 0.9, 0.9]] };
    expect(shortcutBias(two, VIABILITY_SHORTCUTS, ["Day 1", "Day 5"])).toMatch(/^Against 3D viability \(66\.7 %, 3 stacks; 55\.0 % in Day 1, 90\.0 % in Day 5\): /);
  });

  it("leaves single-plane images out of the 3D comparisons (carry-over walk M4)", () => {
    const t: Table = { columns: ["group", "n_z", "live_frac_3d"], rows: [["A", 1, 0.5], ["A", 12, 0.4]], truncated: false };
    expect(stacksOnly(t).rows).toEqual([["A", 12, 0.4]]);
    expect(stacksOnly({ ...t, columns: ["group", "x", "live_frac_3d"] }).rows).toHaveLength(2);
  });
});

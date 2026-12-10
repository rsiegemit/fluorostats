import type { Table } from "@/api/types";
import { DELTA_ZONES, effectRows, foldRows, meanForests, neededRows, significant, statisticRows } from "./statsRows";
import { deltaSize, deltaWords, parseContrasts } from "./summaryModel";

describe("Cliff's δ sizes", () => {
  it("names the size at the Romano thresholds 0.147, 0.33 and 0.474, either sign", () => {
    expect(deltaSize(0.146)).toBe("negligible");
    expect(deltaSize(0.147)).toBe("small");
    expect(deltaSize(-0.329)).toBe("small");
    expect(deltaSize(0.33)).toBe("medium");
    expect(deltaSize(-0.474)).toBe("large");
    expect(deltaSize(1)).toBe("large");
    expect(deltaWords(-0.5, "A", "B")).toBe("B tends higher (large)");
    expect(deltaWords(0.1, "A", "B")).toBe("no clear tendency");
  });

  it("shades the small, medium and large zones on both sides of 0, darker further out", () => {
    expect(DELTA_ZONES).toHaveLength(6);
    expect(DELTA_ZONES.filter((z) => z.from >= 0).map((z) => [z.from, z.to])).toEqual([
      [0.147, 0.33],
      [0.33, 0.474],
      [0.474, 1],
    ]);
    expect(DELTA_ZONES.find((z) => z.to === -0.147)!.from).toBe(-0.33);
    const opacities = DELTA_ZONES.filter((z) => z.from >= 0).map((z) => z.opacity);
    expect([...opacities].sort((a, b) => a - b)).toEqual(opacities);
  });
});

const contrasts: Table = {
  columns: ["metric", "window", "group_a", "group_b", "n_a", "n_b", "p", "q", "cliffs_delta", "test", "correction", "reason"],
  rows: [
    ["volume_fraction", "", "Control", "Treated", 4, 4, 0.03, 0.04, -1, "Mann-Whitney U, two-sided", "BH", ""],
    ["density_per_mm3", "", "Control", "Treated", 4, 4, 0.2, 0.3, 0.25, "Mann-Whitney U, two-sided", "BH", ""],
    ["n_domains", "", "Control", "Treated", 1, 4, null, null, null, "", "", "n<2"],
  ],
  truncated: false,
};

describe("effect-size rows", () => {
  it("marks q < 0.05 with a filled dot (shape, not colour) and the rest with an open dot, in words", () => {
    const rows = effectRows(parseContrasts(contrasts), []);
    expect(rows.map((r) => [r.label, r.value, r.mark])).toEqual([
      ["Volume fraction", -1, "filled"],
      ["Structures per mm³", 0.25, "hollow"],
      ["Structures found", null, "hollow"],
    ]);
    expect(rows[0]!.note).toBe("Treated tends higher (large), q = 0.04");
    expect(rows[2]!.note).toMatch(/^not tested: a condition has fewer than two samples/);
    expect(rows[0]!.sub).toBeUndefined(); // one pair: the chart's help names it
    expect(significant(0.05)).toBe(false);
  });

  it("names the pair on each row when several pairs were tested", () => {
    const t = { ...contrasts, rows: [...contrasts.rows, ["volume_fraction", "", "Control", "Mixed", 4, 4, 0.5, 0.6, 0, "", "", ""]] };
    expect(effectRows(parseContrasts(t), []).map((r) => r.sub)).toEqual(["Control vs Treated", "Control vs Treated", "Control vs Treated", "Control vs Mixed"]);
  });
});

describe("statistics tables as rows", () => {
  it("reads Scheirer-Ray-Hare H per measure and source, the interaction in words", () => {
    const t: Table = {
      columns: ["metric", "source", "df", "H", "p", "q", "n"],
      rows: [
        ["area_fraction", "group", 1, 11.3, 0.0008, 0.004, 16],
        ["area_fraction", "group:day", 1, 0.003, 0.96, 1, 16],
      ],
      truncated: false,
    };
    const rows = statisticRows(t, "srh");
    expect(rows.map((r) => [r.label, r.sub, r.value, r.mark])).toEqual([
      ["Area fraction", "by group", 11.3, "filled"],
      ["Area fraction", "group and day together (interaction)", 0.003, "hollow"],
    ]);
    expect(rows[0]!.note).toBe("p < 0.001, q = 0.004");
  });

  it("reads Stouffer's Z per measure and pair", () => {
    const t: Table = { columns: ["metric", "group_a", "group_b", "n_strata", "z", "p", "q"], rows: [["n_components", "C", "T", 2, 3.1, 0.002, 0.003]], truncated: false };
    expect(statisticRows(t, "stouffer")[0]).toMatchObject({ label: "Separate pieces", sub: "C vs T", value: 3.1, mark: "filled" });
  });

  it("reads the bootstrap fold change with its interval, the pair as second ÷ first", () => {
    const t: Table = {
      columns: ["metric", "group_a", "group_b", "n_a", "n_b", "fold_change_median", "ci_low", "ci_high", "n_boot", "ci"],
      rows: [["area_fraction", "Control", "Treated", 8, 8, 1.62, 1.38, 1.82, 500, 0.95]],
      truncated: false,
    };
    expect(foldRows(t)[0]).toMatchObject({ sub: "Treated ÷ Control", value: 1.62, low: 1.38, high: 1.82, note: "1.62× (95 % interval 1.38× to 1.82×)" });
  });

  it("splits the bootstrap means by measure, one row per group coloured by group", () => {
    const t: Table = {
      columns: ["metric", "group", "n", "mean", "ci_low", "ci_high"],
      rows: [
        ["a", "C", 8, 1, 0.9, 1.1],
        ["a", "T", 8, 2, 1.8, 2.2],
        ["b", "C", 8, 5, 4, 6],
      ],
      truncated: false,
    };
    const forests = meanForests(t);
    expect(forests.map((f) => [f.metric, f.rows.map((r) => [r.label, r.series, r.low, r.high])])).toEqual([
      ["a", [["C", 0, 0.9, 1.1], ["T", 1, 1.8, 2.2]]],
      ["b", [["C", 0, 4, 6]]],
    ]);
  });

  it("puts the samples needed on the axis, or an open dot at the largest size tried when none reached the target", () => {
    const rows = neededRows([
      { metric: "area_fraction", pair: "T vs C", pilot: "8 vs 8", pilots: [8, 8], needed: 5, target: 0.8, maxN: 12, minN: 3, powerAtMax: 1 },
      { metric: "day", pair: "T vs C", pilot: "8 vs 8", pilots: [8, 8], needed: null, target: 0.8, maxN: 12, minN: 3, powerAtMax: 0.045 },
    ]);
    expect(rows.map((r) => [r.value, r.mark, r.note])).toEqual([
      [5, "filled", "5 per group"],
      [12, "hollow", "more than 12 (power 5 % there)"],
    ]);
  });
});

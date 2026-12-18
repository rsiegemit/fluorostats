import type { Contrast, MetricSpec } from "./summaryModel";
import type { Table } from "@/api/types";
import { DELTA_ZONES, effectRows, foldRows, meanForests, neededRows, statisticRows, rowsVerdict, testsVerdict, welchEffects, welchForests, welchVerdict } from "./statsRows";
import { isClear } from "@/lib/format";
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
    // a clear test is never "tends": the words are the board's
    expect(deltaWords(0.78, "12 h", "4 h", 0.0095)).toBe("12 h higher (large), a clear difference");
    expect(deltaWords(-0.5, "A", "B", 0.2)).toBe("B tends higher (large)");
    expect(deltaWords(0, "A", "B", 0.01)).toBe("no clear tendency");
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
      ["Density per mm³", 0.25, "hollow"], // no analysis: not the domains word
      ["Structures found", null, "hollow"],
    ]);
    expect(rows[0]!.note).toBe("Treated higher (large), a clear difference, q = 0.04");
    expect(rows[2]!.note).toMatch(/^not tested: a condition has fewer than two samples/);
    expect(rows[0]!.sub).toBeUndefined(); // one pair: the chart's help names it
    expect(isClear(0.05)).toBe(false);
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
    expect(rows[0]!.note).toBe("p = 0.0008, q = 0.004");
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
    expect(foldRows(t)[0]).toMatchObject({ sub: "Treated ÷ Control", value: 1.62, low: 1.38, high: 1.82, note: "1.62× (95% interval 1.38× to 1.82×)" });
    // trailing zeros kept, so a fold and its interval share one precision (r13 corr L7)
    const round = { ...t, rows: [["area_fraction", "Control", "Treated", 8, 8, 1.0951, 0.97, 1.5, 500, 0.95]] };
    expect(foldRows(round)[0]!.note).toBe("1.10× (95% interval 0.970× to 1.50×)");
    // three significant figures each, as the table writes them (r14 paper L13)
    const sprout = { ...t, rows: [["area_fraction", "Control", "Treated", 8, 8, 0.7871, 0.5634, 1.3012, 500, 0.95]] };
    expect(foldRows(sprout)[0]!.note).toBe("0.787× (95% interval 0.563× to 1.30×)");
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
    const small = meanForests({ ...t, rows: [["a", "C", 4, 0.0035, 0.00312, 0.00391]] });
    expect(small[0]!.rows[0]!.note).toBe("n = 4; 0.00312 to 0.00391");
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

describe("the answer of a table's tests, first, in words", () => {
  const c = (metric: string, a: string, b: string, q: number | null, delta: number | null, stratum?: string): Contrast =>
    ({ metric, window: "", a, b, nA: 3, nB: 3, p: q, q, delta, test: "Mann-Whitney U, two-sided", correction: "", reason: q === null ? "n<2" : "", stratum }) as Contrast;
  const spec = (column: string, label: string) => ({ column, label, format: "number" }) as MetricSpec;
  // a measure of the table's own, no catalogue name ("Area" is one now, a 2D object's area, and would be said in lower case mid-sentence)
  const metrics = [spec("reach", "Reach"), spec("count", "Count")];

  it("names each clear difference in its table's order, with the table's own δ and q; and how many are not clear", () => {
    const tests = [c("reach", "1", "3", 0.043, -1), c("reach", "1", "5", 0.043, -1), c("reach", "3", "5", 0.3, -0.33), c("count", "1", "3", 0.6, 0.1)];
    expect(testsVerdict(tests, metrics)).toBe("Clear: Reach, 1 lower than 3 (Cliff's δ −1.00, q = 0.043); Reach, 1 lower than 5 (Cliff's δ −1.00, q = 0.043). Not clear: 2 other comparisons (q ≥ 0.05).");
    // the sign the sentence gives is the table's: Day 5 against Day 1 at −0.71 is "Day 5 lower than Day 1 (δ −0.71)"
    expect(testsVerdict([c("dead", "Day 5", "Day 1", 0.035, -0.71)], [spec("dead", "Dead coverage")])).toBe("Clear: Dead coverage, Day 5 lower than Day 1 (Cliff's δ −0.71, q = 0.035).");
  });

  it("says plainly when nothing is clear, with the closest test, and names a stratum", () => {
    expect(testsVerdict([c("reach", "A", "B", 0.2, 0.5, "day 14")], metrics)).toBe("No clear difference (every q ≥ 0.05; the closest: Reach · day 14, A higher than B, q = 0.2).");
    // pairs tied on the smallest q are counted (r15 quant walk N-L7)
    expect(testsVerdict([c("reach", "A", "B", 0.14, 0.5), c("reach", "C", "B", 0.14, 0.4), c("reach", "C", "A", 0.3, 0.1)], metrics)).toContain("the closest: 2 pairs at q = 0.14, e.g. Reach, A higher than B).");
    expect(testsVerdict([c("reach", "A", "B", null, null)], metrics)).toBe("No comparison could be tested.");
  });

  it("leads with the test across all groups when no single pair is clear but the groups differ (r9 S3)", () => {
    const pairs = [c("reach", "1", "3", 0.12, -1), c("reach", "1", "5", 0.12, -1), c("count", "1", "3", 0.6, 0.1)];
    const overall = [
      { metric: "reach", q: 0.004 },
      { metric: "count", q: 0.5 },
    ];
    expect(testsVerdict(pairs, metrics, false, overall)).toBe(
      "The groups differ overall in Reach (Kruskal–Wallis q = 0.004), but no single pair can be resolved (every pairwise q ≥ 0.05; the closest: 2 pairs at q = 0.12, e.g. Reach, 1 lower than 3).",
    );
    // two measures differ: named, with the largest q, as the board's headline words it (r13 walk-4 N5)
    expect(testsVerdict(pairs, metrics, false, [overall[0]!, { metric: "count", q: 0.029 }])).toMatch(/^The groups differ overall in Reach and Count \(Kruskal–Wallis, largest q = 0\.029\), but/);
    // nothing differs overall either: said as before, the across-groups test named once
    expect(testsVerdict(pairs, metrics, false, [{ metric: "reach", q: 0.2 }])).toBe("No clear difference (every q ≥ 0.05; the closest: 2 pairs at q = 0.12, e.g. Reach, 1 lower than 3). Kruskal–Wallis across all groups: none clear.");
  });

  it("adds the test across all groups after the clear pairs", () => {
    const tests = [c("reach", "1", "3", 0.043, -1)];
    expect(testsVerdict(tests, metrics, false, [{ metric: "reach", q: 0.01 }, { metric: "count", q: 0.3 }])).toBe("Clear: Reach, 1 lower than 3 (Cliff's δ −1.00, q = 0.043). Kruskal–Wallis across all groups: clear in Reach (q = 0.01).");
  });

  it("names a user's column as it is shown, and a catalogue measure in prose (r15 paper RG2)", () => {
    const own: MetricSpec[] = [{ column: "fluorostats", label: "Fluorostats", format: "number", help: "" }];
    const tests = [c("fluorostats", "1", "3", 0.043, -1)];
    expect(testsVerdict(tests, own, false, [{ metric: "fluorostats", q: 0.0048 }])).toContain("Kruskal–Wallis across all groups: clear in Fluorostats (q = 0.0048).");
    expect(testsVerdict([c("fluorostats", "1", "3", 0.12, -1)], own, false, [{ metric: "fluorostats", q: 0.0048 }])).toMatch(/^The groups differ overall in Fluorostats \(/);
    const known: MetricSpec[] = [{ column: "volume_fraction", label: "Volume fraction", format: "percent", help: "" }];
    expect(testsVerdict([c("volume_fraction", "1", "3", 0.043, -1)], known, false, [{ metric: "volume_fraction", q: 0.01 }])).toContain("clear in volume fraction (q = 0.01)");
  });
});

describe("the answer of a two-factor, pooled or bootstrap table, first", () => {
  it("names the clear rows, or says none is clear", () => {
    const rows = [
      { key: "a", label: "Volume fraction", sub: "by day", value: 44, mark: "filled" as const, note: "" },
      { key: "b", label: "Volume fraction", sub: "material and day together (interaction)", value: 1, mark: "hollow" as const, note: "" },
    ];
    expect(rowsVerdict(rows, "q")).toBe("Clear (q < 0.05): Volume fraction by day. Not clear: 1 other.");
    expect(rowsVerdict(rows.slice(1), "q")).toBe("None is clear (q ≥ 0.05 for every row).");
    const folds = [
      { key: "f", label: "Area", sub: "3 ÷ 1", value: 2.25, low: 1.77, high: 3.08, note: "" },
      { key: "g", label: "Area", sub: "5 ÷ 1", value: 1.1, low: 0.9, high: 1.3, note: "" },
    ];
    expect(rowsVerdict(folds, "interval", 1)).toBe("Clear (95% interval leaves out 1): Area 3 ÷ 1. Not clear: 1 other.");
    expect(rowsVerdict([], "q")).toBe("");
  });
});

describe("Welch's t-test as the difference of the means", () => {
  const table: Table = {
    columns: ["metric", "group_a", "group_b", "n_a", "n_b", "statistic", "p", "q", "cliffs_delta", "test", "correction", "reason", "mean_difference", "ci_low", "ci_high", "df"],
    rows: [
      ["area_fraction", "Control", "Treated", 4, 4, -5.2, 0.002, 0.004, -1, "Welch", "BH", null, -0.21, -0.31, -0.11, 5.6],
      ["n_objects", "Control", "Treated", 4, 1, null, null, null, null, "Welch", "BH", "n<2", null, null, null, null],
    ],
    truncated: false,
  };

  it("reads each pair treated against control, its difference, interval and t negated with it", () => {
    const [area, count] = welchEffects(table, ["Control", "Treated"], "Control");
    expect(area).toMatchObject({ a: "Treated", b: "Control", difference: 0.21, low: 0.11, high: 0.31, t: 5.2, df: 5.6, q: 0.004 });
    expect(count).toMatchObject({ a: "Treated", b: "Control", difference: null, reason: "n<2" });
    // a pair already written treated first stays as it is
    expect(welchEffects(table, ["Treated", "Control"])[0]).toMatchObject({ a: "Control", difference: -0.21 });
  });

  it("charts each measure's difference with its interval and answers in the measure's own units", () => {
    const effects = welchEffects(table, [], "Control");
    const [forest] = welchForests(effects);
    expect(forest!.rows[0]).toMatchObject({ label: "Treated − Control", value: 0.21, low: 0.11, high: 0.31, mark: "filled" });
    expect(forest!.rows[0]!.note).toBe("q = 0.004; t = 5.20, df = 5.60");
    // a share in percentage points
    expect(welchVerdict(effects)).toBe("Area fraction: means differ by Treated − Control 21.0 percentage points (95% CI 11.0 to 31.0 percentage points), t = 5.20, df = 5.60, q = 0.004.");
    expect(welchVerdict([{ ...effects[0]!, q: 0.2 }])).toMatch(/^No clear difference of the means \(every q ≥ 0\.05; the closest: Area fraction/);
    expect(welchVerdict([effects[1]!])).toBe("No pair could be tested.");
  });
});

describe("a test chosen after the run (r8 cells N7)", () => {
  it("is never called a finding: its q is its p, and it is said to be a lead", () => {
    const one: Contrast = { metric: "dead_cov", window: "", a: "Day 1", b: "Day 5", nA: 7, nB: 6, p: 0.035, q: 0.035, delta: 0.71, test: "", correction: "", reason: "" };
    const text = testsVerdict([one], [], true);
    expect(text).toMatch(/^Below q 0\.05: /);
    expect(text).toContain("This is a single test chosen after the run, outside its own tests, so its q is its p: read it as a lead to confirm, not as a finding.");
    expect(testsVerdict([one], [])).toMatch(/^Clear: /);
    expect(effectRows([{ ...one, afterRun: true }], [])[0]!.note).toBe("Day 1 higher (large), q below 0.05 in a test chosen after the run, q = 0.035");
  });

  it("says on the Tests chart that a measure was tested separately, as its table row does (r14 walk-3 R13-10)", () => {
    const one: Contrast = { metric: "dead_cov", window: "", a: "Day 1", b: "Day 5", nA: 7, nB: 6, p: 0.035, q: 0.035, delta: 0.71, test: "", correction: "", reason: "", family: "secondary" };
    expect(effectRows([one], [])[0]!.note).toMatch(/q = 0\.035 · tested separately$/);
    expect(effectRows([{ ...one, family: "main" }], [])[0]!.note).not.toMatch(/separately/);
  });

  it("says when the run made that very test itself, in its family of its own (r13 walk-3 L-e)", () => {
    const one: Contrast = { metric: "dead_cov", window: "", a: "Day 1", b: "Day 5", nA: 7, nB: 6, p: 0.035, q: 0.035, delta: 0.71, test: "", correction: "", reason: "" };
    const own: Contrast = { ...one, a: "Day 5", b: "Day 1", delta: -0.71, family: "secondary" };
    const text = testsVerdict([one], [], true, [], [own]);
    expect(text).toContain("The run tested it itself (tested separately), with the same p: this repeats that test.");
    expect(text).not.toContain("outside its own tests");
    // another p (a filtered table): a test of its own, said so as before
    expect(testsVerdict([one], [], true, [], [{ ...own, p: 0.2 }])).toContain("outside its own tests");
  });

  const t = (metric: string, window: string, p: number | null, q: number | null): Contrast => ({ metric, window, a: "B", b: "A", nA: 3, nB: 3, p, q, delta: 1, test: "", correction: "", reason: p === null ? "depths differ" : "" });

  it("counts the correction family from the whole table, and names those it leaves out of the answer (r14 walk-6 N3)", () => {
    const table = [t("auc", "0_100um", 0.1, 0.15), t("auc", "0_200um", 1, 1), t("auc", "full", 0.1, 0.15)];
    const text = testsVerdict(table.slice(0, 2), [], true, [], [], table);
    expect(text).toContain("These 3 tests were chosen after the run, outside its own tests, so q is corrected across these 3 only (1 of them, a full depth over stacks of different depths, is not read here)");
    expect(text).not.toContain("these 2");
    // nothing left out: as before
    expect(testsVerdict(table.slice(0, 2), [], true)).toContain("q is corrected across these 2 only:");
  });

  it("never says no comparison could be tested above tested rows it leaves out (r14 walk-6 N2)", () => {
    const table = [t("auc", "full", 0.001, 0.003), t("auc", "full", null, null)];
    expect(testsVerdict([], [], true, [], [], table)).toBe("None of these is answered here: full-depth values do not compare across stacks of different depths (see the table).");
    expect(testsVerdict([], [], true, [], [], [table[1]!])).toBe("No comparison could be tested.");
  });
});

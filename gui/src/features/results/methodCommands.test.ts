import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { trendNumbers } from "./TrendSection";
import { meanText } from "./board/dotScales";
import { anyInterval, conditionScores, conditionScoreRows, noIntervalNote, seriesVerdict, pooledText, summaryNoInterval } from "./scoreSeries";
import { estimateText } from "./estimates";
import { agreementRows, agreementVerdict, biasRows, blandAltmanGroups, concordanceRows, correlationRows, rankingRows, rankingTable, rankingVerdict, ratioVerdict } from "./agreementModel";
import { apRows, objectCounts, pairedRows, pairedVerdict, scoreRows, summaryScoreRows, apByCondition, batchVerdict, isBatch, pairingNote, validationVerdict } from "./scoringModel";
import { censoredNote, censoredSamples, trendHeadline, trendMeans, trendText, trendVerdict, trends, trendMeansText } from "./trendModel";

const table = (columns: string[], rows: (string | number | null)[][]): Table => ({ columns, rows, total_rows: rows.length, truncated: false }) as unknown as Table;

describe("censoredSamples", () => {
  it("counts the samples whose λ lies beyond the stack when λ was tested, extra fields aside", () => {
    const t = table(["group", "role", "lambda_um", "lambda_censored"], [["A", "primary", null, "above"], ["A", "aux", null, "above"], ["B", "primary", 20, ""], ["B", "primary", null, "below"]]);
    expect(censoredSamples(t, ["lambda_um", "auc_normalized_0_100um"])).toBe(1);
    expect(censoredSamples(t, ["auc_normalized_0_100um"])).toBe(0);
    expect(censoredSamples(t, undefined)).toBe(0);
    expect(censoredSamples(table(["lambda_um"], [[1]]), ["lambda_um"])).toBe(0);
    expect(censoredNote(1)).toMatch(/^In 1 sample of the table, λ lies beyond the depths sampled \(right-censored\), so it has no λ/);
    expect(censoredNote(3)).toContain("In 3 samples of the table, λ lies beyond the depths sampled (right-censored), so they have no λ");
  });
  it("says λ was not tested as a trend when its row says why, never that its tests rest on the measured samples", () => {
    const note = censoredNote(15, "values in 2 of the 4 ordered groups: not a trend");
    expect(note).toBe(
      "λ lies beyond the depths sampled in 15 samples of the table (right-censored), and λ was not tested as a trend (values in 2 of the 4 ordered groups: not a trend). Compare the AUC, which is not censored.",
    );
  });
});

describe("pairingNote", () => {
  it("names the pairs guessed from their order and the images left with no partner, and says nothing when all paired by name", () => {
    const t = table(["condition", "pred", "truth", "paired_by"], [["A", "a.tif", "mask.tif", "position"], ["A", "s 1.tif", "s 1_labels.tif", "stem"]]);
    expect(pairingNote(t, { pred: ["sample 1.tif"], truth: ["sample 3_labels.tif"] })).toBe(
      "Paired by their order in the folder, as their names say nothing: a.tif with mask.tif. Not scored, with no ground truth: sample 1.tif. Ground truths with no segmentation: sample 3_labels.tif.",
    );
    expect(pairingNote(table(["pred", "truth", "paired_by"], [["a", "a_mask", "name"]]), { pred: [], truth: [] })).toBe("");
    expect(pairingNote(table(["pred", "truth"], [["a", "a_mask"]]), undefined)).toBe("");
  });
});

const AGREEMENT = table(
  "subset method_a method_b n bias bias_ci_low bias_ci_high loa_lower loa_lower_ci_low loa_lower_ci_high loa_upper loa_upper_ci_low loa_upper_ci_high ccc ccc_ci_low ccc_ci_high icc icc_ci_low icc_ci_high pearson spearman".split(" "),
  [
    ["all rows", "auto", "manual", 30, -0.25, -0.5, 0.004, -1.58, -2.02, -1.14, 1.08, 0.64, 1.52, 0.91, 0.82, 0.95, 0.91, 0.81, 0.96, 0.93, 0.9],
    ["A", "auto", "manual", 1, 0.2, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  ],
);

describe("agreement", () => {
  it("reads each subset's estimates with their intervals", () => {
    const [all, a] = agreementRows(AGREEMENT);
    expect(all).toMatchObject({ subset: "All samples", a: "auto", b: "manual", n: 30 });
    expect(all!.bias).toEqual({ value: -0.25, low: -0.5, high: 0.004 });
    expect(all!.upper).toEqual({ value: 1.08, low: 0.64, high: 1.52 });
    expect(a!.ccc).toEqual({ value: null, low: null, high: null });
  });

  it("answers in words: a bias is clear only when its interval leaves out 0", () => {
    const [all] = agreementRows(AGREEMENT);
    expect(agreementVerdict(all, "Auto count", "Manual count")).toBe(
      "No clear bias between Auto count and Manual count (bias −0.250, 95% CI −0.500 to 0.00400). For about 95% of samples, the two values differ by −1.58 to 1.08 (limits of agreement, n = 30).",
    );
    const shifted = { ...all!, bias: { value: -0.25, low: -0.5, high: -0.01 } };
    expect(agreementVerdict(shifted, "Auto count", "Manual count")).toMatch(/^Auto count reads lower than Manual count on average \(bias −0\.250, 95% CI −0\.500 to −0\.0100\)\./);
    expect(agreementVerdict(undefined, "a", "b")).toBe("Too few samples to measure how the two methods agree.");
  });

  it("charts each subset's bias with its limits of agreement as the whisker, and both correlations", () => {
    const bias = biasRows(agreementRows(AGREEMENT));
    expect(bias[0]).toMatchObject({ label: "All samples", value: -0.25, low: -1.58, high: 1.08, note: "bias −0.250, limits −1.58 to 1.08" });
    expect(bias[1]).toMatchObject({ value: 0.2, low: null, high: null, note: "bias 0.200, too few samples for limits" });
    const r = correlationRows(agreementRows(AGREEMENT));
    expect(r.map((x) => [x.label, x.sub, x.value])).toEqual([
      ["All samples", "Pearson r", 0.93],
      ["All samples", "Spearman ρ", 0.9],
      ["A", "Pearson r", null],
      ["A", "Spearman ρ", null],
    ]);
    expect(r[2]!.note).toBe("too few samples");
  });

  it("writes an estimate with its interval, or a dash", () => {
    expect(estimateText({ value: 0.91, low: 0.82, high: 0.95 })).toBe("0.910 (0.820 to 0.950)");
    expect(estimateText({ value: 0.2, low: null, high: null })).toBe("0.200");
    expect(estimateText({ value: null, low: null, high: null })).toBe("—");
    // Regression (paper-r10 supp 3): a small bound read "to 0"; three significant figures below 0.1
    expect(estimateText({ value: -0.0057, low: -0.0114, high: 0.00034 })).toBe("−0.00570 (−0.0114 to 0.000340)");
    expect(estimateText({ value: 0.032, low: 0.0004, high: 0.064 })).toBe("0.0320 (0.000400 to 0.0640)");
    expect(estimateText({ value: 0, low: -0.5, high: 0.5 })).toBe("0 (−0.500 to 0.500)");
    expect(estimateText({ value: 0, low: -0.0001, high: 0.0001 })).toBe("0 (−0.000100 to 0.000100)");
  });

  it("charts CCC per subset with its interval, and says when a subset has too few samples", () => {
    const rows = concordanceRows(agreementRows(AGREEMENT), "ccc");
    expect(rows[0]).toMatchObject({ label: "All samples", value: 0.91, low: 0.82, high: 0.95 });
    expect(rows[1]).toMatchObject({ value: null, note: "too few samples" });
  });

  it("groups the Bland-Altman points by subset in their order, leaving out incomplete rows", () => {
    const points = table(["subset", "a", "b", "mean", "difference"], [
      ["B", 1, 2, 1.5, -1],
      ["A", 3, 3, 3, 0],
      ["B", 4, null, null, null],
    ]);
    const groups = blandAltmanGroups(points);
    expect(groups.map((g) => [g.name, g.series, g.points.length])).toEqual([["B", 0, 1], ["A", 1, 1]]);
    expect(groups[0]!.points[0]).toEqual({ x: 1.5, y: -1, label: "Sample 1" });
  });
});

describe("validation", () => {
  const scores = table("pred truth iou_threshold dice f1 precision recall mean_iou tp fp fn n_pred n_gt mAP".split(" "), [["p.tif", "t.tif", 0.5, 0.95, 0.8, 1, 2 / 3, 0.9, 2, 0, 1, 2, 3, 0.6]]);

  it("lists every score from 0 to 1 and the object counts", () => {
    const rows = scoreRows(scores);
    expect(rows.map((r) => r.key)).toEqual(["dice", "f1", "precision", "recall", "mean_iou", "mAP"]);
    expect(rows[1]).toMatchObject({ label: "F1 (objects found)", value: 0.8, note: "0.800" });
    expect(objectCounts(scores)).toEqual({ tp: 2, fp: 0, fn: 1, iou: 0.5 });
    expect(scoreRows(table(scores.columns, []))).toEqual([]);
    expect(objectCounts(table(scores.columns, []))).toEqual({ tp: null, fp: null, fn: null, iou: null });
  });

  it("says what was found first, in words", () => {
    expect(validationVerdict(scores)).toBe("Found 2 of 3 true objects, with 0 extra (F1 0.800, Dice 0.950 at an overlap of 0.5).");
    expect(validationVerdict(table(scores.columns, []))).toBe("");
    expect(isBatch(scores)).toBe(false);
  });

  const SUMMARY = table("condition measure n_images mean ci_low ci_high ci n_boot seed".split(" "), [
    ["all", "dice", 4, 0.9, 0.85, 0.95, 0.95, 5000, 0],
    ["all", "f1", 4, 0.896, 0.872, 0.915, 0.95, 5000, 0],
    ["A", "f1", 2, 0.8, 0.7, 0.9, 0.95, 5000, 0],
    ["B", "f1", 2, 1, 1, 1, 0.95, 5000, 0],
  ]);

  it("gives a whole folder's mean scores with their intervals, overall and by condition", () => {
    expect(batchVerdict(SUMMARY, 0.5)).toBe("F1 0.896 (95% CI 0.872 to 0.915) over 4 images at an overlap of 0.5; Dice 0.900 (0.850 to 0.950).");
    expect(batchVerdict(table(SUMMARY.columns, []), 0.5)).toBe("");
    // one image is one image, never "1 images" (design r5 R5-3)
    const one = table(SUMMARY.columns, SUMMARY.rows.map((r) => SUMMARY.columns.map((c, i) => (c === "n_images" ? 1 : r[i]) as string | number | null)));
    expect(batchVerdict(one, 0.5)).toContain(" over 1 image at ");
    // too few images for an interval: the table's reason, never an empty interval
    const few = table("condition measure n_images mean ci_low ci_high ci_note".split(" "), [
      ["all", "dice", 3, 0.9, null, null, "no interval: fewer than 5 images"],
      ["all", "f1", 3, 0.8, null, null, "no interval: fewer than 5 images"],
    ]);
    expect(batchVerdict(few, 0.5)).toBe("F1 0.800 (no interval: fewer than 5 images) over 3 images at an overlap of 0.5; Dice 0.900 (no interval: fewer than 5 images).");
    // why there is no interval is said once under the chart, never on every row (r15 quant walk S11)
    expect(summaryScoreRows(few)[1]!.note).toBe("0.800, n = 3");
    expect(summaryNoInterval(few)).toBe("No score has an interval: fewer than 5 images.");
    expect(summaryNoInterval(SERIES)).toBe("6 of the 8 scores have no interval: fewer than 5 images.");
    expect(summaryNoInterval(SUMMARY)).toBe("");
    expect([anyInterval(summaryScoreRows(few)), anyInterval(summaryScoreRows(SUMMARY))]).toEqual([false, true]);
    expect(batchVerdict(table("condition measure n_images mean ci_low ci_high".split(" "), [["all", "f1", 3, 0.8, null, null]]), 0.5)).toContain("(95% CI —)");
    const rows = summaryScoreRows(SUMMARY);
    expect(rows.map((r) => [r.label, r.sub ?? null, r.value, r.low, r.high])).toEqual([
      ["Dice (foreground overlap)", "All images", 0.9, 0.85, 0.95],
      ["F1 (objects found)", "All images", 0.896, 0.872, 0.915],
      ["F1 (objects found)", "A", 0.8, 0.7, 0.9],
      ["F1 (objects found)", "B", 1, 1, 1],
    ]);
    expect(isBatch(table(["condition", "pred", "f1"], []))).toBe(true);
  });

  // a series of conditions (four overlap levels), listed out of order in the table
  const SERIES = table("condition measure n_images mean ci_low ci_high ci_note".split(" "), [
    ["all", "f1", 8, 0.5, 0.3, 0.7, ""],
    ["all", "dice", 8, 0.6, 0.5, 0.7, ""],
    ["Level 3", "f1", 2, 0.151, null, null, "no interval: fewer than 5 images"],
    ["Level 1", "f1", 2, 0.883, null, null, "no interval: fewer than 5 images"],
    ["Level 1", "dice", 2, 0.9, null, null, "no interval: fewer than 5 images"],
    ["Level 2", "f1", 2, 0.4, null, null, "no interval: fewer than 5 images"],
    ["Level 2", "dice", 2, 0.7, null, null, "no interval: fewer than 5 images"],
    ["Level 3", "dice", 2, 0.5, null, null, "no interval: fewer than 5 images"],
  ]);

  it("leads a scored series with each condition's F1 in the conditions' order, never the pooled F1", () => {
    const scores = conditionScores(SERIES, ["Level 1", "Level 2", "Level 3"]);
    expect(scores.map((c) => [c.condition, c.f1.value, c.dice.value, c.n])).toEqual([
      ["Level 1", 0.883, 0.9, 2],
      ["Level 2", 0.4, 0.7, 2],
      ["Level 3", 0.151, 0.5, 2],
    ]);
    // with no order known, the table's own order
    expect(conditionScores(SERIES).map((c) => c.condition)).toEqual(["Level 3", "Level 1", "Level 2"]);
    // a single folder has no conditions to lead with
    expect(conditionScores({ ...SUMMARY, rows: SUMMARY.rows.slice(0, 2) })).toEqual([]);
    const verdict = seriesVerdict(scores, 0.5);
    expect(verdict).toBe("F1 by condition, in order, at an overlap of 0.5: Level 1 0.883, Level 2 0.400 and Level 3 0.151. F1 falls at every step, from 0.883 (Level 1) to 0.151 (Level 3); this describes the scores and is not a test of a trend.");
    expect(verdict).not.toMatch(/0\.500/);
    // no direction is claimed when the scores go up and down
    const zigzag = conditionScores(SERIES, ["Level 2", "Level 1", "Level 3"]);
    expect(seriesVerdict(zigzag, 0.5)).not.toMatch(/falls|rises/);
    // two conditions are one step, not a series: no direction; every score to three decimals, a perfect one too
    const two = conditionScores({ ...SERIES, rows: SERIES.rows.filter((r) => r[0] !== "Level 3").map((r) => (r[0] === "Level 1" && r[1] === "f1" ? ["Level 1", "f1", 2, 1, null, null, ""] : r)) }, ["Level 1", "Level 2"]);
    expect(seriesVerdict(two, 0.5)).toBe("F1 by condition, in order, at an overlap of 0.5: Level 1 1.000 and Level 2 0.400.");
    expect(conditionScoreRows(two, "f1", [], null)[0]!.note).toBe("1.000, n = 2");
    const rows = conditionScoreRows(scores, "f1", ["Level 1", "Level 2", "Level 3"], null);
    expect(rows.map((r) => [r.label, r.value, r.series])).toEqual([
      ["Level 1", 0.883, 0],
      ["Level 2", 0.4, 1],
      ["Level 3", 0.151, 2],
    ]);
    // why there is no interval is said once under the chart, never on every row (r13 walk-4)
    expect(rows[0]!.note).toBe("0.883, n = 2");
    expect(noIntervalNote(scores)).toBe("No interval for any condition: fewer than 5 images.");
    expect(noIntervalNote(scores.map((c) => (c.condition === "Level 2" ? c : { ...c, why: "" })))).toBe("No interval for Level 2: fewer than 5 images.");
    expect(noIntervalNote(scores.map((c) => ({ ...c, why: "" })))).toBe("");
    // an ordered series is drawn along the board's ramp, so each condition keeps the board's colour (r13 walk-4 N3)
    const ramp = (names: readonly string[]) => names.map((_, i) => `#00000${i}`);
    expect(conditionScoreRows(scores, "f1", ["Level 1", "Level 2", "Level 3"], null, ramp).map((r) => r.color)).toEqual(["#000000", "#000001", "#000002"]);
    const unordered = conditionScores({ ...SERIES, rows: SERIES.rows.map((r) => [String(r[0]).replace("Level 1", "Gel").replace("Level 2", "Foam").replace("Level 3", "Mesh"), ...r.slice(1)]) }, ["Gel", "Foam", "Mesh"]);
    expect(conditionScoreRows(unordered, "f1", ["Gel", "Foam", "Mesh"], null, ramp).map((r) => r.color)).toEqual([undefined, undefined, undefined]);
    expect(pooledText(SERIES, 0.5)).toBe("Over every image together: F1 0.500 (95% CI 0.300 to 0.700) over 8 images at an overlap of 0.5; Dice 0.600 (0.500 to 0.700).");
  });

  it("averages each condition's average precision at each overlap", () => {
    const ap = table("condition pred truth iou_threshold ap".split(" "), [
      ["A", "a", "a", 0.5, 1],
      ["A", "b", "b", 0.5, 0.5],
      ["B", "c", "c", 0.5, 0.2],
      ["A", "a", "a", 0.9, 0],
    ]);
    expect(apByCondition(ap).map((r) => [r.label, r.sub, r.value])).toEqual([
      ["IoU 0.50", "A", 0.75],
      ["IoU 0.50", "B", 0.2],
      ["IoU 0.90", "A", 0],
    ]);
  });

  it("compares two segmentations image by image, calling a difference clear only when its interval leaves out 0", () => {
    const paired = table("measure n_images mean mean_other mean_difference ci_low ci_high p_value test".split(" "), [
      ["f1", 4, 1, 0.8, 0.2, 0.1, 0.3, 0.125, "Wilcoxon signed-rank"],
      ["dice", 4, 0.9, 0.9, 0, -0.01, 0.01, 1, "Wilcoxon signed-rank"],
    ]);
    expect(pairedRows(paired).map((r) => [r.label, r.value, r.low, r.high])).toEqual([
      ["F1 (objects found)", 0.2, 0.1, 0.3],
      ["Dice (foreground overlap)", 0, -0.01, 0.01],
    ]);
    expect(pairedVerdict(paired)).toBe("F1 is higher here than in the other segmentation, by 0.200 (95% CI 0.100 to 0.300; Wilcoxon p = 0.13, n = 4 images).");
    // the other segmentation by its name, when known
    expect(pairedVerdict(paired, "Nuclei · Triangle")).toBe("F1 is higher here than in Nuclei · Triangle, by 0.200 (95% CI 0.100 to 0.300; Wilcoxon p = 0.13, n = 4 images).");
    expect(pairedVerdict({ ...paired, rows: [paired.rows[1]!] }, "Nuclei · Triangle")).toContain("No clear difference in Dice from Nuclei · Triangle (");
    expect(pairedVerdict({ ...paired, rows: [paired.rows[1]!] })).toBe("No clear difference in Dice from the other segmentation (0, 95% CI −0.0100 to 0.0100; Wilcoxon p = 1, n = 4 images).");
    expect(pairedVerdict(table(paired.columns, []))).toBe("");
  });

  it("charts average precision at each overlap", () => {
    const rows = apRows(table(["iou_threshold", "ap"], [[0.5, 1], [0.55, null]]));
    expect(rows.map((r) => [r.label, r.value, r.note])).toEqual([["IoU 0.50", 1, "1"], ["IoU 0.55", null, "—"]]);
  });
});

describe("trend", () => {
  const SPEARMAN = "Spearman rank correlation with the group order, two-sided";
  const JT = "Jonckheere-Terpstra, two-sided (normal approximation, tie-corrected)";
  const cols = "metric order n n_groups statistic z p q test correction reason".split(" ");

  it("pairs each measure's two tests into one trend, in words", () => {
    const t = table(cols, [
      ["auc", "4h < 12h", 20, 2, 0.91, null, 0.0001, 0.0002, SPEARMAN, "BH", null],
      ["auc", "4h < 12h", 20, 2, 120, 3.2, 0.0012, 0.0024, JT, "BH", null],
      ["flat", "4h < 12h", 4, 2, null, null, null, null, SPEARMAN, "BH", "every value is the same"],
      ["flat", "4h < 12h", 4, 2, 2, null, null, null, JT, "BH", "every value is the same"],
    ]);
    const [auc, flat] = trends(t);
    expect(auc).toMatchObject({ metric: "auc", order: "4h < 12h", n: 20, rho: 0.91, rhoP: 0.0001, rhoQ: 0.0002, j: 120, z: 3.2, jtP: 0.0012, jtQ: 0.0024 });
    expect(trendText(auc!)).toBe("Spearman ρ +0.91, p = 0.0001; Jonckheere–Terpstra J 120 (z 3.20), p = 0.0012; n = 20");
    // a whole z at the two decimals of every other, never "J 18 (z 1)" beside "z 1.22" (r15 ood L3)
    expect(trendText({ ...auc!, j: 18, z: 1 })).toMatch(/J 18 \(z 1\.00\)/);
    expect(trendText({ ...auc!, z: -1.5 })).toMatch(/\(z −1\.50\)/);
    expect(trendText({ ...auc!, z: null })).toMatch(/\(z —\)/);
    expect(trendText(flat!)).toBe("Not tested: every value is the same");
    expect(trendText({ ...flat!, reason: "" })).toBe("Not tested");
    // one colon to a caption: the reason's own ": not a trend" reads as a comma (r15 corr N3)
    expect(trendText({ ...flat!, reason: "values in 2 of the 4 ordered groups: not a trend" })).toBe("Not tested: values in 2 of the 4 ordered groups, not a trend");
  });

  it("answers in one line, calling a trend clear only when the ordered-trend test's q is below 0.05", () => {
    const base = { metric: "density", order: "", n: 12, rho: 0.79, rhoP: 0.002, rhoQ: 0.004, j: 54, z: 2.85, jtP: 0.004, jtQ: 0.009, reason: "" };
    expect(trendVerdict(base, "Structures per mm³")).toBe("Structures per mm³ rises along the order: a clear trend (Jonckheere–Terpstra q = 0.009, Spearman ρ +0.79, q = 0.004, n = 12).");
    expect(trendVerdict({ ...base, rho: -0.79, z: -2.85 }, "Structures per mm³")).toMatch(/^Structures per mm³ falls along the order: a clear trend/);
    expect(trendVerdict({ ...base, jtQ: 0.2 }, "Structures per mm³")).toBe("No clear trend in structures per mm³ along the order (Jonckheere–Terpstra q = 0.2, Spearman ρ +0.79, q = 0.004, n = 12).");
    // r16 cells RG2: a user's own column keeps its case in the sentence
    expect(trendVerdict({ ...base, metric: "Fluorostats", jtQ: 0.2 }, "Fluorostats")).toMatch(/^No clear trend in Fluorostats along the order/);
    const own = { ...base, metric: "Fluorostats", order: "a < b < c < d", nGroups: 4, missing: [], jtQ: 0.001, rhoQ: 0.001 };
    expect(trendHeadline([own, { ...own, metric: "Other" }], (m) => m)).toMatch(/^Clear rising trend in Fluorostats \(/);
    expect(trendVerdict({ ...base, jtQ: null, jtP: null }, "AUC")).toMatch(/^AUC rises along the order: a clear trend \(Spearman q = 0\.004/);
    expect(trendVerdict({ ...base, rhoP: null, jtP: null, reason: "n<2" }, "AUC")).toBe("AUC: not tested (n<2).");
  });

  it("never calls a trend clear when its tests covered fewer than three groups or left groups of the order out", () => {
    const t = table("metric order n n_groups statistic z p q test correction reason".split(" "), [
      ["lambda_um", "4 h < 12 h", 10, 2, 0.8, null, 0.007, 0.014, "Spearman", "BH", null],
      ["lambda_um", "4 h < 12 h", 10, 2, 21, 2.5, 0.007, 0.014, "Jonckheere-Terpstra", "BH", null],
    ]);
    const [lam] = trends(t, ["4 h", "12 h", "24 h", "72 h"]);
    expect(lam).toMatchObject({ nGroups: 2, missing: ["24 h", "72 h"] });
    expect(trendVerdict(lam!, "Penetration constant λ")).toBe(
      "Penetration constant λ: no trend along the whole order can be read. The tests covered 2 of the 4 groups (4 h, 12 h); 24 h, 72 h had no value (λ beyond the depths sampled, right-censored, or no accepted fit), so they were left out, fewer than the 3 a trend needs (Jonckheere–Terpstra q = 0.014, Spearman ρ +0.80, q = 0.014, n = 10).",
    );
    expect(trendHeadline([lam!, { ...lam!, metric: "auc", rho: 0.1, jtQ: 0.5, rhoQ: 0.5, nGroups: 4, missing: [], order: "4 h < 12 h < 24 h < 72 h" }], (m) => m)).toBe("No clear trend in the 1 measure read as a trend; the strongest is auc (Jonckheere–Terpstra q = 0.5; ρ +0.10, q = 0.5). lambda_um is not tested as a trend: its tests covered only 2 of the 4 groups, as 24 h, 72 h had no value (λ beyond the depths sampled, right-censored, or no accepted fit).");
    // a clear trend beside one over too few groups: the latter is unreadable, never "not clear (q = 0.014)"
    const clear = { ...lam!, metric: "auc", rho: 0.9, z: 3, jtQ: 0.001, rhoQ: 0.001, nGroups: 4, missing: [], order: "4 h < 12 h < 24 h < 72 h" };
    const head = trendHeadline([clear, lam!], (m) => (m === "auc" ? "AUC" : "Penetration constant λ"));
    expect(head).toContain("Penetration constant λ is not tested as a trend: its tests covered only 2 of the 4 groups, as 24 h, 72 h had no value (λ beyond the depths sampled, right-censored, or no accepted fit).");
    expect(head).not.toContain("not clear in");
    // an older trend table (no n_groups) read without its means: two groups in its order are no trend either
    const old = table("metric order n statistic z p q test correction reason".split(" "), t.rows.map((r) => [r[0]!, r[1]!, r[2]!, r[4]!, r[5]!, r[6]!, r[7]!, r[8]!, r[9]!, r[10]!] as (string | number | null)[]));
    const [bare] = trends(old);
    expect(trendVerdict(bare!, "Penetration constant λ")).toMatch(/^Penetration constant λ: no trend along the whole order can be read\. The tests covered 2 of the 2 groups/);
    expect(trendVerdict(bare!, "Penetration constant λ")).not.toMatch(/No clear trend/);
    // a measure whose label is a place is named by its noun (r14 hc R9); a column named by a preposition takes no second "in"
    expect(trendVerdict({ ...clear, jtQ: 0.5, rhoQ: 0.5 }, "In the largest piece")).toMatch(/^No clear trend in share of signal in the largest piece along the order/);
    expect(trendVerdict(clear, "In the largest piece")).toMatch(/^Share of signal in the largest piece rises along the order/);
    expect(trendVerdict({ ...clear, metric: "auc_normalized", jtQ: 0.5, rhoQ: 0.5 }, "In the core")).toMatch(/^No clear trend in the core along the order/);
    const [three] = trends(table(t.columns, [["auc", "a < b < c", 9, 3, 0.9, null, 0.001, 0.001, "Spearman", "BH", null]]), ["a", "b", "c", "d"]);
    expect(trendVerdict(three!, "AUC")).toContain("The tests covered 3 of the 4 groups (a, b, c); d had no value, so it was left out (");
  });

  it("heads several measures' trends with the strongest, honestly", () => {
    const t = (metric: string, rho: number, jtQ: number) => ({ metric, order: "", n: 21, rho, rhoP: jtQ, rhoQ: jtQ, j: 1, z: Math.sign(rho), jtP: jtQ, jtQ, reason: "" });
    const label = (m: string) => ({ a100: "AUC 0–100", a200: "AUC 0–200", full: "AUC, full depth" })[m] ?? m;
    const found = [t("a100", 0.3, 0.14), t("a200", 0.913, 7.6e-11), t("full", 0.88, 2e-9)];
    expect(trendHeadline(found, label)).toBe("Clear rising trend in AUC 0–200 (Jonckheere–Terpstra q = 7.6×10⁻¹¹; ρ +0.91, q = 7.6×10⁻¹¹); also clear in AUC, full depth (q = 2.0×10⁻⁹); not clear in AUC 0–100 (q = 0.14).");
    expect(trendHeadline([t("a100", -0.3, 0.14), t("a200", -0.2, 0.3)], label)).toBe("No clear trend in any of the 2 measures read as a trend; the strongest is AUC 0–100 (Jonckheere–Terpstra q = 0.14; ρ −0.30, q = 0.14).");
    // ρ beside its own q, never the ordered-trend test's
    expect(trendHeadline([{ ...t("a100", -0.442, 0.17), rhoQ: 0.082 }, t("a200", -0.2, 0.3)], label)).toContain("(Jonckheere–Terpstra q = 0.17; ρ −0.44, q = 0.082)");
    expect(trendHeadline([t("a200", -0.913, 0.001)], label)).toBeNull();
    // a q tied by BH: the smaller raw p of the same test is the strongest, whatever |ρ| says (r14 ood N4)
    const tied = [{ ...t("a100", 0.47, 0.65), jtP: 0.277 }, { ...t("a200", 0.47, 0.65), jtP: 0.189 }];
    expect(trendHeadline(tied, label)).toMatch(/the strongest is AUC 0–200 /);
    expect(trendHeadline([...tied].reverse(), label)).toMatch(/the strongest is AUC 0–200 /);
    // a unit in parentheses is left out of the name, so the statistics' parentheses never follow another pair (r13 paper N14)
    expect(trendHeadline([t("nn", -0.97, 0.001), t("x", 0.1, 0.5)], (m) => (m === "nn" ? "NN distance (µm)" : "Other"))).toMatch(/^Clear falling trend in NN distance \(Jonckheere/);
    expect(trendHeadline([t("a200", -0.913, 0.001), { ...t("x", 0, 1), rhoP: null, jtP: null }], label)).toBe("Clear falling trend in AUC 0–200 (Jonckheere–Terpstra q = 0.001; ρ −0.91, q = 0.001).");
    expect(trendHeadline([{ ...t("a200", -0.913, 0.001), jtQ: null, jtP: null }, t("x", 0.1, 0.5)], label)).toContain("(ρ −0.91, q = 0.001)");
    // a measure named mid-sentence reads in sentence case, never in Title Case (r12 S14)
    const titled = (m: string) => ({ cv: "Nucleus Volume CV", frac: "Condensed Nucleus Fraction" })[m] ?? m;
    expect(trendHeadline([t("cv", 0.9, 0.001), t("frac", 0.2, 0.4)], titled)).toBe("Clear rising trend in nucleus volume CV (Jonckheere–Terpstra q = 0.001; ρ +0.90, q = 0.001); not clear in Condensed nucleus fraction (q = 0.4).");
    // a name of a person, or a sentence-case label, as written
    expect(trendHeadline([t("ce", 0.9, 0.001), t("x", 0.2, 0.4)], (m) => (m === "ce" ? "Clark–Evans ratio" : "AUC 0–200"))).toMatch(/^Clear rising trend in Clark–Evans ratio .*; not clear in AUC 0–200/);
    // a name that ends in its own parenthesis takes its statistics inside it, never "(…) (q …)" (r15 quant walk S9)
    const named = (m: string) => (m === "ce" ? "Spacing pattern (Clark–Evans R)" : "NN distance");
    expect(trendHeadline([t("nn", 0.9, 0.001), t("ce", 0.2, 0.029)], named)).toContain("also clear in Spacing pattern (Clark–Evans R; q = 0.029).");
    // the measures of a list begin alike: a user's own column as written beside a catalogue name in prose (r29 real-data N3)
    const mixed = (m: string) => ({ a: "Nucleus volume CV", b: "spacing pattern (Clark–Evans R)", c: "Nucleus volume median" })[m] ?? m;
    expect(trendHeadline([t("x", 0.9, 0.001), t("a", 0.5, 0.002), t("b", 0.4, 0.029), t("c", 0.3, 0.029)], mixed)).toContain("also clear in Nucleus volume CV (q = 0.002), Spacing pattern (Clark–Evans R; q = 0.029), Nucleus volume median (q = 0.029).");
    expect(trendHeadline([t("ce", 0.9, 0.001), t("nn", 0.2, 0.4)], named)).toMatch(/^Clear rising trend in spacing pattern \(Clark–Evans R; Jonckheere–Terpstra q = 0.001; ρ \+0.90, q = 0.001\); /);
  });

  it("leads with a fixed window, never the full depth, when both trend clearly", () => {
    const t = (metric: string, rho: number, jtQ: number) => ({ metric, order: "", n: 26, rho, rhoP: jtQ, rhoQ: jtQ, j: 1, z: Math.sign(rho), jtP: jtQ, jtQ, reason: "" });
    const label = (m: string) => ({ auc_normalized_0_200: "AUC 0–200", auc_normalized_full: "AUC, full depth" })[m] ?? m;
    const found = [t("auc_normalized_full", 0.968, 6.5e-14), t("auc_normalized_0_200", 0.913, 1e-9)];
    expect(trendHeadline(found, label)).toBe("Clear rising trend in AUC 0–200 (Jonckheere–Terpstra q = 1.0×10⁻⁹; ρ +0.91, q = 1.0×10⁻⁹); also clear in AUC, full depth (q = 6.5×10⁻¹⁴).");
    // the full depth alone clear: it leads
    expect(trendHeadline([t("auc_normalized_full", 0.968, 6.5e-14), t("auc_normalized_0_200", 0.2, 0.4)], label)).toMatch(/^Clear rising trend in AUC, full depth/);
  });

  it("charts each measure's means in their order, ± SEM", () => {
    const t = table(["metric", "group", "position", "n", "mean", "sem"], [
      ["auc", "12h", 2, 5, 2, 0.5],
      ["auc", "4h", 1, 5, 1, null],
      ["auc", "24h", 3, 0, null, null],
    ]);
    const [{ metric, rows }] = trendMeans(t) as [{ metric: string; rows: ReturnType<typeof trendMeans>[number]["rows"] }];
    expect(metric).toBe("auc");
    expect(rows.map((r) => [r.label, r.series, r.value, r.low, r.high, r.note])).toEqual([
      ["1. 4h", 0, 1, null, null, "n = 5"],
      ["2. 12h", 1, 2, 1.5, 2.5, "n = 5"],
      ["3. 24h", 2, null, null, null, "no values"],
    ]);
    // read aloud as the screen shows it: never a raw float
    const raw = table(["metric", "group", "position", "n", "mean", "sem"], [["auc", "4h", 1, 3, 97.10170000000001, 1]]);
    expect(trendMeansText(trendMeans(raw)[0]!.rows)).toBe("1. 4h: 97.1 (n = 3)");
    expect(trendMeansText(rows)).toBe("1. 4h: 1 (n = 5); 2. 12h: 2 (n = 5); 3. 24h: no values");
  });

  it("writes large means in the board's notation, never the raw mean (r14 walk-6 N4)", () => {
    const big = table(["metric", "group", "position", "n", "mean", "sem"], [
      ["auc", "4h", 1, 7, 367771, 20000],
      ["auc", "72h", 2, 7, 51234, 3000],
    ]);
    const rows = trendMeans(big)[0]!.rows;
    const numbers = trendNumbers(rows, "number");
    expect(numbers).toMatchObject({ div: 1e3, suffix: "k" });
    expect(trendMeansText(rows, (v) => meanText({ mean: v, points: [] }, "number", numbers))).toBe("1. 4h: 368\u00a0k (n = 7); 2. 72h: 51.2\u00a0k (n = 7)");
  });
});

describe("several methods against one reference, and ratios", () => {
  const RANK = table("method reference n mae mean_bias residual_sd bias_p bonferroni_alpha unbiased ccc spearman bias_ci_low bias_ci_high".split(" "), [
    ["REAVER", "manual_GT", 36, 0.0165, 0.0043, 0.0232, 0.27, 0.0083, "True", 0.98, 0.97, -0.0035, 0.0121],
    ["fluorostats", "manual_GT", 36, 0.0758, -0.0758, 0.055, 1e-9, 0.0083, "False", 0.7, 0.9, -0.0944, -0.0572],
  ]);

  it("ranks the methods by their error, each with its spread, and says which show a significant bias, never 'unbiased'", () => {
    expect(rankingRows(RANK).map((r) => [r.label, r.value, r.low, r.high, r.mark, r.note])).toEqual([
      ["REAVER", 0.0165, 0.0165 - 0.0232, 0.0165 + 0.0232, "filled", "MAE 0.0165, bias 0.00430 (95% CI −0.00350 to 0.0121): no bias detected, p = 0.27 (Bonferroni α 0.00830)"],
      ["Fluorostats", 0.0758, 0.0758 - 0.055, 0.0758 + 0.055, "hollow", "MAE 0.0758, bias −0.0758 (95% CI −0.0944 to −0.0572): significant bias, p = 1.0×10⁻⁹ (Bonferroni α 0.00830)"],
    ]);
    expect(rankingVerdict(RANK)).toBe(
      "Closest to Manual GT: REAVER (mean absolute error 0.0165). Significant bias (mean error tested against 0, one-sample t at a Bonferroni level across the 2 methods): Fluorostats. No bias detected by either (not proof of none): REAVER.",
    );
    expect(rankingVerdict(table(RANK.columns, []))).toBe("");
  });

  it("names the methods in words and says when the reference is a consensus of the methods ranked", () => {
    const counts = table(RANK.columns, [["viability_cc", "viability_count_consensus", 6, 0.017, 0.017, 0.01, 0.034, 0.0125, "True", 0.9, 0.9, 0.006, 0.028]]);
    const [row] = rankingRows(counts);
    expect(row!.label).not.toMatch(/_/);
    // the test is not significant after Bonferroni, but the 95% CI excludes 0: never "no significant bias" beside it
    expect(row!.note).toContain("bias detected by the 95% CI only, not significant after Bonferroni, p = 0.034");
    // an interval end near 0 keeps three significant figures, never "to 0"
    const tiny = table(RANK.columns, [["m", "manual_GT", 6, 0.01, -0.005, 0.01, 0.03, 0.0125, "True", 0.9, 0.9, -0.011, -0.00003]]);
    expect(rankingRows(tiny)[0]!.note).toContain("95% CI −0.0110 to −0.0000300");
    expect(row!.mark).toBe("hollow");
    expect(row!.note).not.toMatch(/unbiased/);
    const verdict = rankingVerdict(counts);
    expect(verdict).toContain("Bias detected by the 95% CI, which excludes 0, but not significant after Bonferroni: Viability (separate blobs).");
    expect(verdict).toContain("No bias detected by either (not proof of none): none.");
    expect(rankingTable(counts).rows[0]![rankingTable(counts).columns.indexOf("bias_finding")]).toBe("bias detected by the 95% CI only, not significant after Bonferroni");
    expect(verdict).not.toMatch(/viability_/);
    expect(verdict).toContain("so this ranking is partly circular");
  });

  it("shows the ranking's table with each method by the same name, without the columns its title and help state", () => {
    const shown = rankingTable(RANK);
    expect(shown.columns).toEqual(["method", "n", "mae", "mean_bias", "residual_sd", "bias_p", "bias_finding", "ccc", "spearman"]);
    expect(shown.rows.map((r) => r[6])).toEqual(["no bias detected", "significant bias"]);
    expect(shown.rows.map((r) => r[0])).toEqual(["REAVER", "Fluorostats"]);
  });

  it("says a proportional offset as a ratio, with its interval and limits", () => {
    const ratio = table("subset method_a method_b n n_left_out ratio ratio_ci_low ratio_ci_high loa_ratio_lower loa_ratio_upper ci".split(" "), [["all rows", "ve", "ours", 30, 1, 1.71, 1.6, 1.83, 1.3, 2.2, 0.95]]);
    expect(ratioVerdict(ratio, "VesselExpress", "FluoroStats")).toBe("VesselExpress reads 1.71× FluoroStats on average (95% CI 1.60× to 1.83×); for about 95% of samples the ratio is 1.30× to 2.20× (n = 30; 1 sample with a value not above 0 left out).");
    expect(ratioVerdict(table(ratio.columns, []), "a", "b")).toBe("");
  });
});

describe("an agreement of two shares, and its colours", () => {
  it("is in percentage points, as every other screen shows a share", async () => {
    const { inPoints, pointsInPercent } = await import("./agreementModel");
    const e = (value: number) => ({ value, low: value - 0.01, high: value + 0.01 });
    const r = { subset: "All samples", a: "x", b: "y", n: 13, bias: e(-0.1504), lower: e(-0.429), upper: e(0.128), ccc: e(0.9), icc: e(0.9), pearson: 0.9, spearman: 0.9 };
    const p = inPoints(r);
    expect(p.bias.value).toBeCloseTo(-15.04);
    expect(p.ccc.value).toBe(0.9);
    expect(agreementVerdict(p, "Live coverage", "Viability", "percentage points")).toContain("percentage points");
    expect(pointsInPercent({ columns: ["subset", "mean", "difference"], rows: [["all rows", 0.5, -0.1]], truncated: false }).rows[0]).toEqual(["all rows", 50, -10]);
  });
  it("draws each condition in the colour of the run it came from, its control grey", () => {
    const t: Table = { columns: ["subset", "mean", "difference"], rows: [["Day 5", 1, 0], ["Day 1", 1, 0], ["all rows", 1, 0]], truncated: false };
    const plain = blandAltmanGroups(t, { order: ["Day 1", "Day 5"], control: null });
    const ctrl = blandAltmanGroups(t, { order: ["Day 1", "Day 5"], control: "Day 1" });
    expect(plain.find((g) => g.name === "Day 1")!.series).toBe(0);
    expect(plain.find((g) => g.name === "Day 5")!.series).toBe(1);
    expect(ctrl.find((g) => g.name === "Day 5")!.series).toBe(0);
    expect(new Set(ctrl.map((g) => g.series)).size).toBe(3);
  });
});

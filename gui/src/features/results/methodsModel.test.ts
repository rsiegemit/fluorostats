import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { agreementRows, agreementVerdict, apRows, biasRows, blandAltmanGroups, concordanceRows, correlationRows, estimateText, objectCounts, rankingRows, rankingTable, rankingVerdict, ratioVerdict, pairedRows, pairedVerdict, scoreRows, summaryScoreRows, apByCondition, batchVerdict, isBatch, validationVerdict, trendHeadline, trendMeans, trendText, trendVerdict, trends } from "./methodsModel";

const table = (columns: string[], rows: (string | number | null)[][]): Table => ({ columns, rows, total_rows: rows.length, truncated: false }) as unknown as Table;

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
      "No clear bias between auto count and manual count (bias −0.250, 95% CI −0.500 to 0.004). For about 95% of samples, the two values differ by −1.58 to 1.08 (limits of agreement, n = 30).",
    );
    const shifted = { ...all!, bias: { value: -0.25, low: -0.5, high: -0.01 } };
    expect(agreementVerdict(shifted, "Auto count", "Manual count")).toMatch(/^Auto count reads lower than Manual count on average \(bias −0\.250, 95% CI −0\.500 to −0\.010\)\./);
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
    expect(estimateText({ value: 0, low: -0.0001, high: 0.0001 })).toBe("0 (0 to 0)");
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
    const rows = summaryScoreRows(SUMMARY);
    expect(rows.map((r) => [r.label, r.sub ?? null, r.value, r.low, r.high])).toEqual([
      ["Dice (foreground overlap)", "All images", 0.9, 0.85, 0.95],
      ["F1 (objects found)", "All images", 0.896, 0.872, 0.915],
      ["F1 (objects found)", "A", 0.8, 0.7, 0.9],
      ["F1 (objects found)", "B", 1, 1, 1],
    ]);
    expect(isBatch(table(["condition", "pred", "f1"], []))).toBe(true);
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
    expect(pairedVerdict(paired)).toBe("F1 is higher than the other segmentation's by 0.200 (95% CI 0.100 to 0.300; Wilcoxon p = 0.13, n = 4 images).");
    expect(pairedVerdict({ ...paired, rows: [paired.rows[1]!] })).toBe("No clear difference in Dice from the other segmentation (0, 95% CI −0.010 to 0.010; Wilcoxon p = 1, n = 4 images).");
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
    expect(trendText(auc!)).toBe("Spearman ρ 0.910, p 1×10⁻⁴; Jonckheere-Terpstra J 120 (z 3.20), p 0.0012; n = 20");
    expect(trendText(flat!)).toBe("Not tested: every value is the same");
    expect(trendText({ ...flat!, reason: "" })).toBe("Not tested");
  });

  it("answers in one line, calling a trend clear only when the ordered-trend test's q is below 0.05", () => {
    const base = { metric: "density", order: "", n: 12, rho: 0.79, rhoP: 0.002, rhoQ: 0.004, j: 54, z: 2.85, jtP: 0.004, jtQ: 0.009, reason: "" };
    expect(trendVerdict(base, "Structures per mm³")).toBe("Structures per mm³ rises along the order: a clear trend (Jonckheere–Terpstra q = 0.009, Spearman ρ +0.79, n = 12).");
    expect(trendVerdict({ ...base, rho: -0.79, z: -2.85 }, "Structures per mm³")).toMatch(/^Structures per mm³ falls along the order: a clear trend/);
    expect(trendVerdict({ ...base, jtQ: 0.2 }, "Structures per mm³")).toBe("No clear trend in structures per mm³ along the order (Jonckheere–Terpstra q = 0.2, Spearman ρ +0.79, n = 12).");
    expect(trendVerdict({ ...base, jtQ: null, jtP: null }, "AUC")).toMatch(/^AUC rises along the order: a clear trend \(Spearman q = 0\.004/);
    expect(trendVerdict({ ...base, rhoP: null, jtP: null, reason: "n<2" }, "AUC")).toBe("AUC: not tested (n<2).");
  });

  it("heads several measures' trends with the strongest, honestly", () => {
    const t = (metric: string, rho: number, jtQ: number) => ({ metric, order: "", n: 21, rho, rhoP: jtQ, rhoQ: jtQ, j: 1, z: Math.sign(rho), jtP: jtQ, jtQ, reason: "" });
    const label = (m: string) => ({ a100: "AUC 0–100", a200: "AUC 0–200", full: "AUC, full depth" })[m] ?? m;
    const found = [t("a100", 0.3, 0.14), t("a200", 0.913, 7.6e-11), t("full", 0.88, 2e-9)];
    expect(trendHeadline(found, label)).toBe("Clear rising trend in AUC 0–200 (ρ 0.913, q = 7.6×10⁻¹¹); also clear in AUC, full depth (q = 2×10⁻⁹); not clear in AUC 0–100 (q = 0.14).");
    expect(trendHeadline([t("a100", -0.3, 0.14), t("a200", -0.2, 0.3)], label)).toBe("No clear trend in any of the 2 measures; the strongest is AUC 0–100 (ρ −0.300, q = 0.14).");
    expect(trendHeadline([t("a200", -0.913, 0.001)], label)).toBeNull();
    expect(trendHeadline([t("a200", -0.913, 0.001), { ...t("x", 0, 1), rhoP: null, jtP: null }], label)).toBe("Clear falling trend in AUC 0–200 (ρ −0.913, q = 0.001).");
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
  });
});

describe("several methods against one reference, and ratios", () => {
  const RANK = table("method reference n mae mean_bias residual_sd bias_p bonferroni_alpha unbiased ccc spearman bias_ci_low bias_ci_high".split(" "), [
    ["REAVER", "manual_GT", 36, 0.0165, 0.0043, 0.0232, 0.27, 0.0083, "True", 0.98, 0.97, -0.0035, 0.0121],
    ["fluorostats", "manual_GT", 36, 0.0758, -0.0758, 0.055, 1e-9, 0.0083, "False", 0.7, 0.9, -0.0944, -0.0572],
  ]);

  it("ranks the methods by their error, each with its spread, and says which show a significant bias, never 'unbiased'", () => {
    expect(rankingRows(RANK).map((r) => [r.label, r.value, r.low, r.high, r.mark, r.note])).toEqual([
      ["REAVER", 0.0165, 0.0165 - 0.0232, 0.0165 + 0.0232, "filled", "MAE 0.0165, bias 0.004, 95% CI −0.004 to 0.012: no significant bias (p = 0.27 against the Bonferroni level 0.008)"],
      ["Fluorostats", 0.0758, 0.0758 - 0.055, 0.0758 + 0.055, "hollow", "MAE 0.0758, bias −0.076, 95% CI −0.094 to −0.057: significant bias (p = 1×10⁻⁹ against the Bonferroni level 0.008)"],
    ]);
    expect(rankingVerdict(RANK)).toBe(
      "Closest to manual GT: REAVER (mean absolute error 0.0165). No significant bias (mean error not significantly different from 0, one-sample t, Bonferroni; not proof of no bias): REAVER. Significant bias: Fluorostats.",
    );
    expect(rankingVerdict(table(RANK.columns, []))).toBe("");
  });

  it("names the methods in words and says when the reference is a consensus of the methods ranked", () => {
    const counts = table(RANK.columns, [["viability_cc", "viability_count_consensus", 6, 0.017, 0.017, 0.01, 0.034, 0.0125, "True", 0.9, 0.9, 0.006, 0.028]]);
    const [row] = rankingRows(counts);
    expect(row!.label).not.toMatch(/_/);
    expect(row!.note).toContain("no significant bias (p = 0.034");
    expect(row!.note).not.toMatch(/unbiased/);
    const verdict = rankingVerdict(counts);
    expect(verdict).not.toMatch(/viability_/);
    expect(verdict).toContain("so this ranking is partly circular");
  });

  it("shows the ranking's table with each method by the same name, without the columns its title and help state", () => {
    const shown = rankingTable(RANK);
    expect(shown.columns).toEqual(["method", "n", "mae", "mean_bias", "residual_sd", "bias_p", "unbiased", "ccc", "spearman"]);
    expect(shown.rows.map((r) => r[0])).toEqual(["REAVER", "Fluorostats"]);
  });

  it("says a proportional offset as a ratio, with its interval and limits", () => {
    const ratio = table("subset method_a method_b n n_left_out ratio ratio_ci_low ratio_ci_high loa_ratio_lower loa_ratio_upper ci".split(" "), [["all rows", "ve", "ours", 30, 1, 1.71, 1.6, 1.83, 1.3, 2.2, 0.95]]);
    expect(ratioVerdict(ratio, "VesselExpress", "FluoroStats")).toBe("VesselExpress reads 1.71× FluoroStats on average (95% CI 1.60× to 1.83×); for about 95% of samples the ratio is 1.30× to 2.20× (n = 30; 1 sample with a value not above 0 left out).");
    expect(ratioVerdict(table(ratio.columns, []), "a", "b")).toBe("");
  });
});

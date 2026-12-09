import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { agreementRows, agreementVerdict, apRows, biasRows, blandAltmanGroups, concordanceRows, correlationRows, estimateText, objectCounts, scoreRows, trendMeans, trendText, trendVerdict, trends } from "./methodsModel";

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
    expect(all).toMatchObject({ subset: "all rows", a: "auto", b: "manual", n: 30 });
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
    expect(bias[0]).toMatchObject({ label: "all rows", value: -0.25, low: -1.58, high: 1.08, note: "bias −0.250, limits −1.58 to 1.08" });
    expect(bias[1]).toMatchObject({ value: 0.2, low: null, high: null, note: "bias 0.200, too few samples for limits" });
    const r = correlationRows(agreementRows(AGREEMENT));
    expect(r.map((x) => [x.label, x.sub, x.value])).toEqual([
      ["all rows", "Pearson r", 0.93],
      ["all rows", "Spearman ρ", 0.9],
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
    expect(rows[0]).toMatchObject({ label: "all rows", value: 0.91, low: 0.82, high: 0.95 });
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
    expect(trendText(auc!)).toBe("Spearman ρ 0.910, p < 0.001; Jonckheere-Terpstra J 120 (z 3.20), p 0.0012; n = 20");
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

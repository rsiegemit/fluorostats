import { describe, expect, it } from "vitest";
import { jobLabel } from "./commandModel";

// r15 timecourse N1: the results list's trend and the bar's both read "Trend: 2 measures across 4h → 72 h"
describe("a trend run of several measures", () => {
  const labels = { auc_absolute_0_100um: "Absolute AUC, 0–100 µm", auc_absolute_0_200um: "Absolute AUC, 0–200 µm", auc_normalized_0_100um: "Normalised AUC, 0–100 µm", lambda_um: "Penetration constant λ" };
  const of = (metrics: string[]) => jobLabel({ id: "stats", title: "Compare groups" }, "/d/run/auc_per_stack.csv", null, { analyses: ["trend"], metrics, order: "4 h, 12 h, 72 h" }, labels);

  it("is named by its measures, so two trends of other measures read apart", () => {
    expect(of(["auc_absolute_0_100um", "auc_absolute_0_200um"])).toBe("Trend: Absolute AUC, 0–100 and 0–200 µm across 4 h → 72 h");
    expect(of(["auc_normalized_0_100um", "lambda_um"])).toBe("Trend: Normalised AUC, 0–100 µm and Penetration constant λ across 4 h → 72 h");
  });

  it("by their count when more than two measures of their own", () => {
    expect(of(["auc_absolute_0_100um", "auc_normalized_0_100um", "lambda_um"])).toBe("Trend: 3 measures across 4 h → 72 h");
  });
});

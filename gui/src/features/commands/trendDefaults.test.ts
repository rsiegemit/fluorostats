import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { censoredMeasures, trendDefaults } from "./trendDefaults";

const depth: Table = {
  columns: ["group", "role", "auc_normalized_0_100um", "lambda_um", "lambda_censored"],
  rows: [
    ["4h", "primary", 1, 50, ""],
    ["72h", "primary", 2, null, "above"],
    ["72h", "aux", 3, null, "above"],
  ],
  truncated: false,
};

describe("trendDefaults", () => {
  it("ticks every measure but one with right-censored samples (the board's count and the dialog agree)", () => {
    // Regression (corr L2, tc L9): the board offered a trend "in all 2 measures" and the dialog ticked 1
    expect(trendDefaults(["auc_normalized_0_100um", "lambda_um"], depth)).toEqual(["auc_normalized_0_100um"]);
    expect(censoredMeasures(["auc_normalized_0_100um", "lambda_um"], depth)).toEqual(["lambda_um"]);
  });

  it("keeps every measure when all are censored, when no table is read, or for an unknown column", () => {
    expect(trendDefaults(["lambda_um"], depth)).toEqual(["lambda_um"]);
    expect(trendDefaults(["lambda_um", "auc_normalized_0_100um"], null)).toEqual(["lambda_um", "auc_normalized_0_100um"]);
    expect(trendDefaults(["Area µm²", "Ωmega"], depth)).toEqual(["Area µm²", "Ωmega"]);
  });

  it("never counts censoring found only in a run's extra (aux) rows", () => {
    const auxOnly: Table = { ...depth, rows: [["4h", "primary", 1, 50, ""], ["72h", "aux", 3, null, "above"]] };
    expect(trendDefaults(["auc_normalized_0_100um", "lambda_um"], auxOnly)).toEqual(["auc_normalized_0_100um", "lambda_um"]);
  });
});

import { describe, expect, it } from "vitest";
import type { MetricSpec } from "../summaryModel";
import { trendMetrics } from "./useBoard";

const m = (column: string) => ({ column }) as MetricSpec;

describe("the board's trend", () => {
  it("tests every measure on the board, those the run tested first: an opt-in one is never left out", () => {
    const shown = [m("retention_240"), m("auc_0_100"), m("auc_0_200"), m("auc_full")];
    expect(trendMetrics(shown, (c) => c !== "retention_240")).toEqual(["auc_0_100", "auc_0_200", "auc_full", "retention_240"]);
    expect(trendMetrics(shown.slice(1, 3), () => false)).toEqual(["auc_0_100", "auc_0_200"]);
  });
});

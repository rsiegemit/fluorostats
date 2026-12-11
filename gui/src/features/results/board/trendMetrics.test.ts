import { describe, expect, it } from "vitest";
import type { MetricSpec } from "../summaryModel";
import { trendMetrics } from "./useBoard";

const m = (column: string) => ({ column }) as MetricSpec;

describe("the board's trend", () => {
  it("tests the measures the run tested, then those switched on for the run: an opt-in one is never left out", () => {
    const shown = [m("retention_240"), m("auc_0_100"), m("auc_0_200"), m("auc_absolute_0_100")];
    const tested = (c: string) => c.startsWith("auc_0");
    expect(trendMetrics(shown, tested, new Set(["retention_240"]))).toEqual(["auc_0_100", "auc_0_200", "retention_240"]);
    expect(trendMetrics(shown, tested)).toEqual(["auc_0_100", "auc_0_200"]);
    expect(trendMetrics(shown.slice(1, 3), () => false)).toEqual(["auc_0_100", "auc_0_200"]);
  });
});

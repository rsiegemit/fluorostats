import { describe, expect, it } from "vitest";
import type { MetricSpec } from "../summaryModel";
import { trendMetrics } from "./useBoard";

const m = (column: string) => ({ column }) as MetricSpec;

describe("the board's trend", () => {
  it("tests every measure on the board the run tested, else every one on it", () => {
    const shown = [m("auc_0_100"), m("auc_0_200"), m("auc_full"), m("lambda_um")];
    expect(trendMetrics(shown, (c) => c !== "lambda_um")).toEqual(["auc_0_100", "auc_0_200", "auc_full"]);
    expect(trendMetrics(shown.slice(0, 2), () => false)).toEqual(["auc_0_100", "auc_0_200"]);
  });
});

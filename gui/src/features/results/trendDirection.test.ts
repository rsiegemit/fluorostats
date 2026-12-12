import { describe, expect, it } from "vitest";
import type { Trend } from "./methodsModel";
import { censoredTrendReason, trendDirection } from "./TrendSection";

describe("why a censored measure's trend was not tested", () => {
  it("is its trend.csv row's reason, so the banner never says the λ trend rests on the measured samples (corr M6)", () => {
    const cols = ["metric", "test", "p", "reason"];
    const untested = { columns: cols, rows: [["lambda_um", "Spearman", null, "values in 2 of the 4 ordered groups"], ["auc_normalized_0_100um", "Spearman", 0.01, ""]], truncated: false };
    expect(censoredTrendReason(untested)).toBe("values in 2 of the 4 ordered groups");
    expect(censoredTrendReason({ ...untested, rows: [["lambda_um", "Spearman", 0.2, ""]] })).toBeNull();
    expect(censoredTrendReason(null)).toBeNull();
  });
});

const base: Trend = { metric: "m", order: "4 h < 12 h < 24 h", n: 12, rho: 0.6, rhoP: 0.01, rhoQ: 0.02, j: 40, z: 2.5, jtP: 0.01, jtQ: 0.02, reason: "", nGroups: 3, missing: [] };

describe("a trend's direction in the table under the answer", () => {
  it("is the ordered-trend test's sign when it is clear, else no clear trend", () => {
    // Regression (aes trend wall, tc L10): one row per measure in place of a sentence each
    expect(trendDirection(base)).toBe("Rises");
    expect(trendDirection({ ...base, z: -2.5, rho: -0.6 })).toBe("Falls");
    expect(trendDirection({ ...base, jtQ: 0.3 })).toBe("No clear trend");
    // Spearman's alone ran: its sign and q
    expect(trendDirection({ ...base, jtP: null, jtQ: null, z: null, rho: -0.7 })).toBe("Falls");
  });

  it("is never read along part of the order, and says when a measure was not tested", () => {
    expect(trendDirection({ ...base, missing: ["72 h"] })).toBe("Not read: 3 of 4 groups");
    expect(trendDirection({ ...base, order: "4 h < 12 h", nGroups: 2 })).toBe("Not read: 2 of 2 groups");
    expect(trendDirection({ ...base, rhoP: null, jtP: null })).toBe("Not tested");
  });
});

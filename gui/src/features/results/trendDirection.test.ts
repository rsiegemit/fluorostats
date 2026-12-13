import { describe, expect, it } from "vitest";
import type { Trend } from "./methodsModel";
import { censoredTrendReason, notComparable, trendDirection, trendQText, trendRowLabel } from "./TrendSection";

describe("a stats run on a depth table whose stacks reach different depths", () => {
  it("keeps the full depth out of its answers, and says why as the board does", () => {
    const t = {
      columns: ["group", "auc_normalized_0_100um", "auc_normalized_full", "window_covered_um_full", "voxel_z_um"],
      rows: [
        ["4h", 1, 10, 475.2, 4.8],
        ["72h", 3, 30, 499.2, 4.8],
      ],
      truncated: false,
    };
    const out = notComparable(t, ["auc_normalized_0_100um", "auc_normalized_full"]);
    expect(out.notComparable).toEqual(["auc_normalized_full"]);
    expect(out.depthNote).toMatch(/^The full depth spans 475.2–499.2\sµm/);
    expect(notComparable(t, ["auc_normalized_0_100um"])).toEqual({});
    expect(notComparable(t, []).notComparable).toEqual(["auc_normalized_full", "window_covered_um_full"]); // none chosen: every column
    expect(notComparable(null, [])).toEqual({});
  });

  it("reads a full-depth test between two conditions whose stacks reach one depth, as the run does (r14 walk-6 N2)", () => {
    const t = {
      columns: ["group", "auc_normalized_full", "window_covered_um_full", "voxel_z_um"],
      rows: [
        ["4h", 10, 475.2, 4.8],
        ["12h", 20, 480, 4.8],
        ["72h", 30, 499.2, 4.8],
        ["72h", null, 300, 4.8],
      ],
      truncated: false,
    };
    const { sameDepth } = notComparable(t, ["auc_normalized_full"], "group");
    expect(sameDepth?.("auc_normalized_full", "4h", "12h")).toBe(true);
    expect(sameDepth?.("auc_normalized_full", "12h", "72h")).toBe(false);
    // no such group column: no pair is read
    expect(notComparable(t, ["auc_normalized_full"], "condition").sameDepth?.("auc_normalized_full", "4h", "12h")).toBe(false);
  });
});

describe("why a censored measure's trend was not tested", () => {
  it("is its trend.csv row's reason, so the banner never says the λ trend rests on the measured samples (corr M6)", () => {
    const cols = ["metric", "test", "p", "reason"];
    const untested = { columns: cols, rows: [["lambda_um", "Spearman", null, "values in 2 of the 4 ordered groups"], ["auc_normalized_0_100um", "Spearman", 0.01, ""]], truncated: false };
    expect(censoredTrendReason(untested)).toBe("values in 2 of the 4 ordered groups");
    expect(censoredTrendReason({ ...untested, rows: [["lambda_um", "Spearman", 0.2, ""]] })).toBeNull();
    expect(censoredTrendReason(null)).toBeNull();
  });
  it("reads the table API's empty cell (\"\") as no p, as the server sends it (r13 corr M6)", () => {
    const api = { columns: ["metric", "test", "p", "reason"], rows: [["lambda_um", "Spearman", "", "values in 2 of the 4 ordered groups: not a trend"], ["auc_normalized_0_100um", "Spearman", 0.01, ""]], truncated: false };
    expect(censoredTrendReason(api)).toBe("values in 2 of the 4 ordered groups");
  });
});

const base: Trend = { metric: "m", order: "4 h < 12 h < 24 h", n: 12, rho: 0.6, rhoP: 0.01, rhoQ: 0.02, j: 40, z: 2.5, jtP: 0.01, jtQ: 0.02, reason: "", nGroups: 3, missing: [] };

describe("a trend's direction in the table under the answer", () => {
  it("is the ordered-trend test's sign when it is clear, else no clear trend", () => {
    // Regression (aes trend wall, walk-5 L10): one row per measure in place of a sentence each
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

describe("the trend table's cells (r15 quant walk N-L3, N-L5)", () => {
  it("names each measure with its unit, as the chart's axis", () => {
    expect(trendRowLabel("network_length_um", "quant3d")).toMatch(/\(µm\)$/);
    expect(trendRowLabel("volume_fraction", "quant3d")).toMatch(/\(%\)$/);
  });

  it("writes every q of a column to two significant figures, trailing zeros kept", () => {
    expect([0.030243, 0.032, 0.0018, 0.5, 1, 2e-5].map(trendQText)).toEqual(["0.030", "0.032", "0.0018", "0.50", "1.0", "2.0×10⁻⁵"]);
  });
});

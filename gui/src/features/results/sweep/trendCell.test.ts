// A sweep's trend cell for a full-depth window over stacks of different depths says it was not tested, as the run's own
// tests do, never a ρ and q across them (r13 walk-1 M-d).

import { describe, expect, it } from "vitest";
import type { Sweep } from "@/api/types";
import { trendCell } from "./SweepTable";

const means = ["auc_normalized_full", "m"].flatMap((measure) => ["A", "B", "C"].map((condition, i) => ({ value: 1, measure, condition, mean: i, sem: 0.1, n: 3 })));
const sweep = { conditions: ["A", "B", "C"], means, trends: [] } as unknown as Sweep;

describe("trendCell", () => {
  it("says why a trend is not tested", () => {
    const t = { value: 1, measure: "auc_normalized_full", rho: null, p: null, q: null, n: 9, reason: "depths differ" };
    expect(trendCell(sweep, "auc_normalized_full", 1, t)).toBe("— (not tested: depths differ)");
  });

  it("reads a tested trend's ρ and q", () => {
    const t = { value: 1, measure: "m", rho: 0.5, p: 0.2, q: 0.3, n: 9 };
    expect(trendCell(sweep, "m", 1, t)).toBe("+0.50, q = 0.3");
  });
});

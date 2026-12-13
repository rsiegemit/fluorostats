// How a trend board's q stands to its p, read from trend.csv's own `correction` column (r14 paper T1).

import type { Table } from "@/api/types";
import { num, str } from "./methodsModel";

/**
 * How the trend tests' q stands to their p, from trend.csv's `correction` of each test made: across the measures
 * (Benjamini–Hochberg) when every family holds several, q = p when each is a single test ("none (single test; q = p)"),
 * and both said when they differ.
 */
export function trendCorrectionText(t: Table): string {
  const made = t.rows.filter((r) => num(t, r, "p") !== null).map((r) => str(t, r, "correction"));
  const single = made.filter((c) => c.startsWith("none")).length;
  if (made.length > 0 && single === made.length) return t.columns.includes("family") ? "each is a single test in its family, so q = p (not corrected)" : "each is a single test, so q = p (not corrected)";
  if (single > 0) return "q corrects each test across the measures of its family (Benjamini–Hochberg); a family of a single test is not corrected (q = p)";
  return "q corrects each test across the measures (Benjamini–Hochberg)";
}

// How Methods, the tables and a figure's caption name a run's secondary correction family: one rule, one module with no
// imports of its own, so any of them may read it.

import type { Analysis } from "@/api/types";
import { SWITCHED_ON } from "./copy";

/**
 * A secondary family's measures as a noun: the analysis's own secondary measures (`secondary_built_in`, tested in every
 * run) or those switched on for this run, which only a run setting adds (r13 walk-1 M-a).
 */
export function secondaryNoun(metrics: readonly string[], analysis: Analysis | undefined): string {
  const one = metrics.length === 1;
  const own = analysis?.secondary_built_in === true && metrics.every((m) => analysis.secondary_metrics?.includes(m));
  return own ? `the analysis's secondary measure${one ? "" : "s"}` : `the measure${one ? "" : "s"} ${SWITCHED_ON}`;
}

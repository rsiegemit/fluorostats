// The Methods sentence on a run's test across all its conditions at once (its omnibus.csv): the main family, the
// measures switched on for the run in a family of their own, and the measures it did not test.

import type { Analysis, AnalysisId } from "@/api/types";
import { SINGLE_TEST } from "./copy";
import { countWord, list } from "./methods";
import { inProse, metricInfo } from "./metrics";

/** The omnibus test a run recorded across all its conditions (its omnibus.csv): the tests named, and how many measures
    of its main family had a p. */
export interface Omnibus {
  tests: string[];
  n: number;
  /** The measures it did not test, with why (a row's `reason`). */
  refused?: { metric: string; reason: string }[];
  /** The measures switched on for the run (family `secondary`) it tested: corrected among themselves, apart from the main family. */
  secondary?: string[];
}

/**
 * A secondary family's measures as a noun: the analysis's own secondary measures (`secondary_built_in`, tested in every
 * run) or those switched on for this run, which only a run setting adds (r13 walk-1 M-a).
 */
export function secondaryNoun(metrics: readonly string[], analysis: Analysis | undefined): string {
  const one = metrics.length === 1;
  const own = analysis?.secondary_built_in === true && metrics.every((m) => analysis.secondary_metrics?.includes(m));
  return own ? `the analysis's secondary measure${one ? "" : "s"}` : `the measure${one ? "" : "s"} switched on for this run`;
}

/** omnibus.csv's family of the measures a run switched on (`stats_omnibus.omnibus_table`). */
const SECONDARY = "secondary";

/** An omnibus.csv's rows as Methods reads them; null for a table that tested no measure and refused none (an older run has none at all). */
export function omnibusOf(rows: readonly { test: string; p: number | null; metric?: string; reason?: string; family?: string }[]): Omnibus | null {
  const ran = rows.filter((r) => r.p !== null && r.test);
  const main = ran.filter((r) => r.family !== SECONDARY);
  const secondary = ran.filter((r) => r.family === SECONDARY).map((r) => r.metric ?? "");
  const refused = rows.flatMap((r) => (r.p === null && r.metric && r.reason ? [{ metric: r.metric, reason: r.reason }] : []));
  return ran.length || refused.length ? { tests: [...new Set(ran.map((r) => r.test))], n: main.length, refused, ...(secondary.length ? { secondary } : {}) } : null;
}

/** "Kruskal-Wallis H, tie-corrected (exact permutation p)" as prose: "tie-corrected Kruskal–Wallis H", "exact permutation p". */
function omnibusTestWords(test: string): { name: string; how: string } {
  const m = /^(.*?)(?:,\s*(tie-corrected))?\s*(?:\((.*)\))?$/.exec(test.trim());
  const name = `${m?.[2] ? `${m[2]} ` : ""}${(m?.[1] ?? test).trim()}`.replace("Kruskal-Wallis", "Kruskal–Wallis");
  return { name, how: m?.[3] ?? "" };
}

/** The omnibus sentence: each measure tested across all conditions at once, and its correction across the measures; "" when none ran.
    Each measure in its analysis's (`tool`) words, as the pairs sentence names it (r13 corr L11). */
export function omnibusSentence(o: Omnibus | null | undefined, tool: AnalysisId | null = null, analysis?: Analysis): string {
  if (!o) return "";
  const refused = `${secondarySentence(o.secondary ?? [], tool, analysis)}${o.refused?.length ? ` Not tested across all conditions: ${o.refused.map((r) => `${inProse(metricInfo(r.metric, tool).label)} (${r.reason})`).join("; ")}.` : ""}`;
  if (o.n === 0) return refused.trim();
  const words = o.tests.map(omnibusTestWords);
  const hows = [...new Set(words.map((w) => w.how).filter(Boolean))];
  const how = hows.length ? ` (${hows.join(" or ")})` : "";
  // one test named once; several p methods (exact for small samples, permutation or χ² for larger) name the test in the plural
  const test = o.tests.length > 1 ? `${words[0]!.name} tests${how}` : `a ${words[0]!.name} test${how}`;
  const fix = o.n === 1 ? ` (${SINGLE_TEST})` : `, with Benjamini–Hochberg false-discovery-rate correction across the ${o.n} measures`;
  return `Across all conditions at once, ${o.n === 1 ? "one measure was" : `${countWord(o.n).toLowerCase()} measures were`} also tested with ${test}${fix}.${refused}`;
}

/** The run's secondary measures (its analysis's own, or switched on for it), tested across all conditions in a family of their own, or "". */
function secondarySentence(metrics: readonly string[], tool: AnalysisId | null, analysis: Analysis | undefined): string {
  if (metrics.length === 0) return "";
  const names = list(metrics.map((m) => inProse(metricInfo(m, tool).label)));
  const one = metrics.length === 1;
  // one test has nothing to correct: never "corrected separately … (a single test, not corrected)" (r13 walk-1 M-a)
  const fix = one ? "a single test, so no correction" : `Benjamini–Hochberg correction across these ${metrics.length} measures`;
  return ` ${names.charAt(0).toUpperCase()}${names.slice(1)}, ${secondaryNoun(metrics, analysis)}, ${one ? "was" : "were"} tested across all conditions the same way, in a family of ${one ? "its" : "their"} own apart from the measures above (${fix}).`;
}

// What a result panel says: its finding sentence, its one-line caption, the two-word
// gist in the results list, and the small-sample line. Every number is one the run
// wrote (its per-sample values, group means and tests); nothing here tests anything.
//
// Honesty rules: "clear", "higher in" and "is higher than" only when q < 0.05; any
// other difference is described (which condition has the larger mean, whether the
// samples overlap) and its q named as not a clear result.

import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { above, deltaText, isClear, pairTest, qText, samplesText, strongestFirst, valueText } from "./words";

type Metric = Pick<MetricSpec, "format" | "unit">;

/** The conditions with a mean, highest first. */
const ranked = (groups: readonly StripGroup[]) => groups.filter((g) => g.mean !== null && g.n > 0).sort((a, b) => b.mean! - a.mean!);

/** Why a pair has no q: the test did not run, or there was no test. */
const untested = (t: Contrast | null) => (t ? "the test could not be run" : "not tested");

/** The panel's one sentence: the highest and lowest condition, and whether their difference is clear. */
export function findingSentence(metric: Metric, groups: readonly StripGroup[], tests: readonly Contrast[]): string {
  const order = ranked(groups);
  if (order.length === 0) return "No sample has a value for this measure.";
  const top = order[0]!;
  const v = (g: StripGroup) => valueText(g.mean, metric);
  if (order.length === 1) return `Mean ${v(top)} in ${top.name}, from ${samplesText(top.n)}; nothing to compare it with.`;
  const bottom = order[order.length - 1]!;
  const t = pairTest(tests, top.name, bottom.name);
  const every = above(top, bottom);
  if (t && isClear(t.q)) {
    const lead = every ? `Every ${top.name} sample is above every ${bottom.name} sample` : `Higher in ${top.name} than in ${bottom.name}`;
    return `${lead}: mean ${v(top)} against ${v(bottom)} (${qText(t.q)}).`;
  }
  const ends = order.length > 2 ? ", the highest and lowest" : "";
  const means = `Mean ${v(top)} in ${top.name} against ${v(bottom)} in ${bottom.name}${ends}`;
  if (!t || t.q === null) return `${means}; ${untested(t)}.`;
  return `${means}; ${every ? "no sample overlaps, but " : ""}${qText(t.q)} is not a clear result.`;
}

/** The caption: the strongest test of the measure, its higher condition first. */
export function captionLine(tests: readonly Contrast[]): string {
  const best = strongestFirst(tests)[0];
  if (!best) return tests.length ? `Not tested: ${tests[0]!.reason || "too few samples"}.` : "Not tested.";
  const flip = (best.delta ?? 0) < 0;
  const [hi, lo] = flip ? [best.b, best.a] : [best.a, best.b];
  const d = best.delta === null ? null : Math.abs(best.delta);
  return `${hi} against ${lo}: Cliff's δ ${deltaText(d)}, ${qText(best.q)}.`;
}

/** Two or three words for the results list. */
export function gist(groups: readonly StripGroup[], tests: readonly Contrast[]): string {
  const ran = strongestFirst(tests);
  if (ran.length === 0) return "Not tested";
  if (!isClear(ran[0]!.q)) return "No clear difference";
  const top = ranked(groups)[0];
  return top ? `Highest in ${top.name}` : "A clear difference";
}

/** One short line when some condition has fewer than five samples; null otherwise. */
export function smallSamplesLine(minN: number): string | null {
  if (!(Number.isFinite(minN) && minN > 0 && minN < 5)) return null;
  return `As few as ${samplesText(minN)} per condition, so read every dot, not only the means.`;
}

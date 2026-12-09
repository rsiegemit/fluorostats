// What a result panel says: its finding, its one-line caption, the two-word gist in
// the results list, and the small-sample line. Every number is one the run wrote (its
// per-sample values and tests); nothing here tests anything.
//
// Style: short sentences, numbers in parentheses, no semicolons.
// Honesty: a difference is "clear" only when q < 0.05. Otherwise the finding says
// where the means lie and whether the samples overlap, and that the difference isn't
// clear, with its q.

import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { above, deltaText, isClear, pairTest, qText, samplesText, strongestFirst, valueText } from "./words";

type Metric = Pick<MetricSpec, "format" | "unit">;

/** The conditions with a mean, highest first. */
const ranked = (groups: readonly StripGroup[]) => groups.filter((g) => g.mean !== null && g.n > 0).sort((a, b) => b.mean! - a.mean!);

/** "3 samples each", "3–5 samples each". */
export function eachText(a: StripGroup, b: StripGroup): string {
  const [lo, hi] = [Math.min(a.n, b.n), Math.max(a.n, b.n)];
  return `${lo === hi ? lo : `${lo}–${hi}`} samples each`;
}

/**
 * Why there is no test, in a few words, from the run's tables: a condition with fewer
 * than two samples, the test's own reason, or a measure this analysis does not test.
 */
export function whyUntested(groups: readonly StripGroup[], test: Contrast | null): string {
  const few = groups.find((g) => g.n < 2 && (!test || g.name === test.a || g.name === test.b));
  if (few) return `too few samples in ${few.name}`;
  if (test?.reason) return test.reason.startsWith("n<") ? "too few samples" : test.reason;
  return test ? "the test could not be run" : "this analysis does not test this measure";
}

/** The second sentence: is the difference between two conditions clear, and do their samples overlap. */
function claritySentence(hi: StripGroup, lo: StripGroup, t: Contrast | null): string {
  const every = above(hi, lo);
  if (!t || t.q === null) return ""; // the caption says why it was not tested
  if (isClear(t.q)) return every ? `Every ${hi.name} sample is above every ${lo.name} sample, a clear difference (${qText(t.q)}).` : `The difference is clear (${qText(t.q)}).`;
  if (every) return `The groups don't overlap, but with ${eachText(hi, lo)} the difference isn't clear (${qText(t.q)}).`;
  return `The groups overlap, and the difference isn't clear (${qText(t.q)}).`;
}

/** The panel's finding: where the means lie, then whether the difference is clear. */
export function findingSentence(metric: Metric, groups: readonly StripGroup[], tests: readonly Contrast[]): string {
  const order = ranked(groups);
  if (order.length === 0) return "No sample has a value for this measure.";
  const top = order[0]!;
  const v = (g: StripGroup) => valueText(g.mean, metric);
  if (order.length === 1) return `Mean ${v(top)} in ${top.name}, from ${samplesText(top.n)}. Nothing to compare it with.`;
  const bottom = order[order.length - 1]!;
  const lead = order.length > 2 ? `Highest in ${top.name} (${v(top)}), lowest in ${bottom.name} (${v(bottom)}).` : `Higher mean in ${top.name} (${v(top)}) than in ${bottom.name} (${v(bottom)}).`;
  return [lead, claritySentence(top, bottom, pairTest(tests, top.name, bottom.name))].filter(Boolean).join(" ");
}

/** The caption: the strongest test of the measure, its higher condition first; or why it was not tested. */
export function captionLine(tests: readonly Contrast[], groups: readonly StripGroup[] = []): string {
  const best = strongestFirst(tests)[0];
  if (!best) return `Not tested: ${whyUntested(groups, tests[0] ?? null)}.`;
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
  return `As few as ${samplesText(minN)} per condition. Read every dot, not only the means.`;
}

// What a result panel says: its finding, its one-line caption, the two-word gist in
// the results list, and the small-sample line. Every number is one the run wrote (its
// per-sample values and tests); nothing here tests anything.
//
// Style: short sentences, numbers in parentheses, no semicolons.
// Honesty: a difference is "clear" only when q < 0.05. Otherwise the finding says
// where the means lie and whether the samples overlap, and that the difference isn't
// clear, with its q.

import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { minimumP } from "../summaryModel";
import { SIGNIFICANT, above, deltaOf, deltaText, higherOf, isClear, pairTest, qText, samplesText, statText, strongestFirst, valueText } from "./words";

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
 * than two samples or the test's own reason; null for a measure this analysis does not
 * test, which the results list already says.
 */
export function whyUntested(groups: readonly StripGroup[], test: Contrast | null): string | null {
  const few = groups.find((g) => g.n < 2 && (!test || g.name === test.a || g.name === test.b));
  if (few) return `too few samples in ${few.name}`;
  if (test?.reason) return test.reason.startsWith("n<") ? "too few samples" : test.reason;
  return test ? "the test could not be run" : null;
}

/** "Not tested: too few samples." or, with no reason to give, "Not tested." */
export const notTestedText = (why: string | null) => (why ? `Not tested: ${why}.` : "Not tested.");

/**
 * The second sentence: a clear difference with its q, or else only whether the samples
 * overlap (the caption gives q, and the run's caveat says once why few samples keep q up).
 */
function claritySentence(hi: StripGroup, lo: StripGroup, t: Contrast | null): string {
  const every = above(hi, lo);
  if (!t || t.q === null) return ""; // the caption says why it was not tested
  if (isClear(t.q)) return every ? `Every ${hi.name} sample is above every ${lo.name} sample, a clear difference (${qText(t.q)}).` : `The difference is clear (${qText(t.q)}).`;
  return every ? "Their samples don't overlap." : "Their samples overlap.";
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

/** The caption: the strongest test of the measure as the run wrote it, its higher condition in words; or why it was not tested ("" when the list already says). */
export function captionLine(tests: readonly Contrast[], groups: readonly StripGroup[] = []): string {
  const best = strongestFirst(tests)[0];
  if (!best) {
    const why = whyUntested(groups, tests[0] ?? null);
    return why ? notTestedText(why) : "";
  }
  const hi = higherOf(best);
  return `${deltaOf(best)} ${deltaText(best.delta)} (${hi ? `${hi} higher` : "no tendency"}), ${qText(best.q)}.`;
}

/** "3", "3–5": the range of samples per condition. */
const rangeText = (ns: number[]) => (Math.min(...ns) === Math.max(...ns) ? `${ns[0]}` : `${Math.min(...ns)}–${Math.max(...ns)}`);

/**
 * The run's one caveat, said once above its panels: no difference is clear, and with
 * fewer than five samples per condition, how low p can go at all. Null when a test is
 * clear (its panel says so) or nothing was tested.
 */
export function runCaveat(tests: readonly Contrast[]): string | null {
  const ran = tests.filter((t) => t.q !== null);
  if (ran.length === 0 || ran.some((t) => isClear(t.q))) return null;
  const head = `No difference in this run is clear (every q ≥ ${SIGNIFICANT}).`;
  const sized = ran.filter((t) => t.nA !== null && t.nB !== null);
  const ns = sized.flatMap((t) => [t.nA!, t.nB!]);
  if (ns.length === 0 || Math.min(...ns) >= 5) return head;
  const floor = Math.min(...sized.map((t) => minimumP(t.nA!, t.nB!)));
  return `${head} With ${rangeText(ns)} samples per condition, no test here can reach p below ${statText(floor)} before correction.`;
}

/** Two or three words for the results list. */
export function gist(groups: readonly StripGroup[], tests: readonly Contrast[]): string {
  const ran = strongestFirst(tests);
  if (ran.length === 0) return "Not tested";
  if (!isClear(ran[0]!.q)) return "No clear difference";
  const top = ranked(groups)[0];
  return top ? `Highest in ${top.name}` : "A clear difference";
}



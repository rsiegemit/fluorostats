// What a result panel says: its finding, its one-line caption, the two-word gist in
// the results list, and the small-sample line. Every number is one the run wrote (its
// per-sample values and tests); nothing here tests anything.
//
// Style: short sentences, numbers in parentheses, no semicolons.
// Honesty: a difference is "clear" only when q < 0.05. Otherwise the finding says
// where the means lie and whether the samples overlap, and that the difference isn't
// clear, with its q.

import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { columnInProse, columnMetric, inProse, shownUnits } from "@/lib/metrics";
import { SAME_DEPTH_RULE, depthsAlike } from "@/lib/sameDepth";
import { middleTruncate } from "@/lib/distinctNames";
import { SEPARATELY } from "@/lib/copy";
import { pyG } from "@/lib/windows";
import { SIG_FIGS, chartDecimals, fmtSig, listed, isClear } from "@/lib/format";
import { deltaSize, minimumP } from "../summaryModel";
import { NO_SAMPLE_VALUE, SIGNIFICANT, above, isSecondary, boundSpan, censoredWho, deltaText, meanText, qText, runTest, capitalFirst, said, saidFirst, samplesText, sigText, statCeil, strongestFirst, uText, valueText, withUnitText } from "./words";

type Metric = Pick<MetricSpec, "format" | "unit"> & { column?: string };

/** The conditions with samples whose value lies beyond the depths sampled (λ longer than the stack): right-censored, not missing. */
const censoredGroups = (groups: readonly StripGroup[]) => groups.filter((g) => (g.censoredAbove ?? 0) > 0);

/** The conditions with samples but no value for the measure (no accepted fit, no domains), less those whose values are censored (said apart). */
const unmeasured = (groups: readonly StripGroup[]) => groups.filter((g) => g.n === 0 && g.nPrimary > 0 && !g.censoredAbove).map((g) => g.name);

/**
 * "The value lies beyond the depths sampled in 3 of 3 Cond 7 samples (> 92 µm): right-censored, …"
 * ("" when no value is censored). The means leave those samples out, so they are biased low.
 */
function censoredSentence(metric: Metric, groups: readonly StripGroup[]): string {
  const c = censoredGroups(groups);
  if (!c.length) return "";
  const bound = (g: StripGroup) => (g.censorBound != null ? ` (> ${boundSpan(g.censorBound, g.censorBoundTop, (v) => valueText(v, metric))})` : "");
  const parts = c.map((g) => `${g.censoredAbove} of ${g.nPrimary} ${said(g.name)} samples${bound(g)}`);
  // a mean is biased low only where some of its condition's samples were measured and others lie beyond
  const biased = c.some((g) => g.n > 0) ? ", so the means of the measured samples are biased low" : "";
  return `The value lies beyond the depths sampled in ${listText(parts)}: right-censored, not missing${biased}. Compare the AUC, which is not censored.`;
}

/** "24 h and 72 h have no accepted fit, so they are left out." ("" when every condition has a value). */
function unmeasuredSentence(metric: Metric, groups: readonly StripGroup[]): string {
  const none = unmeasured(groups);
  if (!none.length) return "";
  // every sample without a usable volume: that is the reason, never a bare "no value"
  const empty = groups.filter((g) => none.includes(g.name)).every((g) => (g.noVolume ?? 0) >= g.nPrimary);
  const why = empty ? "no usable volume" : metric.column ? (columnMetric(metric.column).info.missingWhy ?? "no value") : "no value";
  return `${capitalFirst(listText(none.map(said)))} ${none.length === 1 ? "has" : "have"} ${why}, so ${none.length === 1 ? "it is" : "they are"} left out.`;
}

/** The conditions with a mean, highest first. */
const ranked = (groups: readonly StripGroup[]) => groups.filter((g) => g.mean !== null && g.n > 0).sort((a, b) => b.mean! - a.mean!);

/** The pair a panel's finding is about: the highest mean against the lowest; null with fewer than two conditions with a value. */
export function findingPair(groups: readonly StripGroup[]): { a: string; b: string } | null {
  const order = ranked(groups);
  return order.length >= 2 ? { a: order[0]!.name, b: order[order.length - 1]!.name } : null;
}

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
  // one sample in every condition: said of them all, never of the one a test happened to name
  const sampled = groups.filter((g) => g.nPrimary > 0);
  if (sampled.length >= 2 && sampled.every((g) => g.n === 1 && g.nPrimary === 1)) return "every condition has one sample";
  // one condition has nothing to compare with, however many samples it has: that is the reason (r15 quant walk S12)
  if (!test && sampled.length < 2) return null;
  // the run's own reason, when it gave one in words, is the one reason said everywhere (its tables, Methods: L17)
  if (test?.reason && test.reason !== TIED && !test.reason.startsWith("n<")) return test.reason;
  const few = groups.find((g) => g.n < 2 && (!test || g.name === test.a || g.name === test.b));
  // samples with no value (a fit that failed, nothing found) are not too few samples: said as they are
  if (few && few.nPrimary > few.n)
    return few.n ? `only ${few.n} of the ${few.nPrimary} samples of ${said(few.name)} has a value for this measure` : `no sample of ${said(few.name)} has a value for this measure`;
  // one sample is a sample, not too few of them: the test needs two in each condition
  if (few) return `${said(few.name)} has ${few.n === 1 ? "one sample" : "no sample"}, and a test needs at least two in each condition`;
  if (test?.reason === TIED) return allZero(groups) ? "every sample measured 0" : "every sample has the same value";
  if (test?.reason) return test.reason.startsWith("n<") ? "too few samples" : test.reason;
  // an older run's tests hold p but no q (no correction across its tests): its p said, never "could not be run"
  if (test && test.p !== null && test.q === null) return `this older run recorded ${qText(test.p, "p")} but no q, so it is not read as clear or not`;
  return test ? "the test could not be run" : null;
}

/** The run's reason for a pair whose samples all share one value (`stats.mann_whitney`). */
const TIED = "all values tied";

/** Whether every condition's samples measured 0 (nothing found in any): a reason worth saying in words. */
const allZero = (groups: readonly StripGroup[]) => groups.length > 0 && groups.every((g) => g.mean === 0);

/** The reason in words the run gave for a measure it did not test ("the window ends inside the first 3 slices every profile is normalised to"), shown on its row; null for a bare count or a tie, which the board says its own way. */
export const runReason = (tests: readonly Contrast[]): string | null => tests.find((t) => t.q === null && t.reason && t.reason !== TIED && !t.reason.startsWith("n<"))?.reason ?? null;

/** "Not tested: too few samples." or, with no reason to give, "Not tested." */
export const notTestedText = (why: string | null) => (why ? `Not tested: ${why}.` : "Not tested.");

/**
 * The second sentence: a clear difference with its q, or else only whether the samples
 * overlap (the caption gives q, and the run's caveat says once why few samples keep q up).
 */
function claritySentence(hi: StripGroup, lo: StripGroup, t: Contrast | null): string {
  const every = above(hi, lo);
  if (!t || t.q === null) return ""; // the caption says why it was not tested
  // its q is the caption's, one line under the chart: said once
  // a test chosen after seeing the run is exploratory: its q is below 0.05, never called a clear result (carry-over cells N7)
  if (isClear(t.q) && t.afterRun) return `${every ? "Their samples don't overlap, and q" : "Q"} is below ${SIGNIFICANT} in a test chosen after the run (exploratory).`;
  if (isClear(t.q)) return every ? `Every ${said(hi.name)} sample is above every ${said(lo.name)} sample, a clear difference.` : "The difference is clear.";
  return every ? "Their samples don't overlap." : "Their samples overlap.";
}

/** Names longer than this are shortened in the sentences (`shortName`): a headline never runs on for lines. */
const LONG_NAME = 40;
/** A long condition name with its middle left out at word breaks (lib/distinctNames `middleTruncate`, aes A12: never "fibro…1 10 ng"); a short one as it is; either isolated when it is written right to left. */
export const shortName = (name: string) => isolate(name.length <= LONG_NAME ? name : middleTruncate(name, LONG_NAME));

/**
 * The conditions' names in full, one a line, for the tooltip of a sentence that shortens them: those that are long, and
 * those the sentence says otherwise as `listed` (the card's `listedAs` groups, index for index); undefined when none is.
 */
export function longNames(groups: readonly Pick<StripGroup, "name">[], listed: readonly Pick<StripGroup, "name">[] = groups): string | undefined {
  const cut = groups.map((g) => g.name).filter((n, i) => n.length > LONG_NAME || listed[i]!.name !== n);
  return cut.length ? cut.join("\n") : undefined;
}

/** The groups and tests with their conditions' names as the sentences say them (`shortName`). */
export const shortGroups = (groups: readonly StripGroup[]) => groups.map((g) => ({ ...g, name: isolate(shortName(g.name)) }));
export const shortTests = (tests: readonly Contrast[]) => tests.map((t) => ({ ...t, a: isolate(shortName(t.a)), b: isolate(shortName(t.b)) }));

/** The mean tied conditions share: whole when every sample of theirs is the same whole count, "(1)" never "(1.00)" (r13 paper N13). */
const tiedMeanText = (groups: readonly StripGroup[], metric: Metric, decimals?: number) => {
  const values = groups.flatMap((g) => g.points.map((p) => p.value));
  const one = values.length > 0 && values.every((x) => Number.isInteger(x) && x === values[0]);
  return metric.format === "number" && one ? withUnitText(fmtSig(values[0]!, 0), metric) : meanText(groups[0]!.mean, metric, decimals);
};

/** One precision for the means a sentence names side by side: the decimals of the largest's three figures ("4.00 …
    0.50"), never "4.00" beside "0.500" (r15 ood L3); a large largest keeps each its own (whole, rounded to three figures). */
function sentenceDecimals(metric: Metric, groups: readonly StripGroup[]): number | undefined {
  const d = chartDecimals(groups.map((g) => (metric.format === "percent" ? (g.mean ?? 0) * 100 : (g.mean ?? 0))));
  return d > 0 ? d : undefined;
}

/** The panel's finding: where the means lie, then whether the difference is clear. */
export function findingSentence(metric: Metric, fullGroups: readonly StripGroup[], fullTests: readonly Contrast[]): string {
  const groups = shortGroups(fullGroups);
  const tests = shortTests(fullTests);
  const order = ranked(groups);
  const censored = censoredSentence(metric, groups);
  if (order.length === 0) return [NO_SAMPLE_VALUE, censored].filter(Boolean).join(" ");
  const top = order[0]!;
  const v = (g: StripGroup) => meanText(g.mean, metric);
  if (order.length === 1) {
    // the others' values lie beyond the depths sampled: censored, so there is something to compare with, only not as a mean
    const beyond = censoredGroups(groups).filter((g) => g.n === 0);
    // one condition in all: the list's note says there is nothing to compare, so no card does (r29 real-data N6)
    const alone = groups.filter((g) => g.nPrimary > 0).length < 2;
    const rest = beyond.length ? `${capitalFirst(listText(beyond.map((g) => said(g.name))))} ${beyond.length === 1 ? "has" : "have"} no measured value to compare it with.` : alone ? "" : "Nothing to compare it with.";
    // a count's one whole value whole: "Mean 31", never "31.0" (r15 quant walk S12)
    // one sample: its value, never the "mean" of one (design r3 R3-5)
    const lead = top.n === 1 ? `${tiedMeanText([top], metric)} in ${said(top.name)} (one sample).` : `Mean ${tiedMeanText([top], metric)} in ${said(top.name)}, from ${samplesText(top.n)}.`;
    return [lead, rest, censored].filter(Boolean).join(" ");
  }
  const bottom = order[order.length - 1]!;
  // means equal as shown: no condition is higher, whatever the last digits say
  if (v(top) === v(bottom)) {
    const same = order.length > 2 ? `The same mean in every condition (${v(top)}).` : `The same mean in ${said(top.name)} and ${said(bottom.name)} (${v(top)}).`;
    return [same, claritySentence(top, bottom, runTest(tests, top.name, bottom.name))].filter(Boolean).join(" ");
  }
  // a name that ends in brackets takes its value after a colon, never a second pair of brackets (L4)
  // a "highest" or "lowest" among several conditions that rests on one sample says so (r17 synthetic S5)
  const shown = (g: StripGroup) => `${meanText(g.mean, metric, sentenceDecimals(metric, [top, bottom]))}${g.n === 1 && order.length > 2 ? ", 1 sample" : ""}`;
  const at = (g: StripGroup) => (/\)\s*$/.test(g.name) ? `${said(g.name)}: ${shown(g)}` : `${said(g.name)} (${shown(g)})`);
  // a censored condition may lie above any measured mean: never name a highest one then
  const lead = censored
    ? `Of the measured samples, the mean is ${order.length > 2 ? `highest in ${at(top)} and lowest in ${at(bottom)}` : `higher in ${at(top)} than in ${at(bottom)}`}, but which condition is highest is not known.`
    : order.length > 2
      ? `Highest in ${at(top)}, lowest in ${at(bottom)}.`
      : `Higher mean in ${at(top)} than in ${at(bottom)}.`;
  return [lead, claritySentence(top, bottom, runTest(tests, top.name, bottom.name)), censored, unmeasuredSentence(metric, groups)].filter(Boolean).join(" ");
}

/** "n = 2", "n = 3 and 2": the samples behind a pair's test. */
const nText = (hi: StripGroup, lo: StripGroup) => `n = ${hi.n === lo.n ? hi.n : `${hi.n} and ${lo.n}`}`;

/**
 * How the lead's pair sits, after where the means lie, its q last: "no overlap · clear, q = 0.0019", "samples overlap ·
 * not resolved, q = 0.34"; [] untested. The sample size is named when no test of so few samples could be clear, unless the
 * board's header says no test is (`noneSaid`) or the test across all conditions is clear.
 */
function leadClarity(hi: StripGroup, lo: StripGroup, t: Contrast | null, overallQ: number | null, noneSaid: boolean, ofPair = false): string[] {
  if (!t || t.q === null) return [];
  const every = above(hi, lo);
  // never "q" at a line's end, its value on the next (aes N10); with more than two conditions the q is the highest and
  // lowest pair's, said so beside the test across all of them and its own q (r13 walk-1 M-f)
  const q = `${qText(t.q).replace(/ /g, "\u00a0")}${ofPair ? " for highest vs lowest" : ""}`;
  if (isClear(t.q) && t.afterRun) return [every ? "no overlap" : "", `${q}, test chosen after the run`];
  if (isClear(t.q)) return [every ? "no overlap" : "", `clear, ${q}`];
  // samples that do not overlap yet no clear q: one phrase on every card, "no overlap · not resolved, q = 0.1", whatever the
  // test across all conditions says ("differ overall" is the rail's word); the sample size when no test of it can be clear
  const few = !isClear(minimumP(hi.n, lo.n)) ? ` (${nText(hi, lo)})` : "";
  // one template for every pair that is not clear, overlapping or not (r13 walk-2 L18): "not resolved, q = 0.22", never
  // "not clear" (the board's header says that of every test: r10 aesthetic N26)
  return [every ? "no overlap" : "samples overlap", `not resolved${noneSaid || isClear(overallQ) ? "" : few}, ${q}`];
}

/** "24 h and 72 h beyond 475 µm (censored)": the censored conditions by their bound, the same one for all or else the depths sampled. */
function beyondText(metric: Metric, censored: readonly StripGroup[]): string {
  const los = censored.map((g) => g.censorBound ?? null);
  const his = censored.map((g) => g.censorBoundTop ?? g.censorBound ?? null);
  const known = los.every((b): b is number => b !== null);
  const bound = known ? boundSpan(Math.min(...los), Math.max(...(his as number[])), (v) => valueText(v, metric)) : "the depths sampled";
  // stacks of different depths: beyond their own depths, never a range read as one bound (r13 walk-2 L16)
  const where = bound.includes("–") ? `their stacks' depths, ${bound}` : bound;
  return `${listText(censoredWho(censored, "samples"))} beyond ${where} (censored)`;
}

/**
 * The panel's lead, one line of about 70 characters: where the means lie (their values are written on the chart), how
 * the samples sit and the pair's q ("72 h higher · no overlap · clear, q = 0.0019"; "Highest in 72 h, lowest in 4 h ·
 * not clear (n = 2) · q = 0.10"). `noneSaid`: the board's header says no difference in the run is clear, so the lead does
 * not say it again. The full sentence (`findingSentence`) is Compare's and the panel's on request.
 */
export function findingLead(metric: Metric, fullGroups: readonly StripGroup[], fullTests: readonly Contrast[], overallQ: number | null = null, noneSaid = false): string {
  const groups = shortGroups(fullGroups);
  const order = ranked(groups);
  const censored = censoredGroups(groups);
  const at = (g: StripGroup) => `${said(g.name)} (${meanText(g.mean, metric)})`;
  const beyond = censored.length ? `${SEP}${beyondText(metric, censored)}` : "";
  if (order.length === 0) return censored.length ? capitalFirst(beyondText(metric, censored)) : NO_SAMPLE_VALUE;
  if (order.length === 1) return censored.length ? `Measurable only in ${at(order[0]!)}${beyond}` : findingSentence(metric, fullGroups, fullTests);
  const [top, bottom] = [order[0]!, order[order.length - 1]!];
  if (meanText(top.mean, metric) === meanText(bottom.mean, metric)) return findingSentence(metric, fullGroups, fullTests);
  // censored values leave the measure untested: the measurable means, each with its n, never a ranking no test stands
  // behind (r13 walk-2 L17)
  if (censored.length) return `Means of the measurable: ${order.map((g) => `${said(g.name)} ${meanText(g.mean, metric)} (${g.n})`).join(", ")}${beyond}`;
  const pairTest = runTest(shortTests(fullTests), top.name, bottom.name);
  const v = (g: StripGroup) => meanText(g.mean, metric);
  // conditions that share the highest or lowest mean as shown are counted, never one named for them all (paper L17)
  // a tie is one at full precision; means that only read alike are named, the others said to be close (r15 quant walk S12)
  const tied = (g: StripGroup) => order.filter((x) => x.mean === g.mean);
  const close = (g: StripGroup) => order.filter((x) => x.mean !== g.mean && v(x) === v(g)).map((x) => said(x.name));
  const d = sentenceDecimals(metric, [top, bottom]);
  const named = (g: StripGroup) =>
    tied(g).length > 1
      ? `${tied(g).length} conditions (${tiedMeanText(tied(g), metric, d)})`
      : close(g).length
        ? `${said(g.name)} (${meanText(g.mean, metric, d)}), with ${listText(close(g))} close`
        : g.n === 1
          ? `${said(g.name)} (1 sample)`
          : said(g.name);
  // an untested pair of two says its means, never a direction no test stands behind (a 1 % difference: L18)
  const where =
    order.length > 2
      ? `Highest in ${named(top)}, lowest in ${named(bottom)}`
      : !pairTest || pairTest.q === null
        ? `Means ${meanText(top.mean, metric, d)} in ${said(top.name)} and ${meanText(bottom.mean, metric, d)} in ${said(bottom.name)}`
        : `${saidFirst(top.name)} higher`;
  const how = leadClarity(top, bottom, pairTest, overallQ, noneSaid, order.length > 2);
  // a measure switched on for the run is tested in a family of its own: its q is never read as one of the main measures'
  const apart = how.length && pairTest && isSecondary(pairTest) ? [SEPARATELY] : [];
  return [where, ...how, ...apart].filter(Boolean).join(SEP);
}

/** Whether the lead (`findingLead`) gives its pair's q: the caption's statistics then sit behind it, not on a line of their own. */
export function leadHasQ(metric: Metric, groups: readonly StripGroup[], tests: readonly Contrast[]): boolean {
  const order = ranked(shortGroups(groups));
  if (order.length < 2 || censoredGroups(groups).length) return false;
  const [top, bottom] = [order[0]!, order[order.length - 1]!];
  return meanText(top.mean, metric) !== meanText(bottom.mean, metric) && (runTest(shortTests(tests), top.name, bottom.name)?.q ?? null) !== null;
}

/** "A, B and C". */
const listText = listed;

/** Between the statistics of a caption, listed on one line as a results sheet lists them. */
const SEP = " · ";

/** A letter of Hebrew, Arabic, Syriac or Thaana, the scripts written right to left (their digits alone do not turn a name round). */
const RTL = /(?=[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}])\p{L}/u;

/**
 * A right-to-left name set apart from the sentence around it (Unicode first-strong isolate),
 * so its value in brackets, "vs" and the numbers after it keep their places; any other name as it is.
 */
const isolate = (name: string) => (RTL.test(name) && !name.startsWith("\u2068") ? `\u2068${name}\u2069` : name);

/**
 * One test as a results-sheet line, as a graphing app's results sheet lists it: "A vs B · δ +1.00 ·
 * U 0 · q = 0.094" (Cliff's δ read as A against B, as the run's tables give it; the Compare tool and
 * the tables name each statistic in full).
 */
const testText = (t: Contrast) =>
  [`${said(t.a)} vs ${said(t.b)}`, `δ ${deltaText(t.delta)}`, t.u === undefined || t.u === null ? "" : `U ${uText(t.u)}`, qText(t.q)].filter(Boolean).join(SEP);

/**
 * " · means ×0.212": the test's first condition's mean over its second's, read the way round its δ is (a fall is
 * below 1, never an unsigned ×4.73), when both are above 0.
 */
function foldText(t: Contrast, groups: readonly StripGroup[]): string {
  const [a, b] = [groups.find((g) => g.name === t.a)?.mean ?? null, groups.find((g) => g.name === t.b)?.mean ?? null];
  return a !== null && b !== null && a > 0 && b > 0 ? `${SEP}means ×${sigText(a / b)}` : "";
}

/**
 * Why a measure outside the run's tested ones has no test, in a few words on its panel. A measure whose name the run tested in other
 * units ("Mean cluster area" in px, shown in µm²) says so, never that it is not one of them.
 */
const notInFamily = (tested: readonly string[], label?: string, testedUnits?: ReadonlyMap<string, string>) =>
  label && tested.includes(label)
    ? `the run tested ${label} ${testedUnits?.get(label) ? `in ${testedUnits.get(label)}` : "in other units"}, not in these`
    : tested.length === 1
      ? `not the main measure ${NOT_MAIN}`
      : `not one of the main measures ${NOT_MAIN}`;

/** Why a measure outside the run's main ones has no test: said once, on the results list's "Not tested" heading, never under each panel (aes N3). */
const NOT_MAIN = "this run compares conditions on";

/** Whether a panel's caption only says its measure is not one the run tests (`notInFamily`), which the list's heading says once. */
export const saysNotMain = (caption: string) => caption.startsWith("Not tested: not ") && caption.endsWith(`${NOT_MAIN}.`);

/**
 * The caption: the test of the pair the finding names (highest against lowest, read
 * that way round), else the strongest test, named so; or why there is none: a reason
 * from the run's tables, or that the run tests only `tested` (its measures' names).
 * "" when there is nothing to say that the results list does not.
 */
export function captionLine(fullTests: readonly Contrast[], fullGroups: readonly StripGroup[] = [], tested: readonly string[] = [], label?: string, testedUnits?: ReadonlyMap<string, string>, control: string | null = null): string {
  const line = mainCaption(fullTests, fullGroups, tested, label, testedUnits, control);
  // the measure's tests are the run's secondary family (switched on for it, corrected apart from the main measures)
  return fullTests.some((t) => t.q !== null && isSecondary(t)) && !line.startsWith("Not tested") ? `${SEPARATELY.charAt(0).toUpperCase()}${SEPARATELY.slice(1)}${SEP}${line}` : line;
}

function mainCaption(fullTests: readonly Contrast[], fullGroups: readonly StripGroup[], tested: readonly string[], label: string | undefined, testedUnits: ReadonlyMap<string, string> | undefined, control: string | null): string {
  const tests = shortTests(fullTests);
  const groups = shortGroups(fullGroups);
  // with a control, the others are read against it: the strongest test against the control, named so
  const ctrl = control === null ? null : isolate(shortName(control));
  const againstControl = ctrl === null ? null : strongestFirst(tests.filter((t) => t.a === ctrl || t.b === ctrl))[0];
  if (againstControl) return `Against the control: ${testText(againstControl)}`;
  const order = ranked(groups);
  const headline = order.length > 1 ? runTest(tests, order[0]!.name, order[order.length - 1]!.name) : null;
  // among three or more conditions the footer names which pair it is, as "Strongest pair:" does
  if (headline && headline.q !== null) return `${order.length > 2 ? "Highest vs lowest: " : ""}${testText(headline)}${foldText(headline, groups)}`;
  const best = strongestFirst(tests)[0];
  if (best) return `${order.length > 1 ? "Strongest pair: " : ""}${testText(best)}`;
  const why = whyUntested(groups, headline ?? tests[0] ?? null) ?? (tested.length ? notInFamily(tested, label, testedUnits) : noTestsWhy(groups));
  return notTestedText(why);
}

/** Why a run has no test at all: one condition has nothing to compare with, else the run saved none (an older or a table-only run). */
const noTestsWhy = (groups: readonly StripGroup[]) => (groups.filter((g) => g.nPrimary > 0).length < 2 ? "there is only one condition" : "this run saved no tests between conditions");

/** "3", "3–5": the range of samples per condition. */
const rangeText = (ns: number[]) => (Math.min(...ns) === Math.max(...ns) ? `${ns[0]}` : `${Math.min(...ns)}–${Math.max(...ns)}`);

/** A measure's test across all its conditions (Kruskal–Wallis, three or more), as the run's caveat reads it: its name and q. */
interface OverallTest {
  label: string;
  /** The measure's column: a user's own is named as shown, never lower-cased (`columnInProse`). */
  column?: string;
  q: number | null;
  /** Whether q is an upper bound (no random arrangement reached H): said "q ≤", as its panel says it. */
  bound?: boolean;
}

/** The most measures the headline names; past it, it counts them (their names are on the panels). */
const NAMED_OVERALL = 3;

/**
 * "Volume fraction (Kruskal–Wallis q = 0.0034)", "NN distance and nucleus volume CV (Kruskal–Wallis, largest q = 0.029)",
 * "6 measures (…)": the measures that differ across all conditions, named up to `NAMED_OVERALL`; the largest q
 * rounded as each panel rounds it, so the header and the cards say one number (paper M1). A bound keeps its "≤" and is
 * rounded up as the panel rounds it (r13 corr R2); every label reads in prose, as it follows "in" (r13 corr R5).
 */
/** "in <measures>" after "differ overall": never "in in" when the first measure is itself a place ("in separate pieces") (r14 corr R1). */
export const inMeasures = (text: string): string => (/^in\b/i.test(text) ? text : `in ${text}`);

export function overallText(clear: readonly OverallTest[]): string {
  const qWords = (o: OverallTest) => (o.bound ? `q ≤ ${statCeil(o.q)}` : qText(o.q));
  const named = (o: OverallTest) => (o.column === undefined ? inProse(o.label) : columnInProse(o.column, o.label));
  if (clear.length === 1) return `${named(clear[0]!)} (Kruskal–Wallis ${qWords(clear[0]!)})`;
  const which = clear.length <= NAMED_OVERALL ? listText(clear.map(named)) : `${clear.length} measures`;
  const largest = clear.reduce((a, b) => (b.q! > a.q! || (b.q === a.q && b.bound) ? b : a));
  return `${which} (Kruskal–Wallis, largest ${qWords(largest)})`;
}

/**
 * The run's caveat as its headline and the reason behind it ("" when there is none to give): the board shows the reason on request.
 * When no pair is clear but a test across all the conditions is (`overall`), the conditions differ, only no single pair can be told apart.
 */
export function runCaveatParts(tests: readonly Contrast[], overall: readonly OverallTest[] = []): { head: string; why: string } | null {
  const ran = tests.filter((t) => t.q !== null);
  if (ran.length === 0 || ran.some((t) => isClear(t.q))) return null;
  const clear = overall.filter((o) => isClear(o.q));
  const head = clear.length
    ? `The conditions differ overall ${inMeasures(overallText(clear))}, but no single pair can be resolved at this sample size (every pairwise q ≥ ${SIGNIFICANT}).`
    : `No difference in this run is clear (every q ≥ ${SIGNIFICANT}).`;
  const sized = ran.filter((t) => t.nA !== null && t.nB !== null);
  const ns = sized.flatMap((t) => [t.nA!, t.nB!]);
  if (ns.length === 0 || Math.min(...ns) >= 5) return { head, why: "" };
  const floor = Math.min(...sized.map((t) => minimumP(t.nA!, t.nB!)));
  // the range is the tests' own: a measure with fewer samples was not tested, and says so on its panel
  // three significant figures, never rounded to a round number a test can go below (4 v 5: 0.0159, not 0.016)
  return { head, why: `The tests compare ${rangeText(ns)} samples per condition, so the smallest p any ${clear.length ? "pair " : ""}can reach before correction is ${floor.toPrecision(SIG_FIGS)}.` };
}

/** The largest effect among a measure's tests that ran, in words for the results list ("samples don't overlap", "medium effect"); "" when none ran. */
export function effectText(tests: readonly Contrast[], groups: readonly StripGroup[] = []): string {
  // the pair the panel's finding is about (highest against lowest), so the list never says "don't overlap" beside a panel that says they do
  const pair = findingPair(groups);
  const headline = pair ? runTest(tests, pair.a, pair.b) : null;
  const own = headline && headline.q !== null && headline.delta !== null;
  const ran = (own ? [headline] : tests.filter((t) => t.q !== null && t.delta !== null)).sort((x, y) => Math.abs(y.delta!) - Math.abs(x.delta!));
  if (!ran.length) return "";
  // in words, as the panel explains Cliff's δ: the largest it can be is samples that never overlap
  const largest = Math.abs(ran[0]!.delta!);
  const effect = largest === 1 ? "samples don't overlap" : `${deltaSize(largest)} effect`;
  // the panel's pair was not tested (stacks of different depths, censored λ): the pair it is about is named (r13 walk-6 L15/L16);
  // so too beside conditions whose values lie beyond the stack, which the row's words name (r15 walk-6 L16)
  return (pair && !own) || censoredGroups(groups).length ? `${ran[0]!.a} vs ${ran[0]!.b}: ${effect}` : effect;
}

/**
 * Measures strongest first, by their strongest test (smallest q, then largest |δ|): a measure's test across all its
 * conditions (`overallQ`) counts when its q is the smaller. Untested ones after, in their order.
 */
export function strongestMeasures<T extends { column: string }>(metrics: readonly T[], testsOf: (column: string) => Contrast[], overallQ: (column: string) => number | null = () => null): T[] {
  const rank = (m: T) => {
    const tests = testsOf(m.column);
    const best = strongestFirst(tests)[0] ?? null;
    const qs = [best?.q ?? null, overallQ(m.column)].filter((q): q is number => q !== null && Number.isFinite(q));
    // a measure switched on for the run is tested in its own family: ranked after every main measure (lead decision 1)
    return qs.length ? { apart: tests.some(isSecondary) ? 1 : 0, q: Math.min(...qs), delta: Math.abs(best?.delta ?? 0) } : null;
  };
  const ranks = new Map(metrics.map((m) => [m.column, rank(m)]));
  return metrics
    .map((m, i) => ({ m, i }))
    .sort((x, y) => {
      const [a, b] = [ranks.get(x.m.column) ?? null, ranks.get(y.m.column) ?? null];
      if (!a || !b) return (a ? -1 : b ? 1 : 0) || x.i - y.i;
      return a.apart - b.apart || a.q - b.q || b.delta - a.delta || x.i - y.i;
    })
    .map(({ m }) => m);
}
/** A time point's mark in a sample's name ("s1.tif [t 3]", "s1_t3"): the file it is a time point of is the name without it. */
const TIME_POINT = /(\s*\[t \d+\]|_t\d+)$/;

/** The independent files behind each condition's samples when time points were counted as samples (their names without the time point). */
export function filesPerCondition(table: { columns: string[]; rows: unknown[][] }, group: string, label: string): Map<string, number> {
  const [gi, li] = [table.columns.indexOf(group), table.columns.indexOf(label)];
  const files = new Map<string, Set<string>>();
  for (const r of table.rows) {
    const g = String(r[gi] ?? "");
    files.set(g, (files.get(g) ?? new Set()).add(String(r[li] ?? "").replace(TIME_POINT, "")));
  }
  return new Map([...files].map(([g, f]) => [g, f.size]));
}

/**
 * A run's tests when it counted a time-lapse's time points as samples: none is read as clear or not, since the
 * time points of one file are repeated measures, not independent samples (pseudo-replication). Each says why, and
 * what a test of the files themselves could reach: with 2 files against 2 no exact p goes below 0.33.
 */
export function pseudoReplicated(tests: readonly Contrast[], files: ReadonlyMap<string, number>): Contrast[] {
  return tests.map((t) => {
    if (t.q === null) return t;
    const [fa, fb] = [files.get(t.a) ?? 0, files.get(t.b) ?? 0];
    const floor = minimumP(fa, fb);
    const reach = fa && fb ? `: ${fa} and ${fb} independent files, whose own test cannot go below ${qText(floor, "p")}${!isClear(floor) ? ", so none can be clear" : ""}` : "";
    return { ...t, q: null, reason: `its time points were counted as samples, but they are repeated measures of one file${reach}` };
  });
}

/** Two or three words for the results list; `overallQ` is the measure's test across all its conditions, when it has one. */
export function gist(groups: readonly StripGroup[], tests: readonly Contrast[], overallQ: number | null = null): string {
  const ran = strongestFirst(tests);
  // nothing tested: why, in two words, when every test gives the same reason
  if (ran.length === 0) return tests.length > 0 && tests.every((t) => t.reason === TIED) ? (allZero(groups) ? "None in any sample" : "Every sample the same") : censoredGroups(groups).length ? "Not tested (censored)" : "Not tested";
  // no pair resolved, yet the conditions differ across all of them: never "No clear difference" beside a clear Kruskal–Wallis
  // values beyond the depths sampled: the test across all conditions is refused, so the measure is untested, never "No clear difference"
  // a pair tested beside censored conditions: its verdict, and who is censored, never "Not tested" (r15 ood N13)
  const untestable = censoredGroups(groups);
  if (!isClear(ran[0]!.q)) return isClear(overallQ) ? "Differ overall" : untestable.length ? `No clear difference; ${listText(untestable.map((g) => said(g.name)))} censored` : "No clear difference";
  const order = ranked(groups);
  const top = order[0];
  // "Highest" only among three or more: of two, one is higher
  const most = groups.filter((g) => g.nPrimary > 0).length === 2 ? "Higher" : "Highest";
  const censored = censoredGroups(groups);
  if (censored.length) return `Beyond the depths sampled in ${listText(censored.map((g) => said(g.name)))}`;
  const none = unmeasured(groups);
  if (top && none.length) return `${most} measured in ${said(top.name)}, none in ${none.map(said).join(", ")}`;
  // a test chosen after the run is exploratory, said so even in two words
  if (ran[0]!.afterRun) return top ? `${most} in ${said(top.name)} (exploratory)` : "Exploratory";
  return top ? `${most} in ${said(top.name)}` : "A clear difference";
}

/**
 * A full-depth window's note when its samples' stacks reach different depths (`window_covered_um_full`, primary
 * samples): a deeper stack sums more of the profile, so the values do not compare. Null for any other measure,
 * or when every stack covers about the same depth.
 */
export function mixedDepthNote(table: { columns: string[]; rows: unknown[][] }, column: string): string | null {
  if (!column.endsWith("_full")) return null;
  const [ci, ri, zi] = [table.columns.indexOf("window_covered_um_full"), table.columns.indexOf("role"), table.columns.indexOf("voxel_z_um")];
  if (ci < 0) return null;
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const stacks = table.rows
    .filter((r) => ri < 0 || r[ri] !== "aux")
    .filter((r) => finite(r[ci]))
    .map((r): [number, number] => [r[ci] as number, zi >= 0 && finite(r[zi]) ? r[zi] : Number.NaN]);
  if (depthsAlike(stacks)) return null;
  const depths = stacks.map(([d]) => d);
  const [lo, hi] = [Math.min(...depths), Math.max(...depths)];
  // the depths as the run's chip and Methods write them ("475.2–499.2 µm", `pyG`), never rounded apart (r13 corr L8)
  const span = boundSpan(lo, hi, (v) => withUnitText(pyG(v), { format: "number", unit: shownUnits("µm") }));
  return `The full depth spans ${span} across the samples, and a deeper stack sums more: full-depth values are compared only between stacks that reach one depth (${SAME_DEPTH_RULE}), and not across all conditions at once.`;
}

/** A full-depth panel's pairs line when its stacks differ in depth: only pairs of one depth were tested (X16). */
export const EQUAL_DEPTH_PAIRS = "pairs of equal depth only";

/** Whether a measure's values compare between samples: not a full-depth window over stacks of different depths (`mixedDepthNote`). */
export const comparesAcross = (table: { columns: string[]; rows: unknown[][] }, column: string) => mixedDepthNote(table, column) === null;

/**
 * The tests the run's headline may lead with: those of measures whose values compare between samples. A full-depth
 * window over stacks of different depths keeps its tests on its panel, with its note, never in the headline.
 */
export const headlineTests = (tests: readonly Contrast[], table: { columns: string[]; rows: unknown[][] }) => tests.filter((t) => comparesAcross(table, testColumn(t)));

/** The board's column a test is of: its measure, and its window when it has one. */
export const testColumn = (t: Pick<Contrast, "metric" | "window">) => (t.window ? `${t.metric}_${t.window}` : t.metric);

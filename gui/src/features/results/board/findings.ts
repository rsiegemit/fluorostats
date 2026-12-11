// What a result panel says: its finding, its one-line caption, the two-word gist in
// the results list, and the small-sample line. Every number is one the run wrote (its
// per-sample values and tests); nothing here tests anything.
//
// Style: short sentences, numbers in parentheses, no semicolons.
// Honesty: a difference is "clear" only when q < 0.05. Otherwise the finding says
// where the means lie and whether the samples overlap, and that the difference isn't
// clear, with its q.

import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { columnMetric } from "@/lib/metrics";
import { deltaSize, minimumP } from "../summaryModel";
import { SIGNIFICANT, above, deltaText, isClear, runTest, capitalFirst, said, samplesText, sigText, statText, strongestFirst, uText, valueText } from "./words";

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
  const bound = (g: StripGroup) => (g.censorBound != null ? ` (> ${valueText(g.censorBound, metric)})` : "");
  const parts = c.map((g) => `${g.censoredAbove} of ${g.nPrimary} ${said(g.name)} samples${bound(g)}`);
  return `The value lies beyond the depths sampled in ${listText(parts)}: right-censored, not missing, so the means of the measured samples are biased low. Compare the AUC, which is not censored.`;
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
  const few = groups.find((g) => g.n < 2 && (!test || g.name === test.a || g.name === test.b));
  // samples with no value (a fit that failed, nothing found) are not too few samples: said as they are
  if (few && few.nPrimary > few.n)
    return few.n ? `only ${few.n} of the ${few.nPrimary} samples of ${said(few.name)} has a value for this measure` : `no sample of ${said(few.name)} has a value for this measure`;
  // one sample is a sample, not too few of them: the test needs two in each condition
  if (few) return `${said(few.name)} has ${few.n === 1 ? "one sample" : "no sample"}, and a test needs at least two in each condition`;
  if (test?.reason === TIED) return allZero(groups) ? "every sample measured 0" : "every sample has the same value";
  if (test?.reason) return test.reason.startsWith("n<") ? "too few samples" : test.reason;
  // an older run's tests hold p but no q (no correction across its tests): its p said, never "could not be run"
  if (test && test.p !== null && test.q === null) return `this older run recorded p ${statText(test.p)} but no q, so it is not read as clear or not`;
  return test ? "the test could not be run" : null;
}

/** The run's reason for a pair whose samples all share one value (`stats.mann_whitney`). */
const TIED = "all values tied";

/** Whether every condition's samples measured 0 (nothing found in any): a reason worth saying in words. */
const allZero = (groups: readonly StripGroup[]) => groups.length > 0 && groups.every((g) => g.mean === 0);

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
  if (isClear(t.q)) return every ? `Every ${said(hi.name)} sample is above every ${said(lo.name)} sample, a clear difference.` : "The difference is clear.";
  return every ? "Their samples don't overlap." : "Their samples overlap.";
}

/** Names longer than this are shortened in the sentences (`shortName`): a headline never runs on for lines. */
export const LONG_NAME = 40;
/** The characters of a long name kept before and after the ellipsis. */
const NAME_HEAD = 26;
const NAME_TAIL = 14;

/** A long condition name with its middle left out ("A very long condition name…37 °C, day 14"); a short one as it is; either isolated when it is written right to left. */
export const shortName = (name: string) => isolate(name.length <= LONG_NAME ? name : `${name.slice(0, NAME_HEAD).trimEnd()}…${name.slice(-NAME_TAIL).trimStart()}`);

/** The conditions' names in full, one a line, for the tooltip of a sentence that shortens them; undefined when none is long. */
export function longNames(groups: readonly Pick<StripGroup, "name">[]): string | undefined {
  const long = groups.map((g) => g.name).filter((n) => n.length > LONG_NAME);
  return long.length ? long.join("\n") : undefined;
}

/** The groups and tests with their conditions' names as the sentences say them (`shortName`). */
export const shortGroups = (groups: readonly StripGroup[]) => groups.map((g) => ({ ...g, name: isolate(shortName(g.name)) }));
export const shortTests = (tests: readonly Contrast[]) => tests.map((t) => ({ ...t, a: isolate(shortName(t.a)), b: isolate(shortName(t.b)) }));

/** The panel's finding: where the means lie, then whether the difference is clear. */
export function findingSentence(metric: Metric, fullGroups: readonly StripGroup[], fullTests: readonly Contrast[]): string {
  const groups = shortGroups(fullGroups);
  const tests = shortTests(fullTests);
  const order = ranked(groups);
  const censored = censoredSentence(metric, groups);
  if (order.length === 0) return ["No sample has a value for this measure.", censored].filter(Boolean).join(" ");
  const top = order[0]!;
  const v = (g: StripGroup) => valueText(g.mean, metric);
  if (order.length === 1) {
    // the others' values lie beyond the depths sampled: censored, so there is something to compare with, only not as a mean
    const beyond = censoredGroups(groups).filter((g) => g.n === 0);
    const rest = beyond.length ? `${capitalFirst(listText(beyond.map((g) => said(g.name))))} ${beyond.length === 1 ? "has" : "have"} no measured value to compare it with.` : "Nothing to compare it with.";
    return [`Mean ${v(top)} in ${said(top.name)}, from ${samplesText(top.n)}. ${rest}`, censored].filter(Boolean).join(" ");
  }
  const bottom = order[order.length - 1]!;
  // means equal as shown: no condition is higher, whatever the last digits say
  if (v(top) === v(bottom)) {
    const same = order.length > 2 ? `The same mean in every condition (${v(top)}).` : `The same mean in ${said(top.name)} and ${said(bottom.name)} (${v(top)}).`;
    return [same, claritySentence(top, bottom, runTest(tests, top.name, bottom.name))].filter(Boolean).join(" ");
  }
  // a name that ends in brackets takes its value after a colon, never a second pair of brackets (L4)
  const at = (g: StripGroup) => (/\)\s*$/.test(g.name) ? `${said(g.name)}: ${v(g)}` : `${said(g.name)} (${v(g)})`);
  // a censored condition may lie above any measured mean: never name a highest one then
  const lead = censored
    ? `Of the measured samples, the mean is ${order.length > 2 ? `highest in ${at(top)} and lowest in ${at(bottom)}` : `higher in ${at(top)} than in ${at(bottom)}`}, but which condition is highest is not known.`
    : order.length > 2
      ? `Highest in ${at(top)}, lowest in ${at(bottom)}.`
      : `Higher mean in ${at(top)} than in ${at(bottom)}.`;
  return [lead, claritySentence(top, bottom, runTest(tests, top.name, bottom.name)), censored, unmeasuredSentence(metric, groups)].filter(Boolean).join(" ");
}

/** "A, B and C". */
const listText = (items: readonly string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** Between the statistics of a caption, listed on one line as a results sheet lists them. */
const SEP = " · ";

/** A letter of Hebrew, Arabic, Syriac or Thaana, the scripts written right to left (their digits alone do not turn a name round). */
const RTL = /(?=[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}])\p{L}/u;

/**
 * A right-to-left name set apart from the sentence around it (Unicode first-strong isolate),
 * so its value in brackets, "vs" and the numbers after it keep their places; any other name as it is.
 */
export const isolate = (name: string) => (RTL.test(name) && !name.startsWith("\u2068") ? `\u2068${name}\u2069` : name);

/**
 * One test as a results-sheet line, as a graphing app's results sheet lists it: "A vs B · δ +1.00 ·
 * U 0 · q 0.094" (Cliff's δ read as A against B, as the run's tables give it; the Compare tool and
 * the tables name each statistic in full).
 */
const testText = (t: Contrast) =>
  [`${t.a} vs ${t.b}`, `δ ${deltaText(t.delta)}`, t.u === undefined || t.u === null ? "" : `U ${uText(t.u)}`, `q ${statText(t.q)}`].filter(Boolean).join(SEP);

/** " · means ×5.45": the higher mean over the lower, when both are above 0. */
const foldText = (top: StripGroup, bottom: StripGroup) =>
  top.mean !== null && bottom.mean !== null && top.mean > 0 && bottom.mean > 0 ? `${SEP}means ×${sigText(top.mean / bottom.mean)}` : "";

/**
 * Why a measure outside the run's tested ones has no test, in a few words on its panel: the board's
 * header names the main measures once (`outsideTestsText`). A measure whose name the run tested in other
 * units ("Mean cluster area" in px, shown in µm²) says so, never that it is not one of them.
 */
const notInFamily = (tested: readonly string[], label?: string, testedUnits?: ReadonlyMap<string, string>) =>
  label && tested.includes(label)
    ? `the run tested ${label} ${testedUnits?.get(label) ? `in ${testedUnits.get(label)}` : "in other units"}, not in these`
    : tested.length === 1
      ? "not the main measure this run compares conditions on"
      : "not one of the main measures this run compares conditions on";

/**
 * The board's one line on the measures it shows that the run did not test: "2 measures here are not among
 * the run's 10 main measures (Volume fraction, …), so they have no test." Null when every one is tested.
 */
export function outsideTestsText(untested: readonly string[], tested: readonly string[]): string | null {
  if (!untested.length || !tested.length) return null;
  const n = untested.length;
  const main = tested.length === 1 ? `the run's main measure (${tested[0]})` : `the run's ${tested.length} main measures (${listText(tested)})`;
  return `${n === 1 ? `${untested[0]} is` : `${n} measures here are`} not among ${main}, so ${n === 1 ? "it has" : "they have"} no test.`;
}

/**
 * The caption: the test of the pair the finding names (highest against lowest, read
 * that way round), else the strongest test, named so; or why there is none: a reason
 * from the run's tables, or that the run tests only `tested` (its measures' names).
 * "" when there is nothing to say that the results list does not.
 */
export function captionLine(fullTests: readonly Contrast[], fullGroups: readonly StripGroup[] = [], tested: readonly string[] = [], label?: string, testedUnits?: ReadonlyMap<string, string>, control: string | null = null): string {
  const tests = shortTests(fullTests);
  const groups = shortGroups(fullGroups);
  // with a control, the others are read against it: the strongest test against the control, named so
  const ctrl = control === null ? null : isolate(shortName(control));
  const againstControl = ctrl === null ? null : strongestFirst(tests.filter((t) => t.a === ctrl || t.b === ctrl))[0];
  if (againstControl) return `Against the control: ${testText(againstControl)}`;
  const order = ranked(groups);
  const headline = order.length > 1 ? runTest(tests, order[0]!.name, order[order.length - 1]!.name) : null;
  if (headline && headline.q !== null) return `${testText(headline)}${foldText(order[0]!, order[order.length - 1]!)}`;
  const best = strongestFirst(tests)[0];
  if (best) return `${order.length > 1 ? "Strongest pair: " : ""}${testText(best)}`;
  const why = whyUntested(groups, headline ?? tests[0] ?? null) ?? (tested.length ? notInFamily(tested, label, testedUnits) : null);
  return why ? notTestedText(why) : "";
}

/** "3", "3–5": the range of samples per condition. */
const rangeText = (ns: number[]) => (Math.min(...ns) === Math.max(...ns) ? `${ns[0]}` : `${Math.min(...ns)}–${Math.max(...ns)}`);

/**
 * The run's one caveat, said once above its panels: no difference is clear, and with
 * fewer than five samples per condition, how low p can go at all. Null when a test is
 * clear (its panel says so) or nothing was tested.
 */
export function runCaveat(tests: readonly Contrast[]): string | null {
  const parts = runCaveatParts(tests);
  return parts && [parts.head, parts.why].filter(Boolean).join(" ");
}

/** The run's caveat as its headline and the reason behind it ("" when there is none to give): the board shows the reason on request. */
export function runCaveatParts(tests: readonly Contrast[]): { head: string; why: string } | null {
  const ran = tests.filter((t) => t.q !== null);
  if (ran.length === 0 || ran.some((t) => isClear(t.q))) return null;
  const head = `No difference in this run is clear (every q ≥ ${SIGNIFICANT}).`;
  const sized = ran.filter((t) => t.nA !== null && t.nB !== null);
  const ns = sized.flatMap((t) => [t.nA!, t.nB!]);
  if (ns.length === 0 || Math.min(...ns) >= 5) return { head, why: "" };
  const floor = Math.min(...sized.map((t) => minimumP(t.nA!, t.nB!)));
  // the range is the tests' own: a measure with fewer samples was not tested, and says so on its panel
  // three significant figures, never rounded to a round number a test can go below (4 v 5: 0.0159, not 0.016)
  return { head, why: `The tests compare ${rangeText(ns)} samples per condition, so the smallest p any can reach before correction is ${floor.toPrecision(3)}.` };
}

/** The largest effect among a measure's tests that ran, in words for the results list ("samples don't overlap", "largest effect medium"); "" when none ran. */
export function effectText(tests: readonly Contrast[], groups: readonly StripGroup[] = []): string {
  // the pair the panel's finding is about (highest against lowest), so the list never says "don't overlap" beside a panel that says they do
  const pair = findingPair(groups);
  const headline = pair ? runTest(tests, pair.a, pair.b) : null;
  const deltas = (headline && headline.q !== null && headline.delta !== null ? [headline] : tests.filter((t) => t.q !== null && t.delta !== null)).map((t) => Math.abs(t.delta!));
  if (!deltas.length) return "";
  // in words, as the panel explains Cliff's δ: the largest it can be is samples that never overlap
  const largest = Math.max(...deltas);
  return largest === 1 ? "samples don't overlap" : `largest effect ${deltaSize(largest)}`;
}

/** Measures strongest first, by their strongest test (smallest q, then largest |δ|); untested ones after, in their order. */
export function strongestMeasures<T extends { column: string }>(metrics: readonly T[], testsOf: (column: string) => Contrast[]): T[] {
  const best = new Map(metrics.map((m) => [m.column, strongestFirst(testsOf(m.column))[0] ?? null]));
  const rank = (m: T) => best.get(m.column) ?? null;
  return metrics
    .map((m, i) => ({ m, i }))
    .sort((x, y) => {
      const [a, b] = [rank(x.m), rank(y.m)];
      if (!a || !b) return (a ? -1 : b ? 1 : 0) || x.i - y.i;
      return a.q! - b.q! || Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0) || x.i - y.i;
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
    const reach = fa && fb ? `: ${fa} and ${fb} independent files, whose own test cannot go below p ${statText(floor)}${floor >= SIGNIFICANT ? ", so none can be clear" : ""}` : "";
    return { ...t, q: null, reason: `its time points were counted as samples, but they are repeated measures of one file${reach}` };
  });
}

/** Two or three words for the results list. */
export function gist(groups: readonly StripGroup[], tests: readonly Contrast[]): string {
  const ran = strongestFirst(tests);
  // nothing tested: why, in two words, when every test gives the same reason
  if (ran.length === 0) return tests.length > 0 && tests.every((t) => t.reason === TIED) ? (allZero(groups) ? "None in any sample" : "Every sample the same") : "Not tested";
  if (!isClear(ran[0]!.q)) return "No clear difference";
  const top = ranked(groups)[0];
  const censored = censoredGroups(groups);
  if (censored.length) return `Beyond the depths sampled in ${listText(censored.map((g) => said(g.name)))}`;
  const none = unmeasured(groups);
  if (top && none.length) return `Highest measured in ${said(top.name)}, none in ${none.map(said).join(", ")}`;
  return top ? `Highest in ${said(top.name)}` : "A clear difference";
}



// The Methods sentences on a run's tests: the test its comparisons table records, the correction families, and the
// condition summaries and charts.

import type { Analysis } from "@/api/types";
import { SECONDARY } from "./families";
import { SINGLE_TEST } from "./copy";
import { listed, testText, upperFirst } from "./format";
import { inProse, metricInfo } from "./metrics";
import type { Condition } from "./record";
import { untestedOf, untestedPairsSentence, untestedSentence, type Untested } from "./methodsUntested";
import { secondaryNoun } from "./secondaryNoun";
import { exactMaxN, sdBelowN } from "./omnibusMin";

/** stats.mann_whitney's default: exact p from the rank-sum permutation distribution up to the catalog's `exact_max_n` values (r14 hc R3). */
const exactSentence = () => ` Mann–Whitney p-values are exact, from the permutation distribution of the ranks with ties included, for comparisons of up to ${exactMaxN()} samples.`;

/** The metrics a run compares between conditions, in the metric dictionary's words: with the run's
    comparisons (`tested`), only those it records a test of (λ with no accepted fit is not tested). */
function testedMetrics(analysis: Analysis | undefined, tested?: Tested | null): string {
  if (!analysis) return "";
  const recorded = tested ? new Set(tested.families.flatMap((f) => f.metrics)) : null;
  return listed(
    analysis.tested_metrics.filter((column) => !recorded || recorded.has(column)).map((column) => {
      const info = metricInfo(column, analysis.id);
      return `${inProse(info.label)}${info.perWindow ? " of each window" : ""}`;
    }),
  );
}

/** One correction family of a run's comparisons: the measures in it and how many of its tests have a p value. */
export interface CorrectionFamily {
  metrics: string[];
  n: number;
  /** The correction as the run recorded it (the table's `correction`). */
  correction?: string;
  /** The family as the run recorded it (the table's `family`): `SECONDARY` for the measures switched on for the run. */
  family?: string;
}

/** The test a run's comparisons table records, and its correction families. */
export interface Tested {
  test: string;
  families: CorrectionFamily[];
  /** Per measure, its comparisons the run did not test (no p) and why (each row's `reason`), beside those it did. */
  untested?: Untested[];
  /** How many comparisons the run did not test because their stacks differ in depth (`depth_contrasts.DEPTHS_DIFFER`). */
  depthsDiffer?: number;
}

/** A comparisons row's reason when its stacks reach different depths (`depth_contrasts.DEPTHS_DIFFER`). */
const DEPTHS_DIFFER = /\bdepths differ\b/;

/** A comparisons row, as far as Methods reads it. */
type TestRow = { metric: string; test: string; correction: string; p: number | null; reason?: string; family?: string };

/**
 * What a run's comparisons record for Methods: the first test named, and the families the
 * tests were corrected in. A family is the rows with a p value that share the `test` and
 * `correction` columns (a depth run corrects its AUC windows apart from λ); its size is
 * counted, not read from the correction's wording. Null for a table that names no test.
 */
export function testedOf(rows: readonly TestRow[]): Tested | null {
  const first = rows.find((r) => r.test);
  if (!first) return null;
  const families = new Map<string, CorrectionFamily>();
  for (const r of rows.filter((x) => x.p !== null)) {
    const key = JSON.stringify([r.test, r.correction, r.family ?? ""]);
    const f = families.get(key) ?? { metrics: [], n: 0, correction: r.correction, ...(r.family ? { family: r.family } : {}) };
    families.set(key, { ...f, metrics: f.metrics.includes(r.metric) ? f.metrics : [...f.metrics, r.metric], n: f.n + 1 });
  }
  // said once, by the full-depth rule (r13 walk-1 L-8)
  const untested = untestedOf(rows).filter((u) => !(u.reasons.length && u.reasons.every((r) => DEPTHS_DIFFER.test(r))));
  const depthsDiffer = rows.filter((r) => r.p === null && DEPTHS_DIFFER.test(r.reason ?? "")).length;
  return { test: first.test, families: [...families.values()], ...(untested.length ? { untested } : {}), ...(depthsDiffer ? { depthsDiffer } : {}) };
}

/** A run's comparisons table read and holding no test (a header alone): its Methods says no test ran, never an assumed one. */
export const NO_TESTS: Tested = { test: "", families: [] };

/** The recorded test in prose: "two-sided Mann–Whitney U" for the commands' "Mann-Whitney U, two-sided"; any other as written. */
function testWords(test: string): string {
  const m = /^(.*?),\s*(two-sided|one-sided)$/.exec(test.trim());
  return testText(m ? `${m[2]} ${m[1]}` : test.trim());
}

/** The corrections the package records, by a word of the run's own wording, in Methods' words. */
const CORRECTIONS: [RegExp, string][] = [
  [/benjamini|fdr|false.discovery/i, "Benjamini–Hochberg false-discovery-rate correction"],
  [/bonferroni/i, "Bonferroni correction"],
  [/holm/i, "Holm correction"],
];
/** A recorded correction that corrected nothing. */
const UNCORRECTED = /^\s*(none|uncorrected|no correction)\b/i;

/** One family's correction over its `n` tests, in words: named when known (unless `said`, the family before named it), "not corrected" when none, else as recorded. */
function familyCorrection(f: CorrectionFamily, of = "", said: string | null = null): string {
  const text = f.correction ?? "";
  if (UNCORRECTED.test(text)) return `not corrected for multiple tests${of ? ` (${of.trim()})` : ""}`;
  const named = CORRECTIONS.find(([re]) => re.test(text))?.[1];
  return named ? `${named === said ? "" : `${named} `}across the ${f.n} tests${of}` : `${text.trim() || "a correction not recorded"}; ${f.n} tests${of}`;
}

/** The correction `familyCorrection` names for a family, or null. */
const correctionName = (f: CorrectionFamily | undefined) => CORRECTIONS.find(([re]) => re.test(f?.correction ?? ""))?.[1] ?? null;

/**
 * The correction in prose, from the families' sizes and each one's recorded correction (`CORRECTIONS`), or null when
 * every family is a single test (nothing to correct); several families are named one by one, the one main family as
 * "these measures" when the sentence `named` its measures just before.
 */
function correctionWords(families: readonly CorrectionFamily[], analysis: Analysis | undefined, named = false): string | null {
  const corrected = families.filter((f) => f.n > 1);
  if (corrected.length === 0) return null;
  if (families.length === 1) return familyCorrection(corrected[0]!);
  const measuresOf = (f: CorrectionFamily) => listed(f.metrics.map((m) => inProse(metricInfo(m, analysis?.id).label)));
  // the secondary family (`stats_omnibus.SECONDARY_NOUN`) said as what it is (r13 walk-1 M-a); every family named by its measures, never "the 1 main measure" (r13 corr R4), with no parenthesis inside the sentence's own
  const switched = (f: CorrectionFamily) => f.family === SECONDARY;
  const noun = (f: CorrectionFamily) => (switched(f) ? secondaryNoun(f.metrics, analysis) : "");
  // the one main family's measures were named just before, as the measures tested (r14 walk-4: never listed twice)
  const main = families.filter((f) => !switched(f));
  const names = (f: CorrectionFamily) => (noun(f) ? `${noun(f)}, ${measuresOf(f)}` : named && main.length === 1 && f === main[0] ? "these measures" : measuresOf(f));
  const across = corrected.map((f, i) => familyCorrection(f, ` of ${names(f)}`, correctionName(corrected[i - 1]))).join(" and, separately, ");
  const singles = families.filter((f) => f.n <= 1);
  const closed = singles.length && noun(singles[singles.length - 1]!) ? "," : "";
  const single = singles.length ? `; ${listed(singles.map(names))}${closed} ${singles.length === 1 ? "was a single test" : "were single tests"}, not corrected` : "";
  return `${across}${single}`;
}

/** The correction after the measures, in parentheses, or after a semicolon when the last measure ends in one ("viability (by area)") (r14 corr L-b). */
const aside = (on: string, inner: string) => (on.endsWith(")") ? `${on}; ${inner}` : `${on} (${inner})`);

/** Whether condition means are drawn ± SD rather than ± SEM, on the board and in the run's figures alike
    (`stats.spread_is_sd`): every condition with a sample has fewer than `sdBelowN`; a condition with no sample does not
    decide it, as the chart leaves out a condition with no value (r14 corr M-A). */
export const spreadIsSd = (conditions: readonly Condition[]) => {
  const sampled = conditions.filter((c) => c.primary > 0);
  return sampled.length > 0 && sampled.every((c) => c.primary < sdBelowN());
};

/** The comparison sentence: the run's recorded test and correction when given (`tested`), else what the analysis runs by default; a sample is a `noun` ("image" for single-plane images). */
export function statsSentence(conditions: Condition[], analysis: Analysis | undefined, correction: string, tested?: Tested | null, figures = "", meansChart: string | null = null, noun = "stack", censoringSaid = false): string {
  if (conditions.length === 0) return "";
  // the condition tables give the SEM; the condition-means chart draws the SEM, or the SD worked back from it when
  // every condition has fewer than `sdBelowN` samples (`smallSampleSpread`); an analysis with no such chart says what
  // draws its means (`meansChart`: a depth run's profiles shade ± SEM, r13 walk-6 M7); the board's per-measure charts draw every sample and no spread; the run's own figures as `figures` says
  const sd = spreadIsSd(conditions);
  const chart = meansChart ?? `the condition-means chart draws each mean ${sd ? `± SD (the SEM × √n, as every condition has fewer than ${sdBelowN()} samples)` : "± SEM"}`;
  const base = `Values are reported per ${noun}, and the tables give each condition's mean with its SEM. ${upperFirst(chart)}; the per-measure charts draw every ${noun}'s value${figures ? `; ${figures}` : ""}.`;
  if (conditions.length < 2) return base;
  if (tested && tested.families.length === 0) return `${base} ${untestedSentence(conditions)}`;
  const measures = testedMetrics(analysis, tested);
  const [who, across] = conditions.length === 2 ? ["The two conditions were", correction] : ["Every pair of conditions was", `${correction} and pairs`];
  const on = measures ? ` on ${measures}` : "";
  const exact = exactSentence();
  const delta = "effect sizes are given as Cliff's δ.";
  if (!tested) return `${base} ${who} compared with two-sided Mann–Whitney U tests${aside(on, `Benjamini–Hochberg false-discovery-rate correction ${across}`)}; ${delta}${exact}`;
  const fix = correctionWords(tested.families, analysis, !!measures);
  const test = testWords(tested.test);
  const note = /mann.?whitney/i.test(test) ? exact : "";
  const after = `${note}${untestedPairsSentence(tested?.untested, analysis, censoringSaid)}`;
  if (!fix) return `${base} ${who} compared with a ${test} test${aside(on, SINGLE_TEST)}; ${delta}${after}`;
  return `${base} ${who} compared with ${test} tests${corrections(tested, fix, on)}; ${delta}${after}`;
}

/** The correction after the tests: several families' name measures whose labels may close a parenthesis of their own
    ("(Clark–Evans R)"), so they follow a comma, never inside the sentence's parenthesis (r14 walk-4). */
const corrections = (tested: Tested, fix: string, on: string) => (tested.families.filter((f) => f.n > 1).length > 1 ? `${on}, with ${fix}` : aside(on, fix));

/** A folder run's comparisons as its table records them (pvalues.csv); when it records none, that no test ran and why, or "". */
export function quantTestSentence(analysis: Analysis | undefined, tested: Tested | null | undefined, conditions: readonly Condition[]): string {
  if (!tested) return "";
  if (tested.families.length === 0) return conditions.length >= 2 ? untestedSentence(conditions) : "";
  const measures = testedMetrics(analysis, tested);
  const on = measures ? ` on ${measures}` : "";
  const fix = correctionWords(tested.families, analysis, !!measures);
  const test = testWords(tested.test);
  const note = /mann.?whitney/i.test(test) ? exactSentence() : "";
  return `Every pair of conditions was compared with ${fix ? `${test} tests${corrections(tested, fix, on)}` : `a ${test} test${aside(on, SINGLE_TEST)}`}; effect sizes are given as Cliff's δ.${note}${untestedPairsSentence(tested.untested, analysis)}`;
}

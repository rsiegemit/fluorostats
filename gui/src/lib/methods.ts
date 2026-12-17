// The Methods paragraph, sentence by sentence, from what a run records
// (run_config.json). The Analyze panel builds the same shape from its settings,
// so a preview and a finished run describe an analysis in the same words.
// The registry (lib/analyses.ts) names each analysis's sentences and
// `methodsParagraph` there joins them.

import type { Analysis } from "@/api/types";
import { SECONDARY } from "./families";
import { SINGLE_TEST } from "./copy";
import { asFinite, countWord, fileNames, listed, testText, withoutAside, upperFirst } from "./format";
import { conditionName, inProse, metricInfo } from "./metrics";
import { byFileName, describeSetting, flatten, isObj, settingLabel, settingValue, str, type ChannelFlag, type Condition, type Obj, type RecordView, type SizedBlank, type SkippedFile } from "./record";
import { censoredSentence, noAcceptedFit, rejectedPhrase, shortBlankSentence, shortReference, windowsReachSentence } from "./methodsDepth";
import { conditionsSentence, withTimePoints } from "./methodsConditions";
import { defaultSizeLimit, runUnits } from "./dataNotes";
import { autoLeftOutSentences, blanksLeftOutSentence, labelsLeftOutSentence } from "./methodsLeftOut";
import { untestedOf, untestedPairsSentence, untestedSentence, type Untested } from "./methodsUntested";
import { backgroundPhrase, depthCorrectionStep, diameterStep, localThresholdStep, objectSentence, sizeLimitStep, topHat } from "./methodsObjects";
import { presetSentence } from "./methodsPreset";
import { pyG, windowLabelOf, windowTitle } from "./windows";

export { rejectedFits } from "./methodsDepth";
export { omnibusOf, omnibusSentence, type Omnibus } from "./methodsOmnibus";
import { secondaryNoun } from "./secondaryNoun";
import { exactMaxN, sdBelowN } from "./omnibusMin";
import { isPlaceholderChannel } from "./channelName";
import { sampleNoun } from "./sampleNoun";

/** stats.mann_whitney's default: exact p from the rank-sum permutation distribution up to the catalog's `exact_max_n` values (r14 hc R3). */
const exactSentence = () => ` Mann–Whitney p-values are exact, from the permutation distribution of the ranks with ties included, for comparisons of up to ${exactMaxN()} samples.`;
/** `depth_figures._SEM_MIN_N`: the fewest stacks a window's ± SEM whisker is drawn from; held equal by tests/test_literals.py (r14 hc R4). */
const SEM_MIN_N = 3;
/** `plots._BOX_MIN_N`: the fewest samples a box plot draws a box (median and quartiles) from; held equal by tests/test_literals.py (r15 hc G6). */
const BOX_MIN_N = 5;

/** The sentences of one analysis; `analysis` is its catalog entry, when loaded. */
export type SentenceFn = (r: RecordView, m: Obj, analysis: Analysis | undefined, tested?: Tested | null) => string[];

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
  const untested = untestedOf(rows).filter((u) => !(u.reasons.length && u.reasons.every((r) => DEPTHS_DIFFER.test(r)))); // said once, by the full-depth rule (r13 walk-1 L-8)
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

/** The comparison sentence: the run's recorded test and correction when given (`tested`), else what the analysis runs by default; a sample is a `noun` ("image" for single-plane images). */
/** The correction after the measures, in parentheses, or after a semicolon when the last measure ends in one ("viability (by area)") (r14 corr L-b). */
const aside = (on: string, inner: string) => (on.endsWith(")") ? `${on}; ${inner}` : `${on} (${inner})`);

/** Whether condition means are drawn ± SD rather than ± SEM, on the board and in the run's figures alike
    (`stats.spread_is_sd`): every condition with a sample has fewer than `sdBelowN`; a condition with no sample does not
    decide it, as the chart leaves out a condition with no value (r14 corr M-A). */
const spreadIsSd = (conditions: readonly Condition[]) => {
  const sampled = conditions.filter((c) => c.primary > 0);
  return sampled.length > 0 && sampled.every((c) => c.primary < sdBelowN());
};

function statsSentence(conditions: Condition[], analysis: Analysis | undefined, correction: string, tested?: Tested | null, figures = "", meansChart: string | null = null, noun = "stack", censoringSaid = false): string {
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

/** The software the run used: its version, Python, and the GPU when it computed on one (`RecordView.gpu`; a CPU run says nothing of its device). */
export const versionPhrase = (r: RecordView) => {
  const setup = [r.python ? `Python ${r.python}` : "", r.gpu ? `computed on a GPU: ${r.gpu}` : ""].filter(Boolean).join("; ");
  return `fluorostats${r.version ? ` ${r.version}` : ""}${setup ? ` (${setup})` : ""}`;
};

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** A channel by its place when it has no name: "first channel" for index 0 (the files count from 0, people from 1). */
const channelOrdinal = (ch: number) => (ORDINALS[ch] ? `${ORDINALS[ch]} channel` : `channel ${ch + 1}`);

/** " (FITC)" by the channel's recorded name; " (first channel)" when no name, or only a placeholder, was recorded; " (FITC, chosen automatically)" by the names a run that chose it itself measured (`chosen`); "" else. */
function channelPhrase(ch: number | null, name: string | null | undefined, chosen: readonly string[] = []): string {
  if (ch === null) return chosen.length ? ` (${listed([...chosen])}, chosen automatically)` : "";
  return name && !isPlaceholderChannel(name) ? ` (${name})` : ` (${channelOrdinal(ch)})`;
}

/** The depth run's dye name for figures when the user gave one: the analysis's own default ("Signal") names nothing. */
const namedSignal = (label: unknown, analysis: Analysis | undefined) => {
  const s = str(label);
  return s && s !== analysis?.params.find((p) => p.name === "signal_label")?.default ? s : null;
};

const channelOf = (r: RecordView, m: Obj) => {
  const ch = asFinite(m.channel);
  return { ch, name: ch === null ? null : r.channelNames[ch] };
};

/** A choice in words, as the settings form names it, without its explanation: "Otsu (most images)" → "Otsu". */
function choiceWord(analysis: Analysis | undefined, name: string, value: string): string {
  const label = analysis?.params.find((p) => p.name === name)?.choice_labels?.[value];
  return label ? withoutAside(label) : value;
}

/** The bright-region settings by the names the settings form and the Record give them (`catalog.DOMAIN_SETTINGS`), for
    a record read before the catalog is: one name per setting everywhere (r15 paper N16). */
export const DOMAIN_SETTING_NAMES: Record<string, string> = {
  enrich: "Brighter than surroundings by",
  n_sigma: "Noise margin",
  min_signal_fraction: "Minimum signal fraction",
  min_diameter_um: "Smallest structure",
  background_sigma_um: "Surroundings scale",
  split_min_distance_um: "Split touching structures",
};

/** The recorded segmentation settings, with the form's units when the catalog is loaded, each by its one name. */
function settingsWords(params: unknown, analysis: Analysis | undefined): string {
  if (!isObj(params) || Object.keys(params).length === 0) return "";
  const byName = new Map((analysis?.params ?? []).map((p) => [p.name, p]));
  return listed(
    flatten(params).map(([k, v]) => {
      const value = byName.has(k) ? describeSetting(k, v, byName).value : settingValue(k, v);
      return `${(byName.has(k) ? settingLabel(k, byName) : (DOMAIN_SETTING_NAMES[k] ?? settingLabel(k, byName))).toLowerCase()} ${value}`;
    }),
  );
}

/** The conditions a run had no blank for, when others had one: ", except in Hollow, which had no blank stack and was not background-subtracted". */
const blankExcept = (r: RecordView) =>
  r.unblanked.length ? `, except in ${listed(r.unblanked.map(conditionName))}, which had no blank stack and ${r.unblanked.length === 1 ? "was" : "were"} not background-subtracted` : "";

/**
 * Which blank stacks were subtracted: one shared by every condition, each condition's own, and how replicate blanks
 * were combined (`depth_batch`: averaged slice by slice). "the condition's blank (no-fluorophore) stack was subtracted".
 */
function blankWords(r: RecordView): string {
  const sets = r.conditions.filter((c) => c.background.length > 0).map((c) => [...c.background].sort().join("\n"));
  // a record of no conditions (a preview of one stack) names its blanks among the files read
  const most = Math.max(1, ...r.conditions.map((c) => c.background.length), sets.length ? 0 : r.blankFiles);
  const replicate = most > 1 ? ` (replicate blanks averaged slice by slice)` : "";
  if (sets.length > 1 && new Set(sets).size === 1) {
    return most > 1
      ? `the mean of the same ${most} blank (no-fluorophore) stacks, averaged slice by slice, was subtracted from every condition`
      : "the same blank (no-fluorophore) stack was subtracted from every condition";
  }
  const own = new Set(sets).size > 1 ? "each condition's own" : "the condition's";
  return `${own} blank (no-fluorophore) ${most > 1 ? "stacks were" : "stack was"} subtracted${replicate}`;
}

const pixels = ([y, x]: readonly [number, number]) => `${y} × ${x} pixels`;

/** Stacks whose blank was imaged at another (Y, X) size: only its per-slice level was subtracted, or "". */
function sizedBlankSentence(sized: readonly SizedBlank[]): string {
  if (sized.length === 0) return "";
  const first = sized[0]!;
  const which = sized.length === 1 ? `For one stack (${first.stack}, ${pixels(first.stackYX)})` : `For ${sized.length} stacks`;
  const blank = sized.length === 1 ? ` (${pixels(first.blankYX)})` : "";
  return `${which}, the blank was imaged at another size${blank}; only its per-slice level was subtracted, so its size did not enter the result.`;
}

/** Files measured as samples although their names look like blanks (no-dye controls), or "". */
export function blankNamedSentence(r: RecordView): string {
  const n = r.blankNamedSamples.length;
  if (n === 0) return "";
  return `${countWord(n)} ${n === 1 ? "file" : "files"} named like a blank${fileNames(r.blankNamedSamples)} ${n === 1 ? "was" : "were"} measured as ${n === 1 ? "a sample" : "samples"}, not as ${n === 1 ? "a blank" : "blanks"}.`;
}

/** The signal left at the depths a run asked for (`retention_depths_um`): each stack's normalised profile there, or "". */
function retentionSentence(depths: unknown): string {
  const ds = (Array.isArray(depths) ? depths : []).filter((d): d is number => typeof d === "number");
  if (ds.length === 0) return "";
  return `The signal left at ${listed(ds.map((d) => pyG(d)))} µm was read from each normalised profile: the signal there as a share of the surface signal (none for a stack that does not reach that depth).`;
}

const depthSentences: SentenceFn = (r, m, analysis, tested) => {
  const { ch, name } = channelOf(r, m);
  const windows = (Array.isArray(m.auc_windows_um) ? m.auc_windows_um : []).map(windowLabelOf).filter((w): w is string => w !== null).map(windowTitle);
  // the surface is always said: the first slice is the depth analysis's default
  const surface = m.surface === "detect" ? ", with depth measured below the sample surface detected locally across the field" : ", with the first slice taken as the sample surface";
  const blank = r.blanked ? `, and ${blankWords(r)} as background${blankExcept(r)}` : ", without blank subtraction";
  const reducer = str(m.reducer);
  const nSurf = asFinite(m.n_surface);
  const r2 = asFinite(m.fit_r2_threshold);
  const censoring = censoredSentence(r.censored ?? null, windows.includes(windowTitle("full")), rejectedPhrase(r.rejected, r.censored).includes("right-censored"));
  return [
    `Signal intensity against depth was quantified with ${versionPhrase(r)} using its depth-penetration analysis.`,
    skippedSentence(r.skipped ?? []),
    `For each z-stack${channelPhrase(ch, name || namedSignal(m.signal_label, analysis), r.channelsUsed)}, the ${reducer ? `${reducer} ` : ""}intensity of every slice was computed${surface}${blank}.`,
    `Profiles were normalised to the mean of the first ${nSurf ?? "few"} slices at the surface${shortReference(nSurf, r.fewestSlices)}${windows.length ? `, and the area under the normalised profile (AUC) was integrated over ${listed(windows)}` : ""}.`,
    retentionSentence(m.retention_depths_um),
    windowsReachSentence(r, m.auc_windows_um, analysis, tested ? { pairs: tested.depthsDiffer ?? 0 } : null, runUnits(m, true)),
    `A single-exponential decay${m.fit_offset === true ? " with a constant background floor it levels off at (an additive offset)" : ""} was fitted to each ${r.blanked ? "background-subtracted " : ""}profile to give the penetration constant λ${r2 !== null ? `; fits with R² below ${r2} were rejected` : ""}${rejectedPhrase(r.rejected, r.censored)}.`,
    r.blanked || noAcceptedFit(r) ? "" : "With no blank subtracted, the profiles keep their background, which flattens the decay, so λ is biased high.",
    // the fit sentence counted the censored stacks when it read the fits: the rule only, never the count twice (r13 paper N5)
    censoring,
    shortBlankSentence(r.shortBlanks),
    sizedBlankSentence(r.sizedBlanks),
    conditionsSentence(r.conditions),
    // depth_figures: each window's whisker is ± SEM, or ± SD by the board's rule (`spreadIsSd`); none below SEM_MIN_N stacks
    statsSentence(r.conditions, analysis, "across windows", tested, `the run's figures draw each condition's mean ± ${spreadIsSd(r.conditions) ? "SD" : "SEM"} (no whisker for fewer than ${SEM_MIN_N} stacks)`, "the depth-profile chart shades each condition's mean ± SEM", "stack", /not tested/.test(censoring)),
  ];
};

const domainsSentences: SentenceFn = (r, m, analysis, tested) => {
  const { ch, name } = channelOf(r, m);
  const surface =
    m.surface === "detect" ? ", its surface detected per column so that depth is measured below the local surface" : m.surface === "first_slice" ? ", with the first slice taken as the surface" : "";
  const blank = r.blanked ? `had the mean intensity of its condition's blank stack subtracted${blankExcept(r)}` : "was analysed without blank subtraction";
  const pool = asFinite(m.downsample_xy);
  const large = asFinite(m.large_diameter_um);
  const settings = settingsWords(m.params, analysis);
  return [
    `Regions brighter than the material around them were segmented with ${versionPhrase(r)} using its bright-region analysis.`,
    skippedSentence(r.skipped ?? []),
    `Each z-stack${channelPhrase(ch, name, r.channelsUsed)} ${blank}${surface}${pool !== null ? `, and was pooled ${pool}× laterally before segmentation` : ""}.`,
    settings ? `Segmentation settings: ${settings}.` : "Segmentation used the library's default settings.",
    large !== null ? `Regions of ${pyG(large)} µm or more in equivalent diameter were counted as large.` : "",
    "Measured per stack: the number of bright regions and their density per usable volume, the volume fraction they occupy, their size and shape, and their signal enrichment over the material around them.",
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, analysis, "across these measures", tested),
  ];
};

/** A channel as the interface names it: its recorded name, else its number counted from 1. */
const channelWord = (r: RecordView, i: number) => {
  const name = (r.channelNames[i] ?? "").trim();
  return name && !isPlaceholderChannel(name) ? name : String(i + 1);
};

/** How the live and dead channels were chosen, for the Methods' first sentence: as set, by their channel names (a dye, a
    laser line or a colour), or by position where no name showed the dye, each role on its own (run_config's channel_flags;
    a preview's flag, which records no conditions, covers its one stack). */
function liveDeadChoice(r: RecordView, live: number | null, dead: number | null): string {
  if (live !== null && dead !== null) return `live channel ${channelWord(r, live)}, dead channel ${channelWord(r, dead)}`;
  const set = live !== null ? `live channel ${channelWord(r, live)}, ` : dead !== null ? `dead channel ${channelWord(r, dead)}, ` : "";
  const open = (["live", "dead"] as const).filter((role) => (role === "live" ? live : dead) === null);
  // the stacks each open role was taken by position in: a note that names no role covers both
  const flaggedFor = (role: string) => r.channelFlags.filter((f) => !f.roles.length || f.roles.includes(role));
  // a preview of one stack records no conditions: its flag is the whole run
  const total = Math.max(1, r.conditions.reduce((a, c) => a + c.primary + c.aux, 0));
  const state = (role: string) => (flaggedFor(role).length === 0 ? "name" : flaggedFor(role).length >= total ? "position" : "some");
  // the stacks a role was named in only by a laser line or colour ("488 nm"): a guess, not a dye's name
  const guessedIn = (role: "live" | "dead") => r.channelGuesses.filter((g) => g.roles[role] !== undefined);
  const guess = (role: "live" | "dead") => (guessedIn(role).length === 0 ? "none" : guessedIn(role).length >= total ? "all" : "some");
  const phrase = (roles: readonly ("live" | "dead")[]) => {
    const what = roles.length === 2 ? "live and dead channels" : `${roles[0]} channel`;
    const its = roles.length === 2 ? "their channel names" : "its channel name";
    const s = state(roles[0]!);
    const g = guess(roles[0]!);
    if (s === "name" && g === "all") return `${what} taken by ${roles.length === 2 ? "their" : "its"} laser line or colour${guessedWord(r, roles)}, as no channel name showed a ${roles.join(" or ")} dye's own name: a guess`;
    if (s === "name" && g === "some") return `${what} identified by ${its}, in ${countWord(guessedIn(roles[0]!).length).toLowerCase()} of ${total} stacks only by a laser line or colour (a guess)`;
    if (s === "name") return `${what} identified by ${its}`;
    if (s === "some") return `${what} identified by ${its}, except in the stacks named below, where ${roles.length === 2 ? "they were" : "it was"} taken by position`;
    return `${what} taken by position${takenWord(r, roles)}, as no channel name showed a ${roles.join(" or ")} dye`;
  };
  const same = open.length === 2 && state("live") === state("dead") && guess("live") === guess("dead");
  return `${set}${same ? phrase(open) : open.map((role) => phrase([role])).join(", ")}`;
}

/** The channel each role was guessed from by its laser line or colour, when every stack names the same: " (“488 nm”)"; "" when not one. */
function guessedWord(r: RecordView, roles: readonly ("live" | "dead")[]): string {
  const at = (role: "live" | "dead") => {
    const seen = new Set(r.channelGuesses.map((g) => g.roles[role]));
    const [only] = seen;
    return seen.size === 1 && only ? only : null;
  };
  const known = roles.flatMap((role) => (at(role) ? [`${roles.length === 2 ? `${role}: ` : ""}“${at(role)}”`] : []));
  return known.length === roles.length ? ` (${known.join("; ")})` : "";
}

/** The channel each role was taken from by position, when every flag records the same one: " (channel 1, named “Hoechst”)"; "" when not known. */
function takenWord(r: RecordView, roles: readonly ("live" | "dead")[]): string {
  const at = (role: "live" | "dead") => {
    const seen = new Set(r.channelFlags.map((f) => f.taken?.[role]));
    const [only] = seen;
    return seen.size === 1 && typeof only === "number" ? only : null;
  };
  const named = (i: number) => {
    const name = (r.channelNames[i] ?? "").trim();
    // a name that only numbers the channel (a reader's "C1", the interface's "Channel 1") names nothing more than its place
    return `channel ${i + 1}${name && !isPlaceholderChannel(name) ? `, named “${name}”` : ""}`;
  };
  const known = roles.flatMap((role) => (at(role) === null ? [] : [`${roles.length === 2 ? `${role}: ` : ""}${named(at(role)!)}`]));
  return known.length === roles.length ? ` (${known.join("; ")})` : "";
}

/** Live/Dead stacks whose channels no dye name identified, so were taken by position, and whether they entered the statistics; or "". */
function byPositionSentence(flags: readonly ChannelFlag[], noun = "stack"): string {
  if (flags.length === 0) return "";
  const n = flags.length;
  const names = n <= 3 ? ` (${listed(flags.map((f) => f.stack))})` : "";
  const out = flags.filter((f) => !f.kept).length;
  const fate = out === n ? (n === 1 ? "it was kept out of the condition means and tests" : "they were kept out of the condition means and tests") : out === 0 ? (n === 1 ? "it was counted in the condition means and tests" : "they were counted in the condition means and tests") : `${countWord(out).toLowerCase()} of them ${out === 1 ? "was" : "were"} kept out of the condition means and tests`;
  return `For ${n === 1 ? `one ${noun}` : `${countWord(n).toLowerCase()} ${noun}s`}${names}, no channel name identified the live or dead dye, so the channels were taken by position; ${fate}.`;
}

const viabilitySentences: SentenceFn = (r, m, analysis, tested) => {
  const seg = isObj(m.seg) ? m.seg : {};
  const live = asFinite(m.live_channel);
  const dead = asFinite(m.dead_channel);
  const method = str(seg.method);
  const minSize = asFinite(seg.min_size);
  const minDiameter = asFinite(seg.min_diameter_um);
  const count = str(m.count_method);
  const scale = asFinite(seg.threshold_scale);
  const opening = str(seg.opening);
  // single planes (`n_slices`): nothing projected over depth, no 3D opening across slices
  const planes = r.slices && r.slices.max === 1 ? "all" : r.slices && r.slices.min === 1 ? "some" : "none";
  // a run of single-plane images says images, never stacks
  const noun = sampleNoun(analysis, planes === "all");
  // coverage is on the projections, which every opening opens with disk(1) (segment.binarize); the choice reaches only the 3D mask (viability_2d_vs_3d)
  const disk = "a disk of radius 1 pixel";
  // the recorded value (segment.binarize's `opening`), never the menu's label: what the 3D masks of the live volume fraction were opened with
  const MASK_3D: Record<string, string> = {
    ball: "the 3D masks, used only for the live volume fraction and how much the projections overstate it, with a ball of radius 1 voxel",
    disk: "the 3D masks, used only for the live volume fraction and how much the projections overstate it, with a disk of radius 1 pixel on each slice",
  };
  const mask = MASK_3D[opening ?? ""];
  const openingKind = planes === "all" || !mask ? ` (${disk})` : ` (${disk} on the projections; ${mask})`;
  // each channel the user said is a label image (`viability.LABEL_SWITCHES`): every value above 0 is signal, nothing thresholded
  const labelled = (["live", "dead"] as const).filter((side) => seg[`${side}_is_labels`] === true);
  const thresholding = [
          method ? ` with ${choiceWord(analysis, "method", method)} thresholding` : "",
          scale !== null && scale !== 1 ? ` scaled by ${scale}` : "",
          localThresholdStep(seg.local_block_um, "pixel"),
          (asFinite(seg.bg_radius_um) ?? 0) > 0 ? `, after background subtraction (${topHat(asFinite(seg.bg_radius_um) ?? 0)})` : "",
          opening && opening !== "none" ? `, cleaned by morphological opening${openingKind}` : "",
          minSize !== null ? `, removing objects below ${minSize} pixels` : "",
          minDiameter !== null ? diameterStep(minDiameter, defaultSizeLimit(m), noun) : "",
        ].join("");
  const asLabels = "a label image (each object numbered): every value above 0 was taken as signal, with no smoothing, threshold or opening";
  const segmented =
    labelled.length === 2
      ? " as label images (each object numbered): every value above 0 was taken as signal, with no smoothing, threshold or opening"
      : labelled.length === 1
        ? `${thresholding}, except the ${labelled[0]} channel, which was ${asLabels}`
        : thresholding;
  const counting = count ? ` (counting method: ${inProse(choiceWord(analysis, "count_method", count))})` : "";
  const measured =
    planes === "all"
      ? `Each channel of the single-plane images was segmented${segmented}, giving live and dead coverage and area-based viability; cells were counted on the images${counting} and expressed per mm² using each image's pixel calibration.`
      : `Each channel was maximum-projected over depth${planes === "some" ? " (single-plane images were used as they are)" : ""} and segmented${segmented}, giving live and dead coverage and area-based viability; cells were counted on the projections${counting} and expressed per mm² using each stack's pixel calibration.`;
  const attenuation = str(m.attenuation_correction);
  return [
    `Live/Dead viability was quantified with ${versionPhrase(r)} using its viability analysis (${liveDeadChoice(r, live, dead)}).`,
    skippedSentence(r.skipped ?? []),
    // a preview (no conditions) says it in the sentence above: it has no stacks to name
    (live !== null && dead !== null) || r.conditions.length === 0 ? "" : byPositionSentence(r.channelFlags, noun),
    attenuation
      ? `Before any measurement, every z slice of both channels was scaled so that its mean intensity matched a reference slice (${inProse(choiceWord(analysis, "attenuation_correction", attenuation))}), to correct for signal lost with depth.`
      : "",
    measured,
    m.depth_profile === true
      ? "Live and dead area fractions and viability were also measured in every z slice of the thresholded stack, and averaged per condition (mean ± SEM) against depth from the first slice."
      : "",
    conditionsSentence(r.conditions, true, r.auxNotMeasured),
    // plots.boxplot_by_condition: a box (median and quartiles) from BOX_MIN_N stacks, else the stacks and their mean
    statsSentence(r.conditions, analysis, "across these measures", tested, m.figures === true ? `the run's box plots draw each condition's median and quartiles over its ${noun}s (for fewer than ${BOX_MIN_N} ${noun}s, the ${noun}s and their mean)` : "", null, noun),
  ];
};

/** How a folder run's images were segmented, in one sentence. */
function segmentationSentence(m: Obj, analysis: Analysis | undefined, is3d: boolean): string {
  const sigma = asFinite(m.sigma);
  const bg = backgroundPhrase(m);
  const thr = str(m.threshold);
  const scale = asFinite(m.threshold_scale);
  const opening = str(m.opening);
  const pool = asFinite(m.downsample_xy);
  const corrected = depthCorrectionStep(m);
  const steps = [
    corrected ? `${corrected}${sigma || bg ? "," : ""}` : "",
    // σ 0 is no smoothing: never "smoothed (Gaussian σ = 0 px)"
    sigma ? ` smoothed (Gaussian σ = ${pyG(sigma)} px${is3d ? " in-plane" : ""})` : "",
    bg ? `${sigma ? "," : ""} ${bg}` : "",
    `${sigma || bg || corrected ? " and" : ""} segmented${thr ? ` with ${choiceWord(analysis, "threshold", thr)} thresholding` : ""}${scale !== null && scale !== 1 ? ` scaled by ${pyG(scale)}` : ""}`,
    localThresholdStep(m.local_block_um, is3d ? "voxel" : "pixel"),
    opening && opening !== "none" ? `, cleaned by morphological opening (${inProse(choiceWord(analysis, "opening", opening))})` : "",
    sizeLimitStep(m, is3d),
  ];
  const pooled = pool !== null && pool > 1 ? `Every ${pool} × ${pool} pixels were first averaged into one, in-plane. ` : "";
  // the user said the channel is a label image: every value above 0 is signal, nothing is thresholded (`qc.read_as_mask`)
  if (m.channel_is_labels === true) return `${pooled}The measured channel of each ${is3d ? "stack" : "image"} was a label image (each object numbered): every value above 0 was taken as signal, with no smoothing, threshold or opening.`;
  return `${pooled}${is3d ? "Stacks" : "Images"} were${steps.join("")}.`;
}

/** --spheroid-geometry in Methods' words: the outline, the shells and bands, and what a density is (`spheroid.py`). */
const SPHEROID_WORDS =
  "the spheroid's outline (the segmented signal closed over gaps about one median object diameter across, its holes filled, the largest piece kept), its volume and equivalent diameter, and the object density (objects whose centre lay within, per volume) in five shells of equal width in distance from the outline, scaled to the spheroid's deepest point (core to rim), and in five bands of equal depth below its top surface (a documented choice, not benchmarked)";

/** The optional measures a folder run switched on, in one sentence, or "". */
function extrasSentence(r: RecordView, m: Obj, is3d: boolean): string {
  const assoc = asFinite(m.associate_channel);
  const radial = str(m.radial_centre);
  const parts = [
    m.object_spacing === true ? "the distance from each object to its nearest neighbour and the Clark–Evans ratio R (clustered, random or evenly spread)" : "",
    m.point_pattern === true ? "point-pattern statistics of the object centres (whether they lie clustered, random or regular)" : "",
    m.object_homogeneity === true ? "how evenly the object centres spread over the field (Gini coefficient and coefficient of variation of their counts per tile)" : "",
    radial && radial !== "off" ? "the objects' positions around the centre of the field (towards the middle or the edge, and around it)" : "",
    m.spheroid_geometry === true ? SPHEROID_WORDS : "",
    assoc !== null ? `the distance from each object to the signal in the ${channelPhrase(assoc, r.channelNames[assoc]).slice(2, -1)}` : "",
    m.texture === true ? "the signal's texture (its alignment in one direction and the typical gap between strands)" : "",
    m.intensity_morphometry === true ? "the spread of the signal without a threshold (how evenly it covers the field and how deep it reaches)" : "",
    m.densities === true ? `network length, junctions and branches per ${is3d ? "mm³" : "mm²"}` : "",
  ].filter(Boolean);
  return parts.length ? `Also measured: ${listed(parts)}.` : "";
}

/** How coverage uniformity was measured: the tile grid and how each tile's coverage was summarised, or "". */
function tilesPhrase(m: Obj): string {
  const grid = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(str(m.tile_grid) ?? "");
  const reducer = str(m.tile_reducer);
  return grid ? ` (over a ${grid[1]} × ${grid[2]} grid of tiles${reducer ? `, each tile's ${reducer} coverage` : ""})` : "";
}

/** quant3d and quant2d: one folder of images, conditions from the folders. */
function quantSentences(is3d: boolean): SentenceFn {
  return (r, m, analysis, tested) => {
    // what the run measured, as its record lists it: an image per entry, a container or plane folder once per image it holds
    const read = r.inputs.find((i) => i.label === "Files");
    const found = read ? (read.measured ?? read.paths.length) : null;
    const skipped = r.skipped ?? [];
    const files = found === null ? null : found - skipped.length;
    const unit = `${is3d ? "z-stack" : "image"}${files === 1 ? "" : "s"}`; // "on 1 image" (r15 quant walk RG1)
    const skeleton = is3d && m.no_skeleton !== true;
    const branch = asFinite(m.min_branch_length);
    const prune = skeleton && m.prune === true && branch !== null ? ` (spurs shorter than ${pyG(branch)} µm pruned)` : "";
    // a run on the experiment's conditions (--conditions) records them as groups; a folder run derives them from each path
    const sheet = r.conditions.length > 0;
    const BY: Record<string, string> = { parent: "the folder each file is in", grandparent: "the folder above each file's folder", filename: "each file's name" };
    // the recorded grouping, else the analysis's own default (the catalog's); unknown when neither is read
    const from = str(m.condition_from) ?? str(analysis?.params.find((p) => p.name === "condition_from")?.default);
    const by = sheet ? (byFileName(r.conditions) ? `by ${BY.filename}` : "as the experiment assigned them") : from ? `by ${BY[from] ?? from}` : "";
    // a folder run's record does not list its conditions (a linked folder's files are recorded at their targets): its
    // per-sample table counts them, when the caller read it
    const conditions = withTimePoints(sheet ? r.conditions : (r.counted ?? []).map(([name, n]) => ({ name, primary: n, aux: 0, background: [] })), r);
    const ch = asFinite(typeof m.channel === "string" && /^\d+$/.test(m.channel) ? Number(m.channel) : m.channel);
    return [
      `${is3d ? "Three-dimensional" : "Two-dimensional"} structure was quantified with ${versionPhrase(r)}${files !== null ? ` on ${files} ${unit}` : ""}${channelPhrase(ch, ch === null ? null : r.channelNames[ch], r.channelsUsed)}, grouped into conditions${by ? ` ${by}` : ""}.`,
      skippedSentence(skipped),
      blanksLeftOutSentence(r.blanksLeftOut),
      labelsLeftOutSentence(r.labelsLeftOut),
      ...autoLeftOutSentences(r.autoLeftOut),
      presetSentence(m, analysis),
      segmentationSentence(m, analysis, is3d),
      is3d
        ? `Volume fraction, connectivity${skeleton ? `, skeleton length and branching${prune},` : ""} and coverage uniformity${tilesPhrase(m)} were measured per stack.`
        : `Area fraction, cluster size and coverage uniformity${tilesPhrase(m)} were measured per image.`,
      objectSentence(m, is3d),
      extrasSentence(r, m, is3d),
      conditionsSentence(conditions, false),
      `Values are reported per ${is3d ? "stack" : "image"} and summarised per condition.`,
      quantTestSentence(analysis, tested, conditions),
    ];
  };
}

/** Files a run found and could not measure, by name (up to three), or "". */
function skippedSentence(skipped: readonly SkippedFile[]): string {
  const names = skipped.map((s) => s.file);
  const n = names.length;
  if (n === 0) return "";
  return `${countWord(n)} further ${n === 1 ? "file" : "files"}${fileNames(names)} could not be measured and ${n === 1 ? "was" : "were"} left out of the results.`;
}

/** A folder run's comparisons as its table records them (pvalues.csv); when it records none, that no test ran and why, or "". */
function quantTestSentence(analysis: Analysis | undefined, tested: Tested | null | undefined, conditions: readonly Condition[]): string {
  if (!tested) return "";
  if (tested.families.length === 0) return conditions.length >= 2 ? untestedSentence(conditions) : "";
  const measures = testedMetrics(analysis, tested);
  const on = measures ? ` on ${measures}` : "";
  const fix = correctionWords(tested.families, analysis, !!measures);
  const test = testWords(tested.test);
  const note = /mann.?whitney/i.test(test) ? exactSentence() : "";
  return `Every pair of conditions was compared with ${fix ? `${test} tests${corrections(tested, fix, on)}` : `a ${test} test${aside(on, SINGLE_TEST)}`}; effect sizes are given as Cliff's δ.${note}${untestedPairsSentence(tested.untested, analysis)}`;
}

export { depthSentences, domainsSentences, quantSentences, viabilitySentences };

/** For a record of an analysis this interface does not know. */
export const fallbackSentence = (r: RecordView) =>
  r.tool ? `Images were analysed with ${versionPhrase(r)} (${r.toolLabel}).` : `Images were analysed with ${versionPhrase(r)}; the run's record does not name the analysis.`;

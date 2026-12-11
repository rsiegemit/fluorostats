// The Methods paragraph, sentence by sentence, from what a run records
// (run_config.json). The Analyze panel builds the same shape from its settings,
// so a preview and a finished run describe an analysis in the same words.
// The registry (lib/analyses.ts) names each analysis's sentences and
// `methodsParagraph` there joins them.

import type { Analysis } from "@/api/types";
import { asFinite, basename } from "./format";
import { inProse, metricInfo } from "./metrics";
import { describeSetting, flatten, isObj, settingLabel, settingValue, str, type ChannelFlag, type Condition, type Obj, type RecordView, type SizedBlank, type SkippedFile } from "./record";
import { censoredSentence, rejectedPhrase, shortBlankSentence, windowsReachSentence } from "./methodsDepth";
import { SD_BELOW_N } from "@/features/results/chartModel";
import { pyG, windowLabelOf, windowTitle } from "./windows";

export { rejectedFits } from "./methodsDepth";

/** The sentences of one analysis; `analysis` is its catalog entry, when loaded. */
export type SentenceFn = (r: RecordView, m: Obj, analysis: Analysis | undefined, tested?: Tested | null) => string[];

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** A count that starts a sentence ("Two", "12"). */
export const countWord = (n: number) => WORDS[n] ?? String(n);

export const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** The conditions and their n; extra fields as the analysis treats them: measured but kept out of the means and tests, or (`measured` false, a 2D or 3D run) recorded with their condition and not measured. */
function conditionsSentence(conditions: Condition[], measured = true): string {
  if (conditions.length === 0) return "";
  const parts = conditions.map((c) => `${c.name} (n = ${c.primary})`);
  const aux = conditions.reduce((a, c) => a + c.aux, 0);
  let text = `Conditions: ${list(parts)}.`;
  if (aux > 0) {
    const fate = measured ? "analysed but excluded from the condition means and tests" : "recorded with their condition but not measured";
    text += ` ${countWord(aux)} additional ${aux === 1 ? "field was" : "fields were"} ${fate}.`;
  }
  return text;
}

/** The metrics a run compares between conditions, in the metric dictionary's words: with the run's
    comparisons (`tested`), only those it records a test of (λ with no accepted fit is not tested). */
function testedMetrics(analysis: Analysis | undefined, tested?: Tested | null): string {
  if (!analysis) return "";
  const recorded = tested ? new Set(tested.families.flatMap((f) => f.metrics)) : null;
  return list(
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
}

/** The test a run's comparisons table records, and its correction families. */
export interface Tested {
  test: string;
  families: CorrectionFamily[];
  /** Per measure, its comparisons the run did not test (no p) and why (each row's `reason`), beside those it did. */
  untested?: { metric: string; tested: number; untested: number; reasons: string[] }[];
}

/** A comparisons row, as far as Methods reads it. */
interface TestRow {
  metric: string;
  test: string;
  correction: string;
  p: number | null;
  reason?: string;
}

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
    const key = JSON.stringify([r.test, r.correction]);
    const f = families.get(key) ?? { metrics: [], n: 0, correction: r.correction };
    families.set(key, { ...f, metrics: f.metrics.includes(r.metric) ? f.metrics : [...f.metrics, r.metric], n: f.n + 1 });
  }
  // a measure some of whose comparisons have no p: how many of each, and the reasons the table gives
  const untested = [...new Set(rows.filter((r) => r.p === null && r.metric).map((r) => r.metric))].map((metric) => {
    const of = rows.filter((r) => r.metric === metric);
    const missing = of.filter((r) => r.p === null);
    return { metric, tested: of.length - missing.length, untested: missing.length, reasons: [...new Set(missing.map((r) => (r.reason ?? "").trim()).filter(Boolean))] };
  });
  return { test: first.test, families: [...families.values()], ...(untested.length ? { untested } : {}) };
}

/** A run's comparisons table read and holding no test (a header alone): its Methods says no test ran, never an assumed one. */
export const NO_TESTS: Tested = { test: "", families: [] };

/** Why a run whose comparisons hold no test reports none: too few samples (two a side, `depth_contrasts.contrasts`), else that it saved none. */
function untestedSentence(conditions: readonly Condition[]): string {
  return conditions.filter((c) => c.primary >= 2).length < 2
    ? "No pair of conditions was tested: a test needs at least two samples in each condition compared, and no two conditions had them."
    : "No pair of conditions was tested: the run saved no tests (its table of comparisons is empty), so no p-value is reported.";
}

/** The omnibus test a run recorded across all its conditions (its omnibus.csv): the tests named, and how many measures had a p. */
export interface Omnibus {
  tests: string[];
  n: number;
  /** The measures it did not test, with why (a row's `reason`). */
  refused?: { metric: string; reason: string }[];
}

/** An omnibus.csv's rows as Methods reads them; null for a table that tested no measure and refused none (an older run has none at all). */
export function omnibusOf(rows: readonly { test: string; p: number | null; metric?: string; reason?: string }[]): Omnibus | null {
  const ran = rows.filter((r) => r.p !== null && r.test);
  const refused = rows.flatMap((r) => (r.p === null && r.metric && r.reason ? [{ metric: r.metric, reason: r.reason }] : []));
  return ran.length || refused.length ? { tests: [...new Set(ran.map((r) => r.test))], n: ran.length, refused } : null;
}

/** "Kruskal-Wallis H, tie-corrected (exact permutation p)" as prose: "tie-corrected Kruskal–Wallis H", "exact permutation p". */
function omnibusTestWords(test: string): { name: string; how: string } {
  const m = /^(.*?)(?:,\s*(tie-corrected))?\s*(?:\((.*)\))?$/.exec(test.trim());
  const name = `${m?.[2] ? `${m[2]} ` : ""}${(m?.[1] ?? test).trim()}`.replace("Kruskal-Wallis", "Kruskal–Wallis");
  return { name, how: m?.[3] ?? "" };
}

/** The omnibus sentence: each measure tested across all conditions at once, and its correction across the measures; "" when none ran. */
export function omnibusSentence(o: Omnibus | null | undefined): string {
  if (!o) return "";
  const refused = o.refused?.length ? ` Not tested across all conditions: ${o.refused.map((r) => `${inProse(metricInfo(r.metric).label)} (${r.reason})`).join("; ")}.` : "";
  if (o.n === 0) return refused.trim();
  const words = o.tests.map(omnibusTestWords);
  const hows = [...new Set(words.map((w) => w.how).filter(Boolean))];
  const how = hows.length ? ` (${hows.join(" or ")})` : "";
  // one test named once; several p methods (exact for small samples, permutation or χ² for larger) name the test in the plural
  const test = o.tests.length > 1 ? `${words[0]!.name} tests${how}` : `a ${words[0]!.name} test${how}`;
  const fix = o.n === 1 ? " (a single test, not corrected)" : `, with Benjamini–Hochberg false-discovery-rate correction across the ${o.n} measures`;
  return `Across all conditions at once, ${o.n === 1 ? "one measure was" : `${countWord(o.n).toLowerCase()} measures were`} also tested with ${test}${fix}.${refused}`;
}

/** The recorded test in prose: "two-sided Mann–Whitney U" for the commands' "Mann-Whitney U, two-sided"; any other as written. */
function testWords(test: string): string {
  const m = /^(.*?),\s*(two-sided|one-sided)$/.exec(test.trim());
  return (m ? `${m[2]} ${m[1]}` : test.trim()).replace("Mann-Whitney", "Mann–Whitney");
}

/** The corrections the package records, by a word of the run's own wording, in Methods' words. */
const CORRECTIONS: [RegExp, string][] = [
  [/benjamini|fdr|false.discovery/i, "Benjamini–Hochberg false-discovery-rate correction"],
  [/bonferroni/i, "Bonferroni correction"],
  [/holm/i, "Holm correction"],
];
/** A recorded correction that corrected nothing. */
const UNCORRECTED = /^\s*(none|uncorrected|no correction)\b/i;

/** One family's correction over its `n` tests, in words: named when known, "not corrected" when none, else as recorded. */
function familyCorrection(f: CorrectionFamily, of = ""): string {
  const text = f.correction ?? "";
  if (UNCORRECTED.test(text)) return `not corrected for multiple tests${of ? ` (${of.trim()})` : ""}`;
  const named = CORRECTIONS.find(([re]) => re.test(text))?.[1];
  return named ? `${named} across the ${f.n} tests${of}` : `${text.trim() || "a correction not recorded"}; ${f.n} tests${of}`;
}

/**
 * The correction in prose, from the families' sizes and each one's recorded correction (`CORRECTIONS`), or null when
 * every family is a single test (nothing to correct); several families are named one by one.
 */
function correctionWords(families: readonly CorrectionFamily[], analysis: Analysis | undefined): string | null {
  const corrected = families.filter((f) => f.n > 1);
  if (corrected.length === 0) return null;
  if (families.length === 1) return familyCorrection(corrected[0]!);
  const names = (f: CorrectionFamily) => list(f.metrics.map((m) => inProse(metricInfo(m, analysis?.id).label)));
  const across = corrected.map((f) => familyCorrection(f, ` of ${names(f)}`)).join(" and, separately, ");
  const singles = families.filter((f) => f.n <= 1);
  const single = singles.length ? `; ${list(singles.map(names))} ${singles.length === 1 ? "was a single test" : "were single tests"}, not corrected` : "";
  return `${across}${single}`;
}

/** The measures a run tested only for some of its comparisons, or not at all, each with how many and why (the table's reasons), or "". */
function untestedPairsSentence(tested: Tested | null | undefined, analysis: Analysis | undefined): string {
  return (tested?.untested ?? [])
    .map((u) => {
      const info = metricInfo(u.metric, analysis?.id);
      const name = info.label.charAt(0).toUpperCase() + info.label.slice(1);
      const why = u.reasons.length ? ` (${u.reasons.join("; ")})` : "";
      if (u.tested === 0) return `${name} was not tested${why}.`;
      const what = info.perWindow ? "comparisons" : "pairs";
      return `${name} was tested for ${u.tested} of the ${u.tested + u.untested} ${what}; the other ${u.untested} ${u.untested === 1 ? "was" : "were"} not tested${why}.`;
    })
    .join(" ");
}

/** The comparison sentence: the run's recorded test and correction when given (`tested`), else what the analysis runs by default. */
function statsSentence(conditions: Condition[], analysis: Analysis | undefined, correction: string, tested?: Tested | null, figures = ""): string {
  if (conditions.length === 0) return "";
  // the condition tables give the SEM; the condition-means chart draws the SEM, or the SD worked back from it when
  // every condition has fewer than SD_BELOW_N samples (`smallSampleSpread`); the board's per-measure charts draw every
  // sample and no spread; the run's own figures as `figures` says
  const sd = conditions.every((c) => c.primary > 0 && c.primary < SD_BELOW_N);
  const chart = sd ? `± SD (the SEM × √n, as every condition has fewer than ${SD_BELOW_N} samples)` : "± SEM";
  const base = `Values are reported per stack and, per condition, as the mean with its SEM in the tables; the condition-means chart draws each mean ${chart}, the per-measure charts every stack's value${figures ? `, and ${figures}` : ""}.`;
  if (conditions.length < 2) return base;
  if (tested && tested.families.length === 0) return `${base} ${untestedSentence(conditions)}`;
  const measures = testedMetrics(analysis, tested);
  const [who, across] = conditions.length === 2 ? ["The two conditions were", correction] : ["Every pair of conditions was", `${correction} and pairs`];
  const on = measures ? ` on ${measures}` : "";
  // stats.mann_whitney's default: exact p from the rank-sum permutation distribution up to EXACT_MAX_N values
  const exact = " Mann–Whitney p-values are exact (the permutation distribution of the ranks, ties included) for up to 50 samples per comparison.";
  const delta = "effect sizes are given as Cliff's δ.";
  if (!tested) return `${base} ${who} compared with two-sided Mann–Whitney U tests${on} (Benjamini–Hochberg false-discovery-rate correction ${across}); ${delta}${exact}`;
  const fix = correctionWords(tested.families, analysis);
  const test = testWords(tested.test);
  const note = /mann.?whitney/i.test(test) ? exact : "";
  const partly = untestedPairsSentence(tested, analysis);
  const after = `${note}${partly ? ` ${partly}` : ""}`;
  if (!fix) return `${base} ${who} compared with a ${test} test${on} (a single test, not corrected); ${delta}${after}`;
  return `${base} ${who} compared with ${test} tests${on} (${fix}); ${delta}${after}`;
}

export const versionPhrase = (r: RecordView) =>
  `fluorostats${r.version ? ` ${r.version}` : ""}${r.python ? ` (Python ${r.python})` : ""}`;

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** A channel by its place when it has no name: "first channel" for index 0 (the files count from 0, people from 1). */
export const channelOrdinal = (ch: number) => (ORDINALS[ch] ? `${ORDINALS[ch]} channel` : `channel ${ch + 1}`);

/** A recorded channel name that names no dye, only a number ("Ch1", "C2", "Channel 3", "ch01"): never written as a dye. */
const PLACEHOLDER = /^(?:ch(?:annel)?|c)[\s_-]*0*\d+$/i;
const isPlaceholder = (name: string) => PLACEHOLDER.test(name.trim());

/** " (FITC)" by the channel's recorded name; " (first channel)" when no name, or only a placeholder, was recorded; "" when the channel is not recorded. */
function channelPhrase(ch: number | null, name: string | null | undefined): string {
  if (ch === null) return "";
  return name && !isPlaceholder(name) ? ` (${name})` : ` (${channelOrdinal(ch)})`;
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

/** A choice in words, as the settings form names it, without its explanation: "Otsu (most stacks)" → "Otsu". */
function choiceWord(analysis: Analysis | undefined, name: string, value: string): string {
  const label = analysis?.params.find((p) => p.name === name)?.choice_labels?.[value];
  return label ? label.replace(/\s*\(.*\)$/, "") : value;
}

// The Methods paragraph names bright-region settings as a paper would; the form uses plainer labels.
const METHODS_TERMS: Record<string, string> = {
  enrich: "enrichment threshold",
  n_sigma: "noise threshold (σ)",
  min_signal_fraction: "minimum signal fraction",
  min_diameter_um: "minimum region diameter",
  background_sigma_um: "local-background scale",
  split_min_distance_um: "split distance",
};

/** The recorded segmentation settings, with the form's units when the catalog is loaded. */
function settingsWords(params: unknown, analysis: Analysis | undefined): string {
  if (!isObj(params) || Object.keys(params).length === 0) return "";
  const byName = new Map((analysis?.params ?? []).map((p) => [p.name, p]));
  return list(
    flatten(params).map(([k, v]) => {
      const value = byName.has(k) ? describeSetting(k, v, byName).value : settingValue(k, v);
      return `${METHODS_TERMS[k] ?? settingLabel(k, byName).toLowerCase()} ${value}`;
    }),
  );
}

/** The conditions a run had no blank for, when others had one: ", except in Hollow, which had no blank stack and was not background-subtracted". */
const blankExcept = (r: RecordView) =>
  r.unblanked.length ? `, except in ${list(r.unblanked)}, which had no blank stack and ${r.unblanked.length === 1 ? "was" : "were"} not background-subtracted` : "";

/**
 * Which blank stacks were subtracted: one shared by every condition, each condition's own, and how replicate blanks
 * were combined (`depth_batch`: averaged slice by slice). "the condition's blank (no-fluorophore) stack was subtracted".
 */
function blankWords(r: RecordView): string {
  const sets = r.conditions.filter((c) => c.background.length > 0).map((c) => [...c.background].sort().join("\n"));
  const most = Math.max(1, ...r.conditions.map((c) => c.background.length));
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

/** Up to three files by name, in parentheses (" (a.tif and b.tif)"); more are only counted. */
export const fileNames = (paths: readonly string[]) => (paths.length <= 3 ? ` (${list(paths.map(basename))})` : "");

/** Files a folder run left out of its samples, chosen as blanks before the run, or "". */
function blanksLeftOutSentence(paths: readonly string[]): string {
  if (paths.length === 0) return "";
  const n = paths.length;
  return `${countWord(n)} ${n === 1 ? "file" : "files"}${fileNames(paths)} ${n === 1 ? "was" : "were"} chosen as ${n === 1 ? "a blank" : "blanks"} (no-dye control) and left out of the samples.`;
}

/** Files a folder run left out of its samples as label images or masks (ground truth), or "". */
function labelsLeftOutSentence(paths: readonly string[]): string {
  if (paths.length === 0) return "";
  const n = paths.length;
  return `${countWord(n)} ${n === 1 ? "file" : "files"}${fileNames(paths)} named as ${n === 1 ? "a label image or mask" : "label images or masks"} ${n === 1 ? "was" : "were"} left out of the samples.`;
}

/** Files measured as samples although their names look like blanks (no-dye controls), or "". */
export function blankNamedSentence(r: RecordView): string {
  const n = r.blankNamedSamples.length;
  if (n === 0) return "";
  return `${countWord(n)} ${n === 1 ? "file" : "files"} named like a blank${fileNames(r.blankNamedSamples)} ${n === 1 ? "was" : "were"} measured as ${n === 1 ? "a sample" : "samples"}, not as ${n === 1 ? "a blank" : "blanks"}.`;
}

/** A short stack's reference, when some stack has no more slices than the reference asks: depth.normalize_to_surface keeps
    at least one slice beyond it, so averages the first (slices − 1); "" when every stack is deeper, or its slices are unknown. */
function shortReference(nSurf: number | null, fewest: number | null | undefined): string {
  if (nSurf === null || fewest == null || fewest > nSurf) return "";
  const used = Math.max(1, fewest - 1);
  return ` (the first ${used === 1 ? "slice" : `${used} slices`} on the shortest stacks, of ${fewest} slices, so that a depth beyond the reference remains)`;
}

/** Whether a depth run's per-stack table, when read, holds no accepted λ: every stack's fit not accepted or beyond the stack. */
const noAcceptedFit = (r: RecordView) => r.rejected != null && r.rejected.of - r.rejected.n - (r.censored ?? 0) <= 0;

const depthSentences: SentenceFn = (r, m, analysis, tested) => {
  const { ch, name } = channelOf(r, m);
  const windows = (Array.isArray(m.auc_windows_um) ? m.auc_windows_um : []).map(windowLabelOf).filter((w): w is string => w !== null).map(windowTitle);
  // the surface is always said: the first slice is the depth analysis's default
  const surface = m.surface === "detect" ? ", with depth measured below the sample surface detected locally across the field" : ", taking the first slice as the sample surface";
  const blank = r.blanked ? `, and ${blankWords(r)} as background${blankExcept(r)}` : ", without blank subtraction";
  const reducer = str(m.reducer);
  const nSurf = asFinite(m.n_surface);
  const r2 = asFinite(m.fit_r2_threshold);
  return [
    `Signal intensity against depth was quantified with ${versionPhrase(r)} using its depth-penetration analysis.`,
    skippedSentence(r.skipped ?? []),
    `For each z-stack${channelPhrase(ch, name || namedSignal(m.signal_label, analysis))}, the ${reducer ? `${reducer} ` : ""}intensity of every slice was computed${surface}${blank}.`,
    `Profiles were normalised to the mean of the first ${nSurf ?? "few"} slices at the surface${shortReference(nSurf, r.fewestSlices)}${windows.length ? `, and the area under the normalised profile (AUC) was integrated over ${list(windows)}` : ""}.`,
    windowsReachSentence(r, m.auc_windows_um, analysis),
    `A single-exponential decay${m.fit_offset === true ? " with a constant background floor it levels off at (an additive offset)" : ""} was fitted to each ${r.blanked ? "background-subtracted " : ""}profile to give the penetration constant λ${r2 !== null ? `; fits with R² below ${r2} were rejected` : ""}${rejectedPhrase(r.rejected)}.`,
    r.blanked || noAcceptedFit(r) ? "" : "With no blank subtracted, the profiles keep their background, which flattens the decay, so λ is biased high.",
    censoredSentence(r.censored ?? null),
    shortBlankSentence(r.shortBlanks),
    sizedBlankSentence(r.sizedBlanks),
    conditionsSentence(r.conditions),
    // depth_figures: the profiles' band and each window's whisker are ± SEM (no whisker below 3 stacks)
    statsSentence(r.conditions, analysis, "across windows", tested, "the run's figures each condition's mean ± SEM (no whisker for fewer than 3 stacks)"),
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
    `Each z-stack${channelPhrase(ch, name)} ${blank}${surface}${pool !== null ? `, and was pooled ${pool}× laterally before segmentation` : ""}.`,
    settings ? `Segmentation settings: ${settings}.` : "Segmentation used the library's default settings.",
    large !== null ? `Regions of ${pyG(large)} µm or more in equivalent diameter were counted as large.` : "",
    "Per stack, the number and density of bright regions per usable volume, the volume fraction in them, their size and shape, and signal enrichment inside them relative to the material around them were measured.",
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, analysis, "across these measures", tested),
  ];
};

/** A channel as the interface names it: its recorded name, else its number counted from 1. */
const channelWord = (r: RecordView, i: number) => {
  const name = (r.channelNames[i] ?? "").trim();
  return name && !PLACEHOLDER.test(name) ? name : String(i + 1);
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
    if (s === "some") return `${what} identified by ${its} except in the stacks named below, taken by position`;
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

/** The channel each role was taken from by position, when every flag records the same one: " (channel 1, named “C1”)"; "" when not known. */
function takenWord(r: RecordView, roles: readonly ("live" | "dead")[]): string {
  const at = (role: "live" | "dead") => {
    const seen = new Set(r.channelFlags.map((f) => f.taken?.[role]));
    const [only] = seen;
    return seen.size === 1 && typeof only === "number" ? only : null;
  };
  const named = (i: number) => {
    const name = (r.channelNames[i] ?? "").trim();
    // the interface's stand-in for a channel the file did not name ("Channel 1") names nothing more than its place
    const standIn = new RegExp(`^channel\\s*0*${i + 1}$`, "i").test(name);
    return `channel ${i + 1}${name && !standIn ? `, named “${name}”` : ""}`;
  };
  const known = roles.flatMap((role) => (at(role) === null ? [] : [`${roles.length === 2 ? `${role}: ` : ""}${named(at(role)!)}`]));
  return known.length === roles.length ? ` (${known.join("; ")})` : "";
}

/** Live/Dead stacks whose channels no dye name identified, so were taken by position, and whether they entered the statistics; or "". */
function byPositionSentence(flags: readonly ChannelFlag[]): string {
  if (flags.length === 0) return "";
  const n = flags.length;
  const names = n <= 3 ? ` (${list(flags.map((f) => f.stack))})` : "";
  const out = flags.filter((f) => !f.kept).length;
  const fate = out === n ? (n === 1 ? "it was kept out of the condition means and tests" : "they were kept out of the condition means and tests") : out === 0 ? (n === 1 ? "it was counted in the condition means and tests" : "they were counted in the condition means and tests") : `${countWord(out).toLowerCase()} of them ${out === 1 ? "was" : "were"} kept out of the condition means and tests`;
  return `For ${n === 1 ? "one stack" : `${countWord(n).toLowerCase()} stacks`}${names}, no channel name identified the live or dead dye, so the channels were taken by position; ${fate}.`;
}

const viabilitySentences: SentenceFn = (r, m, analysis, tested) => {
  const seg = isObj(m.seg) ? m.seg : {};
  const live = asFinite(m.live_channel);
  const dead = asFinite(m.dead_channel);
  const method = str(seg.method);
  const minSize = asFinite(seg.min_size);
  const count = str(m.count_method);
  const scale = asFinite(seg.threshold_scale);
  const opening = str(seg.opening);
  // single planes (`n_slices`): nothing projected over depth, no 3D opening across slices
  const planes = r.slices && r.slices.max === 1 ? "all" : r.slices && r.slices.min === 1 ? "some" : "none";
  // coverage is measured on the projections (or single planes), which every opening opens with a disk of radius 1
  // (segment.binarize); the choice reaches only the 3D mask the projection's coverage is compared with (viability_2d_vs_3d)
  const disk = "a disk of radius 1 pixel";
  const openingKind = planes === "all" ? ` (${disk})` : ` (${disk} on the projections; the 3D mask they are compared with: ${inProse(choiceWord(analysis, "opening", opening ?? ""))})`;
  const segmented = [
    method ? ` with ${choiceWord(analysis, "method", method)} thresholding` : "",
    scale !== null && scale !== 1 ? ` scaled by ${scale}` : "",
    opening && opening !== "none" ? `, cleaned by morphological opening${openingKind}` : "",
    minSize !== null ? `, removing objects below ${minSize} pixels` : "",
  ].join("");
  const counting = count ? ` (counting method: ${inProse(choiceWord(analysis, "count_method", count))})` : "";
  const measured =
    planes === "all"
      ? `Each channel of the single-plane images was segmented${segmented}, giving live and dead coverage and area-based viability; cells were counted on the images${counting} and expressed per mm² using each image's pixel calibration.`
      : `Each channel was maximum-projected over depth${planes === "some" ? " (single-plane images were used as they are)" : ""} and segmented${segmented}, giving live and dead coverage and area-based viability; cells were counted on the projections${counting} and expressed per mm² using each stack's pixel calibration.`;
  const attenuation = str(m.attenuation_correction);
  return [
    `Live/Dead viability was quantified with ${versionPhrase(r)} using its viability analysis (${liveDeadChoice(r, live, dead)}).`,
    // a preview (no conditions) says it in the sentence above: it has no stacks to name
    (live !== null && dead !== null) || r.conditions.length === 0 ? "" : byPositionSentence(r.channelFlags),
    attenuation
      ? `Before any measurement, every z slice of both channels was scaled so that its mean intensity matched a reference slice (${inProse(choiceWord(analysis, "attenuation_correction", attenuation))}), to correct for signal lost with depth.`
      : "",
    measured,
    m.depth_profile === true
      ? "Live and dead area fractions and viability were also measured in every z slice of the thresholded stack, and averaged per condition (mean ± SEM) against depth from the first slice."
      : "",
    conditionsSentence(r.conditions),
    // plots.boxplot_by_condition: a box (median and quartiles) from 5 stacks, else the stacks and their mean
    statsSentence(r.conditions, analysis, "across these measures", tested, m.figures === true ? "the run's box plots each condition's median and quartiles over its stacks (for fewer than 5 stacks, the stacks and their mean)" : ""),
  ];
};

/** How a folder run's images were segmented, in one sentence. */
function segmentationSentence(m: Obj, analysis: Analysis | undefined, is3d: boolean): string {
  const sigma = asFinite(m.sigma);
  const bg = asFinite(m.bg_radius);
  const thr = str(m.threshold);
  const scale = asFinite(m.threshold_scale);
  const opening = str(m.opening);
  const minSize = asFinite(m.min_size);
  const pool = asFinite(m.downsample_xy);
  const steps = [
    // σ 0 is no smoothing: never "smoothed (Gaussian σ = 0 px)"
    sigma ? ` smoothed (Gaussian σ = ${pyG(sigma)} px${is3d ? " in-plane" : ""})` : "",
    bg ? `${sigma ? "," : ""} background-subtracted (rolling radius ${bg} px)` : "",
    `${sigma || bg ? " and" : ""} segmented${thr ? ` with ${choiceWord(analysis, "threshold", thr)} thresholding` : ""}${scale !== null && scale !== 1 ? ` scaled by ${pyG(scale)}` : ""}`,
    opening && opening !== "none" ? `, cleaned by morphological opening (${inProse(choiceWord(analysis, "opening", opening))})` : "",
    minSize !== null ? `; objects smaller than ${minSize} ${is3d ? "voxels" : "pixels"} were removed` : "",
  ];
  const pooled = pool !== null && pool > 1 ? `Every ${pool} × ${pool} pixels were first averaged into one, in-plane. ` : "";
  return `${pooled}${is3d ? "Stacks" : "Images"} were${steps.join("")}.`;
}

/** The measures that count objects although Count objects is off (each says "Counts objects" in its help). */
const COUNTING = (m: Obj) =>
  m.object_spacing === true || m.point_pattern === true || m.object_homogeneity === true || (str(m.radial_centre) ?? "off") !== "off" || m.associate_channel != null;

/** The object count of a folder run (Count objects, or a measure that counts them; a split distance implies it), or "". */
function objectSentence(m: Obj, is3d: boolean): string {
  const split = asFinite(m.split_min_distance_um) ?? 0;
  if (m.count_objects !== true && split <= 0 && !COUNTING(m)) return "";
  const how = split > 0 ? `, touching objects first split by a distance-transform watershed (split distance ${pyG(split)} µm)` : "";
  const edge = m.exclude_border_objects === true ? "; objects touching the image edge were left out" : "";
  const per = is3d ? "mm³ and their median equivalent-sphere diameter" : "mm² and their median equivalent-circle diameter";
  return `Objects were counted as connected regions of the segmented signal${how}${edge}, and reported as their number, density per ${per}.`;
}

/** The optional measures a folder run switched on, in one sentence, or "". */
function extrasSentence(r: RecordView, m: Obj, is3d: boolean): string {
  const assoc = asFinite(m.associate_channel);
  const radial = str(m.radial_centre);
  const parts = [
    m.object_spacing === true ? "the distance from each object to its nearest neighbour and the Clark–Evans ratio R (clustered, random or evenly spread)" : "",
    m.point_pattern === true ? "point-pattern statistics of the object centres (whether they lie clustered, random or regular)" : "",
    m.object_homogeneity === true ? "how evenly the object centres spread over the field (Gini coefficient and coefficient of variation of their counts per tile)" : "",
    radial && radial !== "off" ? "the objects' positions around the centre of the field (towards the middle or the edge, and around it)" : "",
    assoc !== null ? `the distance from each object to the signal in the ${channelPhrase(assoc, r.channelNames[assoc]).slice(2, -1)}` : "",
    m.texture === true ? "the signal's texture (its alignment in one direction and the typical gap between strands)" : "",
    m.intensity_morphometry === true ? "the spread of the signal without a threshold (how evenly it covers the field and how deep it reaches)" : "",
    m.densities === true ? `network length, junctions and branches per ${is3d ? "mm³" : "mm²"}` : "",
  ].filter(Boolean);
  return parts.length ? `Also measured: ${list(parts)}.` : "";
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
    const found = r.inputs.find((i) => i.label === "Files")?.paths.length ?? null;
    const skipped = r.skipped ?? [];
    const files = found === null ? null : found - skipped.length;
    const unit = is3d ? "z-stacks" : "images";
    const skeleton = is3d && m.no_skeleton !== true;
    const branch = asFinite(m.min_branch_length);
    const prune = skeleton && m.prune === true && branch !== null ? ` (spurs shorter than ${pyG(branch)} µm pruned)` : "";
    // a run on the experiment's conditions (--conditions) records them as groups; a folder run derives them from each path
    const sheet = r.conditions.length > 0;
    const BY: Record<string, string> = { parent: "the folder each file is in", grandparent: "the folder above each file's folder", filename: "each file's name" };
    // the recorded grouping, else the analysis's own default (the catalog's); unknown when neither is read
    const from = str(m.condition_from) ?? str(analysis?.params.find((p) => p.name === "condition_from")?.default);
    const by = sheet ? "as the experiment assigned them" : from ? `by ${BY[from] ?? from}` : "";
    // a folder run's record does not list its conditions (a linked folder's files are recorded at their targets): its
    // per-sample table counts them, when the caller read it
    const conditions = sheet ? r.conditions : (r.counted ?? []).map(([name, n]) => ({ name, primary: n, aux: 0, background: [] }));
    const ch = asFinite(typeof m.channel === "string" && /^\d+$/.test(m.channel) ? Number(m.channel) : m.channel);
    return [
      `${is3d ? "Three-dimensional" : "Two-dimensional"} structure was quantified with ${versionPhrase(r)}${files !== null ? ` on ${files} ${unit}` : ""}${channelPhrase(ch, ch === null ? null : r.channelNames[ch])}, grouped into conditions${by ? ` ${by}` : ""}.`,
      skippedSentence(skipped),
      blanksLeftOutSentence(r.blanksLeftOut),
      labelsLeftOutSentence(r.labelsLeftOut),
      segmentationSentence(m, analysis, is3d),
      is3d
        ? `Volume fraction, connectivity${skeleton ? `, skeleton length and branching${prune}` : ""} and coverage uniformity${tilesPhrase(m)} were measured per stack.`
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
  const fix = correctionWords(tested.families, analysis);
  const test = testWords(tested.test);
  const note = /mann.?whitney/i.test(test) ? " Mann–Whitney p-values are exact (the permutation distribution of the ranks, ties included) for up to 50 samples per comparison." : "";
  const partly = untestedPairsSentence(tested, analysis);
  return `Every pair of conditions was compared with ${fix ? `${test} tests${on} (${fix})` : `a ${test} test${on} (a single test, not corrected)`}; effect sizes are given as Cliff's δ.${note}${partly ? ` ${partly}` : ""}`;
}

export { depthSentences, domainsSentences, quantSentences, viabilitySentences };

/** For a record of an analysis this interface does not know. */
export const fallbackSentence = (r: RecordView) =>
  r.tool ? `Images were analysed with ${versionPhrase(r)} (${r.toolLabel}).` : `Images were analysed with ${versionPhrase(r)}; the run's record does not name the analysis.`;

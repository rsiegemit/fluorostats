// The Methods paragraph, sentence by sentence, from what a run records
// (run_config.json). The Analyze panel builds the same shape from its settings,
// so a preview and a finished run describe an analysis in the same words.
// The registry (lib/analyses.ts) names each analysis's sentences and
// `methodsParagraph` there joins them.

import type { Analysis } from "@/api/types";
import { asFinite, basename, fmtNumber } from "./format";
import { inProse, metricInfo } from "./metrics";
import { describeSetting, flatten, isObj, settingLabel, settingValue, str, type ChannelFlag, type Condition, type Obj, type RecordView, type ShortBlank, type SizedBlank, type SkippedFile } from "./record";
import { pyG, windowLabelOf, windowTitle } from "./windows";

/** The sentences of one analysis; `analysis` is its catalog entry, when loaded. */
export type SentenceFn = (r: RecordView, m: Obj, analysis: Analysis | undefined, tested?: Tested | null) => string[];

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** A count that starts a sentence ("Two", "12"). */
const countWord = (n: number) => WORDS[n] ?? String(n);

const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

function conditionsSentence(conditions: Condition[]): string {
  if (conditions.length === 0) return "";
  const parts = conditions.map((c) => `${c.name} (n = ${c.primary})`);
  const aux = conditions.reduce((a, c) => a + c.aux, 0);
  let text = `Conditions: ${list(parts)}.`;
  if (aux > 0) {
    text += ` ${countWord(aux)} additional ${aux === 1 ? "field was" : "fields were"} analysed but excluded from the condition means and tests.`;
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
}

/** The test a run's comparisons table records, and its correction families. */
export interface Tested {
  test: string;
  families: CorrectionFamily[];
}

/** A comparisons row, as far as Methods reads it. */
interface TestRow {
  metric: string;
  test: string;
  correction: string;
  p: number | null;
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
    const f = families.get(key) ?? { metrics: [], n: 0 };
    families.set(key, { metrics: f.metrics.includes(r.metric) ? f.metrics : [...f.metrics, r.metric], n: f.n + 1 });
  }
  return { test: first.test, families: [...families.values()] };
}

/** The recorded test in prose: "two-sided Mann–Whitney U" for the commands' "Mann-Whitney U, two-sided"; any other as written. */
function testWords(test: string): string {
  const m = /^(.*?),\s*(two-sided|one-sided)$/.exec(test.trim());
  return (m ? `${m[2]} ${m[1]}` : test.trim()).replace("Mann-Whitney", "Mann–Whitney");
}

/**
 * The correction in prose, from the families' sizes, or null when every family is a single
 * test (nothing to correct). Every correction the package applies is Benjamini–Hochberg
 * (`stats.bh_fdr`); several families are named one by one.
 */
function correctionWords(families: readonly CorrectionFamily[], analysis: Analysis | undefined): string | null {
  const corrected = families.filter((f) => f.n > 1);
  if (corrected.length === 0) return null;
  const bh = "Benjamini–Hochberg false-discovery-rate correction";
  if (families.length === 1) return `${bh} across the ${corrected[0]!.n} tests`;
  const names = (f: CorrectionFamily) => list(f.metrics.map((m) => inProse(metricInfo(m, analysis?.id).label)));
  const across = corrected.map((f) => `the ${f.n} tests of ${names(f)}`).join(" and, separately, ");
  const singles = families.filter((f) => f.n <= 1);
  const single = singles.length ? `; ${list(singles.map(names))} ${singles.length === 1 ? "was a single test" : "were single tests"}, not corrected` : "";
  return `${bh} across ${across}${single}`;
}

/** The comparison sentence: the run's recorded test and correction when given (`tested`), else what the analysis runs by default. */
function statsSentence(conditions: Condition[], analysis: Analysis | undefined, correction: string, tested?: Tested | null): string {
  if (conditions.length === 0) return "";
  const base = "Values are reported per stack and as the mean ± SEM of each condition.";
  if (conditions.length < 2) return base;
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
  if (!fix) return `${base} ${who} compared with a ${test} test${on} (a single test, not corrected); ${delta}${note}`;
  return `${base} ${who} compared with ${test} tests${on} (${fix}); ${delta}${note}`;
}

const versionPhrase = (r: RecordView) =>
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

// The Methods paragraph names domain settings as a paper would; the form uses plainer labels.
const METHODS_TERMS: Record<string, string> = {
  enrich: "enrichment threshold",
  n_sigma: "noise threshold (σ)",
  min_signal_fraction: "minimum signal fraction",
  min_diameter_um: "minimum domain diameter",
  background_sigma_um: "local-matrix scale",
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

/** The conditions a run had no blank for, when others had one: ", except in Hybrid, which had no blank stack and was not background-subtracted". */
const blankExcept = (r: RecordView) =>
  r.unblanked.length ? `, except in ${list(r.unblanked)}, which had no blank stack and ${r.unblanked.length === 1 ? "was" : "were"} not background-subtracted` : "";

/** Stacks deeper than their blank: past its last slice, that slice's level was subtracted (held), or "". */
function shortBlankSentence(short: readonly ShortBlank[]): string {
  if (short.length === 0) return "";
  const reach = Math.min(...short.map((b) => b.blankDepth));
  const deepest = Math.max(...short.map((b) => b.stackDepth));
  const which = short.length === 1 ? `For one stack (${short[0]!.stack})` : `For ${short.length} stacks`;
  return `${which}, the blank did not reach the stack's full depth (blank to ${fmtNumber(reach, 1)} µm, stacks to ${fmtNumber(deepest, 1)} µm); below the blank's last slice, that slice's level was subtracted.`;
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
const fileNames = (paths: readonly string[]) => (paths.length <= 3 ? ` (${list(paths.map(basename))})` : "");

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

const depthSentences: SentenceFn = (r, m, analysis, tested) => {
  const { ch, name } = channelOf(r, m);
  const windows = (Array.isArray(m.auc_windows_um) ? m.auc_windows_um : []).map(windowLabelOf).filter((w): w is string => w !== null).map(windowTitle);
  // the surface is always said: the first slice is the depth analysis's default
  const surface = m.surface === "detect" ? ", with depth measured below the sample surface detected locally across the field" : ", taking the first slice as the sample surface";
  // several conditions with blanks of their own: each subtracted its own, never one blank for all
  const own = new Set(r.conditions.flatMap((c) => c.background)).size > 1 ? "each condition's own" : "the condition's";
  const blank = r.blanked ? `, and ${own} blank (no-fluorophore) stack was subtracted as background${blankExcept(r)}` : ", without blank subtraction";
  const reducer = str(m.reducer);
  const nSurf = asFinite(m.n_surface);
  const r2 = asFinite(m.fit_r2_threshold);
  return [
    `Signal intensity against depth was quantified with ${versionPhrase(r)} using its depth-penetration analysis.`,
    skippedSentence(r.skipped ?? []),
    `For each z-stack${channelPhrase(ch, name || namedSignal(m.signal_label, analysis))}, the ${reducer ? `${reducer} ` : ""}intensity of every slice was computed${surface}${blank}.`,
    `Profiles were normalised to the mean of the first ${nSurf ?? "few"} slices at the surface${windows.length ? `, and the area under the normalised profile (AUC) was integrated over ${list(windows)}` : ""}.`,
    `A single-exponential decay${m.fit_offset === true ? " with an additive offset" : ""} was fitted to each ${r.blanked ? "background-subtracted " : ""}profile to give the penetration constant λ${r2 !== null ? `; fits with R² below ${r2} were rejected` : ""}.`,
    r.blanked ? "" : "With no blank subtracted, the profiles keep their background, which flattens the decay, so λ is biased high.",
    "A well-fitting λ longer than the stack is deep was treated as right-censored (λ beyond the depths sampled, not missing): those stacks have no λ value and are left out of the λ means and tests, which therefore rest on the measured stacks alone; the AUC, which is not censored, compares them.",
    shortBlankSentence(r.shortBlanks),
    sizedBlankSentence(r.sizedBlanks),
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, analysis, "across windows", tested),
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
    `Domains brighter than their surroundings were segmented with ${versionPhrase(r)} using its domain analysis.`,
    `Each z-stack${channelPhrase(ch, name)} ${blank}${surface}${pool !== null ? `, and was pooled ${pool}× laterally before segmentation` : ""}.`,
    settings ? `Segmentation settings: ${settings}.` : "Segmentation used the library's default settings.",
    large !== null ? `Domains of ${pyG(large)} µm or more in equivalent diameter were counted as large.` : "",
    "Per stack, the number and density of domains per usable volume, the volume fraction in domains, domain size and shape, and signal enrichment inside domains relative to the surrounding material were measured.",
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, analysis, "across these measures", tested),
  ];
};

/** A channel as the interface names it: its recorded name, else its number counted from 1. */
const channelWord = (r: RecordView, i: number) => {
  const name = (r.channelNames[i] ?? "").trim();
  return name && !PLACEHOLDER.test(name) ? name : String(i + 1);
};

/** How the live and dead channels were chosen, for the Methods' first sentence: as set, by a dye name in the channel
    names, or by position where no name showed a dye (`flagged` of the run's `total` stacks; run_config's channel_flags). */
function liveDeadChoice(r: RecordView, live: number | null, dead: number | null): string {
  if (live !== null && dead !== null) return `live channel ${channelWord(r, live)}, dead channel ${channelWord(r, dead)}`;
  const set = live !== null ? `live channel ${channelWord(r, live)}, ` : dead !== null ? `dead channel ${channelWord(r, dead)}, ` : "";
  const what = live !== null ? "dead channel" : dead !== null ? "live channel" : "live and dead channels";
  const flagged = r.channelFlags.length;
  const total = r.conditions.reduce((a, c) => a + c.primary + c.aux, 0);
  if (!flagged) return `${set}${what} identified by ${live !== null || dead !== null ? "its dye name" : "their dye names"}`;
  if (flagged >= total) return `${set}${what} taken by position, as no channel name showed a live or dead dye`;
  return `${set}${what} identified by ${live !== null || dead !== null ? "its dye name" : "their dye names"} except in the stacks named below, taken by position`;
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
  const segmented = [
    method ? ` with ${choiceWord(analysis, "method", method)} thresholding` : "",
    scale !== null && scale !== 1 ? ` scaled by ${scale}` : "",
    opening && opening !== "none" ? `, cleaned by morphological opening (${inProse(choiceWord(analysis, "opening", opening))})` : "",
    minSize !== null ? `, removing objects below ${minSize} pixels` : "",
  ].join("");
  const attenuation = str(m.attenuation_correction);
  return [
    `Live/Dead viability was quantified with ${versionPhrase(r)} using its viability analysis (${liveDeadChoice(r, live, dead)}).`,
    live !== null && dead !== null ? "" : byPositionSentence(r.channelFlags),
    attenuation
      ? `Before any measurement, every z slice of both channels was scaled so that its mean intensity matched a reference slice (${inProse(choiceWord(analysis, "attenuation_correction", attenuation))}), to correct for signal lost with depth.`
      : "",
    `Each channel was maximum-projected over depth and segmented${segmented}, giving live and dead coverage and area-based viability; cells were counted on the projections${count ? ` (counting method: ${inProse(choiceWord(analysis, "count_method", count))})` : ""} and expressed per mm² using each stack's pixel calibration.`,
    m.depth_profile === true
      ? "Live and dead area fractions and viability were also measured in every z slice of the thresholded stack, and averaged per condition (mean ± SEM) against depth from the first slice."
      : "",
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, analysis, "across these measures", tested),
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
  const steps = [
    sigma !== null ? ` (Gaussian σ = ${sigma} px${is3d ? " in-plane" : ""})` : "",
    bg ? `, background-subtracted (radius ${bg} px)` : "",
    ` and segmented${thr ? ` with ${choiceWord(analysis, "threshold", thr)} thresholding` : ""}${scale !== null ? ` scaled by ${scale}` : ""}`,
    opening && opening !== "none" ? `, cleaned by morphological opening (${inProse(choiceWord(analysis, "opening", opening))})` : "",
    minSize !== null ? `; objects smaller than ${minSize} ${is3d ? "voxels" : "pixels"} were removed` : "",
  ];
  return `${is3d ? "Stacks" : "Images"} were smoothed${steps.join("")}.`;
}

/** The object count of a folder run (Count objects; a split distance implies it), or "". */
function objectSentence(m: Obj, is3d: boolean): string {
  const split = asFinite(m.split_min_distance_um) ?? 0;
  if (m.count_objects !== true && split <= 0) return "";
  const how = split > 0 ? `, touching objects first split by a distance-transform watershed (split distance ${pyG(split)} µm)` : "";
  const per = is3d ? "mm³ and their median equivalent-sphere diameter" : "mm² and their median equivalent-circle diameter";
  return `Objects were counted as connected regions of the segmented signal${how}, and reported as their number, density per ${per}.`;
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
    const by = m.condition_from === "parent" ? "their parent folder" : (str(m.condition_from) ?? "folder");
    return [
      `${is3d ? "Three-dimensional" : "Two-dimensional"} structure was quantified with ${versionPhrase(r)}${files !== null ? ` on ${files} ${unit}` : ""}${channelPhrase(asFinite(m.channel), null)}, grouped into conditions by ${by}.`,
      skippedSentence(skipped),
      blanksLeftOutSentence(r.blanksLeftOut),
      labelsLeftOutSentence(r.labelsLeftOut),
      segmentationSentence(m, analysis, is3d),
      is3d
        ? `Volume fraction, connectivity${skeleton ? `, skeleton length and branching${prune}` : ""} and coverage uniformity were measured per stack.`
        : "Area fraction, cluster size and coverage uniformity were measured per image.",
      objectSentence(m, is3d),
      "Values are reported per file and summarised per condition.",
      quantTestSentence(analysis, tested),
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

/** A folder run's comparisons, as its comparisons table records them (pvalues.csv), or "" when it records none. */
function quantTestSentence(analysis: Analysis | undefined, tested?: Tested | null): string {
  if (!tested || tested.families.length === 0) return "";
  const measures = testedMetrics(analysis, tested);
  const on = measures ? ` on ${measures}` : "";
  const fix = correctionWords(tested.families, analysis);
  const test = testWords(tested.test);
  const note = /mann.?whitney/i.test(test) ? " Mann–Whitney p-values are exact (the permutation distribution of the ranks, ties included) for up to 50 samples per comparison." : "";
  return `Every pair of conditions was compared with ${fix ? `${test} tests${on} (${fix})` : `a ${test} test${on} (a single test, not corrected)`}; effect sizes are given as Cliff's δ.${note}`;
}

export { depthSentences, domainsSentences, quantSentences, viabilitySentences };

/** For a record of an analysis this interface does not know. */
export const fallbackSentence = (r: RecordView) =>
  r.tool ? `Images were analysed with ${versionPhrase(r)} (${r.toolLabel}).` : `Images were analysed with ${versionPhrase(r)}; the run's record does not name the analysis.`;

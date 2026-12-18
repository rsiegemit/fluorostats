// The Methods paragraph, sentence by sentence, from what a run records
// (run_config.json). The Analyze panel builds the same shape from its settings,
// so a preview and a finished run describe an analysis in the same words.
// The registry (lib/analyses.ts) names each analysis's sentences and
// `methodsParagraph` there joins them.

import type { Analysis } from "@/api/types";
import { asFinite, countWord, fileNames, listed } from "./format";
import { conditionName, inProse } from "./metrics";
import { byFileName, describeSetting, flatten, isObj, settingLabel, settingValue, str, type Obj, type RecordView, type SizedBlank } from "./record";
import { censoredSentence, noAcceptedFit, rejectedPhrase, shortBlankSentence, shortReference, windowsReachSentence } from "./methodsDepth";
import { conditionsSentence, withTimePoints } from "./methodsConditions";
import { runUnits } from "./dataNotes";
import { autoLeftOutSentences, blanksLeftOutSentence, labelsLeftOutSentence } from "./methodsLeftOut";
import { backgroundPhrase, depthCorrectionStep, localThresholdStep, noiseGuardStep, objectSentence, sizeLimitStep, SPHEROID_WORDS } from "./methodsObjects";
import { presetSentence } from "./methodsPreset";
import { pyG, windowLabelOf, windowTitle } from "./windows";
import { quantTestSentence, spreadIsSd, statsSentence } from "./methodsTests";
import { channelOf, channelPhrase, choiceWord, skippedSentence, versionPhrase, type SentenceFn } from "./methodsCommon";

export { rejectedFits } from "./methodsDepth";
export { omnibusOf, omnibusSentence, type Omnibus } from "./methodsOmnibus";
export { NO_TESTS, testedOf, type CorrectionFamily, type Tested } from "./methodsTests";
export { versionPhrase, type SentenceFn } from "./methodsCommon";
export { viabilitySentences } from "./methodsLiveDead";

/** `depth_figures._SEM_MIN_N`: the fewest stacks a window's ± SEM whisker is drawn from; held equal by tests/test_literals.py (r14 hc R4). */
const SEM_MIN_N = 3;

/** The depth run's dye name for figures when the user gave one: the analysis's own default ("Signal") names nothing. */
const namedSignal = (label: unknown, analysis: Analysis | undefined) => {
  const s = str(label);
  return s && s !== analysis?.params.find((p) => p.name === "signal_label")?.default ? s : null;
};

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
    noiseGuardStep(m),
    opening && opening !== "none" ? `, cleaned by morphological opening (${inProse(choiceWord(analysis, "opening", opening))})` : "",
    sizeLimitStep(m, is3d),
  ];
  const pooled = pool !== null && pool > 1 ? `Every ${pool} × ${pool} pixels were first averaged into one, in-plane. ` : "";
  // the user said the channel is a label image: every value above 0 is signal, nothing is thresholded (`qc.read_as_mask`)
  if (m.channel_is_labels === true) return `${pooled}The measured channel of each ${is3d ? "stack" : "image"} was a label image (each object numbered): every value above 0 was taken as signal, with no smoothing, threshold or opening.`;
  return `${pooled}${is3d ? "Stacks" : "Images"} were${steps.join("")}.`;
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
    // "on 1 image" (r15 quant walk RG1)
    const unit = `${is3d ? "z-stack" : "image"}${files === 1 ? "" : "s"}`;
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
export { depthSentences, domainsSentences, quantSentences };

/** For a record of an analysis this interface does not know. */
export const fallbackSentence = (r: RecordView) =>
  r.tool ? `Images were analysed with ${versionPhrase(r)} (${r.toolLabel}).` : `Images were analysed with ${versionPhrase(r)}; the run's record does not name the analysis.`;

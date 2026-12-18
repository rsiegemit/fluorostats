// The Live/Dead Methods sentences: how the live and dead channels were chosen, and how each was segmented and counted.

import { countWord, asFinite, listed } from "./format";
import { inProse } from "./metrics";
import { isObj, str, type ChannelFlag, type RecordView } from "./record";
import { conditionsSentence } from "./methodsConditions";
import { defaultSizeLimit } from "./dataNotes";
import { diameterStep, localThresholdStep, topHat } from "./methodsObjects";
import { isPlaceholderChannel } from "./channelName";
import { sampleNoun } from "./sampleNoun";
import { statsSentence } from "./methodsTests";
import { choiceWord, skippedSentence, versionPhrase, type SentenceFn } from "./methodsCommon";

/** `plots._BOX_MIN_N`: the fewest samples a box plot draws a box (median and quartiles) from; held equal by tests/test_literals.py (r15 hc G6). */
const BOX_MIN_N = 5;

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

export const viabilitySentences: SentenceFn = (r, m, analysis, tested) => {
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
    (asFinite(seg.bg_radius_um) ?? 0) > 0 ? `, after background correction (${topHat(asFinite(seg.bg_radius_um) ?? 0)})` : "",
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

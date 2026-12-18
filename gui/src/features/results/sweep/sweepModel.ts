// A setting sweep in words and numbers: which settings can be swept (numbers, choices such as
// the threshold method, and a folder analysis's folder), the values typed or ticked, whether a
// run's conclusion holds at every value, and which value scores best against a ground truth
// (`gui/sweeps.py` reads the runs).

import type { Analysis, Job, Param, Run, Sweep, SweepRun, SweepScore } from "@/api/types";
import { isFiniteNumber, listed, isClear, upperFirst } from "@/lib/format";
import { ellipsis } from "../board/labelLayout";
import { qText as boardQ, rhoText as boardRho, said, SIGNIFICANT } from "../board/words";
import { CI_WORDS } from "@/lib/copy";
import { isObj } from "@/lib/jsonValues";
import { sizeLimitUnused, sizeReplaced, unreadSeed } from "@/lib/recordCompute";
import { UNIT_PAIRS } from "@/lib/unitPairs";
import { sdBelowN } from "@/lib/omnibusMin";


/** The settings of a manifest run that are options of its command, never swept. */
const JOB_OPTIONS = new Set(["workers", "time_points", "pixel_size_um", "z_step_um", "planes"]);
/** Choices that regroup the samples rather than measure them another way: never compared over (`sweeps.NOT_SWEPT`). */
const NOT_SWEPT = new Set(["condition_from"]);
/** A folder analysis's folder, swept as a setting: the same analysis on other folders (`sweeps.FOLDER`). */
const FOLDER = "input_dir";
export const FOLDER_PARAM: Param = {
  name: FOLDER,
  label: "Folder",
  help: "The same analysis, with the same settings, on other folders.",
  kind: "folder",
  default: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
};
/** At most this many values in one sweep (the server's `MAX_VALUES`). */
export const MAX_VALUES = 12;
/** Significant digits a swept value is written with. */
const VALUE_DIGITS = 4;
/** A condition's name in a sentence of the sweep, cut in its middle past this many characters (as the board cuts names). */
const NAME_CHARS = 40;
/** Decimals of a score (0 to 1), in the chart, the verdict and the table alike, as the score page writes them. */
export const SCORE_DECIMALS = 3;

/** A switch the catalog marks sweepable (`Param.sweep`: a fit's background floor), swept as the choice of its two states (`sweeps.SWITCH`). */
export const SWITCH = ["off", "on"];
/** A setting as the catalog serves it, with its `sweep` mark (`forms.Param.sweep`). */
export type SweptParam = Param & { sweep?: boolean };
const asChoice = (p: Param): Param => (p.kind === "boolean" ? { ...p, kind: "choice", choices: SWITCH, choice_labels: { off: "off", on: "on" } } : p);

/** The settings a run can be repeated at other values of: its number settings, its choices (the threshold method) and the
    switches the catalog marks (as a choice of off and on), of an analysis of conditions (a manifest's, or a folder
    analysis's, whose settings are its command's options). Not one the run's settings (`settings`) replaced by another,
    which a repeat at other values would not change: the voxel limit beside a limit in µm³, a seed option the
    run's Split from did not read (Blob size with Shape). A size in two units (the radius, the size limit) is one entry,
    in the unit the run used, as the form's row is. */
export const sweepable = (analysis: Analysis | undefined, settings?: unknown): Param[] =>
  (analysis?.params ?? [])
    .filter((p: SweptParam) => (p.kind === "number" || p.kind === "integer" || (p.kind === "choice" && !NOT_SWEPT.has(p.name)) || (p.kind === "boolean" && p.sweep === true)) && !JOB_OPTIONS.has(p.name))
    .filter((p) => !(isObj(settings) && (sizeReplaced(settings, p.name) || sizeLimitUnused(settings, p.name) || unreadSeed(settings, p.name))))
    .map(asChoice);

/** A setting as the Repeat menu names it: a size in two units by its row's name and the unit it is typed in ("Background
    correction radius (px)"), any other by its label. */
export function optionLabel(p: Pick<Param, "name" | "label" | "unit">, params: readonly Pick<Param, "name" | "label">[]): string {
  const pair = UNIT_PAIRS.find((u) => u.px === p.name || u.um === p.name);
  if (!pair) return p.label;
  const named = params.find((q) => q.name === pair[pair.named])?.label ?? p.label;
  return p.unit ? `${named} (${p.unit})` : named;
}

/** The settings of `analysis` a run is not repeated at, each with why, in one sentence; null when there are none
    (r14 walk-2 L-j: the robustness question asks of them too). */
export function notSweptText(analysis: Pick<Analysis, "params" | "uses_blank"> | undefined): string | null {
  const params = analysis?.params ?? [];
  // the reason for every channel setting is the same: said once, naming them all
  const channels = params.filter((p) => p.kind === "channel").map((p) => inSentence(p.label));
  const why = [
    ...(channels.length ? [`${listNames(channels)}, since another channel is another stain, not another way of measuring this one`] : []),
    ...params.flatMap((p) => (p.kind === "windows" ? [`${inSentence(p.label)}, since a run reports every range it is given side by side: add the ranges to the run instead`] : [])),
    ...(analysis?.uses_blank ? ["the blanks, chosen in Experiment: run the experiment again with other blanks"] : []),
  ];
  return why.length ? `Not repeated here: ${why.join("; ")}.` : null;
}

/**
 * Where a run's record keeps the settings it used: a manifest run's resolved manifest; a folder analysis's
 * record itself (its `resolved` holds only an experiment's conditions, never its settings).
 */
export function runSettings(run: Pick<Run, "config">, analysis: Pick<Analysis, "input"> | undefined): unknown {
  const config = run.config ?? {};
  return analysis?.input === "manifest" ? (config.resolved ?? config) : config;
}

/** A choice as the setting names it: "Li (fainter structures)". */
export const choiceName = (param: Param, value: string) => param.choice_labels?.[value] ?? value;

/** A swept value as people write it: 1.3, 2, 0.25. */
export const valueText = (v: number) => String(Number(v.toPrecision(VALUE_DIGITS)));

/** Values to suggest for a setting the run held at `current`: about 0.8, 1 and 1.3 times it (a count: half, the same and twice, so
    three whole numbers differ); when it is 0 or unknown, a quarter, half and three quarters of the setting's range, rounded to its
    step, never 0 itself (an example of "0, 0, 0" says nothing). */
export function exampleValues(current: number | null, param?: Pick<Param, "kind" | "min" | "max" | "step" | "default">): number[] {
  const whole = param?.kind === "integer";
  if (current !== null && current > 0) {
    const near = whole ? [Math.round(current / 2), current, current * 2] : [current * 0.8, current, current * 1.3];
    const values = near.map((v) => Number(v.toPrecision(VALUE_DIGITS)));
    return new Set(values).size === 3 && values.every((v) => v > 0) ? values : [0, 1, 2].map((i) => Math.max(1, current - 1) + i);
  }
  const lo = param?.min ?? 0;
  const hi = param?.max ?? 0;
  if (!(hi > lo)) return [1, 2, 3];
  const step = param?.step && param.step > 0 ? param.step : whole ? 1 : (hi - lo) / 100;
  const at = (share: number) => Number((Math.round((lo + (hi - lo) * share) / step) * step).toPrecision(VALUE_DIGITS));
  const picked = [...new Set([0.25, 0.5, 0.75].map(at).filter((v) => v > 0))];
  return picked.length >= 2 ? picked : [1, 2, 3];
}

/** A setting's name inside a sentence: its first letter lower case unless the word is an acronym ("accept a fit from R²", "DAPI threshold"). */
export const inSentence = (label: string) => (/^\p{Lu}\p{Ll}/u.test(label) ? `${label[0]!.toLowerCase()}${label.slice(1)}` : label);

/** The values typed ("1.3, 1.5 2.0"), each once, or why they cannot be run. */
export function parseValues(text: string): { values: number[]; error: string | null } {
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const bad = tokens.find((t) => !Number.isFinite(Number(t)));
  if (bad !== undefined) return { values: [], error: `“${bad}” is not a number.` };
  const values = [...new Set(tokens.map(Number))];
  if (!values.length) return { values, error: "Type the values to repeat the run at, e.g. 1.3, 1.5, 2." };
  if (values.length > MAX_VALUES) return { values, error: `At most ${MAX_VALUES} values at once.` };
  return { values, error: null };
}

/** `param`'s value in a run's settings (`runSettings`; inside its group object when it has one), else its default: a number, or a choice's own value. */
export function settingValue(settings: unknown, param: Param): number | string | null {
  const m = (settings ?? {}) as Record<string, unknown>;
  const holder = param.group ? m[param.group] : m;
  const v = holder && typeof holder === "object" ? (holder as Record<string, unknown>)[param.name] : undefined;
  const found = v === undefined ? param.default : v;
  if (param.kind === "choice") return typeof found === "string" ? found : typeof found === "boolean" && param.choices === SWITCH ? SWITCH[Number(found)]! : null;
  return isFiniteNumber(found) ? found : null;
}

/** "Otsu, Li and Triangle". */
export function listNames(names: readonly string[]): string {
  return listed(names);
}

/** A value of the sweep as people name it: the number, or the choice's or folder's name at that place. */
export const nameOf = (sweep: Pick<Sweep, "names">, value: number): string => (sweep.names?.length ? (sweep.names[value] ?? valueText(value)) : valueText(value));

/** A condition's name in a sentence: "condition 2" for a bare number, a long name cut in its middle. */
const conditionText = (name: string) => ellipsis(said(name), NAME_CHARS);

interface Reading {
  value: number;
  /** The value as people name it (`nameOf`). */
  name: string;
  /** The condition with the highest mean, null when none has a value, two tie, or it is not known (`unknown`). */
  highest: string | null;
  /** The condition with the lowest mean when one is named highest: the pair `q` tests (null otherwise). */
  lowest?: string | null;
  /** Why no condition is named highest: values beyond the depths sampled (right-censored λ), or no condition measured at all (a value past what the stacks hold). */
  unknown: "censored" | "unmeasured" | null;
  /** The samples whose value lies beyond the depths sampled (right-censored), over every condition. */
  censored: number;
  /** The conditions without a value at this value: a trend along the order leaves them out, so none is read. */
  missing: string[];
  /** q of the run's own test of the highest mean against the lowest (Benjamini–Hochberg, as on its board); null untested. */
  q: number | null;
  rho: number | null;
  p: number | null;
  /** The trend's q: its p corrected over the run's measures (Benjamini–Hochberg). */
  trendQ: number | null;
  /** q of the run's own Kruskal–Wallis test across all conditions (omnibus.csv); null when it wrote none. */
  overallQ: number | null;
  /** Whether the run at this value ended without finishing (a failed run that still wrote its tables). */
  failed: boolean;
}

/** The q of the run's test of conditions `a` and `b` for `measure` at `value`, either way round; null when untested. */
function pairQ(sweep: Sweep, measure: string, value: number, a: string, b: string): number | null {
  const t = sweep.contrasts.find((c) => c.measure === measure && c.value === value && ((c.group_a === a && c.group_b === b) || (c.group_a === b && c.group_b === a)));
  return t?.q ?? null;
}

/** One measure at every finished value: its highest condition, the test of it against the lowest, and its trend along the order. */
export function readings(sweep: Sweep, measure: string): Reading[] {
  const values = [...new Set(sweep.means.filter((m) => m.measure === measure).map((m) => m.value))].sort((a, b) => a - b);
  return values.map((value) => {
    const all = sweep.means.filter((m) => m.measure === measure && m.value === value);
    const censored = all.reduce((n, m) => n + (m.censored ?? 0), 0);
    const means = all.filter((m) => isFiniteNumber(m.mean)).sort((x, y) => y.mean! - x.mean!);
    const [top, bottom] = [means[0], means[means.length - 1]];
    const tied = top ? means.filter((m) => m.mean === top.mean).length > 1 : false;
    // a trend over fewer than three conditions, or one that leaves a condition out (no value, every one beyond the depths
    // sampled), is not a trend along the order: read as none, as the trend test itself says (`partialTrend`)
    // nor is one over right-censored values (the trend run refuses it too): the means leave them out, biased low
    const trend = partialTrend(sweep, measure, value) || censored ? undefined : sweep.trends.find((t) => t.measure === measure && t.value === value);
    // a censored condition may lie above every measured mean: never name a highest one then
    const named = top && !tied && !censored ? top.condition : null;
    const valued = conditionsWithValue(sweep, measure, value);
    return {
      value,
      name: nameOf(sweep, value),
      highest: named,
      lowest: named && bottom && bottom !== top ? bottom.condition : null,
      unknown: top && censored ? "censored" : !top && !censored ? "unmeasured" : null,
      censored,
      missing: sweep.conditions.filter((c) => !valued.includes(c)),
      q: top && bottom && top !== bottom ? pairQ(sweep, measure, value, top.condition, bottom.condition) : null,
      rho: trend?.rho ?? null,
      p: trend?.p ?? null,
      trendQ: trend?.q ?? null,
      overallQ: sweep.omnibus?.find((o) => o.measure === measure && o.value === value)?.q ?? null,
      failed: sweep.runs.some((r) => r.value === value && ENDED.includes(r.status)),
    };
  });
}

/** The conditions with a mean for `measure` at `value`, of every condition of the sweep. */
export const conditionsWithValue = (sweep: Sweep, measure: string, value: number) =>
  sweep.conditions.filter((c) => sweep.means.some((m) => m.measure === measure && m.value === value && m.condition === c && isFiniteNumber(m.mean)));

/** Whether a trend at `value` covers only part of the order (a condition without a value, or fewer than three with one). */
export const partialTrend = (sweep: Sweep, measure: string, value: number) => {
  const n = conditionsWithValue(sweep, measure, value).length;
  return n < 3 || n < sweep.conditions.length;
};

/** Whether `measure` came out the same at every value, in every condition: the swept setting does not change it. */
export function unchangedBySetting(sweep: Sweep, measure: string): boolean {
  const means = sweep.means.filter((m) => m.measure === measure);
  if (new Set(means.map((m) => m.value)).size < 2) return false;
  return sweep.conditions.every((c) => new Set(means.filter((m) => m.condition === c).map((m) => (isFiniteNumber(m.mean) ? m.mean.toPrecision(12) : "none"))).size <= 1);
}

/** ρ as every view writes it (`board/words.rhoText`: signed, two decimals, "+0.86", "−0.40"); "not computed" when there is none. */
export const rhoText = (rho: number | null) => (isFiniteNumber(rho) ? boardRho(rho) : "not computed");

/** A p in words, as the board writes it (`board/words.qText`, never rounded across 0.05): "p = 0.03", "p = 0.0502", "p = 4×10⁻⁴". */
export const pText = (p: number | null) => (isFiniteNumber(p) ? boardQ(p, "p") : "no p");
/** A q in words: "q = 0.03"; "not tested" when there is none. */
const qText = (q: number | null) => (isFiniteNumber(q) ? boardQ(q, "q") : "not tested");

/** Said once above a sweep: reading the best of several settings tried inflates false positives. */
export const SWEEP_CAVEAT = "Settings tried after seeing the data are not independent tests: report the setting chosen before the experiment, and treat the others as a check on it.";

/**
 * What "Tested separately" says of the correction of the measures tested apart (`Sweep.separate`), from the tests a run
 * made of them: a single test is corrected for nothing (q = p), never said to be (r15 Live/Dead R15-1).
 */
export function separateNote(sw: Pick<Sweep, "separate" | "contrasts" | "runs">): string {
  const apart = new Set(sw.separate ?? []);
  const value = (sw.runs.find((r) => r.parent) ?? sw.runs[0])?.value;
  const n = sw.contrasts.filter((c) => c.value === value && apart.has(c.measure) && c.p !== null).length;
  if (n === 1) return "Tested apart from the main measures: one test in each run, so no correction for multiple testing.";
  return n > 1 ? `Corrected for multiple testing among themselves (${n} tests in each run), apart from the main measures, as the run tested them.` : "Corrected for multiple testing apart from the main measures, as the run tested them.";
}

/** The measures some values did not make (`Sweep.unshared`), said once per set of values that lack them, naming the
    measures in one list: "Not measured at None, so left out of the comparison: objects counted, objects per mm³."; with
    two or more other values the measure is still compared among those, which the sentence says instead; with one other
    value, only that one made them, so there is nothing to compare; none when every run made every measure. */
export function unsharedNotes(sw: Pick<Sweep, "names" | "runs" | "unshared">, label: (measure: string) => string): string[] {
  const lacking = new Map<string, { values: number[]; measures: string[] }>();
  for (const [measure, values] of Object.entries(sw.unshared ?? {})) {
    const group = lacking.get(values.join()) ?? { values, measures: [] };
    group.measures.push(inSentence(label(measure)));
    lacking.set(values.join(), group);
  }
  return [...lacking.values()].map(({ values, measures }) => {
    const made = sw.runs.map((r) => r.value).filter((v) => !values.includes(v));
    if (made.length === 1) return `${upperFirst(listNames(measures))} ${measures.length > 1 ? "were" : "was"} measured only at ${nameOf(sw, made[0]!)}, so there is nothing to compare.`;
    return `Not measured at ${listNames(values.map((v) => nameOf(sw, v)))}, so ${made.length >= 2 ? "compared among the other values only" : "left out of the comparison"}: ${listNames(measures)}.`;
  });
}

/** How a measure's means are drawn: ± SD when every mean with a sample has fewer than `sdBelowN` of them, else ± SEM: the
    rule of the board's charts and the run's own figures (`stats.spread_is_sd`; the sweep drew ± SEM at n = 3). */
export function sweepSpread(sweep: Pick<Sweep, "means">, measure: string): "SD" | "SEM" {
  const n = sweep.means.filter((m) => m.measure === measure && m.mean !== null && m.n > 0).map((m) => m.n);
  return n.length > 0 && n.every((k) => k < sdBelowN()) ? "SD" : "SEM";
}

/** A mean's spread as drawn (`sweepSpread`): its SEM, or its SD (the SEM × √n); null without one. */
export const spreadOf = (mean: { sem?: number | null; n: number }, kind: "SD" | "SEM"): number | null =>
  mean.sem === null || mean.sem === undefined ? null : kind === "SD" ? mean.sem * Math.sqrt(mean.n) : mean.sem;

/** Said where a trend is claimed: the sweep tests it itself, the run's board does not. */
export const TREND_NOTE = "The trend is this sweep's own Spearman test along the conditions' order, not one of the board's tests.";

/** Why no conclusion is tested in this sweep (its runs counted time points as samples), with the files behind each condition; null when its tests are read. */
export function untestedText(sweep: Pick<Sweep, "untested" | "files" | "conditions">): string | null {
  if (!sweep.untested) return null;
  const counts = sweep.conditions.map((c) => sweep.files?.[c]).filter(isFiniteNumber);
  const files = counts.length ? ` (${listNames(counts.map(String))} files)` : "";
  return `No test is possible: ${sweep.untested}${files}.`;
}

export interface Verdict {
  /** The conclusion at the run's own value, in a few words; null when there is none to test. */
  claim: string | null;
  /** Whether it holds at every value, every value having finished. */
  holds: boolean;
  /** Whether a finished value breaks it: the one case said as a caution. */
  broken: boolean;
  /** The verdict itself, said once, in one line. */
  lead: string;
  /** Why the conclusion fails at the values it does, one reason each; empty otherwise. */
  because: string[];
  /** What else is to be said, a sentence each: where the highest mean lies, what was not tested, what is still running. */
  notes: string[];
  /** All of it as one sentence run (the same words as `lead`, `because` and `notes`). */
  sentence: string;
}

const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** A verdict from its parts: the lead (its full stop and colon are put right here), the reasons it fails, the notes after it. */
function verdictOf(claim: string | null, holds: boolean, broken: boolean, lead: string, because: string[] = [], rest: string[] = []): Verdict {
  const notes = rest.map((n) => n.trim()).filter(Boolean);
  const whole = because.length ? `${lead}: ${because.join("; ")}.` : stop(lead);
  return { claim, holds, broken, lead: stop(lead), because, notes, sentence: [whole, ...notes].join(" ") };
}

/** What else the verdict needs: the values still running (named), and why nothing is tested (`untestedText`). */
interface VerdictContext {
  waiting?: readonly string[];
  untested?: string | null;
  /** How many conditions the sweep compares: two have a higher one, not a highest. */
  conditions?: number;
  /** The run did not make the measure at its own value (`Sweep.unshared`): nothing of it to test there. */
  unmeasured?: boolean;
}

/** "highest", or "higher" of two conditions. */
const topWord = (context: VerdictContext) => (context.conditions === 2 ? "higher" : "highest");

const none = (lead: string, ...rest: string[]): Verdict => verdictOf(null, false, false, lead, [], rest);

/** Where the highest mean lies at a value that does not name one: "not known at 0.95 (3 values beyond the depths sampled)". */
const noHighest = (r: Reading, top = "highest") =>
  r.unknown === "censored"
    ? `which condition is ${top} is not known at ${r.name} (${r.censored} ${r.censored === 1 ? "value lies" : "values lie"} beyond the depths sampled)`
    : r.unknown === "unmeasured"
      ? `nothing was measured at ${r.name} (its run says why)`
      : `no one condition is ${top} at ${r.name}`;

/** Why a reading breaks the claim (the clear difference, the clear difference across all conditions, the clear trend), or null when it keeps it. */
function breaks(r: Reading, base: Reading, difference: boolean, trend: boolean, top = "highest", overall = false): string | null {
  if (difference) {
    // another condition's higher mean is a reversal only where its difference is clear; otherwise it is "not clear" (r29 R29-1)
    if (r.highest !== base.highest && (!r.highest || isClear(r.q))) return r.highest ? `${conditionText(r.highest)} is ${top} at ${r.name}` : noHighest(r, top);
    if (!isClear(r.q)) return `the difference is not clear at ${r.name} (${qText(r.q)})`;
  }
  if (overall && !isClear(r.overallQ)) return `the conditions do not differ clearly overall at ${r.name} (Kruskal–Wallis ${qText(r.overallQ)})`;
  if (!trend) return null;
  if (r.censored) return `at ${r.name} ${r.censored} ${r.censored === 1 ? "value lies" : "values lie"} beyond the depths sampled, so no trend is read there`;
  if (r.missing.length) return `at ${r.name} ${listNames(r.missing.map(conditionText))} ${r.missing.length === 1 ? "has" : "have"} no value, so no trend runs over every condition`;
  if (!isClear(r.trendQ)) return `the trend is not clear at ${r.name} (ρ ${rhoText(r.rho)}, ${qText(r.trendQ)})`;
  if (Math.sign(r.rho ?? 0) !== Math.sign(base.rho ?? 0)) return `the trend reverses at ${r.name} (ρ ${rhoText(r.rho)})`;
  return null;
}

/** Why a value has no test across all conditions: its run did not finish, or wrote none. Never a "no difference". */
const untestedWhy = (r: Reading) => (r.failed ? `the run at ${r.name} did not finish` : `the run at ${r.name} wrote no test across all conditions`);

/** " Not tested at 2: the run at 2 did not finish." for the values left out of a conclusion across all conditions. */
const notTestedText = (rs: readonly Reading[]) => (rs.length ? ` Not tested at ${listNames(rs.map((r) => r.name))}: ${rs.map(untestedWhy).join("; ")}.` : "");

/** " Waiting for Li and Yen." while values are still running. */
const waitingText = (waiting: readonly string[]) => (waiting.length ? ` Waiting for ${listNames(waiting)}.` : "");

/** Where the highest mean lies across the values finished, as a description, not a conclusion. */
function highestAcross(rs: readonly Reading[], base: Reading, waiting: readonly string[], word = "highest"): string {
  const top = conditionText(base.highest!);
  const same = rs.filter((r) => r.highest === base.highest).map((r) => r.name);
  const other = rs.filter((r) => r.highest !== base.highest).map((r) => (r.highest ? `${conditionText(r.highest)} at ${r.name}` : noHighest(r, word)));
  // one value read because the others did not measure it, not because they are still running
  if (rs.length === 1) return waiting.length ? `The ${word} mean is ${top} at the one value finished so far.` : `The ${word} mean is ${top} at ${rs[0]!.name}, the only value that measured it.`;
  if (!other.length) return `The ${word} mean stays ${top} at ${finishedText(rs.length, waiting)}.`;
  return `The ${word} mean is ${top} at ${listNames(same)}; ${other.join("; ")}.`;
}

/** The values read, as many as have finished: "the 2 values finished so far" while others run, "all 3 values" once none does. */
export const finishedText = (n: number, waiting: readonly string[]) => (waiting.length ? `the ${n} values finished so far` : n === 2 ? "both values" : `all ${n} values`);

/**
 * Whether the conclusion at the run's own value (`parentValue`) holds at every value of the sweep, by the
 * run's own rules (q < 0.05, as on its board): a clear difference between the highest and the lowest mean
 * keeps the same condition highest and stays clear; when the conditions form an ordered series (`ordered`),
 * a clear trend (its q over the run's measures) stays clear and of the same sign. A highest mean that is
 * not clear is described, never called a conclusion; none is named where values are right-censored; nothing
 * is tested when the runs counted time points as samples; and nothing is said to hold before a second value
 * has finished, nor to hold everywhere while values are still running.
 */
export function verdict(rs: readonly Reading[], parentValue: number, ordered: boolean, context: VerdictContext = {}): Verdict {
  const waiting = context.waiting ?? [];
  if (context.untested) return none(context.untested);
  const top = topWord(context);
  const base = rs.find((r) => r.value === parentValue);
  if (context.unmeasured) return none("This run did not measure it at its own value, so there is no conclusion to test; the other values are shown.");
  if (!base || !base.highest) {
    const why = base?.unknown === "censored" ? `${noHighest(base, top)}. Compare the AUC, which is not censored` : `no one condition is ${top}`;
    return none(`There is no conclusion to test at this run's own value: ${why}.`);
  }
  const difference = isClear(base.q);
  const trend = ordered && isClear(base.trendQ) && isFiniteNumber(base.rho) && base.rho !== 0;
  // no pair clear, yet the conditions differ across all of them (the run's Kruskal–Wallis test): that is the conclusion
  const overall = !difference && isClear(base.overallQ);
  if (!difference && !trend && !overall) {
    // a run that tested nothing says so, never "no pair differs clearly (…, not tested)" (r13 walk-1 L-10)
    const tested = base.q !== null || base.overallQ !== null || (base.trendQ ?? null) !== null;
    if (!tested) return none("This run tested no pairs, so there is no conclusion to test.", highestAcross(rs, base, waiting, top), waitingText(waiting));
    // the run's own test across all conditions, not clear either, is stated beside the pair's (corr L8)
    const kw = base.overallQ === null ? "" : `; Kruskal–Wallis ${qText(base.overallQ)}`;
    // of two conditions, the pair is the two of them, never "the higher mean against the lowest"
    // named, as the board names its pair: "GelMA against Hybrid", never "the two conditions" (design r4 R4-12)
    const pair = base.lowest ? `${conditionText(base.highest)} against ${conditionText(base.lowest)}` : context.conditions === 2 ? "the two conditions" : `the ${top} mean against the lowest`;
    return none(`No pair of conditions differs clearly at this run's own value (${pair}, ${qText(base.q)}${kw}), so there is no conclusion to test.`, highestAcross(rs, base, waiting, top), waitingText(waiting));
  }
  const claim = [
    difference ? `${conditionText(base.highest)} ${top}` : "",
    overall ? "the conditions differ overall" : "",
    trend ? `trend along the conditions' order ρ ${base.rho! > 0 ? ">" : "<"} 0` : "",
  ]
    .filter(Boolean)
    .join("; ");
  const note = trend ? ` ${TREND_NOTE}` : "";
  // a value with no test across all conditions neither keeps nor breaks that conclusion: it is said apart, never "not clear"
  const untested = overall ? rs.filter((r) => r !== base && r.overallQ === null) : [];
  const tested = rs.filter((r) => !untested.includes(r));
  const notTested = notTestedText(untested);
  if (tested.length < 2) {
    // "yet" only while a value is still running; a finished sweep gives its reason, or none (never "no other value finished")
    const why = [waiting.length ? `waiting for ${listNames(waiting)}` : "", untested.map(untestedWhy).join("; ")].filter(Boolean).join("; ");
    return verdictOf(claim, false, false, `The conclusion (${claim}) is not ${waiting.length ? "yet " : ""}tested at another value${why ? `: ${why}` : ""}.`, [], [note]);
  }
  const why = tested.map((r) => ({ r, why: breaks(r, base, difference, trend, top, overall) }));
  const kept = why.filter((w) => !w.why).map((w) => w.r.name);
  const lost = why.filter((w) => w.why);
  if (!lost.length) {
    const where = untested.length ? `at ${listNames(kept)}` : `at ${finishedText(rs.length, waiting)} (${listNames(kept)})`;
    const clearOverall = overall && !untested.length ? ` Kruskal–Wallis q < ${SIGNIFICANT} at ${rs.filter((r) => isClear(r.overallQ)).length} of ${rs.length}.` : "";
    return verdictOf(claim, !waiting.length && !untested.length, false, `The conclusion (${claim}) holds ${where}.`, [], [clearOverall, notTested, waitingText(waiting), note]);
  }
  const where = kept.length ? `holds at ${listNames(kept)} but not at ${listNames(lost.map((w) => w.r.name))}` : "holds at no other value";
  return verdictOf(claim, false, true, `The conclusion (${claim}) ${where}`, lost.map((w) => w.why!), [notTested, waitingText(waiting), note]);
}

/** What every one of `verdicts` says, when two or more of them say the same words: said once above the measures, never once
    per measure. Null for fewer than two, for a measure with none, or when any differs. */
export function commonVerdict(verdicts: readonly (Verdict | null)[]): Verdict | null {
  const [first, ...rest] = verdicts;
  return first && rest.length > 0 && rest.every((v) => v?.sentence === first.sentence && v.broken === first.broken) ? first : null;
}

/** A job's states that end it without its results. */
const ENDED =["failed", "cancelled", "interrupted"];
const STILL = ["queued", "running"];

/** The values whose runs are still to finish, as people name them. */
export const waitingFor = (sweep: Sweep): string[] => sweep.runs.filter((r) => STILL.includes(r.status)).map((r) => nameOf(sweep, r.value));

/** The repeats that ended without results (a failed run that still wrote its tables is not one): run again with their own values. */
export const missingRuns = (sweep: Sweep): SweepRun[] =>
  sweep.runs.filter((r) => !r.parent && ENDED.includes(r.status) && r.setting_value != null && !sweep.means.some((m) => m.value === r.value));

/** How many of the sweep's runs have finished, said when some are still running or failed. */
export function progressText(sweep: Sweep): string | null {
  const done = sweep.runs.filter((r) => r.status === "succeeded").length;
  if (done === sweep.runs.length) return null;
  const failed = sweep.runs.filter((r) => ENDED.includes(r.status)).map((r) => nameOf(sweep, r.value));
  const head = `${done} of ${sweep.runs.length} runs ${done === 1 ? "has" : "have"} finished`;
  if (!failed.length) return `${head}; the rest appear as they finish.`;
  const one = failed.length === 1;
  return `${head}; the ${one ? "run" : "runs"} at ${listNames(failed)} did not finish, so ${one ? "that value is" : "those values are"} missing.`;
}

/** The scores a sweep's runs were given, in the order the score table lists them. */
export const scoreMeasures = (sweep: Sweep): string[] => [...new Set((sweep.scores ?? []).map((s) => s.measure))];

/** The runs whose score is still to come (queued behind its run, or being computed). */
const scoresWaiting = (sweep: Sweep) => sweep.runs.filter((r) => r.score === "queued" || r.score === "running");

/** How many runs of the sweep are still to be scored, said while some are, and which scores did not finish; null otherwise. */
export function scoringText(sweep: Sweep): string | null {
  const asked = sweep.runs.filter((r) => r.score);
  const waiting = scoresWaiting(sweep).length;
  const failed = asked.filter((r) => ENDED.includes(r.score!)).map((r) => nameOf(sweep, r.value));
  const notes = [waiting ? `${waiting} of ${asked.length} scores ${waiting === 1 ? "is" : "are"} still being computed` : "", failed.length ? `the score at ${listNames(failed)} did not finish` : ""].filter(Boolean);
  return notes.length ? `${notes.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) : null;
}

/** A score with its interval: "0.91 (95% CI 0.88–0.94)". */
export const scoreText = (s: SweepScore) => `${s.mean!.toFixed(SCORE_DECIMALS)}${isFiniteNumber(s.ci_low) && isFiniteNumber(s.ci_high) ? ` (${CI_WORDS} CI ${s.ci_low.toFixed(SCORE_DECIMALS)} to ${s.ci_high.toFixed(SCORE_DECIMALS)})` : ""}`;

/**
 * Where `measure` scores highest (a higher score is better for every score), against the run's own value
 * (`parentValue`): whether the best one's 95% interval lies above the run's own, said plainly, never as a test.
 * Nothing is named highest while a score is still to come: a value not yet scored may score higher.
 */
export function bestScore(sweep: Sweep, measure: string, parentValue: number | null): string | null {
  if (scoresWaiting(sweep).length) return null;
  const rows = (sweep.scores ?? []).filter((s) => s.measure === measure && isFiniteNumber(s.mean)).sort((a, b) => b.mean! - a.mean!);
  const best = rows[0];
  if (!best) return null;
  const tied = rows.filter((s) => s.mean === best.mean);
  const head = `Highest at ${listNames(tied.map((s) => nameOf(sweep, s.value)))}: ${scoreText(best)}`;
  const own = rows.find((s) => s.value === parentValue);
  if (!own) return `${head}.`;
  if (tied.includes(own)) return `${head}${tied.length === 1 ? ", the run's own value" : ""}.`;
  const apart = isFiniteNumber(best.ci_low) && isFiniteNumber(own.ci_high) && best.ci_low > own.ci_high;
  const overlap = apart ? `Their ${CI_WORDS} intervals do not overlap.` : `Their ${CI_WORDS} intervals overlap: these images do not tell the two apart.`;
  return `${head}; the run's own ${nameOf(sweep, own.value)}: ${scoreText(own)}. ${overlap}`;
}

/**
 * The state of the jobs a sweep is read from (the repeated run, its repeats and their scores), as one key: the Sweep
 * view reads the sweep again when it changes (a repeat started or finished), never on a timer or for another job.
 * `path` is the run on screen, the repeated run or one of its repeats.
 */
export function sweepJobs(jobs: readonly Job[], path: string): string {
  const parent = jobs.find((j) => j.output_dir === path && j.sweep)?.sweep?.parent ?? path;
  const runs = new Set([parent, ...jobs.filter((j) => j.sweep?.parent === parent).map((j) => j.output_dir)]);
  const mine = jobs.filter((j) => runs.has(j.output_dir) || (j.kind === "validate" && !!j.source && runs.has(j.source)));
  return mine
    .map((j) => `${j.id}:${j.status}`)
    .sort()
    .join(" ");
}

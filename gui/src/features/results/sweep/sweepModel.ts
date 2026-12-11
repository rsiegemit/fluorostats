// A setting sweep in words and numbers: which settings can be swept (numbers, choices such as
// the threshold method, and a folder analysis's folder), the values typed or ticked, whether a
// run's conclusion holds at every value, and which value scores best against a ground truth
// (`gui/sweeps.py` reads the runs).

import type { Analysis, Param, Sweep, SweepScore } from "@/api/types";
import { isFiniteNumber } from "@/lib/format";
import { isClear } from "../board/words";

const MINUS = "−";

/** The settings of a manifest run that are options of its command, never swept. */
const JOB_OPTIONS = new Set(["workers", "time_points", "pixel_size_um", "z_step_um"]);
/** Choices that regroup the samples rather than measure them another way: never compared over (`sweeps.NOT_SWEPT`). */
const NOT_SWEPT = new Set(["condition_from"]);
/** A folder analysis's folder, swept as a setting: the same analysis on other folders (`sweeps.FOLDER`). */
export const FOLDER = "input_dir";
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

/** The settings a run can be repeated at other values of: its number settings and its choices (the threshold method), of an analysis of conditions (a manifest's, or a folder analysis's, whose settings are its command's options). */
export const sweepable = (analysis: Analysis | undefined): Param[] =>
  (analysis?.params ?? []).filter((p) => (p.kind === "number" || p.kind === "integer" || (p.kind === "choice" && !NOT_SWEPT.has(p.name))) && !JOB_OPTIONS.has(p.name));

/** A choice as the setting names it: "Li (fainter structures)". */
export const choiceName = (param: Param, value: string) => param.choice_labels?.[value] ?? value;

/** A swept value as people write it: 1.3, 2, 0.25. */
export const valueText = (v: number) => String(Number(v.toPrecision(VALUE_DIGITS)));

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

/** `param`'s value in a run's resolved manifest (inside its group object when it has one), else its default: a number, or a choice's own value. */
export function settingValue(resolved: unknown, param: Param): number | string | null {
  const m = (resolved ?? {}) as Record<string, unknown>;
  const holder = param.group ? m[param.group] : m;
  const v = holder && typeof holder === "object" ? (holder as Record<string, unknown>)[param.name] : undefined;
  const found = v === undefined ? param.default : v;
  if (param.kind === "choice") return typeof found === "string" ? found : null;
  return isFiniteNumber(found) ? found : null;
}

/** "Otsu, Li and Triangle". */
export function listNames(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "1.3, 1.5 and 2". */
export const listValues = (values: readonly number[]) => listNames(values.map(valueText));

/** A value of the sweep as people name it: the number, or the choice's or folder's name at that place. */
export const nameOf = (sweep: Pick<Sweep, "names">, value: number): string => (sweep.names?.length ? (sweep.names[value] ?? valueText(value)) : valueText(value));

export interface Reading {
  value: number;
  /** The value as people name it (`nameOf`). */
  name: string;
  /** The condition with the highest mean, null when none has a value, two tie, or it is not known (`unknown`). */
  highest: string | null;
  /** Why no condition is named highest although some have a mean: values beyond the depths sampled (right-censored λ). */
  unknown: "censored" | null;
  /** The samples whose value lies beyond the depths sampled (right-censored), over every condition. */
  censored: number;
  /** q of the run's own test of the highest mean against the lowest (Benjamini–Hochberg, as on its board); null untested. */
  q: number | null;
  rho: number | null;
  p: number | null;
  /** The trend's q: its p corrected over the run's measures (Benjamini–Hochberg). */
  trendQ: number | null;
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
    const trend = partialTrend(sweep, measure, value) ? undefined : sweep.trends.find((t) => t.measure === measure && t.value === value);
    // a censored condition may lie above every measured mean: never name a highest one then
    const named = top && !tied && !censored ? top.condition : null;
    return {
      value,
      name: nameOf(sweep, value),
      highest: named,
      unknown: top && censored ? "censored" : null,
      censored,
      q: top && bottom && top !== bottom ? pairQ(sweep, measure, value, top.condition, bottom.condition) : null,
      rho: trend?.rho ?? null,
      p: trend?.p ?? null,
      trendQ: trend?.q ?? null,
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

/** ρ signed, two decimals: "+0.86", "−0.40". */
export const rhoText = (rho: number | null) => (isFiniteNumber(rho) ? `${rho < 0 ? MINUS : "+"}${Math.abs(rho).toFixed(2)}` : "not computed");
/** A p in words: "p 0.03", "p < 0.001". */
export const pText = (p: number | null) => (isFiniteNumber(p) ? (p < 0.001 ? "p < 0.001" : `p ${p.toFixed(p < 0.01 ? 3 : 2)}`) : "no p");
/** A q in words: "q 0.03", "q < 0.001". */
const qText = (q: number | null) => pText(q).replace(/^p/, "q").replace(/^no q$/, "not tested");

/** Said once above a sweep: reading the best of several settings tried inflates false positives. */
export const SWEEP_CAVEAT = "Settings tried after seeing the data are not independent tests: report the setting chosen before the experiment, and treat the others as a check on it.";

export interface Verdict {
  /** The conclusion at the run's own value, in a few words; null when there is none to test. */
  claim: string | null;
  holds: boolean;
  sentence: string;
}

/** Where the highest mean lies at a value that does not name one: "not known at 0.95 (3 values beyond the depths sampled)". */
const noHighest = (r: Reading) => (r.unknown === "censored" ? `which condition is highest is not known at ${r.name} (${r.censored} ${r.censored === 1 ? "value lies" : "values lie"} beyond the depths sampled)` : `no one condition is highest at ${r.name}`);

/** Why a reading breaks the claim (the clear difference, the clear trend), or null when it keeps it. */
function breaks(r: Reading, base: Reading, difference: boolean, trend: boolean): string | null {
  if (difference) {
    if (r.highest !== base.highest) return r.highest ? `${r.highest} is highest at ${r.name}` : noHighest(r);
    if (!isClear(r.q)) return `the difference is not clear at ${r.name} (${qText(r.q)})`;
  }
  if (!trend) return null;
  if (!isClear(r.trendQ)) return `the trend is not clear at ${r.name} (ρ ${rhoText(r.rho)}, ${qText(r.trendQ)})`;
  if (Math.sign(r.rho ?? 0) !== Math.sign(base.rho ?? 0)) return `the trend reverses at ${r.name} (ρ ${rhoText(r.rho)})`;
  return null;
}

/** Where the highest mean lies across the sweep, as a description, not a conclusion. */
function highestAcross(rs: readonly Reading[], base: Reading): string {
  const same = rs.filter((r) => r.highest === base.highest).map((r) => r.name);
  const other = rs.filter((r) => r.highest !== base.highest).map((r) => (r.highest ? `${r.highest} at ${r.name}` : noHighest(r)));
  if (!other.length) return rs.length === 1 ? `The highest mean is ${base.highest} at the one value finished so far.` : `The highest mean stays ${base.highest} at all ${rs.length} values.`;
  return `The highest mean is ${base.highest} at ${listNames(same)}; ${other.join("; ")}.`;
}

/**
 * Whether the conclusion at the run's own value (`parentValue`) holds at every value of the sweep, by the
 * run's own rules (q < 0.05, as on its board): a clear difference between the highest and the lowest mean
 * keeps the same condition highest and stays clear; when the conditions form an ordered series (`ordered`),
 * a clear trend (its q over the run's measures) stays clear and of the same sign. A highest mean that is
 * not clear is described, never called a conclusion; and none is named where values are right-censored.
 */
export function verdict(rs: readonly Reading[], parentValue: number, ordered: boolean): Verdict {
  const base = rs.find((r) => r.value === parentValue);
  if (!base || !base.highest) {
    const why = base?.unknown === "censored" ? `${noHighest(base)}. Compare the AUC, which is not censored` : "no one condition is highest";
    return { claim: null, holds: false, sentence: `There is no conclusion to test at this run's own value: ${why}.` };
  }
  const difference = isClear(base.q);
  const trend = ordered && isClear(base.trendQ) && isFiniteNumber(base.rho) && base.rho !== 0;
  if (!difference && !trend) {
    return { claim: null, holds: false, sentence: `No difference is clear at this run's own value (${qText(base.q)}), so there is no conclusion to test. ${highestAcross(rs, base)}` };
  }
  const claim = [difference ? `${base.highest} highest` : "", trend ? `trend ρ ${base.rho! > 0 ? ">" : "<"} 0` : ""].filter(Boolean).join("; ");
  const why = rs.map((r) => ({ r, why: breaks(r, base, difference, trend) }));
  const kept = why.filter((w) => !w.why).map((w) => w.r.name);
  const lost = why.filter((w) => w.why);
  if (!lost.length) return { claim, holds: true, sentence: `The conclusion (${claim}) holds at all ${rs.length} values (${listNames(kept)}).` };
  const where = kept.length ? `holds at ${listNames(kept)} but not at ${listNames(lost.map((w) => w.r.name))}` : "holds at no other value";
  return { claim, holds: false, sentence: `The conclusion (${claim}) ${where}: ${lost.map((w) => w.why).join("; ")}.` };
}

/** How many of the sweep's runs have finished, said when some are still running or failed. */
export function progressText(sweep: Sweep): string | null {
  const done = sweep.runs.filter((r) => r.status === "succeeded").length;
  if (done === sweep.runs.length) return null;
  const failed = sweep.runs.filter((r) => ENDED.includes(r.status)).map((r) => nameOf(sweep, r.value));
  const head = `${done} of ${sweep.runs.length} runs ${done === 1 ? "has" : "have"} finished`;
  return failed.length ? `${head}; the run at ${listNames(failed)} did not finish, so that value is missing.` : `${head}; the rest appear as they finish.`;
}

/** A job's states that end it without its results. */
const ENDED = ["failed", "cancelled", "interrupted"];

/** The scores a sweep's runs were given, in the order the score table lists them. */
export const scoreMeasures = (sweep: Sweep): string[] => [...new Set((sweep.scores ?? []).map((s) => s.measure))];

/** How many runs of the sweep are still to be scored, said while some are, and which scores did not finish; null otherwise. */
export function scoringText(sweep: Sweep): string | null {
  const asked = sweep.runs.filter((r) => r.score);
  const waiting = asked.filter((r) => r.score === "queued" || r.score === "running").length;
  const failed = asked.filter((r) => ENDED.includes(r.score!)).map((r) => nameOf(sweep, r.value));
  const notes = [waiting ? `${waiting} of ${asked.length} scores are still being computed` : "", failed.length ? `the score at ${listNames(failed)} did not finish` : ""].filter(Boolean);
  return notes.length ? `${notes.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) : null;
}

/** A score with its interval: "0.91 (95% CI 0.88–0.94)". */
const scoreText = (s: SweepScore) => `${s.mean!.toFixed(2)}${isFiniteNumber(s.ci_low) && isFiniteNumber(s.ci_high) ? ` (95% CI ${s.ci_low.toFixed(2)}–${s.ci_high.toFixed(2)})` : ""}`;

/**
 * Where `measure` scores highest (a higher score is better for every score), against the run's own value
 * (`parentValue`): whether the best one's 95% interval lies above the run's own, said plainly, never as a test.
 */
export function bestScore(sweep: Sweep, measure: string, parentValue: number | null): string | null {
  const rows = (sweep.scores ?? []).filter((s) => s.measure === measure && isFiniteNumber(s.mean)).sort((a, b) => b.mean! - a.mean!);
  const best = rows[0];
  if (!best) return null;
  const tied = rows.filter((s) => s.mean === best.mean);
  const head = `Highest at ${listNames(tied.map((s) => nameOf(sweep, s.value)))}: ${scoreText(best)}`;
  const own = rows.find((s) => s.value === parentValue);
  if (!own) return `${head}.`;
  if (tied.includes(own)) return `${head}${tied.length === 1 ? ", the run's own value" : ""}.`;
  const apart = isFiniteNumber(best.ci_low) && isFiniteNumber(own.ci_high) && best.ci_low > own.ci_high;
  const overlap = apart ? "Their 95% intervals do not overlap." : "Their 95% intervals overlap: these images do not tell the two apart.";
  return `${head}; the run's own ${nameOf(sweep, own.value)}: ${scoreText(own)}. ${overlap}`;
}

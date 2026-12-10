// A setting sweep in words and numbers: which settings can be swept, the values typed,
// and whether a run's conclusion holds at every value (`gui/sweeps.py` reads the runs).

import type { Analysis, Param, Sweep } from "@/api/types";
import { isFiniteNumber } from "@/lib/format";
import { isClear } from "../board/words";

const MINUS = "−";

/** The settings of a manifest run that are options of its command, never swept. */
const JOB_OPTIONS = new Set(["workers"]);
/** At most this many values in one sweep (the server's `MAX_VALUES`). */
export const MAX_VALUES = 12;
/** Significant digits a swept value is written with. */
const VALUE_DIGITS = 4;

/** The settings a run can be repeated at other values of: its number settings (an analysis of conditions: a manifest's, or a folder analysis's, whose settings are its command's options). */
export const sweepable = (analysis: Analysis | undefined): Param[] =>
  (analysis?.params ?? []).filter((p) => (p.kind === "number" || p.kind === "integer") && !JOB_OPTIONS.has(p.name));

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

/** `param`'s value in a run's resolved manifest (inside its group object when it has one), else its default. */
export function settingValue(resolved: unknown, param: Param): number | null {
  const m = (resolved ?? {}) as Record<string, unknown>;
  const holder = param.group ? m[param.group] : m;
  const v = holder && typeof holder === "object" ? (holder as Record<string, unknown>)[param.name] : undefined;
  const found = v === undefined ? param.default : v;
  return isFiniteNumber(found) ? found : null;
}

/** "1.3, 1.5 and 2". */
export function listValues(values: readonly number[]): string {
  const t = values.map(valueText);
  return t.length < 2 ? (t[0] ?? "") : `${t.slice(0, -1).join(", ")} and ${t[t.length - 1]}`;
}

export interface Reading {
  value: number;
  /** The condition with the highest mean, null when none has a value. */
  highest: string | null;
  rho: number | null;
  p: number | null;
}

/** One measure at every finished value: its highest condition and its trend along the order. */
export function readings(sweep: Sweep, measure: string): Reading[] {
  const values = [...new Set(sweep.means.filter((m) => m.measure === measure).map((m) => m.value))].sort((a, b) => a - b);
  return values.map((value) => {
    const means = sweep.means.filter((m) => m.measure === measure && m.value === value && isFiniteNumber(m.mean));
    const top = means.reduce<(typeof means)[number] | null>((best, m) => (!best || m.mean! > best.mean! ? m : best), null);
    const tied = top ? means.filter((m) => m.mean === top.mean).length > 1 : false;
    const trend = sweep.trends.find((t) => t.measure === measure && t.value === value);
    return { value, highest: top && !tied ? top.condition : null, rho: trend?.rho ?? null, p: trend?.p ?? null };
  });
}

/** ρ signed, two decimals: "+0.86", "−0.40". */
export const rhoText = (rho: number | null) => (isFiniteNumber(rho) ? `${rho < 0 ? MINUS : "+"}${Math.abs(rho).toFixed(2)}` : "not computed");
/** A p in words: "p 0.03", "p < 0.001". */
export const pText = (p: number | null) => (isFiniteNumber(p) ? (p < 0.001 ? "p < 0.001" : `p ${p.toFixed(p < 0.01 ? 3 : 2)}`) : "no p");

export interface Verdict {
  /** The conclusion at the run's own value, in a few words; null when there is none to test. */
  claim: string | null;
  holds: boolean;
  sentence: string;
}

/** Why a reading breaks the claim (highest condition, trend sign), or null when it keeps it. */
function breaks(r: Reading, base: Reading, trend: boolean): string | null {
  if (r.highest !== base.highest) return r.highest ? `${r.highest} is highest at ${valueText(r.value)}` : `no one condition is highest at ${valueText(r.value)}`;
  if (!trend) return null;
  if (!isClear(r.p)) return `the trend is not clear at ${valueText(r.value)} (ρ ${rhoText(r.rho)}, ${pText(r.p)})`;
  if (Math.sign(r.rho ?? 0) !== Math.sign(base.rho ?? 0)) return `the trend reverses at ${valueText(r.value)} (ρ ${rhoText(r.rho)})`;
  return null;
}

/**
 * Whether the conclusion at the run's own value (`parentValue`) holds at every value of the sweep:
 * the same condition highest and, when the conditions form an ordered series (`ordered`) with a
 * clear trend (q < 0.05 as everywhere), a clear trend of the same sign. Said honestly: the value
 * it breaks at, and how.
 */
export function verdict(rs: readonly Reading[], parentValue: number, ordered: boolean): Verdict {
  const base = rs.find((r) => r.value === parentValue);
  if (!base || !base.highest) return { claim: null, holds: false, sentence: "There is no conclusion to test at this run's own value: no one condition is highest." };
  const trend = ordered && isClear(base.p) && isFiniteNumber(base.rho) && base.rho !== 0;
  const claim = `${base.highest} highest${trend ? `; trend ρ ${base.rho! > 0 ? ">" : "<"} 0` : ""}`;
  const why = rs.map((r) => ({ r, why: breaks(r, base, trend) }));
  const kept = why.filter((w) => !w.why).map((w) => w.r.value);
  const lost = why.filter((w) => w.why);
  if (!lost.length) return { claim, holds: true, sentence: `The conclusion (${claim}) holds at all ${rs.length} values (${listValues(kept)}).` };
  const where = kept.length ? `holds at ${listValues(kept)} but not at ${listValues(lost.map((w) => w.r.value))}` : "holds at no other value";
  return { claim, holds: false, sentence: `The conclusion (${claim}) ${where}: ${lost.map((w) => w.why).join("; ")}.` };
}

/** How many of the sweep's runs have finished, said when some are still running or failed. */
export function progressText(sweep: Sweep): string | null {
  const done = sweep.runs.filter((r) => r.status === "succeeded").length;
  if (done === sweep.runs.length) return null;
  const failed = sweep.runs.filter((r) => ["failed", "cancelled", "interrupted"].includes(r.status)).map((r) => valueText(r.value));
  const head = `${done} of ${sweep.runs.length} runs have finished`;
  return failed.length ? `${head}; the run at ${listValues(failed.map(Number))} did not finish, so that value is missing.` : `${head}; the rest appear as they finish.`;
}

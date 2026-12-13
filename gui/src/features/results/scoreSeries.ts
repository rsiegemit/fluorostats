// A folder scored against its ground truth in several conditions (validation_summary.csv): each condition's F1 and
// Dice in the conditions' order lead, the pooled scores after them. Pure functions; every number is the table's own.

import { trendMinGroups } from "@/lib/trendMin";
import type { Scalar, Table } from "@/api/types";
import { conditionColors, conditionSeries } from "@/lib/color";
import { orderedSeries } from "@/features/commands/commandModel";
import { fmtValue } from "@/lib/format";
import type { DotRow } from "./DotChart";
import { ALL_IMAGES, batchVerdict, num, str, type Estimate } from "./methodsModel";

/** The pooled answer of a folder scored in several conditions, said after each condition's own (`seriesVerdict`). */
export const pooledText = (summary: Table, iou: number | null): string => {
  const all = batchVerdict(summary, iou);
  return all ? `Over every image together: ${all}` : "";
};

/** One condition's mean F1 and Dice over its images (validation_summary.csv), each with its interval or why it has none. */
export interface ConditionScore {
  condition: string;
  n: number | null;
  f1: Estimate;
  dice: Estimate;
  /** Why a score has no interval (too few images), when it has none. */
  why: string;
}

/**
 * Each condition's F1 and Dice, in `order` (the scored run's conditions; any other after them, as the table lists
 * them); none for a folder scored as one condition, whose answer is the pooled one.
 */
export function conditionScores(summary: Table, order: readonly string[] = []): ConditionScore[] {
  const rows = summary.rows.filter((r) => str(summary, r, "condition") !== ALL_IMAGES);
  const listed = [...new Set(rows.map((r) => str(summary, r, "condition")))];
  if (listed.length < 2) return [];
  const names = [...order.filter((c) => listed.includes(c)), ...listed.filter((c) => !order.includes(c))];
  const of = (c: string, m: string) => rows.find((r) => str(summary, r, "condition") === c && str(summary, r, "measure") === m);
  const est = (r: Scalar[] | undefined): Estimate => (r ? { value: num(summary, r, "mean"), low: num(summary, r, "ci_low"), high: num(summary, r, "ci_high") } : { value: null, low: null, high: null });
  return names.map((c) => {
    const f1 = of(c, "f1");
    return { condition: c, n: f1 ? num(summary, f1, "n_images") : null, f1: est(f1), dice: est(of(c, "dice")), why: f1 ? str(summary, f1, "ci_note") : "" };
  });
}

/** A score from 0 to 1, always to three decimals ("1.000" beside "0.989"). */
const score = (v: number | null) => fmtValue(v, 3);

/** The fewest conditions a direction is said along: a trend's fewest groups (`stats_trend.MIN_GROUPS`). */

/** The most conditions a sentence names one by one; the chart shows them all. */
const MAX_SAID = 8;

/** Whether the values step one way all along: 1 rising at every step, −1 falling, 0 neither (or too few). */
function steadyDirection(values: readonly number[]): number {
  const steps = values.slice(1).map((v, i) => Math.sign(v - values[i]!));
  if (steps.length === 0) return 0;
  return steps.every((s) => s > 0) ? 1 : steps.every((s) => s < 0) ? -1 : 0;
}

/**
 * A scored series' answer: each condition's F1 in their order, then, when it moves one way at every step, which way,
 * said as a description of the scores (no test was run); the pooled F1 is said after it (`pooledText`).
 */
export function seriesVerdict(scores: readonly ConditionScore[], iou: number | null): string {
  const named = scores.filter((c) => c.f1.value !== null);
  if (named.length === 0) return "";
  const said = named.length > MAX_SAID ? `${named.length} conditions (the chart below shows each)` : list(named.map((c) => `${c.condition} ${score(c.f1.value)}`));
  const head = `F1 by condition, in order, at an overlap of ${iou ?? "—"}: ${said}.`;
  const values = named.map((c) => c.f1.value!);
  // a direction is said only along three or more conditions: two are one step, not a series
  const way = named.length === scores.length && named.length >= trendMinGroups() ? steadyDirection(values) : 0;
  if (way === 0) return head;
  const [first, last] = [named[0]!, named[named.length - 1]!];
  return `${head} F1 ${way < 0 ? "falls" : "rises"} at every step, from ${score(first.f1.value)} (${first.condition}) to ${score(last.f1.value)} (${last.condition}); this describes the scores and is not a test of a trend.`;
}

/** "a, b and c". */
const list = (items: readonly string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** One score of each condition as dot-chart rows, in the conditions' order, each in its run colour, with its interval. */
export function conditionScoreRows(scores: readonly ConditionScore[], measure: "f1" | "dice", order: readonly string[], control: string | null, pick: (names: readonly string[], ordered: boolean, control: string | null) => string[] = conditionColors): DotRow[] {
  const names = scores.map((c) => c.condition);
  const colours = conditionSeries(names, control, order);
  // an ordered series along the board's ramp, so a condition is one colour on the board and here (r13 walk-4 N3)
  const ramp = orderedSeries(names, control) ? pick(names, true, control) : [];
  return scores.map((c, i) => {
    const e = c[measure];
    const color = c.condition === control ? "" : (ramp[i] ?? "");
    return { key: `${measure}-${c.condition}`, label: c.condition, series: colours[i], ...(color ? { color } : {}), value: e.value, low: e.low, high: e.high, note: e.value === null ? "not measured" : `${score(e.value)}, n = ${c.n ?? "—"}` };
  });
}

/** Whether any row of a chart has an interval drawn: its key names the interval only then (r15 quant walk S11). */
export const anyInterval = (rows: readonly DotRow[]): boolean => rows.some((r) => r.low !== null && r.low !== undefined && r.high !== null && r.high !== undefined);

/** Why a whole folder's mean scores (validation_summary.csv) have no interval, said once under their chart: "" when every one has one. */
export function summaryNoInterval(summary: Table): string {
  const notes = summary.rows.map((r) => str(summary, r, "ci_note")).filter(Boolean);
  if (!notes.length) return "";
  const why = [...new Set(notes.map((w) => w.replace(/^no interval:\s*/i, "")))].join("; ");
  return notes.length === summary.rows.length ? `No score has an interval: ${why}.` : `${notes.length} of the ${summary.rows.length} scores have no interval: ${why}.`;
}

/** Why scores have no interval, said once under their chart rather than on every row: "" when every condition has one. */
export function noIntervalNote(scores: readonly ConditionScore[]): string {
  const without = scores.filter((c) => c.why);
  if (!without.length) return "";
  const why = [...new Set(without.map((c) => c.why.replace(/^no interval:\s*/i, "")))].join("; ");
  return without.length === scores.length ? `No interval for any condition: ${why}.` : `No interval for ${list(without.map((c) => c.condition))}: ${why}.`;
}

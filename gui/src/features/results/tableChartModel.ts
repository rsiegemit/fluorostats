// "Chart this table": any CSV as a chart. The reader picks what goes across (a
// column, or nothing), the values to chart and what colours the marks; the kind of
// chart follows the data, so every table a run wrote can be seen, not only read.

import type { Scalar, Table } from "@/api/types";
import { asFinite } from "@/lib/format";
import { conditionSeries } from "@/lib/color";
import { metricInfo } from "@/lib/metrics";
import { typeColumns } from "./tableModel";
import { dashFor, groupOrder, type ProfileSeries } from "./summaryModel";

export type ChartKind = "histogram" | "strip" | "scatter" | "line";

export interface ChartChoice {
  /** The column across the chart, or null for how the values spread. */
  x: string | null;
  /** The numeric columns charted, one chart each. */
  ys: string[];
  /** The text column that colours the marks (and splits histograms), or null. */
  group: string | null;
}

/** Most groups a colour column, or categories an across column, may have (beyond that the marks cannot be told apart). */
export const MAX_GROUPS = 12;
export const MAX_CATEGORIES = 24;
/** Columns that read as positions along an ordered axis (depth, slice, sample size, ring, time). */
const ORDERED = /(^|_)(depth|z|n|ring|time|day|hour|window)(_|$)/i;
/** Columns that count or number rows rather than measure them: not offered first. */
const BOOKKEEPING = /^(n|n_.+|replicate|object|label|z_index|seed|n_boot|ci|df|alpha)$/i;

const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));
const col = (table: Table, name: string | null) => (name === null ? -1 : table.columns.indexOf(name));

/** The values of a column, as text, in order of first appearance. */
export function distinct(table: Table, name: string): string[] {
  const i = col(table, name);
  return i < 0 ? [] : groupOrder(table.rows.map((r) => text(r[i])));
}

/** The numeric columns with a value in some row, in table order. */
export function numericColumns(table: Table): string[] {
  return typeColumns(table)
    .filter((c) => c.type === "number" && table.rows.some((r) => asFinite(r[c.index]) !== null))
    .map((c) => c.name);
}

/** The text columns with at most `max` different values (at least two when `max` is for colours). */
export function textColumns(table: Table, max: number): string[] {
  return typeColumns(table)
    .filter((c) => c.type !== "number")
    .map((c) => c.name)
    .filter((name) => {
      const n = distinct(table, name).length;
      return n >= 1 && n <= max;
    });
}

/** Whether `x` never decreases, row by row, within each group (or the whole table). */
function sortedWithin(table: Table, x: string, group: string | null): boolean {
  const xi = col(table, x);
  const gi = col(table, group);
  const last = new Map<string, number>();
  for (const r of table.rows) {
    const v = asFinite(r[xi]);
    if (v === null) continue;
    const key = gi < 0 ? "" : text(r[gi]);
    if (v < (last.get(key) ?? -Infinity)) return false;
    last.set(key, v);
  }
  return true;
}

/**
 * The chart a choice makes: no column across → a histogram per group; a text column
 * across → a strip per category; a number across → a line per group when it is an
 * ordered axis (named like depth or n, or a grid the groups share) and sorted within
 * each group, else a scatter.
 */
export function chartKind(table: Table, choice: ChartChoice): ChartKind {
  if (choice.x === null) return "histogram";
  if (!numericColumns(table).includes(choice.x)) return "strip";
  const values = table.rows.map((r) => asFinite(r[col(table, choice.x)])).filter((v): v is number => v !== null);
  const steps = new Set(values).size;
  const shared = steps < values.length;
  return steps >= 2 && sortedWithin(table, choice.x, choice.group) && (ORDERED.test(choice.x) || shared) ? "line" : "scatter";
}

/** An ordered column worth putting across: named like one, taking several values, sorted within each group. */
const orderedAxis = (table: Table, c: string, group: string | null) =>
  ORDERED.test(c) && !/^n_/.test(c) && distinct(table, c).length >= 3 && sortedWithin(table, c, group);

/**
 * A sensible first chart: coloured by the table's group (or condition) column when it
 * has one; across an ordered numeric column (depth, n) when there is one, else across
 * the groups; else a histogram of the first measure.
 */
export function defaultChoice(table: Table): ChartChoice {
  const groups = textColumns(table, MAX_GROUPS).filter((c) => distinct(table, c).length >= 2);
  const group = groups.find((c) => c === "group" || c === "condition") ?? groups[0] ?? null;
  const numbers = numericColumns(table);
  // an ordered axis; else depth even when each group holds several stacks (a scatter)
  const x = numbers.find((c) => orderedAxis(table, c, group)) ?? numbers.find((c) => /depth/i.test(c) && distinct(table, c).length >= 3) ?? null;
  const measures = numbers.filter((c) => c !== x && !BOOKKEEPING.test(c) && !metricInfo(c).bookkeeping);
  const y = measures[0] ?? numbers.find((c) => c !== x);
  if (!y) return { x: null, ys: [], group };
  if (x) return { x, ys: [y], group };
  return group ? { x: group, ys: [y], group } : { x: null, ys: [y], group: null };
}

/**
 * The run's conditions for a chart grouped by `column`: its order and control when the
 * column's values are the run's conditions (so each keeps its colour), else none.
 */
export function conditionsOf(table: Table, column: string | null, run?: { order?: readonly string[]; control: string | null }): { order: readonly string[]; control: string | null } {
  const order = run?.order ?? [];
  const ci = col(table, column);
  const isCondition = ci >= 0 && table.rows.some((r) => order.includes(text(r[ci])));
  return isCondition ? { order, control: run?.control ?? null } : { order: [], control: null };
}

/** One line per group of `y` against `x`, points in x order (a table's values, no averaging). */
export function lineSeries(table: Table, x: string, y: string, group: string | null, order: readonly string[] = [], control: string | null = null): ProfileSeries[] {
  const [xi, yi, gi] = [col(table, x), col(table, y), col(table, group)];
  const groupOf = (r: Scalar[]) => (gi < 0 ? "All rows" : text(r[gi]));
  const names = groupOrder(table.rows.map(groupOf), order);
  const colours = conditionSeries(names, control, order);
  return names.map((name, i) => {
    const series = colours[i]!;
    const points = table.rows
      .filter((r) => groupOf(r) === name)
      .map((r) => ({ depth: asFinite(r[xi]), mean: asFinite(r[yi]), sem: null }))
      .filter((p): p is { depth: number; mean: number; sem: null } => p.depth !== null && p.mean !== null)
      .sort((a, b) => a.depth - b.depth);
    return { name, series, n: points.length, points, dash: dashFor(series) };
  });
}

// Viability runs beyond the per-stack strips: two readouts of the same stack side
// by side (count vs area, flat projection vs 3D) and the counting regime per stack.

import type { Scalar, Table } from "@/api/types";
import { asFinite } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { conditionSeries } from "@/lib/color";
import { groupOrder } from "./summaryModel";

const col = (table: Table, name: string) => table.columns.indexOf(name);
const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));

export interface PairRow {
  group: string;
  series: number;
  stack: string;
  a: number | null;
  b: number | null;
}

/** Two columns of each stack side by side, conditions in manifest order (empty when either column is missing). */
export function pairedRows(table: Table, columns: readonly [string, string], order: readonly string[] = [], control: string | null = null): PairRow[] {
  const [gi, si, ai, bi] = ["group", "stack", ...columns].map((n) => col(table, n));
  if (gi! < 0 || ai! < 0 || bi! < 0) return [];
  const groups = groupOrder(
    table.rows.map((r) => text(r[gi!])),
    order,
  );
  const colours = conditionSeries(groups, control, order);
  const at = (group: string) => groups.indexOf(group);
  return table.rows
    .map((r) => {
      const group = text(r[gi!]);
      return { group, series: colours[at(group)]!, stack: si! >= 0 ? text(r[si!]) : "", a: asFinite(r[ai!]), b: asFinite(r[bi!]) };
    })
    .sort((x, y) => at(x.group) - at(y.group));
}

/** The mean difference b − a over the stacks that have both values (null when none has). */
export function meanDifference(rows: readonly PairRow[]): number | null {
  const both = rows.filter((r) => r.a !== null && r.b !== null);
  return both.length ? both.reduce((s, r) => s + (r.b! - r.a!), 0) / both.length : null;
}

/** A counting method in words, from the dictionary's label of its viability column: "cc" → "separate blobs". */
export function methodWords(method: string): string {
  if (!method) return "—";
  const label = metricInfo(`viability_${method}`).label;
  return /\((.+)\)$/.exec(label)?.[1] ?? method;
}

export interface RegimeRow {
  group: string;
  stack: string;
  /** The counting method the images call for (`choose_count_method`). */
  method: string;
  snr: number | null;
  crowding: number | null;
  spread: number | null;
}

/** Each stack's counting regime from viability_per_stack.csv, in condition order. */
export function regimeRows(table: Table, order: readonly string[] = []): RegimeRow[] {
  if (col(table, "regime_method") < 0) return [];
  const at = (r: Scalar[], name: string) => {
    const i = col(table, name);
    return i < 0 ? undefined : r[i];
  };
  const rows = table.rows.map((r) => ({
    group: text(at(r, "group")),
    stack: text(at(r, "stack")),
    method: text(at(r, "regime_method")),
    snr: asFinite(at(r, "regime_snr")),
    crowding: asFinite(at(r, "regime_crowding")),
    spread: asFinite(at(r, "viability_count_spread")),
  }));
  const groups = groupOrder(
    rows.map((r) => r.group),
    order,
  );
  return [...rows].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
}

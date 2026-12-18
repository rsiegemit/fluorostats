// Domains runs beyond the per-stack medians: the size of every structure
// (domains_per_domain.csv) and the intensity inside structures and in the
// surrounding gel against depth (domains_depth_partition.csv).

import { scaleLinear } from "d3-scale";
import { type Scalar, type Table } from "@/api/types";
import { asFinite } from "@/lib/format";
import { conditionSeries } from "@/lib/color";
import { extent } from "./chartModel";
import { dashFor, groupOrder, meanSem, type ProfileSeries } from "./summaryModel";
import { col, isAux, text } from "./tableCells";

/** Whether the medians count this structure or object: not in an extra field, not cut by the stack's edge. */
const counted = (table: Table, r: Scalar[]) => {
  const ti = col(table, "truncated");
  return !isAux(table, r) && !(ti >= 0 && text(r[ti]).toLowerCase() === "true");
};

const plural = (n: number, things: string) => `${n.toLocaleString("en-US")} ${n === 1 ? things.replace(/s$/, "") : things}`;

/** What a histogram row counts, by name: "30 structures (14 large)", "1 object". */
export const histogramCount = (n: number, nLarge: number | null, things: string): string => `${plural(n, things)}${nLarge === null ? "" : ` (${nLarge} large)`}`;

/**
 * The structures (or objects) the charts leave out, as how many of how many and why;
 * `most` when they are more than half, which the section shows as a warning. Null when
 * none is left out.
 */
export function leftOut(groups: readonly SizeGroup[], things: string): { text: string; most: boolean } | null {
  const left = groups.reduce((a, g) => a + g.excluded, 0);
  const total = groups.reduce((a, g) => a + g.excluded + g.values.length, 0);
  if (left === 0) return null;
  const text = `${left.toLocaleString("en-US")} of ${plural(total, things)} ${left === 1 ? "is" : "are"} left out, as in the per-stack medians: cut by the edge of a stack, in an extra field, or without a value.`;
  return { text, most: left > total / 2 };
}

/** A per-object table with only the rows the medians count (see `counted`). */
export const countedRows = (table: Table): Table => ({ ...table, rows: table.rows.filter((r) => counted(table, r)) });

export interface SizeGroup {
  name: string;
  series: number;
  /** Diameters of the structures that lie fully inside a primary stack. */
  values: number[];
  /** Structures left out: cut by the stack's edge, or in an extra field. */
  excluded: number;
}

/**
 * One value of every structure or object per condition (default: domains' equivalent
 * diameters), as the per-stack medians count them: those cut by the stack's edge
 * (`truncated`), in extra fields, or with no value are left out and counted. Every
 * condition of `order` (the manifest's) is kept, one with none too. `keepAll` keeps
 * every row with a value (a table charted as it is); a null group column makes one group.
 */
export function sizeGroups(
  table: Table,
  order: readonly string[] = [],
  columns: { group: string | null; value: string } = { group: "group", value: "eq_diameter_um" },
  keepAll = false,
  control: string | null = null,
): SizeGroup[] {
  const gi = columns.group === null ? -1 : col(table, columns.group);
  const di = col(table, columns.value);
  if ((gi < 0 && columns.group !== null) || di < 0) return [];
  const groupOf = (r: Scalar[]) => (gi < 0 ? "All rows" : text(r[gi]));
  const names = groupOrder([...(gi < 0 ? [] : order), ...table.rows.map(groupOf)], gi < 0 ? [] : order);
  const colours = conditionSeries(names, control, order);
  return names.map((name, i) => {
    const series = colours[i]!;
    const rows = table.rows.filter((r) => groupOf(r) === name);
    const kept = keepAll ? rows : rows.filter((r) => counted(table, r));
    const values = kept.map((r) => asFinite(r[di])).filter((v): v is number => v !== null);
    return { name, series, values, excluded: rows.length - values.length };
  });
}

/** The fewest values whose axis a histogram clips at the 99th percentile: fewer are each worth showing. */
const CLIP_FROM = 100;

/** The 99th percentile of `values` (the nearest rank). */
const percentile99 = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(0.99 * values.length) - 1)]!;

/** How many bins a histogram of `n` values takes: Rice's rule (2 ∛n), from 8 to 40, so a few values are not cut thin nor many lumped. */
export const binTarget = (n: number) => Math.min(40, Math.max(8, Math.round(2 * Math.cbrt(n))));

/** How many of the groups' values lie past the axis's last edge (a clipped tail), counted in the last bar. */
export const beyondAxis = (groups: readonly SizeGroup[], edges: readonly number[]) => (edges.length ? groups.reduce((n, g) => n + g.values.filter((v) => v > edges[edges.length - 1]!).length, 0) : 0);

/**
 * Shared histogram bin edges for every group, on round numbers, from `start` (0 for
 * sizes; 1 for elongation, which is never below it; null starts at the smallest value,
 * for measures that can be negative); the threshold widens the range to show its line.
 * With `clip`, a long tail's axis ends at the 99th percentile (r10 cells A-q).
 */
export function binEdges(groups: readonly SizeGroup[], threshold: number | null, target = 16, from: number | null = 0, clip = false): number[] {
  const values = groups.flatMap((g) => g.values);
  const [lo, largest] = extent(values);
  // a long tail clipped at the 99th percentile: its few largest values are counted in the last bar (`binCounts`)
  const top = clip && values.length >= CLIP_FROM ? Math.min(largest, percentile99(values)) : largest;
  // from the smallest value, or the large-size line when it lies below it, so the line is always on the axis
  const start = from ?? Math.min(lo, threshold ?? lo);
  const hi = Math.max(threshold ?? start, top);
  // one value (or all alike) has no range to start at: from 0 then, as a size's axis would (one object counted)
  if (!(hi > start)) return from === null && start > 0 ? binEdges(groups, threshold, target, 0, clip) : [];
  const t = scaleLinear().domain([start, hi]).ticks(target);
  const step = t.length > 1 ? t[1]! - t[0]! : hi - start;
  const first = t[0]! > start ? [t[0]! - step] : [];
  const last = t[t.length - 1]!;
  return [...first, ...(last >= hi ? t : [...t, last + step])];
}

/** How many values fall in each bin [edge i, edge i+1); the last bin includes its upper edge, and any value past it (a clipped tail). */
export function binCounts(values: readonly number[], edges: readonly number[]): number[] {
  const counts = new Array<number>(Math.max(0, edges.length - 1)).fill(0);
  for (const v of values) {
    const i = edges.findIndex((e, k) => k < edges.length - 1 && v >= e && (v < edges[k + 1]! || k === edges.length - 2));
    if (i >= 0) counts[i] = counts[i]! + 1;
  }
  return counts;
}

/** The run's large-structure diameter (µm) from its record, or null when it does not say. */
export function largeThreshold(config: Record<string, unknown> | null): number | null {
  const resolved = config?.resolved as { large_diameter_um?: unknown } | undefined;
  return asFinite(resolved?.large_diameter_um);
}

export const PARTITION_COLUMNS = ["mean_domain", "mean_matrix", "mean_depleted"] as const;
export type PartitionColumn = (typeof PARTITION_COLUMNS)[number];

/** Mean ± SEM over a condition's primary stacks at each depth of one partition column. */
function partitionPoints(table: Table, rows: Scalar[][], column: PartitionColumn): ProfileSeries["points"] {
  const di = col(table, "depth_um");
  const vi = col(table, column);
  const byDepth = new Map<number, number[]>();
  for (const r of rows) {
    const d = asFinite(r[di]);
    const v = asFinite(r[vi]);
    if (d === null || v === null) continue;
    const key = Math.round(d * 1000) / 1000;
    byDepth.set(key, [...(byDepth.get(key) ?? []), v]);
  }
  return [...byDepth.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([depth, vs]) => ({ depth, ...meanSem(vs) }));
}

/** The compartments with a value somewhere in the table, each with its line pattern. */
export function partitionCompartments(table: Table): { column: PartitionColumn; dash: string }[] {
  return PARTITION_COLUMNS.map((column, k) => ({ column, dash: dashFor(k) })).filter(({ column }) => {
    const i = col(table, column);
    return i >= 0 && table.rows.some((r) => asFinite(r[i]) !== null);
  });
}

/**
 * domains_depth_partition.csv as one line per condition and compartment (inside
 * structures, surrounding gel, darker than around it): colour from the condition,
 * line pattern from the compartment. Compartments with no value anywhere are left out.
 */
export function partitionSeries(
  table: Table,
  label: (c: PartitionColumn) => string,
  order: readonly string[] = [],
  control: string | null = null,
  keep: (c: PartitionColumn) => boolean = () => true,
): ProfileSeries[] {
  const gi = col(table, "group");
  if (gi < 0 || col(table, "depth_um") < 0) return [];
  const names = groupOrder(
    table.rows.map((r) => text(r[gi])),
    order,
  );
  const compartments = partitionCompartments(table).filter((c) => keep(c.column));
  const colours = conditionSeries(names, control, order);
  return names.flatMap((name, i) => {
    const series = colours[i]!;
    const rows = table.rows.filter((r) => text(r[gi]) === name && !isAux(table, r));
    const stacks = new Set(rows.map((r) => text(r[col(table, "stack")]))).size;
    return compartments
      .map(({ column, dash }) => ({ name: `${name}, ${label(column)}`, series, n: stacks, dash, points: partitionPoints(table, rows, column) }))
      .filter((sr) => sr.points.length > 0);
  });
}

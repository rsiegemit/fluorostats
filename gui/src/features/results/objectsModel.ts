// Quant runs that counted objects, beyond the per-file medians: every object's size
// and elongation (objects.csv), and where the objects sit round a centre, ring by
// ring (per_file.csv's radial_fraction_shell_<k> columns).

import type { Table } from "@/api/types";
import { shellNumber } from "@/lib/metrics";
import { sizeGroups, type SizeGroup } from "./domainsModel";
import { meanSem, stripGroups, type ProfileSeries, type SummarySpec } from "./summaryModel";

/** The columns of a one-row-per-object table that name or number the object rather than measure it. */
export const OBJECT_IDS = ["file", "condition", "replicate", "object", "group", "stack", "role", "label", "truncated"];

/** Every measure of a per-object table (objects.csv, domains_per_domain.csv): its numeric columns with a value in some row, in table order. */
export function objectMeasures(table: Table): string[] {
  return table.columns.filter((m, i) => !OBJECT_IDS.includes(m) && table.rows.some((r) => typeof r[i] === "number" && Number.isFinite(r[i])));
}

/** One measure of every object per condition (objects.csv names the condition "condition"; domains_per_domain.csv "group"). */
export const objectGroups = (table: Table, measure: string, order: readonly string[] = [], group = "condition", control: string | null = null): SizeGroup[] =>
  sizeGroups(table, order, { group, value: measure }, false, control);

/** The share-per-ring columns of a per-file table, innermost first. */
export function shellColumns(columns: readonly string[]): { column: string; ring: number }[] {
  return columns
    .map((column) => ({ column, ring: shellNumber(column) }))
    .filter((c): c is { column: string; ring: number } => c.ring !== null)
    .sort((a, b) => a.ring - b.ring);
}

/**
 * The share of objects in each ring round the centre, one line per condition: the mean
 * ± SEM over the condition's files with a value, against the ring number (1 = innermost).
 * Empty when the run did not measure positions round a centre.
 */
export function shellSeries(table: Table, spec: Pick<SummarySpec, "groupColumn" | "labelColumn">, order: readonly string[] = [], control: string | null = null): ProfileSeries[] {
  const shells = shellColumns(table.columns);
  if (shells.length === 0) return [];
  const perShell = shells.map(({ column }) => stripGroups(table, spec, column, order, control));
  return perShell[0]!.map((g, i) => {
    const points = shells.flatMap(({ ring }, k) => {
      const values = perShell[k]![i]!.points.filter((p) => !p.aux).map((p) => p.value);
      return values.length ? [{ depth: ring, ...meanSem(values) }] : [];
    });
    return { name: g.name, series: g.series, n: Math.max(...perShell.map((groups) => groups[i]!.n)), points };
  });
}

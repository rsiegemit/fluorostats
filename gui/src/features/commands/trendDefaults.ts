// The measures a trend starts ticked on: one rule for the trend dialog and for the board's
// "Test a trend in N measures" count, so the two never disagree.

import { ROLE, type Table } from "@/api/types";
import { columnMetric } from "@/lib/metrics";

/** Each of `measures` with right-censored samples (beyond the depths sampled) among the table's counted rows, with those rows. */
export function censoredRows(table: Table, measures: readonly string[]): { m: string; rows: Table["rows"] }[] {
  const ri = table.columns.indexOf("role");
  return measures.flatMap((m) => {
    const c = columnMetric(m).info.censored;
    const ci = c ? table.columns.indexOf(c.above) : -1;
    const rows = ci < 0 ? [] : table.rows.filter((r) => r[ci] === "above" && (ri < 0 || r[ri] !== ROLE.aux));
    return rows.length ? [{ m, rows }] : [];
  });
}

/** Those of `measures` with right-censored samples in `table`, in their order. */
export const censoredMeasures = (measures: readonly string[], table: Table | null): string[] => (table ? censoredRows(table, measures).map((h) => h.m) : []);

/**
 * The measures of `measures` a trend starts ticked on: every one but those with right-censored samples, whose trend
 * is not reliable (the user can still tick them, and is told why). When every one is censored, all are kept: no
 * measure ticked would test every column.
 */
export function trendDefaults(measures: readonly string[], table: Table | null): string[] {
  const censored = new Set(censoredMeasures(measures, table));
  const kept = measures.filter((m) => !censored.has(m));
  return kept.length ? kept : [...measures];
}

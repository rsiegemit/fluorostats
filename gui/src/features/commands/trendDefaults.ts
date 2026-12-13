// The measures a trend starts ticked on: one rule for the trend dialog and for the board's
// "Test a trend in N measures" count, so the two never disagree.

import { ROLE, type Table } from "@/api/types";
import { columnMetric } from "@/lib/metrics";
import { comparesAcross } from "@/features/results/board/findings";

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

/** Why a measure is not ticked for a trend: right-censored samples, stacks of different depths (a full-depth window), or a copy of an earlier measure. */
export type LeftOut = { m: string; why: "censored" | "depths" | "copy"; of?: string };

/**
 * The measures of `measures` a trend leaves unticked, each with why: right-censored samples (λ beyond the stack), whose
 * trend is not reliable; a full-depth window over stacks of different depths, whose values do not compare between
 * samples (`comparesAcross`, the board's and the engine's one same-depth rule); a column whose counted values equal an
 * earlier measure's in every row (a count read twice), which would only count the one test twice.
 */
export function trendLeftOut(measures: readonly string[], table: Table | null): LeftOut[] {
  if (!table) return [];
  const censored = new Set(censoredMeasures(measures, table));
  const ri = table.columns.indexOf("role");
  const counted = table.rows.filter((r) => ri < 0 || r[ri] !== ROLE.aux);
  const valuesOf = (m: string) => {
    const i = table.columns.indexOf(m);
    return i < 0 ? null : JSON.stringify(counted.map((r) => r[i] ?? null));
  };
  const seen = new Map<string, string>();
  return measures.flatMap((m): LeftOut[] => {
    if (censored.has(m)) return [{ m, why: "censored" }];
    if (!comparesAcross(table, m)) return [{ m, why: "depths" }];
    const v = valuesOf(m);
    const first = v === null ? undefined : seen.get(v);
    if (first !== undefined) return [{ m, why: "copy", of: first }];
    if (v !== null && counted.length > 0) seen.set(v, m);
    return [];
  });
}

/**
 * The measures of `measures` a trend starts ticked on: every one but those `trendLeftOut` names (the user can still tick
 * them, and is told why). When every one is left out, all are kept: no measure ticked would test every column.
 */
export function trendDefaults(measures: readonly string[], table: Table | null): string[] {
  const out = new Set(trendLeftOut(measures, table).map((l) => l.m));
  const kept = measures.filter((m) => !out.has(m));
  return kept.length ? kept : [...measures];
}

/**
 * The measures of `measures` Compare groups starts ticked on: every one but a full-depth window over stacks of different
 * depths (`trendLeftOut` "depths"), whose test compares only the pairs of one depth (r14 walk-6 N2). When every one is
 * such a window, all are kept, and the dialog says which pairs are tested.
 */
export function compareDefaults(measures: readonly string[], table: Table | null): string[] {
  const out = new Set(trendLeftOut(measures, table).flatMap((l) => (l.why === "depths" ? [l.m] : [])));
  const kept = measures.filter((m) => !out.has(m));
  return kept.length ? kept : [...measures];
}

/**
 * The measures of a trend by name, so two trends of other measures read apart (r15 timecourse N1): windows of one measure
 * once ("Absolute AUC, 0–100 and 0–200 µm"), two others joined ("A and B"); more than two others by their count.
 */
export function measuresName(names: readonly string[]): string {
  const parts = names.map((n) => /^(.*), ([^,]+)$/.exec(n));
  const head = parts[0]?.[1];
  if (names.length > 1 && parts.every((p) => p && p[1] === head)) {
    const tails = parts.map((p) => p![2]!);
    const unit = / (\S+)$/.exec(tails[0]!)?.[1];
    const bare = unit && tails.every((t) => t.endsWith(` ${unit}`)) ? tails.map((t, i) => (i < tails.length - 1 ? t.slice(0, -unit.length - 1) : t)) : tails;
    return `${head}, ${bare.slice(0, -1).join(", ")} and ${bare[bare.length - 1]}`;
  }
  return names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.length} measures`;
}

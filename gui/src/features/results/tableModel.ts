// CSV tables: column typing, cell formatting and sorting.

import type { Scalar, Table } from "@/api/types";
import { sciText } from "@/lib/format";
import { sigText } from "./board/words";

export type ColumnType = "number" | "boolean" | "text";

export interface Column {
  index: number;
  name: string;
  type: ColumnType;
  /** Integers only (counts): shown without decimals. */
  integer: boolean;
}

const isBoolText = (v: Scalar) => typeof v === "string" && /^(true|false)$/i.test(v);

/** Each column's type from its non-empty cells (the server parses numbers; NaN is null). */
export function typeColumns(table: Table): Column[] {
  return table.columns.map((name, index) => {
    const values = table.rows.map((r) => r[index] ?? null).filter((v) => v !== null && v !== "");
    let type: ColumnType = "text";
    if (values.length > 0 && values.every((v) => typeof v === "number")) type = "number";
    else if (values.length > 0 && values.every((v) => typeof v === "boolean" || isBoolText(v))) type = "boolean";
    else if (values.length === 0) type = "number"; // an all-missing column reads as missing numbers
    const integer = type === "number" && values.every((v) => Number.isInteger(v));
    return { index, name, type, integer };
  });
}

/** One cell for display: numbers at a precision that keeps small values, "—" for missing. */
export function formatCell(v: Scalar | undefined, column: Pick<Column, "type" | "integer">): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "—";
    if (column.integer) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
    return formatNumber(v);
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (column.type === "boolean") return /^true$/i.test(v) ? "Yes" : "No";
  return v;
}

/** A measured value in the one number style every view uses (`sigText`: three significant figures,
    trailing zeros kept, so 39.0 sits beside 48.1); scientific only when tiny or huge; the real minus. */
export function formatNumber(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a < 1e-3 || a >= 1e7) return sciText(v, 2); // 6.70×10⁻⁵
  return sigText(v);
}

/** The columns that say how a table was made (its test, the correction) rather than what it found. */
const METHOD_COLUMNS = ["test", "correction"];

/**
 * The method columns holding one value in every row: said once in a caption above the table,
 * as Prism heads a results sheet with its parameters, not repeated down a wide column.
 */
export function liftedColumns(columns: readonly Column[], rows: readonly Scalar[][]): Column[] {
  return columns.filter((c) => {
    const first = rows[0]?.[c.index];
    return METHOD_COLUMNS.includes(c.name) && typeof first === "string" && first !== "" && rows.every((r) => r[c.index] === first);
  });
}

export type SortDir = "asc" | "desc";
export interface Sort {
  column: number;
  dir: SortDir;
}

const rankOf = (v: Scalar | undefined) => (v === null || v === undefined || v === "" ? 1 : 0);

/** Rows sorted by one column; missing values always last; stable. */
export function sortRows(rows: readonly Scalar[][], sort: Sort | null): Scalar[][] {
  if (!sort) return [...rows];
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const x = a.row[sort.column];
      const y = b.row[sort.column];
      const missing = rankOf(x) - rankOf(y);
      if (missing !== 0) return missing;
      if (rankOf(x) === 1) return a.i - b.i;
      let c: number;
      if (typeof x === "number" && typeof y === "number") c = x - y;
      else c = String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
      return c * sign || a.i - b.i;
    })
    .map((r) => r.row);
}

/** Columns only a table of test results or condition summaries has (contrasts.csv, *_group_summary.csv). */
const RESULT_COLUMNS = ["q", "q_value", "p", "p_value", "cliffs_delta", "group_a", "group_b", "n_a", "n_b"];

/** Whether a table holds results of tests or summaries of conditions rather than one row per sample or object. */
export function isResultsTable(name: string, table: Table): boolean {
  return /(^|_)(contrasts|group_summary|pairwise)[^/]*\.csv$/i.test(name) || table.columns.some((c) => RESULT_COLUMNS.includes(c));
}

/** Whether a table can be compared by group: a text column naming groups (repeated values) and a numeric column. */
export function isGroupable(table: Table): boolean {
  const columns = typeColumns(table);
  const grouping = columns.some((c) => {
    if (c.type !== "text") return false;
    const values = new Set(table.rows.map((r) => r[c.index]).filter((v) => v !== null && v !== ""));
    return values.size >= 1 && values.size < table.rows.length;
  });
  return grouping && columns.some((c) => c.type === "number" && table.rows.some((r) => typeof r[c.index] === "number"));
}

/**
 * The table Compare groups, Plan sample size and Make a figure run on from the Tables tab:
 * the open table when it is per-row data with groups to compare; for a table of test results
 * or summaries, the run's per-sample table; null (no buttons) when neither will do.
 */
export function commandTarget(open: { path: string; name: string }, table: Table, perSample: string | null): string | null {
  if (!isResultsTable(open.name, table) && isGroupable(table)) return open.path;
  return perSample;
}

/** How the figure command draws a table of test results: its kind and the columns it reads. */
export interface FigurePreset {
  variant: "forest" | "heatmap" | "lollipop";
  values: Record<string, string>;
}

/** The estimate a results table carries, the most specific first. */
const ESTIMATES = ["fold_change_median", "mean", "estimate", "cliffs_delta", "statistic", "z", "H"];

/**
 * A journal figure of a table of test results: intervals as a forest, Cliff's δ per
 * measure and pair as a heatmap, any other estimate as a lollipop; null when the table
 * has no estimate to draw. The figure command draws it; this only sets its columns.
 */
export function resultFigure(table: Table): FigurePreset | null {
  const has = (c: string) => table.columns.includes(c);
  const value = ESTIMATES.find(has);
  const label = has("metric") ? "metric" : table.columns[0];
  if (!value || !label) return null;
  if (has("ci_low") && has("ci_high")) return { variant: "forest", values: { label, value, low: "ci_low", high: "ci_high" } };
  if (value === "cliffs_delta" && has("metric")) return { variant: "heatmap", values: { rows: "metric", value, ...(has("group_b") && { columns: "group_b" }) } };
  return { variant: "lollipop", values: { label, value } };
}

/** Header click: ascending, then descending, then unsorted. */
export function nextSort(current: Sort | null, column: number): Sort | null {
  if (!current || current.column !== column) return { column, dir: "asc" };
  return current.dir === "asc" ? { column, dir: "desc" } : null;
}

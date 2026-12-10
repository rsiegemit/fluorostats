// What the figure command's forest plot and effect-size heatmap will draw, read from the
// table and the form's settings, for the live preview in the figure dialog (FigurePreview).
// The same reading as the command's (src/fluorostats/plots.py forest_plot and
// effect_size_heatmap): a forest plot's rows sorted by their estimate; a heatmap pivoted to
// one cell per row × column value, the first row of each pair taken, rows and columns in
// sorted order, every row in one "all" column when the table has no column setting.
// Nothing here draws or tests anything.

import type { Scalar, Table } from "@/api/types";
import type { SettingValues } from "@/components";
/** The order pandas sorts a pivot's labels in (by code point), so the preview draws the file's order. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface ForestRow {
  label: string;
  center: number;
  low: number;
  high: number;
}

const finite = (v: Scalar | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const named = (values: SettingValues, name: string): string | null => (typeof values[name] === "string" && values[name] ? (values[name] as string) : null);

/** The forest plot's rows, lowest estimate first (as the command sorts them); null when a setting names no column of the table. */
export function forestRows(table: Table, values: SettingValues): ForestRow[] | null {
  const [label, value, low, high] = ["label", "value", "low", "high"].map((n) => {
    const c = named(values, n);
    return c === null ? -1 : table.columns.indexOf(c);
  }) as [number, number, number, number];
  if ([label, value, low, high].some((i) => i < 0)) return null;
  return table.rows
    .flatMap((r) => {
      const [c, lo, hi] = [finite(r[value]), finite(r[low]), finite(r[high])];
      return c === null || lo === null || hi === null ? [] : [{ label: String(r[label] ?? ""), center: c, low: lo, high: hi }];
    })
    .sort((a, b) => a.center - b.center);
}

/** Whether the forest plot is drawn on a log axis: unless "linear" is on; a log axis needs every value above 0. */
export const forestLog = (values: SettingValues, rows: readonly ForestRow[]) => values.linear !== true && rows.every((r) => r.low > 0);

export interface HeatGrid {
  rows: string[];
  columns: string[];
  /** The value of each row × column (null: the table has none). */
  cells: (number | null)[][];
  /** Whether a cell is marked significant (its "sig" column true). */
  marked: boolean[][];
}

const truthy = (v: Scalar | undefined) => v === true || v === 1 || (typeof v === "string" && /^(true|1|yes)$/i.test(v));

/** The heatmap's grid; null when its rows or value setting names no column of the table. */
export function heatmapGrid(table: Table, values: SettingValues): HeatGrid | null {
  const at = (n: string) => {
    const c = named(values, n);
    return c === null ? -1 : table.columns.indexOf(c);
  };
  const [ri, ci, vi, si] = [at("rows"), at("columns"), at("value"), at("sig")];
  if (ri < 0 || vi < 0) return null;
  const key = (r: Scalar[], i: number) => (i < 0 ? "all" : String(r[i] ?? ""));
  const rows = [...new Set(table.rows.map((r) => key(r, ri)))].sort(byCodePoint);
  const columns = [...new Set(table.rows.map((r) => key(r, ci)))].sort(byCodePoint);
  const first = (row: string, col: string) => table.rows.find((r) => key(r, ri) === row && key(r, ci) === col && finite(r[vi]) !== null);
  return {
    rows,
    columns,
    cells: rows.map((row) => columns.map((col) => finite(first(row, col)?.[vi]))),
    marked: rows.map((row) => columns.map((col) => si >= 0 && truthy(first(row, col)?.[si]))),
  };
}

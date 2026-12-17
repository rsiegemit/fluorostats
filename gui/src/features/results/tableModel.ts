// CSV tables: column typing, cell formatting and sorting.

import type { AnalysisId, Scalar, Table } from "@/api/types";
import { fmtSig, sciText, sigFigureDecimals, MISSING, withoutAside } from "@/lib/format";
import { controlSide } from "./summaryModel";
import { metricInfo } from "@/lib/metrics";

export type ColumnType = "number" | "boolean" | "text";

export interface Column {
  index: number;
  name: string;
  type: ColumnType;
  /** Integers only (counts): shown without decimals. */
  integer: boolean;
  /** Its heading in words where the table gives the column a meaning of its own (`numeratorFirst`); else the dictionary's. */
  label?: string;
}

/**
 * A table of tests between two conditions read as the board reads them (`orientContrasts`):
 * each pair treated against control, the control (else the condition earlier in `order`) second,
 * so δ > 0 means the first-named condition tends higher. A row the file wrote the other way
 * round has its "_a"/"_b" columns swapped and its δ negated; every U is the smaller of the
 * pair's two, as the board gives it. Any other table is returned as it is, with no row swapped,
 * a fold-change table too: its fold is b ÷ a, which a swap would not invert (`numeratorFirst`).
 */
export function orientTable(table: Table, order: readonly string[], control: string | null): { table: Table; swapped: number } {
  const at = (name: string) => table.columns.indexOf(name);
  const [ga, gb] = at("group_a") >= 0 ? [at("group_a"), at("group_b")] : [at("condition_a"), at("condition_b")];
  if (ga < 0 || gb < 0 || at(FOLD) >= 0) return { table, swapped: 0 };
  const before = controlSide(order, control);
  // every column with a partner: x_a beside x_b
  const partner = table.columns.map((c, i) => {
    const m = /^(.*)_(a|b)$/.exec(c);
    return m ? at(`${m[1]}_${m[2] === "a" ? "b" : "a"}`) : i;
  });
  const [delta, u, na, nb] = [at("cliffs_delta"), at("U") >= 0 ? at("U") : at("u"), at("n_a"), at("n_b")];
  // U as the board gives it: the smaller of the pair's two, the textbook value, which reads the same either way round
  const smallU = (r: Scalar[], v: Scalar) => (typeof v === "number" && typeof r[na] === "number" && typeof r[nb] === "number" ? Math.min(v, r[na] * r[nb] - v) : v);
  let swapped = 0;
  const rows = table.rows.map((r) => {
    const swap = before(String(r[ga] ?? ""), String(r[gb] ?? ""));
    swapped += swap ? 1 : 0;
    return r.map((v, i) => {
      if (i === u) return smallU(r, v);
      if (!swap) return v;
      if (i === delta && typeof v === "number") return -v || 0;
      return partner[i]! >= 0 ? (r[partner[i]!] ?? null) : v;
    });
  });
  return { table: { ...table, rows }, swapped };
}

/** A fold-change table's estimate: the median of group b ÷ that of group a. */
const FOLD = "fold_change_median";
/** A fold-change table's groups and their n in words, as its chart names them (b ÷ a). */
const FOLD_WORDS: Record<string, string> = { group_b: "Numerator", n_b: "n (numerator)", group_a: "Denominator", n_a: "n (denominator)" };
/** Each fold-change column's partner, whose place it takes. */
const FOLD_PARTNER: Record<string, string> = { group_a: "group_b", group_b: "group_a", n_a: "n_b", n_b: "n_a" };

/** The two methods' columns in an agreement table's own words: agreement.csv and agreement_ratio.csv name them
    (method_a, method_b), agreement_points.csv holds their values (a, b, beside their difference). */
const AGREEMENT_WORDS: Record<string, string> = { method_a: "First method", method_b: "Second method", a: "First method", b: "Second method" };

/** Whether `columns` are an agreement table's (`table_agreement`): never a user's own columns that share a name. */
const isAgreementTable = (names: ReadonlySet<string>) =>
  (names.has("method_a") && names.has("method_b") && (names.has("bias") || names.has("ratio"))) || (names.has("a") && names.has("b") && names.has("difference") && names.has("subset"));

/**
 * A command table's columns as it means them: an agreement table's two methods named as such (never a user's columns
 * called a and b, r14 paper G1); a fold-change table's read as its fold reads (b ÷ a), the numerator's group and n
 * before the denominator's, each named so, never "first" beside a fold that divides by it. Any other table's as they are.
 */
export function numeratorFirst(columns: readonly Column[]): Column[] {
  if (isAgreementTable(new Set(columns.map((c) => c.name)))) return columns.map((c) => (Object.hasOwn(AGREEMENT_WORDS, c.name) ? { ...c, label: AGREEMENT_WORDS[c.name] } : c));
  if (!columns.some((c) => c.name === FOLD)) return [...columns];
  const named = columns.map((c) => (Object.hasOwn(FOLD_WORDS, c.name) ? { ...c, label: FOLD_WORDS[c.name] } : c));
  return named.map((c) => named.find((x) => x.name === FOLD_PARTNER[c.name]) ?? c);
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
  if (v === null || v === undefined || v === "") return MISSING;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return MISSING;
    // grouped from 10,000 up, as `sigText` groups every other number ("7403" beside "45,818")
    if (column.integer) return v.toLocaleString("en-US", { maximumFractionDigits: 0, useGrouping: Math.abs(v) >= 10000 });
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
  return fmtSig(v, sigFigureDecimals(v));
}

/** The columns that say how a table was made (its test, the correction) rather than what it found. */
const METHOD_COLUMNS = ["test", "correction", "family"];

/**
 * The method columns holding one value in every row: said once in a caption above the table,
 * as Prism heads a results sheet with its parameters, not repeated down a wide column.
 */
export function liftedColumns(columns: readonly Column[], rows: readonly Scalar[][]): Column[] {
  const byFamily = correctionsByFamily(columns, rows);
  return columns.filter((c) => {
    const first = rows[0]?.[c.index];
    if (c.name === "correction" && byFamily) return true;
    return METHOD_COLUMNS.includes(c.name) && typeof first === "string" && first !== "" && rows.every((r) => r[c.index] === first);
  });
}

/** The correction each family was given, when the table has families and each has one text: the correction column then only
    repeats its family's down the rows, so it is said once per family above the table (review r2 N11). Null otherwise. */
export function correctionsByFamily(columns: readonly Column[], rows: readonly Scalar[][]): Map<Scalar, Scalar> | null {
  const [ci, fi] = ["correction", "family"].map((name) => columns.find((c) => c.name === name)?.index);
  if (ci === undefined || fi === undefined) return null;
  const by = new Map<Scalar, Scalar>();
  for (const row of rows) {
    const [family, correction] = [row[fi], row[ci]];
    if (typeof family !== "string" || typeof correction !== "string" || !correction || (by.get(family) ?? correction) !== correction) return null;
    by.set(family, correction);
  }
  return by.size > 1 ? by : null;
}

export type SortDir = "asc" | "desc";
export interface Sort {
  column: number;
  dir: SortDir;
}

const rankOf = (v: Scalar | undefined) => (v === null || v === undefined || v === "" ? 1 : 0);

/** Rows sorted by one column; missing values always last; stable. */
/**
 * A table's rows in the run's condition order before the user sorts: by its condition column ("group" or
 * "condition") in `order`, any condition it lacks after them in natural order ("Cond 2" before "Cond 10"),
 * each condition's rows as the file has them. A table with no condition column keeps the file's order.
 */
export function conditionRows(table: Table, order: readonly string[]): Scalar[][] {
  const gi = ["group", "condition"].map((c) => table.columns.indexOf(c)).find((i) => i >= 0) ?? -1;
  if (gi < 0) return [...table.rows];
  const names = [...new Set(table.rows.map((r) => String(r[gi] ?? "")))];
  const rest = names.filter((n) => !order.includes(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  const rank = new Map([...order.filter((n) => names.includes(n)), ...rest].map((n, i) => [n, i]));
  return table.rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => rank.get(String(a.row[gi] ?? ""))! - rank.get(String(b.row[gi] ?? ""))! || a.i - b.i)
    .map((r) => r.row);
}

/**
 * A table of tests' or summaries' rows (one `metric` column, a `window` one when windowed) in the board's measure order
 * (`measures`: its columns, strongest first), so Tables lists them as the board does (r13 aes N14); each measure's rows
 * in their order; a measure off the board after them. Any other table as it is.
 */
export function measureRows(table: Table, rows: readonly Scalar[][], measures: readonly string[]): Scalar[][] {
  const [mi, wi] = [table.columns.indexOf("metric"), table.columns.indexOf("window")];
  if (mi < 0 || !measures.length) return [...rows];
  const rankOf = (r: readonly Scalar[]) => {
    const metric = String(r[mi] ?? "");
    const window = wi >= 0 && r[wi] ? `${metric}_${String(r[wi])}` : null;
    const at = measures.indexOf(window ?? metric);
    return at >= 0 ? at : window && measures.includes(metric) ? measures.indexOf(metric) : measures.length;
  };
  return rows
    .map((row, i) => ({ row, i, rank: rankOf(row) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((r) => r.row);
}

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
interface FigurePreset {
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

/** A long table's statistic columns (a condition summary's mean and SEM, a test's medians): each row's value is of the
    measure its `metric` cell names, so its scale, decimals and unit are that measure's, never one for the column (walk-4 N1). */
const ROW_MEASURE_STAT = /^(mean|sem|sd|std|median|min|max|iqr)(_[ab])?$/;

/** The measure whose value a cell holds: its own column's, or in a long table the row's `metric` (`ROW_MEASURE_STAT`). */
export function cellColumn(c: Column, row: readonly Scalar[], metricAt: number | null): Column {
  const metric = metricAt === null ? null : row[metricAt];
  return typeof metric === "string" && metric && c.type === "number" && ROW_MEASURE_STAT.test(c.name) ? { ...c, name: metric, integer: false } : c;
}

/** The unit a long table's statistic cell carries, since its heading ("Mean") cannot: "%", "µm"; "" for any other cell. */
export function cellUnit(c: Column, at: Column, tool: AnalysisId | null): string {
  if (at === c) return "";
  const info = metricInfo(at.name, tool);
  return info.format === "percent" ? "%" : info.format === "fold" ? "×" : (info.unit ?? "");
}

/** A correction cell short enough for its column ("BH, 3 tests", "None, single test"), its words in full on hover (aes A7, r13 aes A7). */
export function shortCorrection(text: string): string {
  // the counted noun whole ("3 condition pairs", not "3 condition"), up to an aside or the end (r33 real-data N-3)
  const bh = /^Benjamini–Hochberg(?: FDR)?(?: across (\d+) ([^(,;]+?))?\s*(?:[(,;]|$)/.exec(text);
  if (bh) return bh[1] ? `BH, ${bh[1]} ${bh[2]}` : "BH";
  if (/^none \(single test/i.test(text)) return "None, single test";
  return /^none\b/i.test(text) ? "None" : text;
}

/** A correction family cell in a word ("Main", "Switched on"), its words in full on hover (r13 aes A7). */
export const shortFamily = withoutAside;

/**
 * A condition summary's mean and the statistics beside it (its SEM, SD, median…) at the decimals of the row's mean as the
 * board writes it, three figures ("6.38 % · 1.21 %", "34.8 % · 1.1 %"): never a spread finer than its mean, nor a mean
 * other than the board's (r14 walk-3 R14-6). A long table's `mean`, `sem`… or a wide one's `<measure>_mean`, `_sem`…;
 * undefined for any other cell, or a mean of 0 or too small or large for fixed decimals. `scale`: the shown scale (100 for %).
 */
export function meanDecimals(c: Column, row: readonly Scalar[], indexOf: ReadonlyMap<string, number>, scale: number): number | undefined {
  // a unit after the statistic too ("lambda_sem_um" beside "lambda_mean_um": r15 walk-6 R15-6)
  const wide = /^(.+)_(mean|sem|sd|std|median|min|max)(_um)?$/.exec(c.name);
  const meanAt = indexOf.get(/^(mean|sem|sd|std|median|min|max)$/.test(c.name) ? "mean" : wide ? `${wide[1]}_mean${wide[3] ?? ""}` : "");
  const mean = meanAt === undefined ? null : row[meanAt];
  const a = typeof mean === "number" ? Math.abs(mean * scale) : 0;
  return a >= 1e-3 && a < 1e7 ? sigFigureDecimals(a) : undefined;
}

// The run's files and table columns in words: "Per stack" for domains_per_stack.csv,
// "Share of gel volume" for volume_fraction, "Cliff's δ" for cliffs_delta. The raw names
// stay in the files and show on hover; only what the screen prints changes.

import type { AnalysisId, Scalar } from "@/api/types";
import { RUN_RECORD } from "@/lib/analyses";
import { metricInfo, labelWithUnit } from "@/lib/metrics";
import { deltaText, statText } from "./board/words";
import { formatCell, formatNumber, type Column } from "./tableModel";

/** Columns of the run's tables that are not measures. */
const COLUMN_WORDS: Record<string, string> = {
  group: "Condition",
  stack: "Stack",
  file: "File",
  role: "Sample or extra field",
  label: "Label",
  metric: "Measure",
  window: "Window",
  group_a: "First condition",
  group_b: "Second condition",
  n_a: "n (first)",
  n_b: "n (second)",
  U: "Mann–Whitney U",
  p: "p",
  q: "q",
  p_value: "p",
  q_value: "q",
  cliffs_delta: "Cliff's δ",
  test: "Test",
  correction: "Correction",
  reason: "Why not tested",
  n_partial: "Partial samples",
  n: "n",
  mean: "Mean",
  sem: "SEM",
  sd: "SD",
  depth_um: "Depth (µm)",
  error: "Error",
  order: "Order",
  n_groups: "Groups",
  statistic: "Statistic",
  position: "Place in the order",
};

/** A column's name in words, with its unit: "Typical diameter (µm)", "Condition"; a share's "(%)" only
    where its cells are shown in % (`percent`, the tables), not where a measure is chosen. */
export function columnLabel(name: string, tool: AnalysisId | null, percent = true): string {
  if (Object.hasOwn(COLUMN_WORDS, name)) return COLUMN_WORDS[name]!;
  const info = metricInfo(name, tool);
  if (info.format === "percent") return percent ? `${info.label} (%)` : info.label;
  return info.format === "number" ? labelWithUnit(info.label, info.unit) : info.label;
}

/** The pickers' names for a table's columns: each column the dictionary knows, in words ("group" → "Condition"); any other keeps its own name. */
export function pickerLabels(columns: readonly string[], tool: AnalysisId | null): Record<string, string> {
  const known = (c: string) => Object.hasOwn(COLUMN_WORDS, c) || metricInfo(c, tool).help !== "";
  return Object.fromEntries(columns.filter(known).map((c) => [c, columnLabel(c, tool, false)]));
}

const MINUS = "−";

/** A stack's role in a run's tables, in words: a sample the tests count, or an extra field drawn beside them. */
export const ROLE_WORDS: Record<string, string> = { primary: "Sample", aux: "Extra field" };

/** A correction as the commands write it, in words: the en dash in Benjamini–Hochberg, "1 measure" not "1 metrics". */
export const correctionText = (v: string) =>
  v.replace("Benjamini-Hochberg", "Benjamini–Hochberg").replace(/across (\d+) metrics?/, (_, n: string) => `across ${n} measure${n === "1" ? "" : "s"}`);

/** A cell for display: p and q to two significant figures, δ signed, a measure's name in words, true minus signs. */
export function cellText(v: Scalar | undefined, column: Column, tool: AnalysisId | null): string {
  const n = typeof v === "number" && Number.isFinite(v) ? v : null;
  if (n !== null && ["p", "q", "p_value", "q_value"].includes(column.name)) return statText(n);
  if (n !== null && column.name === "cliffs_delta") return deltaText(n);
  if (column.name === "metric" && typeof v === "string" && v) return metricInfo(v, tool).label;
  if (column.name === "correction" && typeof v === "string") return correctionText(v);
  if (column.name === "role" && typeof v === "string") return ROLE_WORDS[v] ?? v;
  // a share in the dictionary's unit, %, as the board shows it (the file keeps the fraction)
  if (n !== null && !Object.hasOwn(COLUMN_WORDS, column.name) && metricInfo(column.name, tool).format === "percent") return formatNumber(n * 100).replace(/^-/, MINUS);
  const text = formatCell(v, column);
  return column.type === "number" ? text.replace(/^-/, MINUS) : text;
}

/** The columns with no value in any row (e.g. a window column of a run without windows). */
export const emptyColumns = (columns: readonly Column[], rows: readonly Scalar[][]): Set<number> =>
  new Set(columns.filter((c) => rows.every((r) => r[c.index] === null || r[c.index] === undefined || r[c.index] === "")).map((c) => c.index));

/** A run file in words: "Per stack", "Run settings"; the file name when it is none of these. */
export function fileLabel(name: string): string {
  if (name === RUN_RECORD) return "Run settings";
  const rules: [RegExp, string][] = [
    [/^depth_profiles_long\.csv$/, "Depth profile per stack"],
    [/^group_depth_summary\.csv$/, "Depth profile per condition"],
    [/_per_domain\.csv$/, "Per structure"],
    [/^objects\.csv$/, "Per object"],
    [/(_per_stack|^per_file|_per_sample)\.csv$/, "Per stack"],
    [/_group_summary\.csv$/, "Per condition"],
    [/(depth_partition|_profiles?|_depth_profile)\.csv$/, "Depth profile"],
    [/^(contrasts|pvalues)\.csv$/, "Comparisons"],
  ];
  return rules.find(([re]) => re.test(name))?.[1] ?? name;
}

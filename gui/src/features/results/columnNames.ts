// The run's files and table columns in words: "Per stack (CSV)" for domains_per_stack.csv,
// "Share of gel volume" for volume_fraction, "Cliff's δ" for cliffs_delta. The raw names
// stay in the files and show on hover; only what the screen prints changes.

import type { AnalysisId, Scalar } from "@/api/types";
import { metricInfo } from "@/lib/metrics";
import { deltaText, statText } from "./board/words";
import { formatCell, type Column } from "./tableModel";

/** Columns of the run's tables that are not measures. */
const COLUMN_WORDS: Record<string, string> = {
  group: "Condition",
  stack: "Stack",
  file: "File",
  role: "Role",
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
};

/** A column's name in words, with its unit: "Typical diameter (µm)", "Condition". */
export function columnLabel(name: string, tool: AnalysisId | null): string {
  if (Object.hasOwn(COLUMN_WORDS, name)) return COLUMN_WORDS[name]!;
  const info = metricInfo(name, tool);
  return info.format === "number" && info.unit ? `${info.label} (${info.unit})` : info.label;
}

const MINUS = "−";

/** A cell for display: p and q to two significant figures, δ signed, a measure's name in words, true minus signs. */
export function cellText(v: Scalar | undefined, column: Column, tool: AnalysisId | null): string {
  const n = typeof v === "number" && Number.isFinite(v) ? v : null;
  if (n !== null && ["p", "q", "p_value", "q_value"].includes(column.name)) return statText(n);
  if (n !== null && column.name === "cliffs_delta") return deltaText(n);
  if (column.name === "metric" && typeof v === "string" && v) return metricInfo(v, tool).label;
  const text = formatCell(v, column);
  return column.type === "number" ? text.replace(/^-/, MINUS) : text;
}

/** The columns with no value in any row (e.g. a window column of a run without windows). */
export const emptyColumns = (columns: readonly Column[], rows: readonly Scalar[][]): Set<number> =>
  new Set(columns.filter((c) => rows.every((r) => r[c.index] === null || r[c.index] === undefined || r[c.index] === "")).map((c) => c.index));

/** A run file in words: "Per stack (CSV)", "Run settings (JSON)"; the file name when it is none of these. */
export function fileLabel(name: string): string {
  if (name === "run_config.json") return "Run settings (JSON)";
  const rules: [RegExp, string][] = [
    [/_per_domain\.csv$/, "Per structure (CSV)"],
    [/^objects\.csv$/, "Per object (CSV)"],
    [/(_per_stack|^per_file|_per_sample)\.csv$/, "Per stack (CSV)"],
    [/_group_summary\.csv$/, "Per condition (CSV)"],
    [/(depth_partition|_profiles?|_depth_profile)\.csv$/, "Depth profile (CSV)"],
    [/^(contrasts|pvalues)\.csv$/, "Comparisons (CSV)"],
  ];
  return rules.find(([re]) => re.test(name))?.[1] ?? name;
}

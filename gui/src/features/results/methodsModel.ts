// What the method commands wrote, read for their Results views: agreement between two
// methods (agreement.csv, agreement_points.csv), a segmentation scored against a ground
// truth (validation.csv, validation_ap.csv) and a trend across ordered groups
// (trend.csv, trend_means.csv). Pure functions; every number is the table's own.

import type { AnalysisId, Scalar, Table } from "@/api/types";
import { asFinite, fmtNumber } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import type { ScatterGroup } from "./chartModel";
import type { DotRow } from "./DotChart";
import { fmtP } from "./ContrastsTable";

/** A number as `fmtNumber` gives it, with the real minus: "−0.079". */
export const signed = (v: number | null | undefined): string => fmtNumber(v).replace(/^-/, "−");

const col = (t: Table, name: string) => t.columns.indexOf(name);
const num = (t: Table, r: Scalar[], name: string) => (col(t, name) < 0 ? null : asFinite(r[col(t, name)]));
const str = (t: Table, r: Scalar[], name: string) => {
  const v = col(t, name) < 0 ? null : r[col(t, name)];
  return v === null || v === undefined ? "" : String(v);
};

/** An estimate with its confidence interval. */
export interface Estimate {
  value: number | null;
  low: number | null;
  high: number | null;
}

const estimate = (t: Table, r: Scalar[], name: string): Estimate => ({ value: num(t, r, name), low: num(t, r, `${name}_ci_low`), high: num(t, r, `${name}_ci_high`) });

/** One row of agreement.csv: a subset of the samples and its agreement statistics. */
export interface Agreement {
  subset: string;
  a: string;
  b: string;
  n: number | null;
  bias: Estimate;
  lower: Estimate;
  upper: Estimate;
  ccc: Estimate;
  icc: Estimate;
  pearson: number | null;
  spearman: number | null;
}

export function agreementRows(t: Table): Agreement[] {
  return t.rows.map((r) => ({
    subset: str(t, r, "subset"),
    a: str(t, r, "method_a"),
    b: str(t, r, "method_b"),
    n: num(t, r, "n"),
    bias: estimate(t, r, "bias"),
    lower: estimate(t, r, "loa_lower"),
    upper: estimate(t, r, "loa_upper"),
    ccc: estimate(t, r, "ccc"),
    icc: estimate(t, r, "icc"),
    pearson: num(t, r, "pearson"),
    spearman: num(t, r, "spearman"),
  }));
}

/** Each subset's bias, its 95% limits of agreement drawn as the whisker (not a confidence interval). */
export function biasRows(rows: readonly Agreement[]): DotRow[] {
  return rows.map((r) => {
    const { value } = r.bias;
    const [low, high] = [r.lower.value, r.upper.value];
    const limits = low !== null && high !== null ? `limits ${signed(low)} to ${signed(high)}` : "too few samples for limits";
    return { key: `bias-${r.subset}`, label: r.subset, value, low, high, note: value === null ? "too few samples" : `bias ${signed(value)}, ${limits}` };
  });
}

/** Pearson's r and Spearman's ρ of each subset, two rows each. */
export function correlationRows(rows: readonly Agreement[]): DotRow[] {
  return rows.flatMap((r) =>
    ([["Pearson r", r.pearson], ["Spearman ρ", r.spearman]] as const).map(([sub, value]) => ({
      key: `${sub}-${r.subset}`,
      label: r.subset,
      sub,
      value,
      note: value === null ? "too few samples" : signed(value),
    })),
  );
}

/** "0.12 (0.03 to 0.21)": an estimate and its interval in words. */
export function estimateText(e: Estimate): string {
  if (e.value === null) return "—";
  const ci = e.low !== null && e.high !== null ? ` (${signed(e.low)} to ${signed(e.high)})` : "";
  return `${signed(e.value)}${ci}`;
}

/** agreement_points.csv as one scatter group per subset: x the mean of the two methods, y their difference. */
export function blandAltmanGroups(t: Table): ScatterGroup[] {
  const names: string[] = [];
  for (const r of t.rows) if (!names.includes(str(t, r, "subset"))) names.push(str(t, r, "subset"));
  return names.map((name, series) => ({
    name,
    series,
    points: t.rows.flatMap((r, i) => {
      const x = num(t, r, "mean");
      const y = num(t, r, "difference");
      return str(t, r, "subset") === name && x !== null && y !== null ? [{ x, y, label: `Sample ${i + 1}` }] : [];
    }),
  }));
}

/** CCC or ICC per subset as dot-chart rows, each with its interval. */
export function concordanceRows(rows: readonly Agreement[], which: "ccc" | "icc"): DotRow[] {
  return rows.map((r) => ({
    key: `${which}-${r.subset}`,
    label: r.subset,
    value: r[which].value,
    low: r[which].low,
    high: r[which].high,
    note: r[which].value === null ? "too few samples" : estimateText(r[which]),
  }));
}

/** The scores of validation.csv, each a share from 0 to 1, in reading order. */
const SCORES: { column: string; label: string }[] = [
  { column: "dice", label: "Dice (foreground overlap)" },
  { column: "f1", label: "F1 (objects found)" },
  { column: "precision", label: "Precision" },
  { column: "recall", label: "Recall" },
  { column: "mean_iou", label: "Mean IoU of matches" },
  { column: "mAP", label: "Mean average precision" },
];

export function scoreRows(t: Table): DotRow[] {
  const r = t.rows[0];
  if (!r) return [];
  return SCORES.map((s) => {
    const value = num(t, r, s.column);
    return { key: s.column, label: s.label, value, note: value === null ? "not measured" : signed(value) };
  });
}

/** The object counts of validation.csv: matched, missed and extra objects. */
export function objectCounts(t: Table): { tp: number | null; fp: number | null; fn: number | null; iou: number | null } {
  const r = t.rows[0] ?? [];
  return { tp: num(t, r, "tp"), fp: num(t, r, "fp"), fn: num(t, r, "fn"), iou: num(t, r, "iou_threshold") };
}

/** validation_ap.csv: average precision at each overlap threshold. */
export function apRows(t: Table): DotRow[] {
  return t.rows.map((r, i) => {
    const iou = num(t, r, "iou_threshold");
    const value = num(t, r, "ap");
    return { key: `ap-${i}`, label: `IoU ${iou === null ? "—" : iou.toFixed(2)}`, value, note: value === null ? "—" : signed(value) };
  });
}

/** One measure's trend: Spearman's ρ and the Jonckheere-Terpstra test over the ordered groups. */
export interface Trend {
  metric: string;
  order: string;
  n: number | null;
  rho: number | null;
  rhoP: number | null;
  rhoQ: number | null;
  j: number | null;
  z: number | null;
  jtP: number | null;
  jtQ: number | null;
  reason: string;
}

/** trend.csv (two rows per measure, one per test) as one trend per measure. */
export function trends(t: Table): Trend[] {
  const out = new Map<string, Trend>();
  for (const r of t.rows) {
    const metric = str(t, r, "metric");
    const prev = out.get(metric) ?? { metric, order: str(t, r, "order"), n: num(t, r, "n"), rho: null, rhoP: null, rhoQ: null, j: null, z: null, jtP: null, jtQ: null, reason: str(t, r, "reason") };
    const spearman = str(t, r, "test").startsWith("Spearman");
    const stat = num(t, r, "statistic");
    const [p, q] = [num(t, r, "p"), num(t, r, "q")];
    out.set(metric, spearman ? { ...prev, rho: stat, rhoP: p, rhoQ: q } : { ...prev, j: stat, z: num(t, r, "z"), jtP: p, jtQ: q });
  }
  return [...out.values()];
}

/** "ρ 0.91, p 0.0001; J 120 (z 3.2), p 0.001; n 20" for a trend. */
export function trendText(tr: Trend): string {
  if (tr.rhoP === null && tr.jtP === null) return tr.reason ? `Not tested: ${tr.reason}` : "Not tested";
  const rho = `Spearman ρ ${signed(tr.rho)}, p ${fmtP(tr.rhoP)}`;
  const jt = `Jonckheere-Terpstra J ${signed(tr.j)} (z ${signed(tr.z)}), p ${fmtP(tr.jtP)}`;
  return `${rho}; ${jt}; n ${tr.n ?? "—"}`;
}

/** trend_means.csv: per measure, each group's mean ± SEM in its order. */
export function trendMeans(t: Table): { metric: string; rows: DotRow[] }[] {
  const out = new Map<string, DotRow[]>();
  for (const r of [...t.rows].sort((x, y) => (num(t, x, "position") ?? 0) - (num(t, y, "position") ?? 0))) {
    const metric = str(t, r, "metric");
    const mean = num(t, r, "mean");
    const sem = num(t, r, "sem");
    const row: DotRow = {
      key: `${metric}-${str(t, r, "group")}`,
      label: `${num(t, r, "position") ?? ""}. ${str(t, r, "group")}`,
      series: out.get(metric)?.length ?? 0,
      value: mean,
      low: mean !== null && sem !== null ? mean - sem : null,
      high: mean !== null && sem !== null ? mean + sem : null,
      note: mean === null ? "no values" : `n ${num(t, r, "n") ?? "—"}`,
    };
    out.set(metric, [...(out.get(metric) ?? []), row]);
  }
  return [...out].map(([metric, rows]) => ({ metric, rows }));
}

/** A measure's axis title, with its unit. */
export const metricAxis = (metric: string, tool: AnalysisId | null = null) => {
  const info = metricInfo(metric, tool);
  return { title: info.unit && info.format === "number" ? `${info.label} (${info.unit})` : info.label, format: info.format };
};

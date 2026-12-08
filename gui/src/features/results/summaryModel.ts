// What a run's Summary shows, per analysis, and the reshaping of its CSVs into
// chart data: per-sample strips, group depth profiles and the contrasts.

import type { RunFile, Scalar, Table } from "@/api/types";

export type Tool = "domains" | "depth" | "viability" | "quant3d" | "quant2d";
export type ValueFormat = "number" | "percent" | "fold";

export interface MetricSpec {
  column: string;
  label: string;
  unit?: string;
  format: ValueFormat;
  /** What the metric means, in a sentence a biologist would use. */
  help: string;
}

export interface SummarySpec {
  perSample: string;
  groupColumn: string;
  labelColumn: string;
  metrics: MetricSpec[];
  /** Depth: the group mean ± SEM profile table. */
  profiles?: string;
}

const SPECS: Record<Tool, SummarySpec> = {
  domains: {
    perSample: "domains_per_stack.csv",
    groupColumn: "group",
    labelColumn: "stack",
    metrics: [
      { column: "density_per_mm3", label: "Domains per mm³", format: "number", help: "Domains counted per cubic millimetre of usable gel." },
      { column: "volume_fraction", label: "Volume in domains", format: "percent", help: "Share of the usable volume inside domains." },
      { column: "median_eq_diameter_um", label: "Median domain diameter", unit: "µm", format: "number", help: "Equivalent-sphere diameter of the typical domain." },
      { column: "median_enrichment", label: "Median enrichment", format: "fold", help: "Tracer inside a domain relative to the gel just around it." },
    ],
  },
  depth: {
    perSample: "auc_per_stack.csv",
    groupColumn: "group",
    labelColumn: "stack",
    profiles: "group_depth_summary.csv",
    metrics: [
      { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "Depth at which the signal falls to 1/e (37 %) of its surface value, from an exponential fit. Missing where the fit was not accepted." },
    ],
  },
  viability: {
    perSample: "viability_per_stack.csv",
    groupColumn: "group",
    labelColumn: "stack",
    metrics: [
      { column: "viability_area", label: "Viability (by area)", format: "percent", help: "Live area as a share of live plus dead area on the projection." },
      { column: "live_cov_frac", label: "Live coverage", format: "percent", help: "Share of the projected field covered by live signal." },
      { column: "live_density_permm2", label: "Live cells per mm²", format: "number", help: "Live cells counted per square millimetre of field." },
    ],
  },
  quant3d: {
    perSample: "per_file.csv",
    groupColumn: "condition",
    labelColumn: "file",
    metrics: [
      { column: "volume_fraction", label: "Volume fraction", format: "percent", help: "Share of the volume segmented as structure." },
      { column: "n_components", label: "Separate pieces", format: "number", help: "Connected structures found in the stack." },
      { column: "largest_component_fraction", label: "In the largest piece", format: "percent", help: "Share of the structure belonging to its largest connected piece." },
      { column: "total_length_um", label: "Skeleton length", unit: "µm", format: "number", help: "Total centre-line length of the network." },
      { column: "coverage_tile_cv", label: "Coverage unevenness (CV)", format: "number", help: "Variation of coverage between tiles; higher is patchier." },
    ],
  },
  quant2d: {
    perSample: "per_file.csv",
    groupColumn: "condition",
    labelColumn: "file",
    metrics: [
      { column: "area_fraction", label: "Area fraction", format: "percent", help: "Share of the image segmented as structure." },
      { column: "n_components", label: "Separate pieces", format: "number", help: "Connected structures found in the image." },
      { column: "mean_cluster_area_um2", label: "Mean cluster area", unit: "µm²", format: "number", help: "Average area of one cluster." },
      { column: "coverage_tile_cv", label: "Coverage unevenness (CV)", format: "number", help: "Variation of coverage between tiles; higher is patchier." },
    ],
  },
};

export const isTool = (t: unknown): t is Tool => typeof t === "string" && t in SPECS;

export const summarySpec = (tool: Tool): SummarySpec => SPECS[tool];

/** "0_100um" → "0–100 µm"; "full" → "full depth". */
export function windowLabel(window: string): string {
  if (window === "full") return "full depth";
  const m = /^(\d+(?:\.\d+)?)_(\d+(?:\.\d+)?)um$/.exec(window);
  return m ? `${m[1]}–${m[2]} µm` : window.replace(/_/g, " ");
}

/** Depth: one normalised-AUC metric per window found in the table, then λ. */
export function depthMetrics(columns: readonly string[]): MetricSpec[] {
  const windows = columns.filter((c) => c.startsWith("auc_normalized_")).map((c) => c.slice("auc_normalized_".length));
  return [
    ...windows.map<MetricSpec>((w) => ({
      column: `auc_normalized_${w}`,
      label: `Normalised AUC, ${windowLabel(w)}`,
      unit: "µm",
      format: "number",
      help: "Area under the surface-normalised profile over this depth window: how much probe got in, relative to the surface.",
    })),
    ...SPECS.depth.metrics,
  ];
}

/** The metrics of a run present in its per-sample table. */
export function metricsFor(tool: Tool, columns: readonly string[]): MetricSpec[] {
  const list = tool === "depth" ? depthMetrics(columns) : SPECS[tool].metrics;
  return list.filter((m) => columns.includes(m.column));
}

/** Decimals that tell evenly spaced axis ticks apart (step 0.02 → 2; `scale` 100 for percent). */
export function tickDecimals(ticks: readonly number[], scale = 1): number {
  if (ticks.length < 2) return 0;
  const step = Math.abs(ticks[1]! - ticks[0]!) * scale;
  if (step === 0 || step >= 1) return 0;
  return Math.min(6, Math.ceil(-Math.log10(step) - 1e-9));
}

/** An axis tick in a metric's format at a fixed number of decimals. */
export function formatTick(v: number, format: ValueFormat, decimals: number): string {
  const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (format === "percent") return `${nf.format(v * 100)} %`;
  if (format === "fold") return `${nf.format(v)}×`;
  return nf.format(v);
}

/** A run file by its name relative to the run folder. */
export const fileNamed = (files: readonly RunFile[], name: string) => files.find((f) => f.name === name) ?? null;

// --- per-sample strips -----------------------------------------------------------

export interface StripPoint {
  label: string;
  value: number;
  aux: boolean;
}

export interface StripGroup {
  name: string;
  /** Index into the condition colours (manifest order, so colour follows the condition). */
  series: number;
  points: StripPoint[];
  /** Mean of the primary samples (null when none has a value). */
  mean: number | null;
  /** Primary samples with a value. */
  n: number;
  /** Primary samples in the condition, with or without a value. */
  nPrimary: number;
  nAux: number;
  /** Samples whose value is missing (failed fit, no domains…). */
  missing: number;
}

const col = (table: Table, name: string) => table.columns.indexOf(name);
const num = (v: Scalar | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Group names in the order they first appear, after any given order (the manifest's). */
export function groupOrder(names: readonly string[], preferred: readonly string[] = []): string[] {
  const out = preferred.filter((p) => names.includes(p));
  for (const n of names) if (!out.includes(n)) out.push(n);
  return out;
}

/** One metric of a per-sample table as strips per condition. */
export function stripGroups(table: Table, spec: Pick<SummarySpec, "groupColumn" | "labelColumn">, metric: string, order: readonly string[] = []): StripGroup[] {
  const gi = col(table, spec.groupColumn);
  const li = col(table, spec.labelColumn);
  const mi = col(table, metric);
  const ri = col(table, "role");
  if (gi < 0 || mi < 0) return [];
  const names = groupOrder(
    table.rows.map((r) => String(r[gi] ?? "")),
    order,
  );
  return names.map((name, series) => {
    const rows = table.rows.filter((r) => String(r[gi] ?? "") === name);
    const points: StripPoint[] = [];
    let missing = 0;
    for (const r of rows) {
      const value = num(r[mi]);
      if (value === null) missing += 1;
      else points.push({ label: String(li >= 0 ? (r[li] ?? "") : ""), value, aux: ri >= 0 && r[ri] === "aux" });
    }
    const primary = points.filter((p) => !p.aux);
    return {
      name,
      series,
      points,
      mean: primary.length ? primary.reduce((a, p) => a + p.value, 0) / primary.length : null,
      n: primary.length,
      nPrimary: rows.filter((r) => !(ri >= 0 && r[ri] === "aux")).length,
      nAux: points.length - primary.length,
      missing,
    };
  });
}

/**
 * Deterministic horizontal offsets (px) that keep every dot of a strip visible.
 * `ys` are the dots' pixel heights, in sample order. Each sample, in index order,
 * takes the nearest free slot to the centre line, trying the side its index picks
 * first (even right, odd left), so the same data always draws the same way. Offsets
 * stay within ±`maxOffset` (the condition's band); when the band is full a dot takes
 * the slot that overlaps least.
 */
export function jitter(ys: readonly number[], radius: number, maxOffset: number): number[] {
  const clear = 2 * radius + 1; // centre distance at which two dots no longer touch
  const step = Math.max(1, radius);
  const slots = Math.max(0, Math.floor(maxOffset / step));
  const placed: { x: number; y: number }[] = [];
  return ys.map((y, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const candidates = [0];
    for (let k = 1; k <= slots; k++) candidates.push(side * k * step, -side * k * step);
    let best = 0;
    let bestGap = -Infinity;
    for (const x of candidates) {
      const gap = placed.reduce((g, p) => Math.min(g, Math.hypot(p.x - x, p.y - y)), Infinity);
      if (gap > bestGap) {
        best = x;
        bestGap = gap;
      }
      if (gap >= clear) break;
    }
    placed.push({ x: best, y });
    return best;
  });
}

/** The fewest primary samples any condition has (drives the small-n caveat). */
export const smallestN = (groups: readonly StripGroup[]) =>
  groups.length ? Math.min(...groups.map((g) => g.nPrimary)) : 0;

// --- depth profiles ---------------------------------------------------------------

export type ProfileMeasure = "normalized" | "bg_subtracted";

export interface ProfileSeries {
  name: string;
  series: number;
  n: number;
  points: { depth: number; mean: number; sem: number | null }[];
}

/** group_depth_summary.csv as one mean ± SEM series per condition. */
export function profileSeries(table: Table, measure: ProfileMeasure, order: readonly string[] = []): ProfileSeries[] {
  const gi = col(table, "group");
  const di = col(table, "depth_um");
  const mi = col(table, `${measure}_mean`);
  const si = col(table, `${measure}_sem`);
  const ni = col(table, "n_primary_stacks");
  if (gi < 0 || di < 0 || mi < 0) return [];
  const names = groupOrder(
    table.rows.map((r) => String(r[gi] ?? "")),
    order,
  );
  return names.map((name, series) => {
    const rows = table.rows.filter((r) => String(r[gi] ?? "") === name);
    const points = rows
      .map((r) => ({ depth: num(r[di]), mean: num(r[mi]), sem: si >= 0 ? num(r[si]) : null }))
      .filter((p): p is { depth: number; mean: number; sem: number | null } => p.depth !== null && p.mean !== null)
      .sort((a, b) => a.depth - b.depth);
    const n = ni >= 0 ? (num(rows[0]?.[ni]) ?? 0) : 0;
    return { name, series, n, points };
  });
}

/** The point of each series nearest a depth (crosshair read-out). */
export function nearestPoints(series: readonly ProfileSeries[], depth: number) {
  return series.map((s) => {
    let best = s.points[0] ?? null;
    for (const p of s.points) if (best && Math.abs(p.depth - depth) < Math.abs(best.depth - depth)) best = p;
    return { name: s.name, series: s.series, point: best };
  });
}

// --- contrasts ---------------------------------------------------------------------

export interface Contrast {
  metric: string;
  window: string;
  a: string;
  b: string;
  nA: number | null;
  nB: number | null;
  p: number | null;
  q: number | null;
  delta: number | null;
  test: string;
  correction: string;
  /** Why the test was not computed (e.g. "n<2"). */
  reason: string;
}

/** contrasts.csv rows (header-only files give none). */
export function parseContrasts(table: Table): Contrast[] {
  const at = (r: Scalar[], name: string) => {
    const i = col(table, name);
    return i < 0 ? null : (r[i] ?? null);
  };
  const str = (v: Scalar | null) => (v === null ? "" : String(v));
  return table.rows.map((r) => ({
    metric: str(at(r, "metric")),
    window: str(at(r, "window")),
    a: str(at(r, "group_a")),
    b: str(at(r, "group_b")),
    nA: num(at(r, "n_a") ?? undefined),
    nB: num(at(r, "n_b") ?? undefined),
    p: num(at(r, "p") ?? undefined),
    q: num(at(r, "q") ?? undefined),
    delta: num(at(r, "cliffs_delta") ?? undefined),
    test: str(at(r, "test")),
    correction: str(at(r, "correction")),
    reason: str(at(r, "reason")),
  }));
}

/** Cliff's δ in words (Romano et al. thresholds), naming the condition that tends higher. */
export function deltaWords(delta: number | null, a: string, b: string): string {
  if (delta === null) return "not computed";
  const m = Math.abs(delta);
  if (m < 0.147) return "no clear tendency";
  const size = m < 0.33 ? "small" : m < 0.474 ? "medium" : "large";
  return `${delta > 0 ? a : b} tends higher (${size})`;
}

const choose = (n: number, k: number) => {
  let r = 1;
  for (let i = 1; i <= k; i += 1) r = (r * (n - k + i)) / i;
  return r;
};

/**
 * The smallest two-sided p an exact Mann-Whitney test can give for these group
 * sizes (both groups fully separated): 2 / C(nA + nB, nA). With 3 vs 3 it is 0.10.
 */
export function minimumP(nA: number, nB: number): number {
  if (nA < 1 || nB < 1) return 1;
  return Math.min(1, 2 / choose(nA + nB, nA));
}

/** Contrast metric names in words ("auc_normalized" + "0_100um" → "Normalised AUC, 0–100 µm"). */
export function contrastLabel(c: Pick<Contrast, "metric" | "window">, metrics: readonly MetricSpec[]): string {
  const direct = metrics.find((m) => m.column === c.metric || (c.window && m.column === `${c.metric}_${c.window}`));
  if (direct) return direct.label;
  const base = c.metric.replace(/_/g, " ");
  const text = base.charAt(0).toUpperCase() + base.slice(1);
  return c.window ? `${text}, ${windowLabel(c.window)}` : text;
}

// What a run's Summary shows, per analysis, and the reshaping of its CSVs into
// chart data: per-sample strips, group depth profiles and the contrasts.

import { type Analysis, type AnalysisId, ROLE, type RunFile, type Scalar, type Table } from "@/api/types";
import { ANALYSES, type SummarySpec, usualMeasures } from "@/lib/analyses";
import { conditionSeries } from "@/lib/color";
import { asFinite, isClear, realMinus } from "@/lib/format";
import { columnMetric, DEPTH_ONLY, labelWithUnit, metricInfo, shownUnits, twinShownInstead, windowedLabel, type MetricInfo, type ValueFormat } from "@/lib/metrics";
import { windowTitle } from "@/lib/windows";
import { ALPHA } from "@/lib/copy";
import { naturalCompare } from "@/lib/names";
import { col } from "./tableCells";

export type { SummarySpec, ValueFormat };

/** One charted column, in the metric dictionary's words. */
export interface MetricSpec extends Pick<MetricInfo, "label" | "unit" | "format" | "help" | "circular" | "missingWhy" | "digits"> {
  column: string;
}



const spec = (column: string, info: MetricInfo, label = info.label): MetricSpec => ({ column, label, unit: info.unit, format: info.format, help: info.help, circular: info.circular, missingWhy: info.missingWhy, digits: info.digits });

/** The Summary's metrics (the run's tested ones, `usualMeasures`, by the catalog's `analysis`) present in a run's
    per-sample table; a per-window metric once per window found. */
export function metricsFor(tool: AnalysisId, columns: readonly string[], analysis?: Pick<Analysis, "tested_metrics" | "secondary_metrics" | "secondary_built_in">): MetricSpec[] {
  return usualMeasures(tool, analysis).flatMap((column) => {
    // an area whose twin in the other unit is the one shown (`twinShownInstead`) is listed by that twin
    if (twinShownInstead(column, columns)) column = column.endsWith("_um2") ? `${column.slice(0, -"_um2".length)}_px` : `${column.slice(0, -"_px".length)}_um2`;
    const info = metricInfo(column, tool);
    if (!info.perWindow) return columns.includes(column) ? [spec(column, info)] : [];
    return columns.filter((c) => c.startsWith(`${column}_`)).map((c) => spec(c, info, windowedLabel(info, c.slice(column.length + 1))));
  });
}

/** Whether a run's setting was turned on (a choice of "off" is off). */
const turnedOn = (v: unknown) => v !== undefined && v !== null && v !== false && v !== "off" && v !== "";

/**
 * The board's usual measures: the measures of every opt-in setting the run turned on (`optional`, the
 * catalog's columns by setting; e.g. the Gini and the point-pattern statistics) first, those the run wrote,
 * then the analysis's own (`metricsFor`).
 */
/** The columns of the measures the run's settings switched on (`optional`: each opt-in setting's columns) that the table has. */
export const optInColumns = (columns: readonly string[], config: Record<string, unknown> | null | undefined, optional: Record<string, string[]> | undefined): string[] =>
  Object.entries(optional ?? {}).flatMap(([setting, cols]) => (turnedOn(config?.[setting]) ? cols.filter((c) => columns.includes(c)) : []));

export function boardMetrics(tool: AnalysisId, columns: readonly string[], config: Record<string, unknown> | null | undefined, analysis: Pick<Analysis, "tested_metrics" | "secondary_metrics" | "secondary_built_in" | "optional_metrics"> | undefined): MetricSpec[] {
  const optIn = optInColumns(columns, config, analysis?.optional_metrics);
  const own = metricsFor(tool, columns, analysis);
  return [...optIn.filter((c) => !own.some((m) => m.column === c)).map((c) => columnSpec(tool, c)), ...own];
}

/** One per-sample column in the dictionary's words (a per-window column names its window). */
export function columnSpec(tool: AnalysisId | null, column: string): MetricSpec {
  const { info, window } = columnMetric(column, tool);
  return spec(column, info, window ? windowedLabel(info, window) : info.label);
}

/**
 * Every measure a per-sample table holds, in table order: the columns with a number in
 * some row, less the condition, sample and role columns and the dictionary's
 * bookkeeping columns (calibration, yes/no flags).
 */
export function chartableMetrics(tool: AnalysisId, table: Table): MetricSpec[] {
  const { groupColumn, labelColumn } = ANALYSES[tool].summary;
  // every sample a single plane: readouts comparing a stack's 3D segmentation with its 2D shortcuts only repeat the 2D ones
  const zi = table.columns.indexOf("n_z");
  const planar = zi >= 0 && table.rows.length > 0 && table.rows.every((r) => asFinite(r[zi]) === 1);
  return table.columns.flatMap((column, i) => {
    if (column === groupColumn || column === labelColumn || column === "role") return [];
    if (planar && DEPTH_ONLY.has(column)) return [];
    if (!table.rows.some((r) => asFinite(r[i]) !== null)) return [];
    if (columnMetric(column, tool).info.bookkeeping || twinShownInstead(column, table.columns)) return [];
    return [columnSpec(tool, column)];
  });
}

/** Decimals that tell evenly spaced axis ticks apart (step 0.02 → 2; `scale` 100 for percent). */
export function tickDecimals(ticks: readonly number[], scale = 1): number {
  if (ticks.length < 2) return 0;
  const step = Math.abs(ticks[1]! - ticks[0]!) * scale;
  if (step === 0 || step >= 1) return 0;
  return Math.min(6, Math.ceil(-Math.log10(step) - 1e-9));
}

/** An axis tick in a metric's format at a fixed number of decimals, without its unit (the axis title has it once: `withUnit`). */
export function formatTick(v: number, format: ValueFormat, decimals: number): string {
  const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return realMinus(nf.format(format === "percent" ? v * 100 : v));
}

/** An axis title with the unit its ticks leave out: "Viability (%)", "Fold change (×)"; unchanged when it already says it. */
export function withUnit(title: string, format: ValueFormat): string {
  const unit = format === "percent" ? "%" : format === "fold" ? "×" : null;
  // one form of a name with its unit everywhere (`labelWithUnit`): "Viability (by area, %)", never "(by area) (%)"
  return unit ? labelWithUnit(title, unit) : title;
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
  /** A colour the user chose for this condition, used instead of `series` (the control, recoloured). */
  color?: string;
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
  /** Extra fields left out because they stop short of the depth window (window_complete = 0). */
  short?: number;
  /** Primary samples whose value is right-censored, beyond the depths sampled (λ longer than the stack): missing from the mean, but not absent. */
  censoredAbove?: number;
  /** The smallest bound those samples lie beyond (the shallowest such stack's depth), or null. */
  censorBound?: number | null;
  /** The deepest of its censored samples' bounds, when they differ (each sample's own stack depth): the bound is then a range. */
  censorBoundTop?: number | null;
  /** Each censored sample's own bound (its stack's depth; null when the run did not record it), in table order: one arrow each on the charts. */
  censoredBounds?: (number | null)[];
  /** Primary samples with no value because no volume of them could be analysed (usable volume 0). */
  noVolume?: number;
  /** When the run counted a time-lapse's time points as samples: the files those time points are of (the independent samples). */
  files?: number;
}


/** Group names in the order they first appear, after any given order (the manifest's). */
export function groupOrder(names: readonly string[], preferred: readonly string[] = []): string[] {
  const out = preferred.filter((p) => names.includes(p));
  for (const n of names) if (!out.includes(n)) out.push(n);
  return out;
}

/**
 * A row's value of `metric`, or null when it has none or its validity column (the
 * dictionary's `validWhen`, e.g. lambda_fit_ok) is not 1: the run's own summaries and
 * tests leave such a value out, and so does every chart.
 */
function validValue(table: Table, metric: string, mi = col(table, metric)): (r: Scalar[]) => number | null {
  const vi = (() => {
    const valid = columnMetric(metric).info.validWhen;
    return valid ? col(table, valid) : -1;
  })();
  return (r) => (vi >= 0 && asFinite(r[vi]) !== 1 ? null : asFinite(r[mi]));
}

/** One metric of a per-sample table as strips per condition; the control, when named, in its grey. */
export function stripGroups(
  table: Table,
  spec: Pick<SummarySpec, "groupColumn" | "labelColumn">,
  metric: string,
  order: readonly string[] = [],
  control: string | null = null,
): StripGroup[] {
  const gi = col(table, spec.groupColumn);
  const li = col(table, spec.labelColumn);
  const mi = col(table, metric);
  const ri = col(table, "role");
  if (gi < 0 || mi < 0) return [];
  const valueOf = validValue(table, metric, mi);
  // a depth window's AUC of an extra field that stops short of the window covers less depth than the others: not drawn
  const window = columnMetric(metric).window;
  const ci = window === null ? -1 : col(table, `window_complete_${window}`);
  const isAux = (r: Scalar[]) => ri >= 0 && r[ri] === ROLE.aux;
  const isShort = (r: Scalar[]) => ci >= 0 && isAux(r) && asFinite(r[ci]) === 0;
  const censor = columnMetric(metric).info.censored;
  const [ai, bi] = censor ? [col(table, censor.above), col(table, censor.bound)] : [-1, -1];
  // a sample with no usable volume has no value for any per-volume measure: said as that, not "no value"
  const ui = col(table, "usable_volume_mm3");
  const names = groupOrder(
    table.rows.map((r) => String(r[gi] ?? "")),
    order,
  );
  const colours = conditionSeries(names, control, order);
  return names.map((name, i) => {
    const series = colours[i]!;
    const all = table.rows.filter((r) => String(r[gi] ?? "") === name);
    const rows = all.filter((r) => !isShort(r));
    const points: StripPoint[] = [];
    let missing = 0;
    for (const r of rows) {
      const value = valueOf(r);
      if (value === null) missing += 1;
      else points.push({ label: String(li >= 0 ? (r[li] ?? "") : ""), value, aux: isAux(r) });
    }
    const primary = points.filter((p) => !p.aux);
    const censored = ai < 0 ? [] : rows.filter((r) => !isAux(r) && valueOf(r) === null && r[ai] === "above");
    const noVolume = ui < 0 ? 0 : rows.filter((r) => !isAux(r) && valueOf(r) === null && asFinite(r[ui]) === 0).length;
    const each = censored.map((r) => (bi < 0 ? null : asFinite(r[bi])));
    const bounds = each.filter((b): b is number => b !== null);
    return {
      name,
      series,
      points,
      mean: primary.length ? primary.reduce((a, p) => a + p.value, 0) / primary.length : null,
      n: primary.length,
      nPrimary: rows.filter((r) => !isAux(r)).length,
      nAux: points.length - primary.length,
      missing,
      short: all.length - rows.length,
      ...(censored.length ? { censoredAbove: censored.length, censorBound: bounds.length ? Math.min(...bounds) : null, censorBoundTop: bounds.length ? Math.max(...bounds) : null, censoredBounds: each } : {}),
      ...(noVolume ? { noVolume } : {}),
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

/** The mean of some values and its standard error (null with fewer than two values). */
export function meanSem(values: readonly number[]): { mean: number; sem: number | null } {
  const mean = values.reduce((a, v) => a + v, 0) / values.length;
  const sd = values.length > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1)) : null;
  return { mean, sem: sd === null ? null : sd / Math.sqrt(values.length) };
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
  /** Each point's mean ± SEM; `n` the samples behind it, when it can differ from point to point (a sweep's values). */
  points: { depth: number; mean: number; sem: number | null; n?: number }[];
  /** SVG stroke-dasharray: a second cue beside colour (condition of a stack's curve, or compartment). */
  dash?: string;
  /** Its own colour, used instead of `series` (a step of an ordered series, as the board draws it). */
  color?: string;
}

/** Line patterns that tell series apart without colour, by index (solid first). */
export const DASHES = ["", "7 4", "2 3", "9 3 2 3"] as const;
export const dashFor = (i: number) => DASHES[i % DASHES.length]!;

/** The y-axis title of each depth-profile measure (lib/copy, which the profile tables' columns share). */
export { PROFILE_AXES } from "@/lib/copy";

/**
 * A per-depth group table as one mean ± SEM series per condition: `<measure>_mean` and
 * `_sem` against depth_um (group_depth_summary.csv, viability_depth_group.csv), each
 * condition's n from n_primary_stacks or n_stacks.
 */
export function profileSeries(table: Table, measure: string, order: readonly string[] = [], control: string | null = null): ProfileSeries[] {
  const gi = col(table, "group");
  const di = col(table, "depth_um");
  const mi = col(table, `${measure}_mean`);
  const si = col(table, `${measure}_sem`);
  const ni = Math.max(col(table, "n_primary_stacks"), col(table, "n_stacks"));
  if (gi < 0 || di < 0 || mi < 0) return [];
  const names = groupOrder(
    table.rows.map((r) => String(r[gi] ?? "")),
    order,
  );
  const colours = conditionSeries(names, control, order);
  return names.map((name, i) => {
    const series = colours[i]!;
    const rows = table.rows.filter((r) => String(r[gi] ?? "") === name);
    const points = rows
      .map((r) => ({ depth: asFinite(r[di]), mean: asFinite(r[mi]), sem: si >= 0 ? asFinite(r[si]) : null }))
      .filter((p): p is { depth: number; mean: number; sem: number | null } => p.depth !== null && p.mean !== null)
      .sort((a, b) => a.depth - b.depth);
    const n = ni >= 0 ? (asFinite(rows[0]?.[ni]) ?? 0) : 0;
    return { name, series, n, points };
  });
}

/** The point of each series nearest a depth (crosshair read-out). */
export function nearestPoints(series: readonly ProfileSeries[], depth: number) {
  return series.map((s) => {
    let best = s.points[0] ?? null;
    for (const p of s.points) if (best && Math.abs(p.depth - depth) < Math.abs(best.depth - depth)) best = p;
    return { name: s.name, series: s.series, color: s.color, point: best };
  });
}

// --- contrasts ---------------------------------------------------------------------

export interface Contrast {
  /** A test chosen after its run, on the run's own table (a side run): a lead, never called clear. */
  afterRun?: boolean;
  metric: string;
  window: string;
  a: string;
  b: string;
  nA: number | null;
  nB: number | null;
  p: number | null;
  q: number | null;
  delta: number | null;
  /** The Mann-Whitney U, when the table gives it. */
  u?: number | null;
  test: string;
  correction: string;
  /** Why the test was not computed (e.g. "n<2"). */
  reason: string;
  /** The stratum a stratified test ran within, in words ("day 14"). */
  stratum?: string;
  /** The correction family the run put the test in: "secondary" for a measure switched on for the run, tested apart from the main ones ("" or absent: the main family). */
  family?: string;
  /** The column the run tested in this one's place, its values the same in every sample (not tested: `lib/sameValues`). */
  sameAs?: string;
}

/**
 * The tests between conditions (header-only files give none): contrasts.csv rows, or
 * the quant commands' plots/pvalues.csv, which names the same facts condition_a/b,
 * p_value and q_value and has no window.
 */
export function parseContrasts(table: Table): Contrast[] {
  const at = (r: Scalar[], ...names: string[]) => {
    const i = names.map((n) => col(table, n)).find((k) => k >= 0) ?? -1;
    return i < 0 ? null : (r[i] ?? null);
  };
  const str = (v: Scalar | null) => (v === null ? "" : String(v));
  return table.rows.map((r) => ({
    metric: str(at(r, "metric")),
    window: str(at(r, "window")),
    a: str(at(r, "group_a", "condition_a")),
    b: str(at(r, "group_b", "condition_b")),
    nA: asFinite(at(r, "n_a") ?? undefined),
    nB: asFinite(at(r, "n_b") ?? undefined),
    p: asFinite(at(r, "p", "p_value") ?? undefined),
    q: asFinite(at(r, "q", "q_value") ?? undefined),
    delta: asFinite(at(r, "cliffs_delta") ?? undefined),
    u: asFinite(at(r, "U") ?? undefined),
    test: str(at(r, "test")),
    correction: str(at(r, "correction")),
    reason: str(at(r, "reason")),
    family: str(at(r, "family")),
  }));
}

/** Whether `x` is the control side of a pair with `y`: the control, else earlier in `order`, else in natural order. */
export function controlSide(order: readonly string[], control: string | null): (x: string, y: string) => boolean {
  const rank = (name: string) => (name === control ? -1 : order.includes(name) ? order.indexOf(name) : null);
  return (x, y) => {
    const [rx, ry] = [rank(x), rank(y)];
    return rx !== null && ry !== null ? rx < ry : naturalCompare(x, y) < 0;
  };
}

/**
 * Each test read treated against control: the control (else the condition earlier in `order`,
 * else in natural order) second, so δ > 0 means the first-named condition tends higher. A pair
 * the run wrote the other way round is swapped with its δ negated; U is the smaller of the
 * pair's two, the textbook value, which reads the same either way round.
 */
export function orientContrasts(tests: readonly Contrast[], order: readonly string[] = [], control: string | null = null): Contrast[] {
  const before = controlSide(order, control);
  return tests.map((t) => {
    const nn = t.nA !== null && t.nB !== null ? t.nA * t.nB : null;
    const u = t.u === undefined || t.u === null || nn === null ? t.u : Math.min(t.u, nn - t.u);
    if (!before(t.a, t.b)) return { ...t, u };
    return { ...t, a: t.b, b: t.a, nA: t.nB, nB: t.nA, delta: t.delta === null ? null : -t.delta || 0, u };
  });
}

export interface Failure {
  file: string;
  condition: string;
  error: string;
}

/** A failure's reason in words: without the Python error type, and without the file's name, which its row shows. */
function reasonOf(error: string, file: string): string {
  const words = error.replace(/^\w*(Error|Exception): /, "");
  return file && words.startsWith(`${file}: `) ? words.slice(file.length + 2) : words;
}

/** failures.csv: the files a run could not measure, and why. */
export function parseFailures(table: Table): Failure[] {
  const [fi, ci, ei] = ["file", "condition", "error"].map((n) => col(table, n));
  const at = (r: Scalar[], i: number) => (i < 0 || r[i] === null || r[i] === undefined ? "" : String(r[i]));
  return table.rows.map((r) => ({ file: at(r, fi!), condition: at(r, ci!), error: reasonOf(at(r, ei!), at(r, fi!)) }));
}

/** Where |δ| turns small, medium and large (Romano et al. 2006). */
export const DELTA_THRESHOLDS = [0.147, 0.33, 0.474] as const;
type DeltaSize = "negligible" | "small" | "medium" | "large";

/** The size of a Cliff's δ in words, by its absolute value. */
export function deltaSize(delta: number): DeltaSize {
  const m = Math.abs(delta);
  const [small, medium, large] = DELTA_THRESHOLDS;
  return m < small ? "negligible" : m < medium ? "small" : m < large ? "medium" : "large";
}

/** Cliff's δ in words (Romano et al. thresholds), naming the condition that tends higher; with its test's `q` below 0.05,
    a clear difference, as the board says it (never "tends" then). */
export function deltaWords(delta: number | null, a: string, b: string, q: number | null = null, afterRun = false): string {
  if (delta === null) return "not computed";
  const size = deltaSize(delta);
  const higher = delta > 0 ? a : b;
  // a test chosen after seeing a run's results is a lead, not a finding: never called clear
  if (isClear(q) && delta !== 0) return afterRun ? `${higher} higher (${size}), q below ${ALPHA} in a test chosen after the run` : `${higher} higher (${size}), a clear difference`;
  return size === "negligible" ? "no clear tendency" : `${higher} tends higher (${size})`;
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
export function contrastLabel(c: Pick<Contrast, "metric" | "window" | "stratum">, metrics: readonly MetricSpec[]): string {
  const within = c.stratum ? ` · ${c.stratum}` : "";
  const direct = metrics.find((m) => m.column === c.metric || (c.window && m.column === `${c.metric}_${c.window}`));
  if (direct) return `${direct.label}${within}`;
  const text = metricInfo(c.metric).label;
  return `${c.window ? `${text}, ${shownUnits(windowTitle(c.window))}` : text}${within}`;
}

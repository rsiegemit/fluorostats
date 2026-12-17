// The shared chart models: round (circular) bins for angles,
// scatter groups and scales, and the condition summaries a run's group tables
// already hold. Nothing here re-computes a result: the charts draw the run's own
// numbers, binned or grouped for display.

import { scaleLinear } from "d3-scale";
import type { Scalar, Table } from "@/api/types";
import { conditionSeries } from "@/lib/color";
import { sdBelowN } from "@/lib/omnibusMin";
import { asFinite } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { groupOrder } from "./summaryModel";
import { DOMAIN_PAD, TICKS } from "./chartMargins";
import { col, text } from "./tableCells";


// --- angles --------------------------------------------------------------------------

export interface RoundBin {
  /** Degrees, start inclusive, end exclusive. */
  start: number;
  end: number;
  count: number;
}

/**
 * Angles counted in `width`-degree bins round a circle of `period` degrees (180 for an
 * axis, 360 for a direction): each angle is first wrapped into [0, period), so 190° on
 * an axis is counted with 10°.
 */
export function circularBins(values: readonly number[], period: 180 | 360, width = 15): RoundBin[] {
  const n = Math.max(1, Math.round(period / width));
  const step = period / n;
  const bins = Array.from({ length: n }, (_, k) => ({ start: k * step, end: (k + 1) * step, count: 0 }));
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const wrapped = ((v % period) + period) % period;
    const k = Math.min(n - 1, Math.floor(wrapped / step));
    bins[k]!.count += 1;
  }
  return bins;
}

// --- scatter -------------------------------------------------------------------------

export interface ScatterPoint {
  x: number;
  y: number;
  label: string;
}

export interface ScatterGroup {
  name: string;
  series: number;
  points: ScatterPoint[];
}

interface ScatterColumns {
  x: string;
  y: string;
  /** The column naming each row's group, or null for one group of every row. */
  group: string | null;
  /** The column naming each row (sample, file), or null. */
  label: string | null;
}

/** Every row with a number in both columns, as one group of points per value of the group column (the manifest's order first). */
export function scatterGroups(table: Table, columns: ScatterColumns, order: readonly string[] = [], allName = "All rows", control: string | null = null): ScatterGroup[] {
  const [xi, yi, gi, li] = [columns.x, columns.y, columns.group, columns.label].map((c) => col(table, c)) as [number, number, number, number];
  if (xi < 0 || yi < 0) return [];
  const groupOf = (r: Scalar[]) => (gi < 0 ? allName : text(r[gi]));
  const names = groupOrder(table.rows.map(groupOf), order);
  const colours = conditionSeries(names, control, order);
  return names.map((name, i) => ({
    name,
    series: colours[i]!,
    points: table.rows.flatMap((r, i) => {
      if (groupOf(r) !== name) return [];
      const x = asFinite(r[xi]);
      const y = asFinite(r[yi]);
      return x === null || y === null ? [] : [{ x, y, label: li >= 0 ? text(r[li]) : `Row ${i + 1}` }];
    }),
  }));
}

/** The smallest and largest of `values` ([Infinity, -Infinity] for none), by a loop: spreading
    hundreds of thousands of objects into Math.min overflows the engine's stack. */
export function extent(values: readonly number[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** A round-number axis domain holding every value, padded a little so no point sits on the frame; 0 kept when the values are near it. */
export function paddedDomain(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 1];
  let [lo, hi] = extent(values);
  const pad = (hi - lo || Math.abs(hi) || 1) * DOMAIN_PAD.axis;
  // one value alone (a condition of one sample) has no spread to zoom in on: from 0 (r15 quant walk S12)
  lo = lo >= 0 && (lo - pad < 0 || lo === hi) ? 0 : lo - pad;
  hi += pad;
  const d = scaleLinear().domain([lo, hi]).nice(TICKS.value).domain();
  return [d[0]!, d[1]!];
}

/** Whether every one of `values` is a share's own, 0 to 1 (100 %): none, as a mix with other values (a difference of shares, negative), is not. */
export const isShare = (values: readonly number[]): boolean => values.length > 0 && values.every((v) => v >= 0 && v <= 1);

/** `domain` held to a share's own range when the `values` (the means, never their intervals' ends) are shares: a share's axis
    never reads past 100 % (design r1 L5: "110"), and any other mix is left as it is. */
export function withinShare(domain: [number, number], values: readonly number[]): [number, number] {
  return isShare(values) ? [Math.max(0, domain[0]), Math.min(1, domain[1])] : domain;
}

// --- condition summaries ---------------------------------------------------------------

export type Spread = "SD" | "SEM";

export interface SummaryPoint {
  group: string;
  series: number;
  n: number | null;
  mean: number | null;
  /** The table's spread round the mean (its SD or SEM, as `spread` names). */
  spread: number | null;
  median: number | null;
}

export interface GroupSummary {
  metric: string;
  spread: Spread;
  points: SummaryPoint[];
}

/**
 * A condition mean's note: "1542 ± 210, 3 samples" (which spread it is, SD or SEM, the chart's subtitle says once: aes N12);
 * with no spread (one sample) the "±" part is left out, "1542 (1 sample)", never "± —". No count when every condition
 * has the same (the chart's subtitle says it once: r13 aes N11).
 */
export function meanNote(mean: string, spread: string | null, count?: string): string {
  if (count === undefined) return spread === null ? mean : `${mean} ± ${spread}`;
  return spread === null ? `${mean} (${count})` : `${mean} ± ${spread}, ${count}`;
}

/** A long group table (group, n, metric, mean, sem): the manifest drivers' *_group_summary.csv. */
function longSummaries(table: Table, order: readonly string[], control: string | null): GroupSummary[] {
  const [gi, ni, mi, ai, si] = ["group", "n", "metric", "mean", "sem"].map((c) => col(table, c)) as number[];
  const groups = groupOrder(table.rows.map((r) => text(r[gi!])), order);
  const metrics = groupOrder(table.rows.map((r) => text(r[mi!])));
  // each condition in its colour on the board (the control's grey kept for it), not by its place here
  const colours = conditionSeries(groups, control, order);
  return metrics.map((metric) => ({
    metric,
    spread: "SEM",
    points: groups.flatMap((group, i) => {
      const r = table.rows.find((row) => text(row[gi!]) === group && text(row[mi!]) === metric);
      return r ? [{ group, series: colours[i]!, n: asFinite(r[ni!]), mean: asFinite(r[ai!]), spread: asFinite(r[si!]), median: null }] : [];
    }),
  }));
}

/** A wide condition table (condition, <metric>_count, _mean, _std, _median): the quant commands' per_condition.csv.
    An angle is left out: a mean ± SD on a straight axis does not read on a circle (179° and 1° lie close), whose own
    chart draws it (r14 corr M-B). */
function wideSummaries(table: Table, order: readonly string[], control: string | null): GroupSummary[] {
  const gi = col(table, "condition");
  const groups = groupOrder(table.rows.map((r) => text(r[gi])), order);
  const metrics = table.columns
    .filter((c) => c.endsWith("_mean"))
    .map((c) => c.slice(0, -"_mean".length))
    .filter((m) => !metricInfo(m).circular);
  const colours = conditionSeries(groups, control, order);
  return metrics.map((metric) => {
    const at = (r: Scalar[], stat: string) => {
      const i = col(table, `${metric}_${stat}`);
      return i < 0 ? null : asFinite(r[i]);
    };
    return {
      metric,
      spread: "SD",
      points: groups.flatMap((group, i) => {
        const r = table.rows.find((row) => text(row[gi]) === group);
        return r ? [{ group, series: colours[i]!, n: at(r, "count"), mean: at(r, "mean"), spread: at(r, "std"), median: at(r, "median") }] : [];
      }),
    };
  });
}

/**
 * A run's condition summary table, one entry per metric with each condition's mean and
 * spread as the table states them (SEM in the long tables, SD and the median in
 * per_condition.csv); metrics with no mean anywhere are left out. Empty for another layout.
 */
/**
 * `summary` with each SEM turned back into the SD it came from (SEM × √n, the run's own
 * numbers rearranged) when every condition with a value has fewer than `sdBelowN` samples (the engine's `stats.spread_is_sd`, its figures' rule too); unchanged otherwise.
 * A condition with no value for the measure (n = 0) does not decide it, as Methods counts only conditions with samples (r14 corr M-A).
 */
export function smallSampleSpread(summary: GroupSummary): GroupSummary {
  const valued = summary.points.filter((p) => p.n !== null && p.n > 0);
  const small = summary.points.every((p) => p.n !== null) && valued.length > 0 && valued.every((p) => p.n! < sdBelowN());
  if (summary.spread !== "SEM" || !small) return summary;
  return { ...summary, spread: "SD", points: summary.points.map((p) => ({ ...p, spread: p.spread === null || !p.n ? null : p.spread * Math.sqrt(p.n) })) };
}

export function groupSummaries(table: Table, order: readonly string[] = [], control: string | null = null): GroupSummary[] {
  const has = (c: string) => table.columns.includes(c);
  const all = ["group", "metric", "mean", "sem"].every(has)
    ? longSummaries(table, order, control)
    : has("condition") && table.columns.some((c) => c.endsWith("_mean"))
      ? wideSummaries(table, order, control)
      : [];
  return all.filter((s) => s.points.some((p) => p.mean !== null));
}

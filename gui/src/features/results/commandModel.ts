// What the table and stack commands wrote, read for their Results views: the
// statistics tables, the power curves and the samples needed, and the figures
// grouped by name with every format written.

import type { RunFile, Scalar, Table } from "@/api/types";
import { asFinite, MISSING } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { parseContrasts, type Contrast } from "./summaryModel";

const col = (t: Table, name: string) => t.columns.indexOf(name);
const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));

/** stratified.csv's tests, each with its stratum in words ("day 14"), from the columns before the metric column. */
export function stratifiedContrasts(t: Table): Contrast[] {
  const strata = t.columns.slice(0, Math.max(0, col(t, "metric")));
  const tests = parseContrasts(t);
  return tests.map((c, i) => ({ ...c, window: "", stratum: strata.map((k) => `${k} ${text(t.rows[i]![col(t, k)])}`).join(", ") }));
}

export interface PowerSeries {
  /** What is compared: a metric, and the pair when several are. */
  metric: string;
  pair: string;
  points: { n: number; power: number }[];
}

/** power_curve.csv as one line per comparison and metric, by planned n. */
export function powerSeries(t: Table): PowerSeries[] {
  const [ai, bi, mi, ni, pi] = ["group_a", "group_b", "metric", "n", "power"].map((c) => col(t, c));
  const out = new Map<string, PowerSeries>();
  for (const r of t.rows) {
    const n = asFinite(r[ni!]);
    const power = asFinite(r[pi!]);
    if (n === null || power === null) continue;
    const pair = `${text(r[bi!])} vs ${text(r[ai!])}`;
    const key = `${text(r[mi!])}\u0000${pair}`;
    if (!out.has(key)) out.set(key, { metric: text(r[mi!]), pair, points: [] });
    out.get(key)!.points.push({ n, power });
  }
  for (const s of out.values()) s.points.sort((x, y) => x.n - y.n);
  return [...out.values()];
}

export interface SamplesNeeded {
  metric: string;
  pair: string;
  pilot: string;
  /** Each group's pilot samples, second group first as in `pilot`. */
  pilots: number[];
  /** The smallest planned n per group reaching the target, or null when none does. */
  needed: number | null;
  target: number | null;
  maxN: number | null;
  /** The smallest planned n tried (null when unknown): reaching the target there may need fewer still. */
  minN: number | null;
  powerAtMax: number | null;
}

/** The smallest of the planned sizes a power run tried (its `ns`, "4,6,8"), or null. */
export function smallestTried(ns: unknown): number | null {
  const sizes = typeof ns === "string" ? ns.split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
  return sizes.length ? Math.min(...sizes) : null;
}

/** power_summary.csv: per comparison and metric, the samples per group the target power needs; `minTried` the smallest size simulated. */
export function samplesNeeded(t: Table, minTried: number | null = null): SamplesNeeded[] {
  const at = (r: Scalar[], name: string) => (col(t, name) < 0 ? null : r[col(t, name)]);
  return t.rows.map((r) => ({
    metric: text(at(r, "metric")),
    pair: `${text(at(r, "group_b"))} vs ${text(at(r, "group_a"))}`,
    pilot: `${text(at(r, "n_pilot_b"))} vs ${text(at(r, "n_pilot_a"))}`,
    pilots: [asFinite(at(r, "n_pilot_b") ?? undefined), asFinite(at(r, "n_pilot_a") ?? undefined)].filter((n): n is number => n !== null),
    needed: asFinite(at(r, "n_required") ?? undefined),
    target: asFinite(at(r, "target_power") ?? undefined),
    maxN: asFinite(at(r, "max_n") ?? undefined),
    minN: minTried,
    powerAtMax: asFinite(at(r, "power_at_max_n") ?? undefined),
  }));
}

const reachedAtSmallest = (r: SamplesNeeded) => r.needed !== null && r.minN !== null && r.needed <= r.minN;

/** The samples a comparison needs, in words: "6 per group", "4 or fewer per group" when the smallest size tried already reaches the target. */
export const neededText = (r: SamplesNeeded): string => (r.needed === null ? `more than ${r.maxN ?? MISSING}` : `${r.needed}${reachedAtSmallest(r) ? " or fewer" : ""} per group`);

const pct = (v: number | null) => (v === null ? MISSING : `${Math.round(v * 100)} %`);

/** A plan's answer first, in words: the samples per group every comparison reaches the target with, or what none reaches it. */
export function powerVerdict(rows: readonly SamplesNeeded[], target: number | null): string {
  if (rows.length === 0) return "";
  const short = rows.find((r) => r.needed === null);
  if (short) return `No size tried, up to ${short.maxN ?? MISSING} per group, reaches ${pct(target)} power for ${metricInfo(short.metric).label} (${pct(short.powerAtMax)} there).`;
  const worst = rows.reduce((a, b) => ((b.needed ?? 0) > (a.needed ?? 0) ? b : a));
  const fewer = reachedAtSmallest(worst);
  return `${worst.needed}${fewer ? " or fewer" : ""} samples per group detect every difference in the pilot with ${pct(target)} power${fewer ? " (already at the smallest size tried)" : ""}.`;
}

export interface FigureGroup {
  /** The file name without its extension, e.g. "box_area_fraction". */
  stem: string;
  /** The PNG to show, when one was written. */
  preview: RunFile | null;
  /** Every format written (PNG, SVG, PDF), in that order. */
  formats: RunFile[];
}

const ORDER = ["png", "svg", "pdf"];
const extension = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/** The figures a figure, panels or render run wrote, one entry per figure with its formats. */
export function figureGroups(files: readonly RunFile[]): FigureGroup[] {
  const groups = new Map<string, RunFile[]>();
  for (const f of files) {
    if (!ORDER.includes(extension(f.name))) continue;
    const stem = f.name.slice(0, f.name.lastIndexOf("."));
    groups.set(stem, [...(groups.get(stem) ?? []), f]);
  }
  return [...groups].map(([stem, list]) => {
    const formats = [...list].sort((a, b) => ORDER.indexOf(extension(a.name)) - ORDER.indexOf(extension(b.name)));
    return { stem, preview: formats.find((f) => extension(f.name) === "png") ?? null, formats };
  });
}

/** A format's name for a download link: "PNG", "SVG", "PDF", "STL". */
export const formatName = (f: RunFile) => extension(f.name).toUpperCase();

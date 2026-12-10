// What the table and stack commands wrote, read for their Results views: the
// statistics tables, the power curves and the samples needed, and the figures
// grouped by name with every format written.

import type { RunFile, Scalar, Table } from "@/api/types";
import { asFinite } from "@/lib/format";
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
  /** The smallest planned n per group reaching the target, or null when none does. */
  needed: number | null;
  target: number | null;
  maxN: number | null;
  powerAtMax: number | null;
}

/** power_summary.csv: per comparison and metric, the samples per group the target power needs. */
export function samplesNeeded(t: Table): SamplesNeeded[] {
  const at = (r: Scalar[], name: string) => (col(t, name) < 0 ? null : r[col(t, name)]);
  return t.rows.map((r) => ({
    metric: text(at(r, "metric")),
    pair: `${text(at(r, "group_b"))} vs ${text(at(r, "group_a"))}`,
    pilot: `${text(at(r, "n_pilot_b"))} vs ${text(at(r, "n_pilot_a"))}`,
    needed: asFinite(at(r, "n_required") ?? undefined),
    target: asFinite(at(r, "target_power") ?? undefined),
    maxN: asFinite(at(r, "max_n") ?? undefined),
    powerAtMax: asFinite(at(r, "power_at_max_n") ?? undefined),
  }));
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

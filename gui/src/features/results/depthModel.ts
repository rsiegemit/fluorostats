// Depth runs beyond the group means: each stack's own curve (depth_profiles_long.csv)
// and how well each stack's exponential fit and surface detection went (auc_per_stack.csv).

import type { Scalar, Table } from "@/api/types";
import { asFinite, fmtNumber } from "@/lib/format";
import { conditionSeries } from "@/lib/color";
import { dashFor, groupOrder, type ProfileSeries } from "./summaryModel";

const col = (table: Table, name: string) => table.columns.indexOf(name);
const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));

/**
 * A per-stack, per-depth table (depth_profiles_long.csv, viability_depth_per_stack.csv)
 * as one line per stack of its `measure` column: colour and line pattern from its
 * condition (manifest order; the control in grey), named "<stack> (<condition>)"; extra fields say so.
 */
export function stackCurves(table: Table, measure: string, order: readonly string[] = [], control: string | null = null): ProfileSeries[] {
  const [gi, si, ri, di, mi] = ["group", "stack", "role", "depth_um", measure].map((n) => col(table, n));
  if (gi! < 0 || si! < 0 || di! < 0 || mi! < 0) return [];
  const groups = groupOrder(
    table.rows.map((r) => text(r[gi!])),
    order,
  );
  const colours = conditionSeries(groups, control, order);
  const curves = new Map<string, ProfileSeries>();
  for (const r of table.rows) {
    const group = text(r[gi!]);
    const aux = ri! >= 0 && r[ri!] === "aux";
    const name = `${text(r[si!])} (${group}${aux ? ", extra field" : ""})`;
    const depth = asFinite(r[di!]);
    const value = asFinite(r[mi!]);
    const at = groups.indexOf(group);
    const curve = curves.get(name) ?? { name, series: colours[at]!, n: 1, points: [], dash: dashFor(at) };
    curves.set(name, curve);
    if (depth !== null && value !== null) curve.points.push({ depth, mean: value, sem: null });
  }
  return [...curves.values()].map((c) => ({ ...c, points: [...c.points].sort((a, b) => a.depth - b.depth) }));
}

export interface FitRow {
  group: string;
  stack: string;
  aux: boolean;
  lambda: number | null;
  r2: number | null;
  /** The fit was accepted (null: the table does not say). */
  ok: boolean | null;
  surfaceOffset: number | null;
  censored: number | null;
}

/** Each stack's λ fit and surface detection from auc_per_stack.csv, conditions in manifest order. */
export function fitRows(table: Table, order: readonly string[] = []): FitRow[] {
  const at = (r: Scalar[], name: string) => {
    const i = col(table, name);
    return i < 0 ? undefined : r[i];
  };
  const rows = table.rows.map((r) => {
    const ok = asFinite(at(r, "lambda_fit_ok"));
    return {
      group: text(at(r, "group")),
      stack: text(at(r, "stack")),
      aux: at(r, "role") === "aux",
      lambda: asFinite(at(r, "lambda_um")),
      r2: asFinite(at(r, "lambda_r_squared")),
      ok: ok === null ? null : ok > 0,
      surfaceOffset: asFinite(at(r, "surface_offset_um")),
      censored: asFinite(at(r, "surface_censored_fraction")),
    };
  });
  const groups = groupOrder(
    rows.map((r) => r.group),
    order,
  );
  return [...rows].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
}

/** A fit's acceptance in words, with the reason the run's columns give when it was not accepted (the threshold from the run's settings). */
export function fitVerdict(r: FitRow, threshold: number | null): string {
  if (r.ok === null) return "—";
  if (r.ok) return "Yes";
  if (r.r2 === null) return "No: the fit did not converge";
  if (r.lambda === null) return "No: too flat to fit within the stack (λ longer than its depth, or shorter than a step)";
  const below = threshold !== null ? `R² ${fmtNumber(r.r2)} below ${fmtNumber(threshold)}` : "R² too low";
  return `No: ${below} (λ ${fmtNumber(r.lambda)} not used)`;
}

/** Whether any stack has a detected-surface value (offset or censored share) worth a column. */
export const hasSurfaceDetail = (rows: readonly FitRow[]) => rows.some((r) => r.surfaceOffset !== null || r.censored !== null);

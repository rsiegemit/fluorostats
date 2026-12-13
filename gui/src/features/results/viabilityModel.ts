// Viability runs beyond the per-stack strips: two readouts of the same stack side
// by side (count vs area, flat projection vs 3D) and the counting regime per stack.

import { ROLE, type Scalar, type Table } from "@/api/types";
import { asFinite, fmtFold, fmtPercent, MISSING } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { conditionSeries } from "@/lib/color";
import { groupOrder } from "./summaryModel";
import type { DotRow } from "./DotChart";

const col = (table: Table, name: string) => table.columns.indexOf(name);

/**
 * A per-sample table's primary samples: a stack kept out of the means and tests (an extra field, role "aux") never
 * feeds a check of counting or projection either. A table with no role column is kept whole.
 */
export function primaryOnly(table: Table): Table {
  const ri = col(table, "role");
  return ri < 0 ? table : { ...table, rows: table.rows.filter((r) => r[ri] !== ROLE.aux) };
}
const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));

export interface PairRow {
  group: string;
  series: number;
  stack: string;
  a: number | null;
  b: number | null;
}

/** Two columns of each stack side by side, conditions in manifest order (empty when either column is missing). */
export function pairedRows(all: Table, columns: readonly [string, string], order: readonly string[] = [], control: string | null = null): PairRow[] {
  const table = primaryOnly(all);
  const [gi, si, ai, bi] = ["group", "stack", ...columns].map((n) => col(table, n));
  if (gi! < 0 || ai! < 0 || bi! < 0) return [];
  const groups = groupOrder(
    table.rows.map((r) => text(r[gi!])),
    order,
  );
  const colours = conditionSeries(groups, control, order);
  const at = (group: string) => groups.indexOf(group);
  return table.rows
    .map((r) => {
      const group = text(r[gi!]);
      return { group, series: colours[at(group)]!, stack: si! >= 0 ? text(r[si!]) : "", a: asFinite(r[ai!]), b: asFinite(r[bi!]) };
    })
    .sort((x, y) => at(x.group) - at(y.group));
}

/** The mean difference b − a over the stacks that have both values (null when none has). */
export function meanDifference(rows: readonly PairRow[]): number | null {
  const both = rows.filter((r) => r.a !== null && r.b !== null);
  return both.length ? both.reduce((s, r) => s + (r.b! - r.a!), 0) / both.length : null;
}

/** The mean difference b − a in each condition, over its stacks that have both, conditions in the rows' order. */
export function groupDifferences(rows: readonly PairRow[]): { group: string; diff: number }[] {
  const groups = [...new Set(rows.map((r) => r.group))];
  return groups.flatMap((group) => {
    const diff = meanDifference(rows.filter((r) => r.group === group));
    return diff === null ? [] : [{ group, diff }];
  });
}

/** A counting method in words, from the dictionary's label of its viability column: "cc" → "separate blobs". */
export function methodWords(method: string): string {
  if (!method) return MISSING;
  const label = metricInfo(`viability_${method}`).label;
  return /\((.+)\)$/.exec(label)?.[1] ?? method;
}

export interface RegimeRow {
  group: string;
  stack: string;
  /** The counting method the images call for (`choose_count_method`). */
  method: string;
  snr: number | null;
  crowding: number | null;
  spread: number | null;
  /** Why the images call for that method, this stack's own reason in the library's words (`regime_reason`); a run
      that wrote none: why it counted as it did (`count_reason_live`, `count_reason_dead`); else "". */
  reason: string;
}

/** The live and dead counting reasons as one: said once when they agree, each named when they differ. */
const reasonOf = (live: string, dead: string) => (!live || !dead || live === dead ? live || dead : `live: ${live}; dead: ${dead}`);

/** Each stack's counting regime from viability_per_stack.csv, in condition order. */
export function regimeRows(all: Table, order: readonly string[] = []): RegimeRow[] {
  const table = primaryOnly(all);
  if (col(table, "regime_method") < 0) return [];
  const at = (r: Scalar[], name: string) => {
    const i = col(table, name);
    return i < 0 ? undefined : r[i];
  };
  const rows = table.rows.map((r) => ({
    group: text(at(r, "group")),
    stack: text(at(r, "stack")),
    method: text(at(r, "regime_method")),
    snr: asFinite(at(r, "regime_snr")),
    crowding: asFinite(at(r, "regime_crowding")),
    spread: asFinite(at(r, "viability_count_spread")),
    reason: text(at(r, "regime_reason")).trim() || reasonOf(text(at(r, "count_reason_live")).trim(), text(at(r, "count_reason_dead")).trim()),
  }));
  const groups = groupOrder(
    rows.map((r) => r.group),
    order,
  );
  return [...rows].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
}

/** The live-fraction readouts of a stack, 3D first: the true 3D value, then each 2D shortcut a run wrote. */
export const SHORTCUTS = ["live_frac_3d", "live_frac_mip", "live_frac_midplane", "live_frac_brightest"] as const;
/** Viability (live / (live + dead)) by the same readouts, 3D first, and the mean of the slices: the paper's 2D-reduction comparison. */
export const VIABILITY_SHORTCUTS = ["viability_3d", "viability_mip", "viability_midplane", "viability_brightest", "viability_mean_slices"] as const;

/**
 * Each condition's mean by every readout the run wrote (`readouts`, the 3D one first), ± one SEM,
 * conditions in their order: the paper's 2D-shortcut comparison. Empty without both 3D and a shortcut.
 */
export function shortcutRows(all: Table, order: readonly string[] = [], control: string | null = null, readouts: readonly string[] = SHORTCUTS): DotRow[] {
  const table = primaryOnly(all);
  const present = readouts.filter((c) => col(table, c) >= 0);
  const gi = col(table, "group");
  if (gi < 0 || !present.includes(readouts[0]!) || present.length < 2) return [];
  const groups = groupOrder(table.rows.map((r) => text(r[gi])), order);
  const colours = conditionSeries(groups, control, order);
  return groups.flatMap((g, k) =>
    present.map((c) => {
      const values = table.rows.filter((r) => text(r[gi]) === g).flatMap((r) => asFinite(r[col(table, c)]) ?? []);
      const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
      const sem = values.length > 1 && mean !== null ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1) / values.length) : null;
      const label = metricInfo(c).label;
      return {
        key: `${g}-${c}`,
        label,
        sub: g,
        series: colours[k],
        value: mean,
        low: mean !== null && sem !== null ? mean - sem : null,
        high: mean !== null && sem !== null ? mean + sem : null,
        note: mean === null ? "not measured" : `${fmtPercent(mean, 1, true)}, n = ${values.length}`,
      };
    }),
  );
}

/** A difference of two shares in percentage points: "+5.0 points", "0.0 points". */
const pointsText = (d: number) => {
  const t = Math.abs(d * 100).toFixed(1);
  return `${t === "0.0" ? "" : d > 0 ? "+" : "−"}${t} points`;
};

/**
 * The stacks with depth: a single-plane image has no 3D reading to flatten, so its "3D" columns only repeat its
 * one plane (1.00×). Rows whose `n_z` is 1 are left out; a table without `n_z` is kept whole.
 */
export function stacksOnly(all: Table): Table {
  const table = primaryOnly(all);
  const zi = col(table, "n_z");
  return zi < 0 ? table : { ...table, rows: table.rows.filter((r) => (asFinite(r[zi]) ?? 2) > 1) };
}

/** " (50.0 % in Day 1, 60.0 % in Day 5)": each condition's mean of column `c`, in `order`; "" with one condition. */
function perCondition(table: Table, c: number, order: readonly string[]): string {
  const gi = col(table, "group");
  if (gi < 0) return "";
  const means = groupOrder(table.rows.map((r) => text(r[gi])), order).flatMap((g) => {
    const vs = table.rows.filter((r) => text(r[gi]) === g).flatMap((r) => asFinite(r[c]) ?? []);
    return vs.length ? [`${fmtPercent(vs.reduce((a, b) => a + b, 0) / vs.length, 1, true)} in ${g}`] : [];
  });
  return means.length > 1 ? ` (${means.join(", ")})` : "";
}

/**
 * Each 2D reduction's bias against the 3D readout (`readouts[0]`): its mean difference in points over the
 * stacks that have both, e.g. "Against 3D viability (55.0 %, 2 stacks; 50.0 % in Day 1, …): projection +5.0 points, …".
 * The pooled 3D value is never said alone when the conditions differ: each condition's beside it (`order`).
 */
export function shortcutBias(all: Table, readouts: readonly string[], order: readonly string[] = []): string {
  const table = primaryOnly(all);
  const ref = col(table, readouts[0]!);
  if (ref < 0) return "";
  const both = (c: number) => table.rows.flatMap((r) => {
    const [a, b] = [asFinite(r[c]), asFinite(r[ref])];
    return a !== null && b !== null ? [[a, b] as const] : [];
  });
  const refValues = table.rows.flatMap((r) => asFinite(r[ref]) ?? []);
  if (refValues.length === 0) return "";
  const stacks = (n: number) => `${n} stack${n === 1 ? "" : "s"}`;
  const parts = readouts.slice(1).flatMap((c) => {
    const pairs = both(col(table, c));
    if (col(table, c) < 0 || pairs.length === 0) return [];
    const d = pairs.reduce((s, [a, b]) => s + a - b, 0) / pairs.length;
    const name = metricInfo(c).label.replace(/^[^,]+, /, "");
    return [`${name} ${pointsText(d)}${pairs.length === refValues.length ? "" : ` (${stacks(pairs.length)})`}`];
  });
  const mean = refValues.reduce((a, b) => a + b, 0) / refValues.length;
  const each = perCondition(table, ref, order);
  return `Against 3D ${metricInfo(readouts[0]!).label.split(" (")[0]!.toLowerCase()} (${fmtPercent(mean, 1, true)}, ${stacks(refValues.length)}${each ? `; ${each.slice(2, -1)}` : ""}): ${parts.join(", ")}.`;
}

/**
 * Why the headline viability and the projected 3D masks read differently, with each condition's two
 * means (in `order`): "Viability (by area) segments the maximum projection itself; …: Day 1 50.3 %
 * against 70.6 %, …". Empty unless the run wrote both.
 */
export function projectionNote(all: Table, order: readonly string[] = []): string {
  const table = primaryOnly(all);
  const [area, mip, gi] = [col(table, "viability_area"), col(table, "viability_mip"), col(table, "group")];
  if (area < 0 || mip < 0 || gi < 0) return "";
  const meanOf = (g: string, c: number) => {
    const xs = table.rows.filter((r) => text(r[gi]) === g).flatMap((r) => asFinite(r[c]) ?? []);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const each = groupOrder(table.rows.map((r) => text(r[gi])), order).flatMap((g) => {
    const [a, m] = [meanOf(g, area), meanOf(g, mip)];
    return a === null || m === null ? [] : [`${g} ${fmtPercent(a, 1, true)} against ${fmtPercent(m, 1, true)}`];
  });
  if (!each.length) return "";
  return `${metricInfo("viability_area").label} segments the maximum projection itself; “${metricInfo("viability_mip").label.replace(/^[^,]+, /, "")}” segments the stack in 3D and then flattens the masks, so the two differ: ${each.join(", ")}.`;
}

/**
 * How far the flattened (MIP) readout overstates the 3D live fraction, on average over the stacks
 * that have both, and, with more than one condition, in each (in `order`): "2.11× in Day 1, 2.90× in Day 5".
 */
export function shortcutVerdict(all: Table, order: readonly string[] = []): string {
  const table = primaryOnly(all);
  const [m, d, g] = [col(table, "live_frac_mip"), col(table, "live_frac_3d"), col(table, "group")];
  if (m < 0 || d < 0) return "";
  const ratios = table.rows.flatMap((r) => {
    const [a, b] = [asFinite(r[m]), asFinite(r[d])];
    return a !== null && b !== null && b > 0 ? [{ group: g < 0 ? "" : String(r[g] ?? ""), ratio: a / b }] : [];
  });
  if (ratios.length === 0) return "";
  const meanOf = (xs: readonly { ratio: number }[]) => xs.reduce((a, x) => a + x.ratio, 0) / xs.length;
  const mean = meanOf(ratios);
  const how = mean >= 1 ? "overstates" : "understates";
  const groups = groupOrder(ratios.map((x) => x.group), order).filter(Boolean);
  // every ratio to two decimals, trailing zeros kept: "2.90×" beside "2.11×"
  const each = groups.length > 1 ? `: ${groups.map((n) => `${fmtFold(meanOf(ratios.filter((x) => x.group === n)), 2, true)} in ${n}`).join(", ")}` : "";
  return `Flattening ${how} live coverage: the projection reads ${fmtFold(mean, 2, true)} the 3D live fraction on average (${ratios.length} stack${ratios.length === 1 ? "" : "s"})${each}.`;
}

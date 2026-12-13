// Depth runs beyond the group means: each stack's own curve (depth_profiles_long.csv)
// and how well each stack's exponential fit and surface detection went (auc_per_stack.csv).

import { ROLE, type Scalar, type Table } from "@/api/types";
import { asFinite, fmtNumber, MISSING } from "@/lib/format";
import { conditionSeries } from "@/lib/color";
import { startsAboveGel } from "@/lib/depthSurface";
import { shownUnits } from "@/lib/metrics";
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
    const aux = ri! >= 0 && r[ri!] === ROLE.aux;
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

/**
 * Where each condition's count of stacks drops with depth, from its stacks' own curves (`stackCurves`): the count
 * reaching deeper than the shallowest stack's last depth, "2 reach deeper than 139 µm" (walk-5 L8), when a stack ends there and others go on (r10 FA3).
 */
export function depthDrops(curves: readonly ProfileSeries[], groups: readonly string[], colours: readonly number[], unit: string): Map<string, string> {
  const out = new Map<string, string>();
  groups.forEach((g, i) => {
    const ends = curves.filter((c) => c.series === colours[i] && !c.name.endsWith(", extra field)") && c.points.length > 0).map((c) => c.points[c.points.length - 1]!.depth);
    if (ends.length < 2) return;
    const shallow = Math.min(...ends);
    const deeper = ends.filter((d) => d > shallow * (1 + SAME_END)).length;
    if (deeper > 0 && deeper < ends.length) out.set(g, `${deeper} ${deeper === 1 ? "reaches" : "reach"} deeper than ${fmtNumber(shallow, 0)} ${unit}`);
  });
  return out;
}

/** Stacks whose last depths are within this share of each other end together (a slice's rounding). */
const SAME_END = 0.01;

export interface FitRow {
  group: string;
  stack: string;
  aux: boolean;
  /** λ of an accepted fit (or of a table that does not say); null for a fit not accepted. */
  lambda: number | null;
  /** The fit was rejected with no λ at all: past the depths sampled, or below one step. */
  lambdaOutOfRange: boolean;
  r2: number | null;
  /** The fit was accepted (null: the table does not say). */
  ok: boolean | null;
  surfaceOffset: number | null;
  censored: number | null;
  /** Which side of the depths sampled λ fell (lambda_censored: "above" the stack's depth, "below" a z-step) and that bound in µm; absent when the table does not say. */
  lambdaBeyond?: { side: "above" | "below"; bound: number | null };
  /** The stack has too few slices for a λ fit (lambda_censored "too_few_slices"): none was tried. */
  tooFewSlices?: boolean;
}

/** The fewest slices a λ fit takes (`depth.MIN_FIT_SLICES`). */
const MIN_FIT_SLICES = 4;

/** Each stack's λ fit and surface detection from auc_per_stack.csv, conditions in manifest order. */
export function fitRows(table: Table, order: readonly string[] = []): FitRow[] {
  const at = (r: Scalar[], name: string) => {
    const i = col(table, name);
    return i < 0 ? undefined : r[i];
  };
  const rows = table.rows.map((r) => {
    const ok = asFinite(at(r, "lambda_fit_ok"));
    const lambda = asFinite(at(r, "lambda_um"));
    const side = at(r, "lambda_censored");
    return {
      ...(side === "above" || side === "below" ? { lambdaBeyond: { side: side as "above" | "below", bound: asFinite(at(r, "lambda_bound_um")) } } : {}),
      ...(side === "too_few_slices" ? { tooFewSlices: true } : {}),
      group: text(at(r, "group")),
      stack: text(at(r, "stack")),
      aux: at(r, "role") === ROLE.aux,
      // the CSV keeps an in-range λ whose R² is too low; a fit not accepted shows no λ
      lambda: ok === 0 ? null : lambda,
      lambdaOutOfRange: ok === 0 && lambda === null,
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

/** Whether a stack's fit was accepted, and if not, why (`depth.fit_penetration`'s rules): the fit did not
    converge, λ fell outside the depths sampled (longer than the stack or shorter than a step), or R² was below `threshold`. */
export function fitVerdict(row: FitRow, threshold: number | null): string {
  if (row.ok === null) return MISSING;
  if (row.ok) return "Yes";
  if (row.tooFewSlices) return `No: too few slices to fit λ (at least ${MIN_FIT_SLICES} are needed)`;
  if (row.r2 === null) return "No: the fit did not converge";
  // short enough for its table cell; the cell's tooltip says it in full (`fitVerdictHelp`)
  const bound = (sign: string, fallback: string) => (row.lambdaBeyond?.bound != null ? `${sign} ${fmtNumber(row.lambdaBeyond.bound)} ${shownUnits("µm")}` : fallback);
  if (row.lambdaBeyond?.side === "above") return `No: λ ${bound(">", "> the stack")} (right-censored)`;
  if (row.lambdaBeyond?.side === "below") return `No: λ ${bound("<", "< a z-step")} (not resolved)`;
  // a fit below the R² threshold is rejected for that, wherever its λ fell: a poor fit does not show λ lies outside
  if (!poorFit(row, threshold) && row.lambdaOutOfRange) return "No: λ outside the depths sampled";
  return threshold === null ? "No: R² too low" : `No: R² ${fmtNumber(row.r2)} below ${fmtNumber(threshold)}`;
}

/** Whether a rejected fit's R² is known to lie below `threshold` (`depth.fit_penetration`: rejected, never censored). */
const poorFit = (row: FitRow, threshold: number | null) => threshold !== null && row.r2 !== null && row.r2 < threshold;

/** The full reason behind a short `fitVerdict` of a λ out of range, for its cell's tooltip; undefined for the others. */
export function fitVerdictHelp(row: FitRow, threshold: number | null = null): string | undefined {
  if (row.ok !== false) return undefined;
  if (row.lambdaBeyond?.side === "above") return "λ is longer than the stack is deep: the signal falls too little over the stack to measure λ. Right-censored, not missing; compare the AUC.";
  if (row.lambdaBeyond?.side === "below") return "λ is shorter than one z-step, so the slices cannot resolve it.";
  if (!poorFit(row, threshold) && row.lambdaOutOfRange) return "λ is longer than the stack, or shorter than a step.";
  return undefined;
}

/**
 * A depth run measured from the first slice whose stacks (primaries) seem to start above the
 * gel, by their own raw profile (depth_profiles_long.csv): a caveat naming them, since their
 * area under the curve also measures what is above the sample. Empty otherwise.
 */
export function firstSliceWarnings(surface: unknown, profiles: Table | null): { summary: string; detail: string }[] {
  if (surface !== "first_slice" || !profiles) return [];
  const ri = col(profiles, "role");
  const primaries = { ...profiles, rows: profiles.rows.filter((r) => ri < 0 || r[ri] !== ROLE.aux) };
  const above = stackCurves(primaries, "raw_mean")
    .filter((c) => startsAboveGel(c.points.map((p) => p.mean)))
    .map((c) => c.name);
  if (!above.length) return [];
  const one = above.length === 1;
  return [
    {
      summary: `${above.length} ${one ? "stack seems" : "stacks seem"} to start above the sample, measured from the first slice`,
      detail: `${above.join(", ")}: ${one ? "its" : "their"} brightest slice lies well below the first, so ${one ? "its" : "their"} area under the curve also measures what is above the sample. Run again with the sample surface detected automatically to measure from the surface.`,
    },
  ];
}

/** Whether any stack has a detected-surface value (offset or censored share) worth a column. */
export const hasSurfaceDetail = (rows: readonly FitRow[]) => rows.some((r) => r.surfaceOffset !== null || r.censored !== null);

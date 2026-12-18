// Which settings a form shows and what it sends: pure rules shared by every
// catalog-driven form (SettingsForm), tested on their own.

import type { Param } from "@/api/types";
import { metricInfo } from "@/lib/metrics";
import { OFF, ZERO_IS_OFF } from "@/lib/offAtZero";
import { withoutReplaced } from "@/lib/unitPairs";
import { omnibusMinGroups } from "@/lib/omnibusMin";
import { trendMinGroups } from "@/lib/trendMin";

export type SettingValues = Record<string, unknown>;

/** Whether a setting's `needs` ("<setting>=<value>") holds: the named setting is, or (a list) holds, the value. */
export function needsMet(p: Pick<Param, "needs">, values: SettingValues): boolean {
  if (!p.needs) return true;
  const at = p.needs.indexOf("=");
  const name = p.needs.slice(0, at);
  const want = p.needs.slice(at + 1);
  const v = values[name];
  return Array.isArray(v) ? v.map(String).includes(want) : String(v) === want;
}

/** The switch a setting hangs under: the on/off setting of `params` its `needs` names ("no_skeleton=true"), else null. Such a setting
    means something only beside its switch, so the form draws it under it (SettingsForm). */
export function switchOf(p: { needs?: string | null }, params: readonly { name: string; kind: string }[]): string | null {
  const name = p.needs?.slice(0, p.needs.indexOf("="));
  return name && params.some((q) => q.name === name && q.kind === "boolean") ? name : null;
}

/**
 * The lowest and highest values a number setting accepts (null: no bound): the
 * command's own limits, which a typed value may reach whatever the slider's range;
 * the slider's range only when the catalog does not state them.
 */
export const limitsOf = (p: Pick<Param, "min" | "max" | "lowest" | "highest">): [number | null, number | null] => [
  p.lowest === undefined ? p.min : p.lowest,
  p.highest === undefined ? p.max : p.highest,
];

/** Whether a number setting must stay strictly above its lowest / below its highest value. */
export const openOf = (p: Pick<Param, "lowest_open" | "highest_open">): [boolean, boolean] => [Boolean(p.lowest_open), Boolean(p.highest_open)];

/** A slider's range when the catalog gives only a lower bound (e.g. "≥ 0"): up to four times the default, or half as much again as the value held. */
export function bounds(p: Pick<Param, "min" | "max" | "default">, value: number): [number, number] {
  const lo = p.min ?? 0;
  const hi = p.max ?? Math.max(lo + 1, (typeof p.default === "number" ? p.default : value) * 4, value * 1.5, 1);
  return [lo, hi];
}

/** What a setting's 0 is said as where 0 turns it off ("Off"), else undefined. */
export const zeroLabelOf = (p: Pick<Param, "name">): string | undefined => (ZERO_IS_OFF.has(p.name) ? OFF : undefined);

/** The settings a form shows for these values. */
export const shownParams = (params: readonly Param[], values: SettingValues): Param[] => params.filter((p) => needsMet(p, values));

const unset = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** The values to send: those of the settings shown that are set (unset ones are left to the command's defaults). */
export function valuesToSend(params: readonly Param[], values: SettingValues): SettingValues {
  const sent = withoutReplaced(values);
  return Object.fromEntries(shownParams(params, values).flatMap((p) => (unset(sent[p.name]) ? [] : [[p.name, sent[p.name]]])));
}

const wholeAtLeastOne = (t: string) => /^\d+$/.test(t) && Number(t) >= 1;

/** The free-text settings the command checks itself (`--tile-grid`), each
    with its rule as the command states it and the sentence a refusal shows. */
const TEXT_RULES: Record<string, { ok: (t: string) => boolean; fix: string }> = {
  tile_grid: {
    ok: (t) => {
      const parts = t.split(",").map((x) => x.trim());
      return parts.length === 2 && parts.every(wholeAtLeastOne);
    },
    fix: "give rows and columns as two whole numbers of 1 or more, e.g. 5 and 5.",
  },
};

/** What an empty text setting shows: its unit ("µm"), else nothing (the tile grid's two fields say their own). */
export const placeholderOf = (p: Pick<Param, "unit">): string | undefined => p.unit ?? undefined;

/** Why the command would refuse a typed setting, or null (an empty one is left to its default). */
export function settingProblem(p: Param, value: unknown): string | null {
  const rule = TEXT_RULES[p.name];
  if (!rule || unset(value) || rule.ok(String(value))) return null;
  return `${p.label}: ${rule.fix}`;
}

/** What the form knows about its input that a setting's need depends on: the input table's number of groups. */
interface ProblemContext {
  groups?: number;
}

/** Why a setting the command cannot run without is missing, or null: a required one unset, or a reference group a table of many groups needs. */
function missingProblem(p: Param, value: unknown, context: ProblemContext = {}): string | null {
  if (!unset(value)) return null;
  if (p.required) return `Choose “${p.label}” before running.`;
  const above = p.needed_above_groups;
  if (typeof above === "number" && context.groups !== undefined && context.groups > above) {
    return `Choose “${p.label}”: with ${context.groups} groups, name the one each other group is compared with.`;
  }
  return null;
}

/** The problems of the settings shown: missing required ones first, then refused values. */
export const settingProblems = (params: readonly Param[], values: SettingValues, context: ProblemContext = {}): string[] => {
  const shown = shownParams(params, values);
  return [...shown.flatMap((p) => missingProblem(p, values[p.name], context) ?? []), ...shown.flatMap((p) => settingProblem(p, values[p.name]) ?? [])];
};

/** What a table offers the column settings: its columns, the numeric ones, and the values of its group column. */
export interface TableContext {
  columns: string[];
  numeric: string[];
  groups: string[];
  /** The distinct values of each column, in order of first appearance (row filters). */
  values?: Record<string, string[]>;
  /** What to call a column in the pickers ("group" → "Condition"); a column not named here shows as it is. */
  columnLabels?: Record<string, string>;
  /** What to call a column's values in the filters, per column ("role": "primary" → "Sample"); a value not named shows as it is. */
  valueLabels?: Record<string, Record<string, string>>;
  /** Put focus on the order list when the form opens (a trend asked for from a panel). */
  focusOrder?: boolean;
  /** Numeric columns of measured values (decimals, or whole numbers of many values): never a grouping. */
  continuous?: string[];
  /** Columns naming each row apart (an index, a sample id): neither a grouping nor a method's measure. */
  ids?: string[];
  /** The columns that can group the samples (`commandModel.groupingColumns`); when given, every grouping offers these. */
  groupable?: string[];
}

/** Settings naming the column whose values group the samples. */
const GROUPINGS = new Set(["group", "factor", "by", "modality", "strata"]);
/** The groupings read beside the group column (strata, a second factor): never the group column again. */
const SECOND_GROUPINGS = new Set(["factor", "strata"]);
/** Whether a setting names the columns that group the samples. */
export const isGrouping = (name: string) => GROUPINGS.has(name);
/** Agreement's settings naming the measures two methods made of each sample. */
const METHODS = new Set(["method_a", "method_b", "also"]);
/** Agreement's two methods, which "Also rank" never offers again. */
const CHOSEN_METHODS = ["method_a", "method_b"];

/**
 * The columns a column or measure setting offers. A measure: the numeric columns but the run's bookkeeping
 * (pixel size, slice count); Agreement's methods also leave out the image's checks (signal-to-noise, a fit's
 * R²) and ids. A grouping: no continuous measure, id, yes/no flag or bookkeeping number. Any other column
 * setting (a figure's value or bound): every column but the bookkeeping. `values`, the form's: "Also rank"
 * leaves out the two methods already chosen.
 */
export function columnOptions(p: Pick<Param, "name" | "kind">, table: TableContext | undefined, values: Record<string, unknown> = {}): string[] {
  if (!table) return [];
  const has = (list: string[] | undefined, c: string) => !!list?.includes(c);
  const bookkeeping = (c: string) => table.numeric.includes(c) && !!metricInfo(c).bookkeeping;
  if (p.kind === "metric" || p.kind === "metrics") {
    const measures = table.numeric.filter((c) => !metricInfo(c).bookkeeping);
    if (!METHODS.has(p.name)) return measures;
    const chosen = p.name === "also" ? CHOSEN_METHODS.map((k) => values[k]) : [];
    return measures.filter((c) => !metricInfo(c).check && !has(table.ids, c) && !chosen.includes(c));
  }
  if (GROUPINGS.has(p.name)) {
    // a stratum or second factor is never the group column itself: within each condition, one condition (r14 walk-3 L-h)
    const other = (c: string) => !SECOND_GROUPINGS.has(p.name) || c !== values.group;
    if (table.groupable) return table.groupable.filter((c) => table.columns.includes(c) && !bookkeeping(c) && other(c));
    const flag = (c: string) => !!table.values?.[c]?.length && table.values[c]!.every((v) => /^(true|false)$/i.test(v));
    return table.columns.filter((c) => !bookkeeping(c) && !flag(c) && !has(table.continuous, c) && !has(table.ids, c) && other(c));
  }
  return table.columns.filter((c) => !metricInfo(c).bookkeeping);
}

/**
 * Why a test of a table's Tests list cannot run on it, in words ("needs 3 or more groups; this table has 2"): too few
 * groups for a test across all of them or a trend, no second column grouping the samples for the tests within strata or
 * of two factors; null when it can, or before the table is read (r13 walk-3 L-h).
 */
export function testUnfit(test: string, table: TableContext | undefined, group: unknown): string | null {
  if (!table) return null;
  const n = table.groups.length;
  const fewest = test === "omnibus" ? omnibusMinGroups() : test === "trend" ? trendMinGroups() : 0;
  if (n > 0 && n < fewest) return `needs ${fewest} or more groups; this table has ${n}`;
  const second = (table.groupable ?? []).filter((c) => c !== group);
  if ((test === "stratified" || test === "srh") && table.groupable && second.length === 0) return "needs a second column that groups the samples; this table has none";
  return null;
}

/** A column's name as a person reads it. */
export const columnLabel = (table: TableContext | undefined, column: string) => table?.columnLabels?.[column] ?? column;

/** A row filter "COLUMN=VALUE" as its column and value (the value may itself hold "="). */
export function splitFilter(filter: string): { column: string; value: string } {
  const at = filter.indexOf("=");
  return at < 0 ? { column: filter, value: "" } : { column: filter.slice(0, at), value: filter.slice(at + 1) };
}

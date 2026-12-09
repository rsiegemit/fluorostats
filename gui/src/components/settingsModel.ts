// Which settings a form shows and what it sends: pure rules shared by every
// catalog-driven form (SettingsForm), tested on their own.

import type { Param } from "@/api/types";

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

/** The settings a form shows for these values. */
export const shownParams = (params: readonly Param[], values: SettingValues): Param[] => params.filter((p) => needsMet(p, values));

const unset = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** The values to send: those of the settings shown that are set (unset ones are left to the command's defaults). */
export function valuesToSend(params: readonly Param[], values: SettingValues): SettingValues {
  return Object.fromEntries(shownParams(params, values).flatMap((p) => (unset(values[p.name]) ? [] : [[p.name, values[p.name]]])));
}

/** What a table offers the column settings: its columns, the numeric ones, and the values of its group column. */
export interface TableContext {
  columns: string[];
  numeric: string[];
  groups: string[];
  /** The distinct values of each column, in order of first appearance (row filters). */
  values?: Record<string, string[]>;
}

/** A row filter "COLUMN=VALUE" as its column and value (the value may itself hold "="). */
export function splitFilter(filter: string): { column: string; value: string } {
  const at = filter.indexOf("=");
  return at < 0 ? { column: filter, value: "" } : { column: filter.slice(0, at), value: filter.slice(at + 1) };
}

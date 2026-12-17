// A size the command takes in pixels or in µm (the background radius, the smallest object) is two settings, one per unit.
// The form shows one row with a unit to choose; this is what choosing does, and which of the two a request carries.

import type { Param } from "@/api/types";

type Values = Readonly<Record<string, unknown>>;
export type Unit = "px" | "um";

/** The two settings of one size: `px` in pixels (voxels), `um` in µm (µm², µm³). `named`: the one whose label the row takes.
    `exclusive`: the command refuses both set (the background radius), so choosing one clears the other; otherwise the µm one,
    when above 0, replaces the pixel one (the size limit). */
export interface UnitPair {
  px: string;
  um: string;
  named: Unit;
  exclusive: boolean;
}

// the engine's rules for these pairs, held to tests/setting_units_cases.json (settingUnits.test.ts)
export const UNIT_PAIRS: readonly UnitPair[] = [
  { px: "bg_radius", um: "bg_radius_um", named: "um", exclusive: true },
  { px: "min_size", um: "min_size_um3", named: "px", exclusive: false },
  { px: "min_size", um: "min_size_um2", named: "px", exclusive: false },
];

/** The pair the setting `name` is one of, when the form has both of its settings. */
export const pairOf = (name: string, present: ReadonlySet<string>): UnitPair | undefined =>
  UNIT_PAIRS.find((pair) => (pair.px === name || pair.um === name) && present.has(pair.px) && present.has(pair.um));

/** The unit a pair is in force in: the µm one when above 0 (it replaces the other), else the pixel one when above 0; null when both are 0. */
export const unitInForce = (pair: UnitPair, values: Values): Unit | null => (Number(values[pair.um]) > 0 ? "um" : Number(values[pair.px]) > 0 ? "px" : null);

/** `n` as the setting `to` takes it: whole for a count, within what the command accepts; 0 stays 0 (off). */
function asSetting(n: number, to: Pick<Param, "kind" | "lowest" | "highest" | "min" | "max">): number {
  if (!(n > 0)) return 0;
  const lo = to.lowest ?? to.min;
  const hi = to.highest ?? to.max;
  const bounded = Math.min(hi ?? Infinity, Math.max(lo ?? 0, n));
  return to.kind === "integer" ? Math.round(bounded) : bounded;
}

/** The settings to set when the row's unit is changed to `to`: the number it already holds, in the new unit (its own value if it
    has one, else the number it was in the other unit: the unit changes, not the number), and the other cleared where it would
    still apply. Nothing about the size is converted: that needs the pixel size, which a form does not know. */
export function switchUnit(pair: UnitPair, to: Unit, values: Values, params: Readonly<Record<Unit, Pick<Param, "kind" | "lowest" | "highest" | "min" | "max">>>): Record<string, number> {
  const from: Unit = to === "px" ? "um" : "px";
  const own = Number(values[pair[to]]);
  const kept = own > 0 ? own : asSetting(Number(values[pair[from]]), params[to]);
  // a pixel size beside a µm one is refused (exclusive) or replaced by it, so choosing pixels always clears the µm one
  return { [pair[to]]: kept, ...(to === "px" || pair.exclusive ? { [pair[from]]: 0 } : {}) };
}

/** The settings a command refuses beside another that replaces them, by name, and the one that does. */
export const REPLACED_BY: Readonly<Record<string, string>> = { bg_radius: "bg_radius_um" };

/** `values` without a setting another replaces while both are set (a radius in pixels beside one in µm), which a request never
    carries: the command would refuse both ("give the background radius in pixels or in µm, not both"). At 0 a setting is off
    and no conflict, so it goes as it is. */
export function withoutReplaced<V extends Values>(values: V): V {
  const kept = Object.entries(values).filter(([name, v]) => !(name in REPLACED_BY && Number(v) > 0 && Number(values[REPLACED_BY[name]!]) > 0));
  return Object.fromEntries(kept) as V;
}

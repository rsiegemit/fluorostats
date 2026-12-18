// A size the command takes in pixels or in µm (the background radius, the smallest object) is two settings, one per unit.
// The form shows one row with a unit to choose; this is what choosing does, and which of the two a request carries.

import type { Param } from "@/api/types";
import type { Calibration } from "./calibration";

type Values = Readonly<Record<string, unknown>>;
export type Unit = "px" | "um";

/** The two settings of one size: `px` in pixels (voxels), `um` in µm (µm², µm³). `named`: the one whose label the row takes.
    `exclusive`: the command refuses both set (the background radius), so choosing one clears the other; otherwise the µm one,
    when above 0, replaces the pixel one (the size limit). `dims`: what the µm one measures, a length (the radius), an area or
    a volume, so how many µm one pixel is, to that power. */
export interface UnitPair {
  px: string;
  um: string;
  named: Unit;
  exclusive: boolean;
  dims: 1 | 2 | 3;
}

// the engine's rules for these pairs, held to tests/setting_units_cases.json (settingUnits.test.ts)
export const UNIT_PAIRS: readonly UnitPair[] = [
  { px: "bg_radius", um: "bg_radius_um", named: "um", exclusive: true, dims: 1 },
  { px: "min_size", um: "min_size_um3", named: "px", exclusive: false, dims: 3 },
  { px: "min_size", um: "min_size_um2", named: "px", exclusive: false, dims: 2 },
];

/** The pair the setting `name` is one of, when the form has both of its settings. */
export const pairOf = (name: string, present: ReadonlySet<string>): UnitPair | undefined =>
  UNIT_PAIRS.find((pair) => (pair.px === name || pair.um === name) && present.has(pair.px) && present.has(pair.um));

/** The unit a pair is in force in: the µm one when above 0 (it replaces the other), else the pixel one when above 0; null when both are 0. */
export const unitInForce = (pair: UnitPair, values: Values): Unit | null => (Number(values[pair.um]) > 0 ? "um" : Number(values[pair.px]) > 0 ? "px" : null);

type Bounds = Pick<Param, "kind" | "lowest" | "highest">;

/** `n` as the setting `to` takes it: whole for a count, within what the command accepts (`lowest`, `highest`; null: no
    bound), never the slider's range (`min`, `max`), which may be narrower (r45 E45-1); 0 stays 0 (off). */
function asSetting(n: number, to: Bounds): number {
  if (!(n > 0)) return 0;
  const bounded = Math.min(to.highest ?? Infinity, Math.max(to.lowest ?? 0, n));
  return to.kind === "integer" ? Math.round(bounded) : bounded;
}

/** How many µm (µm², µm³) one pixel (a pixel's area, a voxel) is by the pixel size and z-step known; null without the axes it needs. */
function perPixel(dims: 1 | 2 | 3, calibration: Calibration | null | undefined): number | null {
  if (!calibration) return null;
  if (dims === 3) return calibration.z === null ? null : calibration.xy ** 2 * calibration.z;
  return calibration.xy ** dims;
}

/** `n`, worked out in the other unit, as the setting `to` holds it: 4 significant figures, and at least 1 for a count. */
const converted = (n: number, to: Bounds): number => asSetting(to.kind === "integer" ? Math.max(1, Math.round(n)) : Number(n.toPrecision(4)), to);

/** The settings to set when the row's unit is changed to `to`: the size it holds, in the new unit, and the other cleared where it
    would still apply. Where the pixel size (and, for a volume, the z-step) is known (`calibration`) the size is converted, so
    what it means stays: "64 voxels" at 0.5 × 0.5 × 2 µm becomes "32 µm³". Without it the number stays and the unit changes (its
    own value if it has one, else the number it was in the other unit), as not every form knows the pixel size. */
export function switchUnit(pair: UnitPair, to: Unit, values: Values, params: Readonly<Record<Unit, Bounds>>, calibration?: Calibration | null): Record<string, number> {
  const from: Unit = to === "px" ? "um" : "px";
  const own = Number(values[pair[to]]);
  const held = Number(values[pair[from]]);
  const factor = perPixel(pair.dims, calibration);
  const kept = held > 0 && factor !== null ? converted(to === "um" ? held * factor : held / factor, params[to]) : own > 0 ? own : asSetting(held, params[to]);
  // a pixel size beside a µm one is refused (exclusive) or replaced by it, so choosing pixels always clears the µm one
  return { [pair[to]]: kept, ...(to === "px" || pair.exclusive ? { [pair[from]]: 0 } : {}) };
}

/** A unit's text as one spelling: "µm²" and "um 2" are "um2". */
const spelled = (word: string) => word.toLowerCase().replace(/\s+/g, "").replace(/[µμ]/g, "u").replace("²", "2").replace("³", "3");

/** A setting's name as its form row has it: a size in two units (px and µm) by the one row's name ("Ignore specks smaller than"),
    whichever of the two settings it is, never the catalog's label of the µm one ("… (volume)", where the value says the unit);
    any other setting by its label. */
export function rowLabel(p: { name: string; label: string }, params: readonly { name: string; label: string }[]): string {
  const pair = UNIT_PAIRS.find((u) => u.px === p.name || u.um === p.name);
  return pair ? (params.find((q) => q.name === pair[pair.named])?.label ?? p.label) : p.label;
}

/** The unit a word typed after a size names ("px", "voxels", "µm", "um³"), or null for any other word. */
export function unitOfWord(word: string): Unit | null {
  const w = spelled(word);
  if (/^(px|pixels?|voxels?)[23]?$/.test(w)) return "px";
  return /^um[23]?$/.test(w) ? "um" : null;
}

/** What a word typed after the number of a row with its one unit means ("20 µm" in a radius of µm, "3 σ" in a margin of σ): "own"
    where it is the row's unit as shown (`shown`) or as the setting has it (`unit`), so the number is the value; the number in the
    row's µm where it is pixels and the pixel size is known (a length, an area or a volume by the unit's power); false for any other. */
export function wordInRow(unit: string | null | undefined, shown: string | null | undefined, word: string, n: number, calibration?: Calibration | null): "own" | number | false {
  const w = spelled(word);
  if ([unit, shown].some((u) => u && spelled(u) === w)) return "own";
  const dims = /^um([23])?$/.exec(spelled(unit ?? ""));
  const factor = dims && unitOfWord(word) === "px" ? perPixel(Number(dims[1] ?? 1) as 1 | 2 | 3, calibration) : null;
  return factor === null ? false : n * factor;
}

/** The settings to set for a size typed with its unit ("12 px"): the number as typed, in that unit, the other cleared where it would
    still apply, as `switchUnit` does. The person said the unit, so nothing is converted. */
export function typedSize(pair: UnitPair, unit: Unit, n: number, params: Readonly<Record<Unit, Bounds>>): Record<string, number> {
  const other: Unit = unit === "px" ? "um" : "px";
  return { [pair[unit]]: asSetting(n, params[unit]), ...(unit === "px" || pair.exclusive ? { [pair[other]]: 0 } : {}) };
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

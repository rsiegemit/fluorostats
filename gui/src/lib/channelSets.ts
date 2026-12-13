// Conditions whose stacks were measured on different channels (a channel at another place, or stacks with another
// number of channels: an immunostain beside a Live/Dead stain) or with different stains at the same place (a channel
// named for another dye), said on the board and in Methods, since a difference between them may come from the stain
// rather than the sample (r13 walk-2 M4). Named channels are compared by name, so the same dye at another place is one
// set and another dye at the same place is another; unnamed channels by place (r14 walk-2 L-a).

import type { Scalar } from "@/api/types";
import { channelUsed } from "./channelName";
import { listed } from "./format";

/** One way a condition's stacks were measured: the channel at its place of so many, and the names it went by (a
    different name at the same place is a different stain, so another set). */
export interface ChannelSet {
  /** "channel 2 of 3", or "channel 2" when the stacks' channel count is unknown. */
  place: string;
  names: string[];
  conditions: string[];
}

/** The channel count of a recorded shape ("(3, 59, 512, 512)": channels first), or null. */
function channelCount(shape: Scalar | undefined): number | null {
  const m = typeof shape === "string" ? /^\(\s*(\d+)\s*,/.exec(shape) : null;
  return m ? Number(m[1]) : null;
}

/** The 0-based place a recorded `channel_used` names ("1 (Alexa Fluor 488)" or 1), or null. */
function channelPlace(value: Scalar | undefined): number | null {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  const m = typeof value === "string" ? /^(\d+)/.exec(value) : null;
  return m ? Number(m[1]) : null;
}

/** The channel sets of a per-sample table (`channel_used`, `shape`, grouped by `groupColumn`) when its conditions were
    measured on more than one, each with its conditions in the order first met; null when every condition shares one,
    or the table does not say. When every stack's channel is named, a set is its names alone; otherwise its places. */
export function channelSets(columns: readonly string[], rows: readonly (readonly Scalar[])[], groupColumn: string): ChannelSet[] | null {
  const [used, shape, group] = ["channel_used", "shape", groupColumn].map((c) => columns.indexOf(c)) as [number, number, number];
  if (used < 0 || group < 0) return null;
  // each condition's places (and counts) and the names its channel went by
  const byCondition = new Map<string, { places: Set<string>; names: Set<string> }>();
  let allNamed = true;
  for (const r of rows) {
    const place = channelPlace(r[used]);
    if (place === null) continue;
    const of = shape < 0 ? null : channelCount(r[shape]);
    const name = String(r[group] ?? "");
    const held = byCondition.get(name) ?? { places: new Set<string>(), names: new Set<string>() };
    held.places.add(`channel ${place + 1}${of === null ? "" : ` of ${of}`}`);
    const named = channelUsed(r[used]);
    if (named && !/^Channel \d+$/.test(named)) held.names.add(named);
    else allNamed = false;
    byCondition.set(name, held);
  }
  const sets = new Map<string, { places: string[]; names: string[]; conditions: string[] }>();
  for (const [condition, held] of byCondition) {
    const places = [...held.places];
    const names = [...held.names].sort();
    const key = JSON.stringify(allNamed ? names : listed(places));
    const set = sets.get(key) ?? { places: [], names, conditions: [] };
    sets.set(key, { names: [...new Set([...set.names, ...names])], places: [...new Set([...set.places, ...places])], conditions: [...set.conditions, condition] });
  }
  return sets.size > 1 ? [...sets.values()].map(({ places, names, conditions }) => ({ place: listed(places), names, conditions })) : null;
}

/** A condition in a sentence: a bare number as "condition 2", never a bare "2". */
const conditionWords = (name: string) => (/^\d+$/.test(name.trim()) ? `condition ${name.trim()}` : name);

/** The sets in one sentence: each set's conditions and the channel they were measured on, then what that means. */
export function channelSetsSentence(sets: readonly ChannelSet[] | null): string {
  if (!sets) return "";
  const parts = sets.map((s) => `${listed(s.conditions.map(conditionWords))} on ${s.place}${s.names.length ? ` (${listed(s.names)})` : ""}`);
  return `The conditions were measured on different channels or stains: ${parts.join("; ")}. A difference between conditions measured on different channels or stains may come from the stain, not the samples.`;
}

// Conditions whose stacks were measured on different channels (a channel at another place, or stacks with another
// number of channels: an immunostain beside a Live/Dead stain) or with different stains at the same place (a channel
// named for another dye), said on the board and in Methods, since a difference between them may come from the stain
// rather than the sample (r13 walk-2 M4). Each stack is known by its channel set as the table records it: how many
// channels it has, the place of the one measured, and that channel's dye (when every stack's channel is named; else
// its place alone, r14 walk-2 L-a). Two conditions that share no such set are flagged, so an immunostain beside a
// Live/Dead stain is flagged even when both measured one dye; conditions that share a set (the same dye at two places,
// both used in each) are not (r15 depth walk R1), nor is one named dye among as many channels wherever it sits (a
// stain-first and a dye-first stack of one stain set, r16 depth D-3).

import type { Scalar } from "@/api/types";
import { channelUsed } from "./channelName";
import { listed } from "./format";

/** One channel set a condition's stacks were measured on: "channel 2 of 3" (or "channel 2" when the stacks' channel
    count is unknown), the dye names it went by, and how many of the conditions' stacks. */
interface ChannelUse {
  place: string;
  names: string[];
  stacks: number;
}

/** Conditions measured on the same channel sets, with those sets in the order first met. */
interface ChannelSet {
  channels: ChannelUse[];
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

/** The channel sets of a per-sample table (`channel_used`, `shape`, grouped by `groupColumn`) when two of its conditions
    share none, each group of conditions with the same sets in the order first met; null when every pair of conditions
    shares one, or the table does not say. */
export function channelSets(columns: readonly string[], rows: readonly (readonly Scalar[])[], groupColumn: string): ChannelSet[] | null {
  const [used, shape, group] = ["channel_used", "shape", groupColumn].map((c) => columns.indexOf(c)) as [number, number, number];
  if (used < 0 || group < 0) return null;
  const stacks = rows.flatMap((r) => {
    const place = channelPlace(r[used]);
    if (place === null) return [];
    const of = shape < 0 ? null : channelCount(r[shape]);
    const named = channelUsed(r[used]);
    const name = named && !/^Channel \d+$/.test(named) ? named : null;
    return [{ condition: String(r[group] ?? ""), place: `channel ${place + 1}${of === null ? "" : ` of ${of}`}`, name, of }];
  });
  // a named dye is part of a stack's set only when every stack names its own: an unnamed one says nothing more
  const allNamed = stacks.every((s) => s.name !== null);
  const byCondition = new Map<string, Map<string, ChannelUse>>();
  // what two conditions must share not to be apart: a named dye among as many channels, wherever it sits (a stain-first
  // and a dye-first stack of one stain set measure the same dye, r16 depth D-3); an unnamed channel its place
  const alike = new Map<string, Set<string>>();
  for (const s of stacks) {
    alike.set(s.condition, (alike.get(s.condition) ?? new Set()).add(allNamed ? `${s.of} of ${s.name}` : s.place));
    const held = byCondition.get(s.condition) ?? new Map<string, ChannelUse>();
    const key = allNamed ? `${s.place} (${s.name})` : s.place;
    const use = held.get(key) ?? { place: s.place, names: [], stacks: 0 };
    const names = s.name && !use.names.includes(s.name) ? [...use.names, s.name].sort() : use.names;
    held.set(key, { ...use, names, stacks: use.stacks + 1 });
    byCondition.set(s.condition, held);
  }
  const keys = [...alike.values()];
  const apart = keys.some((a, i) => keys.slice(i + 1).some((b) => ![...a].some((k) => b.has(k))));
  if (!apart) return null;
  const sets = new Map<string, { channels: Map<string, ChannelUse>; conditions: string[] }>();
  for (const [condition, held] of byCondition) {
    const key = JSON.stringify([...held.keys()].sort());
    const set = sets.get(key) ?? { channels: new Map<string, ChannelUse>(), conditions: [] };
    const channels = new Map(set.channels);
    for (const [k, use] of held) {
      const had = channels.get(k);
      channels.set(k, had ? { ...had, names: [...new Set([...had.names, ...use.names])].sort(), stacks: had.stacks + use.stacks } : use);
    }
    sets.set(key, { channels, conditions: [...set.conditions, condition] });
  }
  return [...sets.values()].map(({ channels, conditions }) => ({ channels: [...channels.values()], conditions }));
}

/** A condition in a sentence: a bare number as "condition 2", never a bare "2". */
const conditionWords = (name: string) => (/^\d+$/.test(name.trim()) ? `condition ${name.trim()}` : name);

/** One group's channel sets: each with its dye, and how many stacks when the group used more than one. */
function channelsWords(channels: readonly ChannelUse[]): string {
  const stacks = (n: number) => `${n} ${n === 1 ? "stack" : "stacks"}`;
  return listed(channels.map((c) => `${c.place}${c.names.length ? ` (${listed(c.names)})` : ""}${channels.length > 1 ? ` in ${stacks(c.stacks)}` : ""}`));
}

/** Why it matters, in plain words. */
const WHY = "These conditions were imaged with different stain sets, so one channel may not show the same thing in each, and a difference between them may come from the stain, not the samples.";

/** The sets in words: each group of conditions and only the channels its own stacks were measured on, then what that
    means; `lead` starts with "The conditions were measured on different channels or stains:" (Methods), which a notice
    titled so leaves out (a condition's own name is never recased). */
export function channelSetsSentence(sets: readonly ChannelSet[] | null, lead = true): string {
  if (!sets) return "";
  const parts = sets.map((s) => `${listed(s.conditions.map(conditionWords))} on ${channelsWords(s.channels)}`);
  const said = parts.join("; ");
  return `${lead ? `The conditions were measured on different channels or stains: ${said}` : said.replace(/^condition /, "Condition ")}. ${WHY}`;
}

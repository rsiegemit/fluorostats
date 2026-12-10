// Live/Dead's channels, checked before the run from each stack's metadata (the run would
// refuse them stack by stack, `viability.resolve_live_dead`): one channel for both, or a
// stack without the channels asked for. Each is said where it applies, in words.

import { basename } from "@/lib/format";
import type { Draft } from "./model";
import type { MappedProblem } from "./problems";

/** The two settings that choose the channels: an index, or null for the run to find them by name. */
export interface LiveDeadSettings {
  live_channel?: unknown;
  dead_channel?: unknown;
}

const index = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const channelName = (names: readonly string[], i: number) => names[i] ?? `Channel ${i + 1}`;

/** One channel chosen for both live and dead: the sentence for the settings, naming the other to choose; null otherwise. */
export function sameChannelProblem(settings: LiveDeadSettings, names: readonly string[]): string | null {
  const live = index(settings.live_channel);
  if (live === null || live !== index(settings.dead_channel)) return null;
  const other = names.findIndex((_, i) => i !== live);
  const role = live === 0 && other >= 0 ? "dead" : other >= 0 ? "live" : "dead";
  const fix = other >= 0 ? `choose ${names[other]} for ${role}` : "choose another for dead";
  return `Live and dead are the same channel (${channelName(names, live)}): ${fix}.`;
}

/** Why one stack cannot be counted with these settings, from its channel count; null when it can. */
function stackProblem(file: string, channels: number, settings: LiveDeadSettings): string | null {
  if (channels < 2) return `${file} has one channel, so it has no live and dead channels to count. Leave it out, or choose a stack imaged with both.`;
  for (const role of ["live", "dead"] as const) {
    const i = index(settings[`${role}_channel`]);
    if (i !== null && i >= channels) return `${file} has ${channels} channels, so it has no channel ${i + 1} for ${role}. Leave it out, or choose its channels again.`;
  }
  return null;
}

/** A problem per stack that has not the channels Live/Dead counts, pinned to its condition and tile. `channels`: each stack's channel count, once read. */
export function liveDeadProblems(draft: Draft, channels: ReadonlyMap<string, number>, settings: LiveDeadSettings): MappedProblem[] {
  return draft.conditions.flatMap((c) =>
    c.stacks.flatMap((st) => {
      const n = channels.get(st.path);
      const text = n === undefined ? null : stackProblem(basename(st.path), n, settings);
      return text ? [{ text, conditionId: c.id, conditionIds: [c.id], stackIds: [st.id], blank: false }] : [];
    }),
  );
}

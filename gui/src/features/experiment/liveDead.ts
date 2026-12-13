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

// The run's own rules for a channel's role by name (`viability.LIVE_DYES` / `DEAD_DYES` / `NOT_LIVE_DEAD`; keep in step):
// a stain or laser line named for the role, and the channels it never takes by position.
const LIVE_NAME = /calcein|fitc|fluorescein|alexa.*488|af\s*488|cf\s*488|(?<!\d)488(?!\d)|\blive\b|\bgreen\b/i;
const DEAD_NAME = /propidium|\bpi\b|ethd|ethidium|sytox|7-?aad|draq\s*7|to-?pro|tritc|(?<!\d)(?:561|594|640)(?!\d)|\bdead\b|\bred\b/i;
const NOT_LIVE_DEAD = /dapi|hoechst|draq\s*5|nucblue|phalloidin|ki-?67|\banti-|bright[\s_-]?field|\bbf\b|\bdic\b|\bphase\b|\btl\b|transmitted|\btrans\b/i;
const IMAGED_AS = /(?<!\d)(?:488|561|594|640)(?!\d)|\bgreen\b|\bred\b/gi;

/** Whether `name` names `role`'s dye, a dye's own name outranking a laser line or colour ("SYTOX Green" is dead); a nuclear or fixed-cell stain never does ("Phalloidin-488"). */
function namesRole(name: string, role: RegExp, other: RegExp): boolean {
  if (!role.test(name) || NOT_LIVE_DEAD.test(name)) return false;
  const dye = name.replace(IMAGED_AS, " ");
  return role.test(dye) || !other.test(dye);
}

/** Whether a channel's name shows a live dye, or a dead one, by the run's own rules. */
export const namesLive = (name: string) => namesRole(name, LIVE_NAME, DEAD_NAME);
export const namesDead = (name: string) => namesRole(name, DEAD_NAME, LIVE_NAME);

/** The channel the run would take by position for a role no channel name shows, as `viability.live_dead_channels` guesses it. */
function guessed(names: readonly string[], preferred: number, taken: number | null): number {
  const order = [...names.keys()].sort((a, b) => Number(a !== preferred) - Number(b !== preferred));
  const free = order.filter((i) => i !== taken);
  return (free.filter((i) => !NOT_LIVE_DEAD.test(names[i]!))[0] ?? free[0] ?? preferred);
}

/**
 * When no setting chooses the channels and every stack read would have a nuclear stain or transmitted light taken by
 * position as its live or dead channel (Hoechst and mCherry: no dead dye named, so Hoechst would count as dead), the
 * sentence that holds the run until the channels are chosen; null otherwise. Such a channel marks every cell (or none),
 * so its count is no viability. `stacks`: each stack's channel names.
 */
export function stainProblem(settings: LiveDeadSettings, stacks: readonly (readonly string[])[]): string | null {
  if (index(settings.live_channel) !== null && index(settings.dead_channel) !== null) return null;
  const wrong = stacks.map((names) => {
    if (names.length < 2) return null;
    const byName = (role: RegExp, other: RegExp) => names.findIndex((n) => namesRole(n, role, other));
    const liveNamed = byName(LIVE_NAME, DEAD_NAME);
    const deadNamed = byName(DEAD_NAME, LIVE_NAME);
    const live = index(settings.live_channel) ?? (liveNamed >= 0 ? liveNamed : guessed(names, 0, deadNamed >= 0 ? deadNamed : null));
    const dead = index(settings.dead_channel) ?? (deadNamed >= 0 ? deadNamed : guessed(names, 1, live));
    const role = NOT_LIVE_DEAD.test(names[dead] ?? "") ? "dead" : NOT_LIVE_DEAD.test(names[live] ?? "") ? "live" : null;
    return role ? { role, name: names[role === "dead" ? dead : live]! } : null;
  });
  const first = wrong[0];
  if (!first || wrong.some((w) => !w)) return null;
  return `No channel name shows a ${first.role} dye, and by position the run would count ${first.name} as ${first.role}, which is a nuclear stain or transmitted light, not a live or dead dye. Choose the live and dead channels in the settings.`;
}

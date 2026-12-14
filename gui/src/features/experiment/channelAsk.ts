// Run's question when no channel name says which channel an analysis measures (r15 ood L22): the run would take it by
// position, a guess; asked before it starts, as a missing pixel size is, never only disclosed in a banner and Methods.

import type { ChannelInfo, Param } from "@/api/types";
import type { SettingValues } from "@/components";
import { fromVocabulary } from "@/lib/vocabulary";
import { notLiveDead } from "@/lib/liveDeadDyes";
import { namesDead, namesLive } from "./liveDead";

// The run's rule for its signal channel (`preprocess.green_channel_index`), from the package's dyes.json: a signal dye's
// name, else the one channel that is no nuclear stain or transmitted light, else a position that passes over those.
const signal = fromVocabulary(({ dyes }) => ({ name: new RegExp(dyes.signal.join("|"), "i"), not: new RegExp(dyes.nuclear_or_transmitted.join("|"), "i") }));

/** The channels that are no nuclear stain or transmitted light, by index. */
const stained = (names: readonly string[]) => names.flatMap((n, i) => (signal().not.test(n) ? [] : [i]));

/** The settings Automatic chooses by name, each with whether a stack's channel names answer it. */
const RULES: Record<string, (names: readonly string[]) => boolean> = {
  channel: (names) => names.some((n) => signal().name.test(n)) || stained(names).length === 1,
  live_channel: (names) => names.some(namesLive),
  dead_channel: (names) => names.some(namesDead),
};

/** The channel the run takes by position (`preprocess.green_channel_index`, `viability.live_dead_channels`). */
function byPosition(setting: string, names: readonly string[]): number {
  if (setting === "dead_channel") return 1;
  if (setting === "live_channel") return 0;
  const at = names.length >= 2 && names.length <= 4 ? 1 : 0;
  const free = stained(names);
  return free.length && !free.includes(at) ? free[0]! : at;
}

/** The channel the run measures when no setting chooses it, by `preprocess.green_channel_index`'s order: a signal dye's name, else the one stain, else by position. */
export function signalChannel(names: readonly string[]): number {
  const named = names.findIndex((n) => signal().name.test(n));
  if (named >= 0) return named;
  const free = stained(names);
  return free.length === 1 ? free[0]! : byPosition("channel", names);
}

/** The channel the question opens on: the run's guess by position, but never a channel the run takes as neither live nor
    dead (a nuclear stain, Annexin V: `notLiveDead`), which no guess should lead the user to confirm with one click. */
const guessFor = (setting: string, names: readonly string[]): number | null => {
  const at = byPosition(setting, names);
  return setting !== "channel" && notLiveDead().test(names[at] ?? "") ? null : at;
};

export interface ChannelAsk {
  /** Each setting asked: its name, its label and the channel the run would take by position. */
  settings: { name: string; label: string; guess: number | null }[];
  /** The stacks' channels, by index, each named ("Channel 2" where the file names none). */
  channels: { index: number; name: string }[];
}

/**
 * The channel settings left to Automatic (`params` of kind channel with no default, unset in `settings`) that no name
 * among `channels` (the first stack's) answers, so the run would take them by position; null when every one is
 * answered by a name or chosen, or the stack has one channel.
 */
export function channelAsk(params: readonly Param[], settings: SettingValues, channels: readonly ChannelInfo[] | null): ChannelAsk | null {
  if (!channels || channels.length < 2) return null;
  const names = channels.map((c) => c.name);
  const asked = params.filter((p) => p.kind === "channel" && p.default == null && settings[p.name] == null && RULES[p.name] && !RULES[p.name]!(names));
  if (!asked.length) return null;
  return {
    settings: asked.map((p) => ({ name: p.name, label: p.label, guess: guessFor(p.name, names) })),
    channels: channels.map((c) => ({ index: c.index, name: c.name.trim() || `Channel ${c.index + 1}` })),
  };
}

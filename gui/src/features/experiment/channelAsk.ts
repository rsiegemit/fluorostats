// Run's question when no channel name says which channel an analysis measures (r15 ood L22): the run would take it by
// position, a guess; asked before it starts, as a missing pixel size is, never only disclosed in a banner and Methods.

import type { ChannelInfo, Param } from "@/api/types";
import type { SettingValues } from "@/components";
import { namesDead, namesLive } from "./liveDead";

/** The quantification's rule for its signal channel by name (`preprocess._GREEN_PATTERNS`; keep in step). */
const SIGNAL_NAME = /alexa.*488|fitc|gfp|green|factin|f-actin|488/i;

/** The settings Automatic chooses by name, each with the rule its name is read by. */
const RULES: Record<string, (name: string) => boolean> = {
  channel: (name) => SIGNAL_NAME.test(name),
  live_channel: namesLive,
  dead_channel: namesDead,
};

/** The channel the run takes by position (`preprocess.select_green_channel`, `viability.live_dead_channels`). */
const byPosition = (setting: string, n: number) => (setting === "dead_channel" ? 1 : setting === "live_channel" ? 0 : n >= 2 && n <= 4 ? 1 : 0);

export interface ChannelAsk {
  /** Each setting asked: its name, its label and the channel the run would take by position. */
  settings: { name: string; label: string; guess: number }[];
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
  const asked = params.filter((p) => p.kind === "channel" && p.default == null && settings[p.name] == null && RULES[p.name] && !names.some(RULES[p.name]!));
  if (!asked.length) return null;
  return {
    settings: asked.map((p) => ({ name: p.name, label: p.label, guess: byPosition(p.name, channels.length) })),
    channels: channels.map((c) => ({ index: c.index, name: c.name.trim() || `Channel ${c.index + 1}` })),
  };
}

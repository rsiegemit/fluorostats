// One rule for naming a channel wherever the interface shows one: its name as the stack's
// menus give it (the dye, when the file names it), else "Channel N" counted from 1, as the
// menus count. A name that only numbers its channel ("Ch1", "C2", "Channel 3") is no dye: the
// engine's rule (dyes.json's `placeholder`, read by gui/stacks.channel_label too).

import type { Scalar } from "@/api/types";
import { fromVocabulary } from "./vocabulary";

const placeholder = fromVocabulary(({ dyes }) => new RegExp(dyes.placeholder, "i"));

/** Whether a channel's name only numbers it ("Ch1", "C2", "CH0", "Ch_01", "Channel 3"): no dye, so it is named by its place. */
export const isPlaceholderChannel = (name: string): boolean => placeholder().test(name.trim());

/** The channel a run measured, from its record's `channel_used` ("<0-based index> (<name>)", or the bare
    index), in the one naming rule; null when there is none. The record itself is left as it is. */
export function channelUsed(value: Scalar | undefined): string | null {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? `Channel ${value + 1}` : null;
  if (typeof value !== "string" || !value) return null;
  const m = /^(\d+)(?: \((.*)\))?$/.exec(value);
  if (!m) return value;
  const name = m[2]?.trim();
  return name && !isPlaceholderChannel(name) ? name : `Channel ${Number(m[1]) + 1}`;
}

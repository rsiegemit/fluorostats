// One rule for naming a channel wherever the interface shows one: its name as the stack's
// menus give it (the dye, when the file names it), else "Channel N" counted from 1, as the
// menus count.

import type { Scalar } from "@/api/types";

/** The channel a run measured, from its record's `channel_used` ("<0-based index> (<name>)", or the bare
    index), in the one naming rule; null when there is none. The record itself is left as it is. */
export function channelUsed(value: Scalar | undefined): string | null {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? `Channel ${value + 1}` : null;
  if (typeof value !== "string" || !value) return null;
  const m = /^(\d+)(?: \((.*)\))?$/.exec(value);
  if (!m) return value;
  return m[2]?.trim() || `Channel ${Number(m[1]) + 1}`;
}

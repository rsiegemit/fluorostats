// Stacks of one experiment whose channels are not the others' (a DAPI stack among Live/Dead
// stacks): read from each stack's channel names before a run, and from the run's table after.

import type { Table } from "@/api/types";

export interface StackChannels {
  label: string;
  names: readonly string[];
}

export interface ChannelOutlier {
  label: string;
  names: readonly string[];
  /** The channel names most stacks have. */
  usual: readonly string[];
}

const key = (names: readonly string[]) => JSON.stringify(names);

/** Stacks whose channel names differ from the set more than half of the stacks have (none when no set is). */
export function channelOutliers(stacks: readonly StackChannels[]): ChannelOutlier[] {
  const counts = new Map<string, number>();
  for (const st of stacks) counts.set(key(st.names), (counts.get(key(st.names)) ?? 0) + 1);
  const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (n * 2 <= stacks.length) return [];
  const usual = JSON.parse(top) as string[];
  return stacks.filter((st) => key(st.names) !== top).map((st) => ({ label: st.label, names: st.names, usual }));
}

const and = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "no channels") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "Day 5 (1) has DAPI and Alexa Fluor 647, not Alexa Fluor 488 and PI like the other stacks: …". */
export const outlierSentence = (o: ChannelOutlier) => `${o.label} has ${and(o.names)}, not ${and(o.usual)} like the other stacks: its live and dead channels would be wrong.`;

/** A run table's stacks measured on other live and dead channels than most (`live_channel_name`, `dead_channel_name`), as a warning line and its detail. */
export function channelTableWarning(table: Table): { summary: string; detail: string } | null {
  const [si, li, di] = ["stack", "live_channel_name", "dead_channel_name"].map((c) => table.columns.indexOf(c)) as [number, number, number];
  if (si < 0 || li < 0 || di < 0) return null;
  const odd = channelOutliers(table.rows.map((r) => ({ label: String(r[si] ?? ""), names: [String(r[li] ?? ""), String(r[di] ?? "")] })));
  if (!odd.length) return null;
  const pair = (names: readonly string[]) => `live ${names[0]}, dead ${names[1]}`;
  return {
    summary: `${odd.length} ${odd.length === 1 ? "stack was" : "stacks were"} measured on other channels than the rest`,
    detail: `${odd.map((o) => `${o.label}: ${pair(o.names)}`).join("; ")} (the other stacks: ${pair(odd[0]!.usual)}).`,
  };
}

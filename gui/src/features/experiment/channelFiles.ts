// Fields saved one file per channel ("Ctrl1_C0.tif", "Ctrl1_C1.tif"), which a run refuses (each channel would count as a
// sample of its own). The package's rule finds them (`POST /api/files/channels`); this says where they sit, beside the
// condition, and offers to leave out the files of each channel, before the run rather than after it (r19 N5).

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { basename } from "@/lib/format";
import type { Draft } from "./draft";
import type { MappedProblem } from "./problems";

/** The fields among a run's files that are saved one file per channel, each its files (as given) in channel order, asked of
    the server once the list is known; `pending` while it is asked. */
export function useChannelFiles(paths: readonly string[]): { fields: string[][]; pending: boolean } {
  const enabled = paths.length > 1;
  const q = useQuery({ queryKey: keys.channelFiles(paths), queryFn: () => api.channelFiles(paths), enabled, staleTime: Infinity, retry: false });
  return { fields: q.data?.map((f) => f.paths) ?? [], pending: enabled && q.isPending };
}

/** One problem for every field of a run saved so: what is wrong, beside the first condition holding one, and for each
    channel (by its place in the fields: every field of a run has the same channels) the stacks of every condition to
    leave out so the other channels are measured, one button per channel (r21 N14). */
export function channelFileProblems(draft: Draft, fields: readonly (readonly string[])[]): MappedProblem[] {
  const held = new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)));
  const here = fields.filter((f) => f.some((p) => held.has(p)));
  const first = here[0];
  const home = draft.conditions.find((c) => here.some((f) => f.some((p) => c.stacks.some((st) => st.path === p))));
  if (!first || !home) return [];
  const [a, b] = first.map(basename);
  const why = "each channel would be measured as a sample of its own";
  const text =
    here.length === 1
      ? `${a} and ${b} are one field saved as one file per channel, so ${why}. Leave out the files of the channels not to measure, or export the field as one file holding its channels.`
      : `${here.length} fields are saved as one file per channel (like ${a} and ${b}), so ${why}. Leave out the files of the channels not to measure, or export each field as one file holding its channels.`;
  const stacks = draft.conditions.flatMap((c) => c.stacks);
  const channels = first.map((file, i) => ({
    label: `Leave out files like ${basename(file)}`,
    stackIds: stacks.filter((st) => here.some((f) => f[i] === st.path)).map((st) => st.id),
  }));
  const paths = new Set(here.flat());
  return [{ text, conditionId: home.id, conditionIds: [home.id], stackIds: stacks.filter((st) => paths.has(st.path)).map((st) => st.id), blank: false, channels }];
}

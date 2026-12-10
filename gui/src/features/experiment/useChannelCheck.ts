import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { basename } from "@/lib/format";
import { channelOutliers, outlierSentence } from "@/lib/channels";
import type { ManifestKind } from "./manifest";
import { type Draft, stackLabel } from "./model";
import { blankSliceNotes } from "./stackChecks";

/** The analyses that read a live and a dead channel from every stack. */
const TWO_CHANNEL: readonly ManifestKind[] = ["viability"];

type Metas = Map<string, StackMeta>;

/** The stacks whose channel names are not the ones most stacks have, a sentence each. */
function channelNotes(draft: Draft, meta: Metas): string[] {
  const read = draft.conditions.flatMap((c) =>
    c.stacks.flatMap((st) => {
      const m = meta.get(st.path);
      return m ? [{ label: stackLabel(c, st), names: m.channels.map((ch) => ch.name) }] : [];
    }),
  );
  return channelOutliers(read).map(outlierSentence);
}

/** The blanks imaged with another number of slices than their condition's stacks, a sentence each. */
function sliceNotes(draft: Draft, meta: Metas): string[] {
  const slices = (p: string) => meta.get(p)?.shape[1];
  return blankSliceNotes(
    draft.conditions.map((c) => ({
      name: c.name,
      slices: c.stacks.flatMap((st) => slices(st.path) ?? []),
      blanks: c.blanks.flatMap((b) => {
        const n = slices(b);
        return n === undefined ? [] : [{ name: basename(b), slices: n }];
      }),
    })),
  );
}

/**
 * What each stack's metadata says before the run, a sentence each: a stack whose channel
 * names are not the ones most stacks have (a DAPI stack among Live/Dead stacks), and a blank
 * imaged with another number of slices than its condition's stacks.
 */
export function useChannelCheck(draft: Draft, kind: ManifestKind | null, blanksUsed = false): string[] {
  const channels = !!kind && TWO_CHANNEL.includes(kind);
  const wanted = kind && (channels || blanksUsed) ? draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...(blanksUsed ? c.blanks : [])]) : [];
  const paths = [...new Set(wanted)];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const meta: Metas = new Map(paths.flatMap((p, i) => (metas[i]?.data ? [[p, metas[i].data] as const] : [])));
  return [...(channels ? channelNotes(draft, meta) : []), ...(blanksUsed ? sliceNotes(draft, meta) : [])];
}

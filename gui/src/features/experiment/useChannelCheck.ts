import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { channelOutliers, outlierSentence } from "@/lib/channels";
import type { ManifestKind } from "./manifest";
import { type Draft, stackLabel } from "./model";

/** The analyses that read a live and a dead channel from every stack. */
const TWO_CHANNEL: readonly ManifestKind[] = ["viability"];

/**
 * A sentence per stack whose channel names are not the ones most stacks of the experiment
 * have (a DAPI stack among Live/Dead stacks), from each stack's metadata, before the run.
 */
export function useChannelCheck(draft: Draft, kind: ManifestKind | null): string[] {
  const stacks = kind && TWO_CHANNEL.includes(kind) ? draft.conditions.flatMap((c) => c.stacks.map((st) => ({ label: stackLabel(c, st), path: st.path }))) : [];
  const metas = useQueries({ queries: stacks.map((st) => ({ queryKey: keys.meta(st.path), queryFn: () => api.meta(st.path), staleTime: Infinity })) });
  const read = stacks.flatMap((st, i) => {
    const meta = metas[i]?.data;
    return meta ? [{ label: st.label, names: meta.channels.map((c) => c.name) }] : [];
  });
  return channelOutliers(read).map(outlierSentence);
}

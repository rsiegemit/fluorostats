import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { basename } from "@/lib/format";
import { channelOutliers, outlierSentence } from "@/lib/channels";
import type { ManifestKind } from "./manifest";
import { type Draft, stackName } from "./model";
import { blankNotes, type Imaged } from "./stackChecks";

/** The analyses that read a live and a dead channel from every stack. */
const TWO_CHANNEL: readonly ManifestKind[] = ["viability"];

type Metas = Map<string, StackMeta>;

/** A stack whose channel names are not the ones most stacks have, with the sentence that says so. */
export interface OddChannels {
  stackId: string;
  label: string;
  sentence: string;
}

/** The stacks whose channel names are not the ones most stacks have. */
function oddChannels(draft: Draft, meta: Metas): OddChannels[] {
  const read = draft.conditions.flatMap((c) =>
    c.stacks.flatMap((st) => {
      const m = meta.get(st.path);
      return m ? [{ id: st.id, label: stackName(st), names: m.channels.map((ch) => ch.name) }] : [];
    }),
  );
  const out = channelOutliers(read);
  if (!out.length) return [];
  // the outliers, in the order read: the stacks without the usual names (labels may repeat across conditions)
  const usual = JSON.stringify(out[0]!.usual);
  const ids = read.filter((r) => JSON.stringify(r.names) !== usual).map((r) => r.id);
  return out.map((o, i) => ({ stackId: ids[i]!, label: o.label, sentence: outlierSentence(o) }));
}

/** A stack or blank as its metadata images it, or null before it is read. */
function imaged(path: string, meta: Metas): Imaged | null {
  const m = meta.get(path);
  return m ? { name: basename(path), slices: m.shape[1], zStep: m.voxel_size_um[0], yx: [m.shape[2], m.shape[3]] } : null;
}

/** What the depth run will say of each condition's blanks (one ending above its stacks, or of another size), a sentence each. */
function depthBlankNotes(draft: Draft, meta: Metas): string[] {
  return blankNotes(
    draft.conditions.map((c) => ({
      name: c.name,
      stacks: c.stacks.flatMap((st) => {
        const i = imaged(st.path, meta);
        return i ? [{ ...i, role: st.role }] : [];
      }),
      blanks: c.blanks.flatMap((b) => imaged(b, meta) ?? []),
    })),
  );
}

/**
 * What each stack's metadata says before the run, a sentence each (`notes`): a stack whose channel
 * names are not the ones most stacks have (a DAPI stack among Live/Dead stacks; those stacks are
 * also `odd`, for Run to ask about), and, for a depth run, a blank that ends above its condition's
 * stacks or was imaged at another size.
 */
export function useChannelCheck(draft: Draft, kind: ManifestKind | null, blanksUsed = false): { notes: string[]; odd: OddChannels[] } {
  const channels = !!kind && TWO_CHANNEL.includes(kind);
  const blanks = blanksUsed && kind === "depth";
  const wanted = kind && (channels || blanks) ? draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...(blanks ? c.blanks : [])]) : [];
  const paths = [...new Set(wanted)];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const meta: Metas = new Map(paths.flatMap((p, i) => (metas[i]?.data ? [[p, metas[i].data] as const] : [])));
  const odd = channels ? oddChannels(draft, meta) : [];
  return { notes: [...odd.map((o) => o.sentence), ...(blanks ? depthBlankNotes(draft, meta) : [])], odd };
}

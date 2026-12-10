import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { basename } from "@/lib/format";
import { channelOutliers, outlierSentence } from "@/lib/channels";
import type { ManifestKind } from "./manifest";
import { type Draft, stackName } from "./model";
import { blankNotes, unblankedNote, type BlankNote, type Imaged } from "./stackChecks";

/** The analyses that read a live and a dead channel from every stack. */
const TWO_CHANNEL: readonly ManifestKind[] = ["viability"];

type Metas = Map<string, StackMeta>;

/** The stacks whose channel names are not the ones most stacks have, a sentence each. */
function channelNotes(draft: Draft, meta: Metas): string[] {
  const read = draft.conditions.flatMap((c) =>
    c.stacks.flatMap((st) => {
      const m = meta.get(st.path);
      return m ? [{ label: stackName(st), names: m.channels.map((ch) => ch.name) }] : [];
    }),
  );
  return channelOutliers(read).map(outlierSentence);
}

/** A stack or blank as its metadata images it, or null before it is read. */
function imaged(path: string, meta: Metas): Imaged | null {
  const m = meta.get(path);
  return m ? { name: basename(path), slices: m.shape[1], zStep: m.voxel_size_um[0], yx: [m.shape[2], m.shape[3]] } : null;
}

/** What the depth run will say of the conditions' blanks (ending above their stacks, or of another size), a note per kind. */
function depthBlankNotes(draft: Draft, meta: Metas): BlankNote[] {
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

/** The metadata of `paths` read so far. */
function useMetas(paths: readonly string[]): Metas {
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  return new Map(paths.flatMap((p, i) => (metas[i]?.data ? [[p, metas[i].data] as const] : [])));
}

/**
 * What each stack's metadata says before the run, a sentence each: a stack whose channel
 * names are not the ones most stacks have (a DAPI stack among Live/Dead stacks).
 */
export function useChannelCheck(draft: Draft, kind: ManifestKind | null): string[] {
  const channels = !!kind && TWO_CHANNEL.includes(kind);
  const meta = useMetas(channels ? [...new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)))] : []);
  return channels ? channelNotes(draft, meta) : [];
}

/**
 * For an experiment whose analysis takes blanks: a condition without one among conditions with
 * one, and, for a depth run, a blank that ends above its condition's stacks or was imaged at
 * another size, a note per kind.
 */
export function useBlankCheck(draft: Draft, kind: ManifestKind | null, blanksUsed: boolean): BlankNote[] {
  const blanks = blanksUsed && kind === "depth";
  const meta = useMetas(blanks ? [...new Set(draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...c.blanks]))] : []);
  return [...(kind && blanksUsed ? unblankedNote(draft.conditions) : []), ...(blanks ? depthBlankNotes(draft, meta) : [])];
}

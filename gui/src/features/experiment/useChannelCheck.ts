import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { basename } from "@/lib/format";
import { channelOutliers } from "@/lib/channels";
import type { ManifestKind } from "./manifest";
import { type Draft, stackName } from "./model";
import { blankNotes, type Imaged } from "./stackChecks";

/** The analyses that read a live and a dead channel from every stack. */
const TWO_CHANNEL: readonly ManifestKind[] = ["viability"];

type Metas = Map<string, StackMeta>;

/** A stack whose channel names show no live or dead dye, with the sentence that says so. */
export interface OddChannels {
  stackId: string;
  label: string;
  sentence: string;
}

/** A channel name that says nothing of its stain: none, "Ch1", "C2", "Ch1-T1", "Channel 0" (the server's name for an unnamed one). */
const GENERIC_NAME = /^\s*(?:(?:ch(?:annel)?|c)[\s_-]*\d+(?:[\s_-]*t\d+)?)?\s*$/i;

/** Whether a stack's channel names say what they hold (any one not generic). */
export const informativeNames = (names: readonly string[]) => names.some((n) => !GENERIC_NAME.test(n));

type ChannelMeta = Pick<StackMeta, "live_dead_note"> & { channels?: readonly { name: string }[] };

/**
 * The stacks still counted that may be measured on the wrong channels: the server's `live_dead_note`
 * (`viability.channel_note`: no live or dead dye in its channel names) on a stack whose names say what it
 * holds and differ from the names most stacks have (`channelOutliers`: a DAPI and far-red stack among
 * Live/Dead stacks). Stacks whose names say nothing ("Ch1", "Ch2"), or that are named like most, are never
 * flagged: every stack is then read the same way (`positionNote`). None when the settings name both channels.
 */
export function oddChannels(draft: Draft, meta: ReadonlyMap<string, ChannelMeta>, explicit = false): OddChannels[] {
  if (explicit) return [];
  const counted = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === "primary"));
  const named = counted.flatMap((st) => {
    const names = meta.get(st.path)?.channels?.map((ch) => ch.name) ?? [];
    return informativeNames(names) ? [{ label: st.id, names }] : [];
  });
  const outliers = new Set(channelOutliers(named).map((o) => o.label));
  return counted.flatMap((st) => {
    const note = meta.get(st.path)?.live_dead_note;
    return note && outliers.has(st.id) ? [{ stackId: st.id, label: stackName(st), sentence: `${stackName(st)}: ${note}.` }] : [];
  });
}

/**
 * When the counted stacks' channel names show no live or dead dye yet none is flagged (they are all named
 * alike, or say nothing: "Ch1", "Ch2"), one sentence: the run takes live and dead by position, and the
 * settings choose them otherwise. Null when the names show both dyes, or the settings name both channels.
 */
export function positionNote(draft: Draft, meta: ReadonlyMap<string, ChannelMeta>, odd: readonly OddChannels[], explicit = false, oneStain: string | null = null): string | null {
  if (explicit) return null;
  const flagged = new Set(odd.map((o) => o.stackId));
  const unflagged = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === "primary" && !flagged.has(st.id) && meta.get(st.path)?.live_dead_note));
  if (!unflagged.length) return null;
  const channels = unflagged.map((st) => meta.get(st.path)?.channels?.length ?? 2);
  // one channel per stack: no channel choice can help, the data is not Live/Dead (each stack's own problem says so too)
  if (channels.every((n) => n < 2)) return `Every stack has one channel, so there are no live and dead channels to count${oneStain ? `: ${oneStain} measures a single stain` : ""}.`;
  const names = meta.get(unflagged[0]!.path)?.channels?.map((ch) => ch.name).filter(Boolean) ?? [];
  const shown = names.length ? ` (${names.join(", ")})` : "";
  return `The channel names${shown} do not show a live and a dead dye, so the run takes those channels by position: set the live and dead channels if that may be wrong.`;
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
 * names show no live or dead dye (a DAPI stack among Live/Dead stacks, unless `explicitChannels`;
 * those stacks are also `odd`, for Run to ask about), and, for a depth run, a blank that ends above its condition's
 * stacks or was imaged at another size. `oneStain`: the analysis offered when every stack has one channel.
 */
export function useChannelCheck(draft: Draft, kind: ManifestKind | null, blanksUsed = false, explicitChannels = false, oneStain: string | null = null): { notes: string[]; odd: OddChannels[] } {
  const channels = !!kind && TWO_CHANNEL.includes(kind);
  const blanks = blanksUsed && kind === "depth";
  const wanted = kind && (channels || blanks) ? draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...(blanks ? c.blanks : [])]) : [];
  const paths = [...new Set(wanted)];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const meta: Metas = new Map(paths.flatMap((p, i) => (metas[i]?.data ? [[p, metas[i].data] as const] : [])));
  const odd = channels ? oddChannels(draft, meta, explicitChannels) : [];
  const position = channels ? positionNote(draft, meta, odd, explicitChannels, oneStain) : null;
  return { notes: [...odd.map((o) => o.sentence), ...(position ? [position] : []), ...(blanks ? depthBlankNotes(draft, meta) : [])], odd };
}

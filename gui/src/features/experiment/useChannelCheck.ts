import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { ROLE, type StackMeta } from "@/api/types";
import { basename } from "@/lib/format";
import type { ManifestKind } from "./manifest";
import { type Draft, stackName } from "./model";
import { blankNotes, type BlankNote, type Imaged } from "./stackChecks";

/** The analyses that read a live and a dead channel from every stack. */
const TWO_CHANNEL: readonly ManifestKind[] = ["viability"];

type Metas = Map<string, StackMeta>;

/** A stack whose channel names show no live or dead dye, with the sentence that says so. */
export interface OddChannels {
  stackId: string;
  label: string;
  sentence: string;
  /** Its condition's name, and the server's note alone, for `groupedNotes`. */
  condition: string;
  note: string;
}

/** A stack by its condition and name, the condition once ("GelMA dextran 1", "Day 1 (2)"). */
const fullName = (o: OddChannels) => (o.label.toLowerCase().includes(o.condition.toLowerCase()) ? o.label : `${o.condition} ${o.label}`);

/** At most this many stacks are named in a grouped note; the rest are counted. */
const NAMED = 3;

/**
 * The odd stacks' notes, one line per distinct note, not per stack: "4 stacks (GelMA dextran 1, ALMA dextran 1,
 * ALMA dextran 2 and 1 more): no channel name shows a dead dye …", so fifteen stacks make one line, not fifteen.
 */
export function groupedNotes(odd: readonly OddChannels[]): string[] {
  const byNote = new Map<string, OddChannels[]>();
  for (const o of odd) byNote.set(o.note, [...(byNote.get(o.note) ?? []), o]);
  return [...byNote.entries()].map(([note, all]) => {
    if (all.length === 1) return all[0]!.sentence;
    const more = all.length > NAMED ? ` and ${all.length - NAMED} more` : "";
    return `${all.length} stacks (${all.slice(0, NAMED).map(fullName).join(", ")}${more}): ${note}.`;
  });
}

/**
 * The stacks still counted whose channel names show no live or dead dye (a DAPI and far-red stack among
 * Live/Dead stacks), from the server's `live_dead_note` (`viability.channel_note`): their channels would be
 * taken by position. None when the settings name both channels, which the run then uses as given.
 */
export function oddChannels(draft: Draft, meta: ReadonlyMap<string, Pick<StackMeta, "live_dead_note">>, explicit = false): OddChannels[] {
  if (explicit) return [];
  return draft.conditions.flatMap((c) =>
    c.stacks.flatMap((st) => {
      const note = st.role === ROLE.primary ? meta.get(st.path)?.live_dead_note : undefined;
      return note ? [{ stackId: st.id, label: stackName(st), sentence: `${stackName(st)}: ${note}.`, condition: c.name, note }] : [];
    }),
  );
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
 * What each stack's metadata says before the run, a sentence each (`notes`): a stack whose channel
 * names show no live or dead dye (a DAPI stack among Live/Dead stacks, unless `explicitChannels`;
 * those stacks are also `odd`, for Run to ask about).
 */
export function useChannelCheck(draft: Draft, kind: ManifestKind | null, explicitChannels = false): { notes: string[]; odd: OddChannels[] } {
  const channels = !!kind && TWO_CHANNEL.includes(kind);
  const meta = useMetas(channels ? [...new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)))] : []);
  const odd = channels ? oddChannels(draft, meta, explicitChannels) : [];
  return { notes: groupedNotes(odd), odd };
}

/** For a depth run with blanks: blanks that end above their condition's stacks or were imaged at another size, a note per kind. */
export function useBlankCheck(draft: Draft, kind: ManifestKind | null, blanksUsed: boolean): BlankNote[] {
  const blanks = blanksUsed && kind === "depth";
  const meta = useMetas(blanks ? [...new Set(draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...c.blanks]))] : []);
  return blanks ? depthBlankNotes(draft, meta) : [];
}

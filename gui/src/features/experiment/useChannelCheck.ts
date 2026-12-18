import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { ROLE, type StackMeta } from "@/api/types";
import { basename } from "@/lib/format";
import { channelOutliers } from "@/lib/channels";
import { stackName } from "./model";
import { blankNotes, deeperBlanks, type BlankNote, type Imaged } from "./stackChecks";
import { useHeaders } from "./headers";
import type { Draft } from "./draft";

type Metas = Map<string, StackMeta>;

/** A stack whose channel names show no live or dead dye, with the sentence that says so. */
export interface OddChannels {
  stackId: string;
  label: string;
  sentence: string;
  /** Its condition's name, and the server's note alone, for `groupedNotes`. */
  condition: string;
  note: string;
  /** Its channels as the file names them. */
  channels: string[];
}

/** " (DAPI, Alexa Fluor 647)", or nothing when the file names none. */
export const channelsOf = (o: OddChannels) => (o.channels.length ? ` (${o.channels.join(", ")})` : "");

/** What the server's channel note says of a stack the run will refuse for its channels (`viability.channel_note`). */
const CANNOT_MEASURE = "cannot be measured";

/** Whether the run will refuse these stacks for their channels (no live or dead dye), rather than read them by position. */
export const refused = (odd: readonly OddChannels[]) => odd.every((o) => o.note.includes(CANNOT_MEASURE));

/** The stacks of the channel question in a few words, without a full stop: "GelMA 5 days (1) has no live or dead dye"
    (`named`: with its channels, "… (DAPI, Alexa Fluor 647)"), or that they may be measured on the wrong channels. */
export function channelsPhrase(odd: readonly OddChannels[], named = false): string {
  const one = odd.length === 1;
  const who = one ? odd[0]!.label : `${odd.length} stacks`;
  const channels = named && one ? channelsOf(odd[0]!) : "";
  return refused(odd) ? `${who} ${one ? "has" : "have"} no live or dead dye${channels}` : `${who}${channels} may be measured on the wrong channels`;
}

/** Why a stack on other channels was left out (the channel question or note), for the run's record. */
export const NO_DYE_WHY = "no live or dead dye in its channel names";

/** A stack by its condition and name, the condition once and set apart ("Gelatin › dextran 1", "Day 1 (2)"): two names run together read as one (r12 walk-2 L11). */
const fullName = (o: OddChannels) => (o.label.toLowerCase().includes(o.condition.toLowerCase()) ? o.label : `${o.condition} › ${o.label}`);

/** At most this many stacks are named in a grouped note; the rest are counted. */
const NAMED = 3;

/**
 * The odd stacks' notes, one line per distinct note, not per stack: "4 stacks (Gelatin dextran 1, Alginate dextran 1,
 * Alginate dextran 2 and 1 more): no channel name shows a dead dye …", so fifteen stacks make one line, not fifteen.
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
  const counted = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary).map((st) => ({ st, condition: c.name })));
  const named = counted.flatMap(({ st }) => {
    const names = meta.get(st.path)?.channels?.map((ch) => ch.name) ?? [];
    return informativeNames(names) ? [{ label: st.id, names }] : [];
  });
  const outliers = new Set(channelOutliers(named).map((o) => o.label));
  return counted.flatMap(({ st, condition }) => {
    const note = meta.get(st.path)?.live_dead_note;
    const channels = meta.get(st.path)?.channels?.map((ch) => ch.name) ?? [];
    return note && outliers.has(st.id) ? [{ stackId: st.id, label: stackName(st), sentence: `${stackName(st)}: ${note}.`, condition, note, channels }] : [];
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
  const unflagged = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary && !flagged.has(st.id) && meta.get(st.path)?.live_dead_note));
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
  return m ? { name: basename(path), path, slices: m.shape[1], zStep: m.voxel_size_um[0], yx: [m.shape[2], m.shape[3]] } : null;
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
 * those stacks are also `odd`, for Run to ask about), grouped per note (`groupedNotes`), and one sentence when the
 * names say nothing or every stack has one channel (`positionNote`; `oneStain`: the analysis offered then). `liveDead`:
 * the analysis reads a live and a dead channel from every stack (catalog `checks_live_dead`); otherwise nothing is checked.
 */
export function useChannelCheck(draft: Draft, liveDead: boolean, explicitChannels = false, oneStain: string | null = null): { notes: string[]; odd: OddChannels[]; pending: boolean } {
  const { meta, pending } = useChannelMetas(liveDead ? [...new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)))] : []);
  const odd = liveDead ? oddChannels(draft, meta, explicitChannels) : [];
  const position = liveDead ? positionNote(draft, meta, odd, explicitChannels, oneStain) : null;
  return { notes: [...groupedNotes(odd), ...(position ? [position] : [])], odd, pending };
}

/**
 * Each stack's channels and live/dead note, from its file header (`POST /api/stack/headers`: no pixel read, so the
 * check is done in seconds), or from its metadata for a format read only with its pixels; `pending` until every
 * stack has answered, so Run never starts before the channel check it asks from (a stack it would refuse unasked).
 */
function useChannelMetas(paths: readonly string[]): { meta: Map<string, ChannelMeta>; pending: boolean } {
  const headers = useHeaders(paths);
  const byPixels = paths.filter((p) => headers.get(p)?.state === "unknown");
  const metas = useQueries({ queries: byPixels.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const fromMeta = new Map(byPixels.map((p, i) => [p, metas[i]] as const));
  const meta = new Map<string, ChannelMeta>();
  let pending = false;
  for (const p of paths) {
    const h = headers.get(p);
    if (h?.state === "read") meta.set(p, { live_dead_note: h.live_dead_note ?? "", channels: (h.channel_labels ?? []).map((name) => ({ name })) });
    else if (h?.state === "unknown" && fromMeta.get(p)?.data) meta.set(p, fromMeta.get(p)!.data!);
    // unreadable, or its metadata could not be read: nothing to check, and nothing to wait for
    else if (!h || (h.state === "unknown" && fromMeta.get(p)?.isPending)) pending = true;
  }
  return { meta, pending };
}

/** Each condition's primary stacks and the blanks it has and set aside, as read so far (`deeperBlanks`). */
function blankChoices(draft: Draft, meta: Metas) {
  const read = (paths: readonly string[]) => paths.flatMap((path) => {
    const i = imaged(path, meta);
    return i ? [{ ...i, path }] : [];
  });
  return draft.conditions.map((c) => ({
    id: c.id,
    name: c.name,
    stacks: read(c.stacks.filter((st) => st.role === "primary").map((st) => st.path)),
    blanks: read(c.blanks),
    setAside: read(c.setAside ?? []),
  }));
}

/**
 * For a depth run with blanks: blanks that end above their condition's stacks or were imaged at another size, a note per
 * kind; the first note offers the blanks set aside at the fill that reach as deep as the stacks (`deeperBlanks`), e.g.
 * after the short stacks were left out.
 */
export function useBlankCheck(draft: Draft, checked: boolean): BlankNote[] {
  const blanks = checked;
  const meta = useMetas(blanks ? [...new Set(draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...c.blanks, ...(c.setAside ?? [])]))] : []);
  if (!blanks) return [];
  const swap = deeperBlanks(blankChoices(draft, meta));
  return depthBlankNotes(draft, meta).map((n) => (n.short ? { ...n, swap } : n));
}

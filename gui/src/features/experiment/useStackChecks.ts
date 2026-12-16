import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { SettingValues } from "@/components";
import { type CheckedAnalysis, imagingNotes, unmeasurable } from "./imagingChecks";
import { imagingAsks, planesAsk, uncalibratedBlanks } from "./ImagingQuestions";
import type { Imaging, StackHeader } from "@/api/types";
import { useHeaders } from "./headers";
import { useImaging, useStackReads, useUnreadable } from "./thumbs";
import { useDuplicates } from "./Duplicates";
import { useChannelFiles } from "./channelFiles";
import type { Draft } from "./draft";

/** The settings a depth run analyses each stack with, as its check takes them (`preview.DepthIn`). */
const DEPTH_CHECKED = ["channel", "surface", "n_surface", "reducer"] as const;

/**
 * Why a depth run would skip each stack of `draft` (null: not a depth run), by path: each is checked with its
 * condition's blanks and the run's settings once the server has read it (`readable`), as the run would analyse it
 * (a profile with no signal at its surface once its blank is subtracted cannot be normalised).
 */
function useDepthPrecheck(draft: Draft | null, settings: SettingValues, readable: ReadonlySet<string>): Map<string, string> {
  const stacks = draft ? draft.conditions.flatMap((c) => c.stacks.filter((st) => readable.has(st.path)).map((st) => ({ path: st.path, blanks: c.blanks }))) : [];
  const given = Object.fromEntries(DEPTH_CHECKED.flatMap((k) => (settings[k] === undefined || settings[k] === null || settings[k] === "" ? [] : [[k, settings[k]]])));
  const checks = useQueries({
    queries: stacks.map((st) => ({
      queryKey: ["depth-check", st.path, st.blanks, given],
      queryFn: () => api.checkDepth({ path: st.path, blanks: st.blanks, ...given }),
      staleTime: Infinity,
      retry: false,
    })),
  });
  return new Map(stacks.flatMap((st, i) => (checks[i]?.data?.problem ? [[st.path, checks[i].data.problem] as const] : [])));
}

/** The stacks a header or picture said cannot be read (the picture's word wins), and every stack answered for: its
    header read or refused, or its picture drawn or refused (a format read only with its pixels). */
export function withHeaders(
  pictured: { unreadable: ReadonlyMap<string, string>; readable: ReadonlySet<string> },
  headers: ReadonlyMap<string, StackHeader>,
): { unreadable: ReadonlyMap<string, string>; answered: ReadonlySet<string> } {
  const refused = [...headers.values()].filter((h) => h.state === "unreadable");
  const unreadable = refused.length ? new Map([...refused.map((h) => [h.path, h.reason] as const), ...pictured.unreadable]) : pictured.unreadable;
  const byHeader = [...headers.values()].filter((h) => h.state !== "unknown").map((h) => h.path);
  return { unreadable, answered: new Set([...byHeader, ...pictured.readable, ...pictured.unreadable.keys()]) };
}

/** How each stack was imaged: its picture's word, else its header's (which cannot know an all-zero stack). */
export function headerImaging(drawn: ReadonlyMap<string, Imaging>, headers: ReadonlyMap<string, StackHeader>): ReadonlyMap<string, Imaging> {
  const fromHeaders = [...headers.values()].flatMap((h) => (h.imaging && !drawn.has(h.path) ? [[h.path, h.imaging] as const] : []));
  return fromHeaders.length ? new Map([...drawn, ...fromHeaders]) : drawn;
}

/**
 * What the stacks of a run say before it starts, from their headers and then their thumbnails: those the server cannot read
 * and those read that `analysis` cannot measure (a 2D image for an analysis of depth, an all-zero stack, and for a
 * depth run on `draft` a stack it would skip, `useDepthPrecheck`), together in `unreadable` (the run waits until they
 * are left out; `unfitPaths` names the second kind), the stacks read, sentences on pixel sizes or channels that
 * differ between the stacks measured, and the stacks in it twice.
 */
export function useStackChecks(stackPaths: readonly string[], settings: SettingValues, analysis: CheckedAnalysis | undefined, draft: Draft | null = null) {
  const pictured = useStackReads(stackPaths);
  const headers = useHeaders(stackPaths);
  const reads = useMemo(() => withHeaders(pictured, headers), [pictured, headers]);
  const drawn = useImaging(stackPaths);
  const imaging = useMemo(() => headerImaging(drawn, headers), [drawn, headers]);
  // every analysis measures each image of a multi-image file (a container's series, a folder of several stacks' planes) as a
  // sample, a manifest one as a stack of its own: counted so before the run (r16 app F3)
  const images = useMemo(() => new Map([...headers].flatMap(([path, h]) => ((h.series ?? 1) > 1 ? [[path, h.series!] as const] : []))), [headers]);
  const predicted = useDepthPrecheck(analysis?.surface_check ? draft : null, settings, pictured.readable);
  const predictedKey = JSON.stringify([...predicted]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `predicted` is rebuilt every render; its content is the key
  const unfit = useMemo(() => new Map([...unmeasurable(imaging, analysis, !!settings.planes), ...predicted]), [imaging, analysis, settings.planes, predictedKey]);
  const unreadable = useMemo(() => (unfit.size ? new Map([...reads.unreadable, ...unfit]) : reads.unreadable), [reads.unreadable, unfit]);
  const unfitPaths = useMemo(() => new Set(unfit.keys()), [unfit]);
  // of the stacks to measure (read, and fit for the analysis): how many have said how they were imaged so far
  const total = new Set(stackPaths.filter((p) => !reads.unreadable.has(p) && !unfit.has(p))).size;
  const conditionKey = JSON.stringify(draft?.conditions.map((c) => [c.name, c.stacks.map((st) => st.path)]) ?? []);
  const notes = useMemo(
    () => imagingNotes(new Map([...imaging].filter(([p]) => !unfit.has(p))), total, analysis, new Map(draft?.conditions.flatMap((c) => c.stacks.map((st) => [st.path, c.name.trim()] as const)) ?? [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draft's conditions by name and path are the key
    [imaging, unfit, total, analysis, conditionKey],
  );
  // stacks in the run twice (a linked folder, a copied file): Run asks before counting them again
  const duplicates = useDuplicates(stackPaths);
  // fields saved one file per channel, which a run refuses: said beside their condition, Run waits until they are left out
  const channelFiles = useChannelFiles(stackPaths);
  // time-lapses and files without a pixel size: Run asks what to measure, never assumes it
  // files that do not name their planes are asked about even when unfit as read: as channels they may well fit
  // the blanks without a pixel size too, counted apart as the run's header counts them (r15 desktop L15)
  const blankPaths = [...new Set(draft?.conditions.flatMap((c) => c.blanks) ?? [])];
  const blankHeaders = useHeaders(blankPaths);
  const bareBlanks = uncalibratedBlanks(blankPaths, blankHeaders);
  const asks = useMemo(() => {
    const ask = imagingAsks(new Map([...imaging].filter(([p]) => !unfit.has(p))));
    return { ...ask, uncalibrated: { ...ask.uncalibrated, blanks: bareBlanks }, planes: planesAsk(imaging) };
  }, [imaging, unfit, bareBlanks]);
  // how many stacks the server has answered for, by header or picture: Run waits for all, never "ready" before
  const progress = { done: reads.answered.size, total: new Set(stackPaths).size };
  // the stacks known to be readable, by header or picture: the checks Run waits for start on these at once
  const known = useMemo(() => new Set([...reads.answered].filter((p) => !unreadable.has(p))), [reads.answered, unreadable]);
  return { readable: pictured.readable, known, unreadable, unfitPaths, notes, duplicates: duplicates.groups, duplicatesPending: duplicates.pending, channelFiles, asks, progress, imaging, images };
}

/** Of the stacks left out (`paths`), those known to be unreadable (by header or picture) or that `analysis` cannot
    measure: a run records them as skipped, never as a choice. Asks for nothing but their headers. */
export function useSkipped(paths: readonly string[], analysis: CheckedAnalysis | undefined): string[] {
  const pictured = useUnreadable(paths);
  const headers = useHeaders(paths);
  const imaging = headerImaging(useImaging(paths), headers);
  const unfit = unmeasurable(imaging, analysis);
  return paths.filter((p) => pictured.has(p) || headers.get(p)?.state === "unreadable" || unfit.has(p));
}

/** Why a stack that cannot be used was left out, for the run's record: "could not be read: …", or "could not be measured: …"
    for one read that the analysis cannot measure (`unfit`). */
export const unusableWhy = (reason: string, unfit: boolean) => `${unfit ? "could not be measured" : "could not be read"}: ${reason.replace(/^[A-Za-z]*Error: /, "").replace(/[.\s]+$/, "")}`;

/** Each stack that cannot be used (`unreadable`), with the reason a run records for it (`unusableWhy`). */
export const unusableReasons = (unreadable: ReadonlyMap<string, string>, unfit: ReadonlySet<string>) => new Map([...unreadable].map(([path, why]) => [path, unusableWhy(why, unfit.has(path))] as const));

/** Why a stack in the run twice was left out, read after its count in Methods ("45 duplicating a stack kept in the run"; r13 walk-2 L25). */
export const DUPLICATE_WHY = "duplicating a stack kept in the run";

/** Leaving the experiment's stacks out of the run, each with an Undo (`leaveOutStacks`), each with why for the run's
    record: those that cannot be used, by id, each with its reason (`unreadable`, `unfit`); others, by path, with the reason given. */
export function useLeaveOutFiles(
  draft: Draft,
  leaveOutStacks: (ids: string[], why?: Readonly<Record<string, string>>) => void,
  unreadable: ReadonlyMap<string, string> = new Map(),
  unfit: ReadonlySet<string> = new Set(),
) {
  const idsAt = (paths: readonly string[]) => draft.conditions.flatMap((c) => c.stacks.filter((st) => paths.includes(st.path)).map((st) => st.id));
  // `why` is the reason the run records for each, never a default: a stack left out for another reason is not a copy (r38 synthetic N1)
  const leaveOutPaths = (paths: string[], why: string) => {
    const ids = idsAt(paths);
    leaveOutStacks(ids, Object.fromEntries(ids.map((id) => [id, why])));
  };
  const leaveOutUnreadable = (ids: string[]) => {
    const stacks = draft.conditions.flatMap((c) => c.stacks).filter((st) => ids.includes(st.id));
    leaveOutStacks(ids, Object.fromEntries(stacks.flatMap((st) => (unreadable.has(st.path) ? [[st.id, unusableWhy(unreadable.get(st.path)!, unfit.has(st.path))]] : []))));
  };
  return { leaveOutUnreadable, leaveOutPaths };
}

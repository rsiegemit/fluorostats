import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { SettingValues } from "@/components";
import { imagingNotes, unmeasurable } from "./imagingChecks";
import { imagingAsks } from "./ImagingQuestions";
import { useImaging, useStackReads } from "./thumbs";
import { useFolderLeaveOut } from "./folderLeaveOut";
import type { Draft } from "./model";
import { useDuplicates } from "./Duplicates";

/** The settings a depth run analyses each stack with, as its check takes them (`preview.DepthIn`). */
const DEPTH_CHECKED = ["channel", "surface", "n_surface", "reducer"] as const;

/**
 * Why a depth run would skip each stack of `draft` (null: not a depth run), by path: each is checked with its
 * condition's blanks and the run's settings once the server has read it (`readable`), as the run would analyse it
 * (a profile with no signal at its surface once its blank is subtracted cannot be normalised).
 */
export function useDepthPrecheck(draft: Draft | null, settings: SettingValues, readable: ReadonlySet<string>): Map<string, string> {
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

/**
 * What the stacks of a run say before it starts, from their thumbnails: those the server cannot read
 * and those read that `analysis` cannot measure (a 2D image for an analysis of depth, an all-zero stack, and for a
 * depth run on `draft` a stack it would skip, `useDepthPrecheck`), together in `unreadable` (the run waits until they
 * are left out; `unfitPaths` names the second kind), the stacks read, sentences on pixel sizes or channels that
 * differ between the stacks measured, and the stacks in it twice.
 */
export function useStackChecks(stackPaths: readonly string[], settings: SettingValues, analysis: string | undefined, draft: Draft | null = null) {
  const reads = useStackReads(stackPaths);
  const imaging = useImaging(stackPaths);
  const predicted = useDepthPrecheck(analysis === "depth" ? draft : null, settings, reads.readable);
  const predictedKey = JSON.stringify([...predicted]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `predicted` is rebuilt every render; its content is the key
  const unfit = useMemo(() => new Map([...unmeasurable(imaging, analysis), ...predicted]), [imaging, analysis, predictedKey]);
  const unreadable = useMemo(() => (unfit.size ? new Map([...reads.unreadable, ...unfit]) : reads.unreadable), [reads.unreadable, unfit]);
  const unfitPaths = useMemo(() => new Set(unfit.keys()), [unfit]);
  // of the stacks to measure (read, and fit for the analysis): how many have said how they were imaged so far
  const total = new Set(stackPaths.filter((p) => !reads.unreadable.has(p) && !unfit.has(p))).size;
  const notes = useMemo(() => imagingNotes(new Map([...imaging].filter(([p]) => !unfit.has(p))), total), [imaging, unfit, total]);
  // stacks in the run twice (a linked folder, a copied file): Run asks before counting them again
  const duplicates = useDuplicates(stackPaths);
  // time-lapses and files without a pixel size: Run asks what to measure, never assumes it
  const asks = useMemo(() => imagingAsks(new Map([...imaging].filter(([p]) => !unfit.has(p)))), [imaging, unfit]);
  return { readable: reads.readable, unreadable, unfitPaths, notes, duplicates, asks };
}

/**
 * Leaving files out of the run, each with an Undo: the condition sheet's stacks by id (`draft` given,
 * through `leaveOutStacks`), else a folder analysis's files of `folder` by path. `leaveOutPaths` takes paths either way.
 */
export function useLeaveOutFiles(draft: Draft | null, leaveOutStacks: (ids: string[]) => void, folder: string | null) {
  const leaveOutOfFolder = useFolderLeaveOut((st) => st.leaveOut);
  const leaveOutUnreadable = (ids: string[]) => (draft ? leaveOutStacks(ids) : folder && leaveOutOfFolder(folder, ids));
  const leaveOutPaths = (paths: string[]) =>
    leaveOutUnreadable(draft ? draft.conditions.flatMap((c) => c.stacks.filter((st) => paths.includes(st.path)).map((st) => st.id)) : paths);
  return { leaveOutUnreadable, leaveOutPaths };
}

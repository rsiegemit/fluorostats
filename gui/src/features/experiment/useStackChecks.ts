import { useMemo } from "react";
import type { SettingValues } from "@/components";
import { imagingNotes, unmeasurable } from "./imagingChecks";
import { imagingAsks } from "./ImagingQuestions";
import { thumbChannel, useImaging, useStackReads } from "./thumbs";
import { useFolderLeaveOut } from "./folderLeaveOut";
import type { Draft } from "./model";
import { useDuplicates } from "./Duplicates";

/**
 * What the stacks of a run say before it starts, from their thumbnails: those the server cannot read
 * and those read that `analysis` cannot measure (a 2D image for an analysis of depth, an all-zero stack),
 * together in `unreadable` (the run waits until they are left out; `unfitPaths` names the second kind), the
 * stacks read, sentences on pixel sizes or channels that differ between the stacks measured, and the stacks in it twice.
 */
export function useStackChecks(stackPaths: readonly string[], settings: SettingValues, analysis: string | undefined) {
  const reads = useStackReads(stackPaths, thumbChannel(settings));
  const imaging = useImaging(stackPaths);
  const unfit = useMemo(() => unmeasurable(imaging, analysis), [imaging, analysis]);
  const unreadable = useMemo(() => (unfit.size ? new Map([...reads.unreadable, ...unfit]) : reads.unreadable), [reads.unreadable, unfit]);
  const unfitPaths = useMemo(() => new Set(unfit.keys()), [unfit]);
  const notes = useMemo(() => imagingNotes(new Map([...imaging].filter(([p]) => !unfit.has(p)))), [imaging, unfit]);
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

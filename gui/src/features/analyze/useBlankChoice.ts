import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, transientRetry } from "@/api/hooks";
import type { Imaging } from "@/lib/blankMatch";
import { dirname } from "@/lib/format";
import { useListingWait } from "@/lib/host/openPaths";
import { blankCandidates, conditionOf, namedBlanks, resolveBlank, sharedBlanks } from "./blank";
import { useBlankEntries } from "./useBlankEntries";

/**
 * The blank (no-dye) stack in effect for the open stack, for an analysis that
 * `usesBlank` (the catalog's `uses_blank`): the user's choice for its folder or
 * the suggested one; of several files named like blanks, the one imaged like the
 * stack (from the stacks' metadata). `blankSettled` is false while the folder
 * listing, or that metadata, which the suggestion needs, is still loading.
 */
export function useBlankChoice(stackPath: string, usesBlank: boolean, several: boolean, blanks: Record<string, string | null>) {
  const folder = dirname(stackPath);
  const { files, entries, pending } = useBlankEntries(stackPath, usesBlank);
  const listed = useMemo(() => (entries ? blankCandidates(entries, stackPath) : []), [entries, stackPath]);
  // the suggestion reads how each file named like a blank was imaged: to choose among several, and so that one whose
  // header cannot be read is never suggested (its preview could only fail)
  const named = namedBlanks(listed);
  // a depth run's blanks are the Experiment's for the stack's whole condition (its deepest stack decides), so its stacks are read too
  const condition = useMemo(() => (files.data ? conditionOf(files.data.entries, stackPath) : undefined), [files.data, stackPath]);
  // every stack of it, as the run's fill reads them, so a deeper one late in the list changes the blank here as it does there
  // (r33 real-data E-2); only to choose among several blanks, which one blank never needs
  const siblings = several && condition && named.length > 1 ? condition.stacks : [];
  const paths = usesBlank && (several || blanks[folder] === undefined) && named.length > 0 ? [...new Set([stackPath, ...siblings, ...named.map((e) => e.path)])] : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity, retry: transientRetry })) });
  const imaging = new Map(paths.flatMap((p, i): [string, Imaging][] => (metas[i]?.data ? [[p, { slices: metas[i].data.shape[1], yx: [metas[i].data.shape[2], metas[i].data.shape[3]] }]] : [])));
  const unreadable = new Set(paths.filter((_, i) => metas[i]?.isError));
  const candidates = listed.filter((e) => !unreadable.has(e.path));
  const blankSettled = !usesBlank || ((files.isSuccess || files.isError) && !pending && metas.every((m) => m.isSuccess || m.isError));
  // a depth run averages the several blanks that go with a stack (the Experiment's), so until one is chosen its preview does too
  const shared = usesBlank && several ? sharedBlanks(candidates, stackPath, imaging, condition ? { ...condition, stacks: siblings } : undefined) : [];
  const group = shared.length > 1 ? shared : [];
  // the one blank a depth run takes is the Experiment's, not the one nearest the stack's own slice count (r31 walk E-1)
  const blank = usesBlank ? (blanks[folder] === undefined && shared.length === 1 ? shared[0]! : resolveBlank(blanks[folder], candidates, stackPath, imaging)) : null;
  // what the preview says it waits for while the listing is unanswered (r37 desktop-window N1)
  const blankWait = useListingWait(!blankSettled);
  return { folder, blank, group, averaged: group.length > 0 && blanks[folder] === undefined, blankSettled, blankWait };
}

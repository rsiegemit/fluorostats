import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFiles } from "@/api/hooks";
import type { Imaging } from "@/lib/blankMatch";
import { dirname } from "@/lib/format";
import { blankCandidates, namedBlanks, resolveBlank, sharedBlanks } from "./blank";

/**
 * The blank (no-dye) stack in effect for the open stack, for an analysis that
 * `usesBlank` (the catalog's `uses_blank`): the user's choice for its folder or
 * the suggested one; of several files named like blanks, the one imaged like the
 * stack (from the stacks' metadata). `blankSettled` is false while the folder
 * listing, or that metadata, which the suggestion needs, is still loading.
 */
export function useBlankChoice(stackPath: string, usesBlank: boolean, several: boolean, blanks: Record<string, string | null>) {
  const folder = dirname(stackPath);
  const files = useFiles(usesBlank ? folder : null);
  const listed = useMemo(() => (files.data ? blankCandidates(files.data.entries, stackPath) : []), [files.data, stackPath]);
  // the suggestion reads how each file named like a blank was imaged: to choose among several, and so that one whose
  // header cannot be read is never suggested (its preview could only fail)
  const named = namedBlanks(listed);
  const paths = usesBlank && (several || blanks[folder] === undefined) && named.length > 0 ? [stackPath, ...named.map((e) => e.path)] : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity, retry: false })) });
  const imaging = new Map(paths.flatMap((p, i): [string, Imaging][] => (metas[i]?.data ? [[p, { slices: metas[i].data.shape[1], yx: [metas[i].data.shape[2], metas[i].data.shape[3]] }]] : [])));
  const unreadable = new Set(paths.filter((_, i) => metas[i]?.isError));
  const candidates = listed.filter((e) => !unreadable.has(e.path));
  const blank = usesBlank ? resolveBlank(blanks[folder], candidates, stackPath, imaging) : null;
  const blankSettled = !usesBlank || ((files.isSuccess || files.isError) && metas.every((m) => m.isSuccess || m.isError));
  // a depth run averages the several blanks that go with a stack (the Experiment's), so until one is chosen its preview does too
  const shared = usesBlank && several ? sharedBlanks(candidates, stackPath, imaging) : [];
  const group = shared.length > 1 ? shared : [];
  return { folder, blank, group, averaged: group.length > 0 && blanks[folder] === undefined, blankSettled };
}

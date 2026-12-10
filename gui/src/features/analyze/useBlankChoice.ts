import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFiles } from "@/api/hooks";
import type { Imaging } from "@/lib/blankMatch";
import { dirname } from "@/lib/format";
import { blankCandidates, namedBlanks, resolveBlank } from "./blank";

/**
 * The blank (no-dye) stack in effect for the open stack, for an analysis that
 * `usesBlank` (the catalog's `uses_blank`): the user's choice for its folder or
 * the suggested one; of several files named like blanks, the one imaged like the
 * stack (from the stacks' metadata). `blankSettled` is false while the folder
 * listing, or that metadata, which the suggestion needs, is still loading.
 */
export function useBlankChoice(stackPath: string, usesBlank: boolean, blanks: Record<string, string | null>) {
  const folder = dirname(stackPath);
  const files = useFiles(usesBlank ? folder : null);
  const candidates = useMemo(() => (files.data ? blankCandidates(files.data.entries, stackPath) : []), [files.data, stackPath]);
  // only a choice among several blanks needs how each was imaged
  const named = namedBlanks(candidates);
  const paths = usesBlank && blanks[folder] === undefined && named.length > 1 ? [stackPath, ...named.map((e) => e.path)] : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const imaging = new Map(paths.flatMap((p, i): [string, Imaging][] => (metas[i]?.data ? [[p, { slices: metas[i].data.shape[1], yx: [metas[i].data.shape[2], metas[i].data.shape[3]] }]] : [])));
  const blank = usesBlank ? resolveBlank(blanks[folder], candidates, stackPath, imaging) : null;
  const blankSettled = !usesBlank || ((files.isSuccess || files.isError) && metas.every((m) => m.isSuccess || m.isError));
  return { folder, blank, blankSettled };
}

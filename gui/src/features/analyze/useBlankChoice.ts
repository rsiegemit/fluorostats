import { useMemo } from "react";
import { useFiles } from "@/api/hooks";
import { dirname } from "@/lib/format";
import { blankCandidates, resolveBlank } from "./blank";

/**
 * The blank (no-dye) stack in effect for the open stack, for an analysis that
 * `usesBlank` (the catalog's `uses_blank`): the user's choice for its folder or
 * the suggested one. `blankSettled` is false while the folder listing, which the
 * suggestion needs, is still loading.
 */
export function useBlankChoice(stackPath: string, usesBlank: boolean, blanks: Record<string, string | null>) {
  const folder = dirname(stackPath);
  const files = useFiles(usesBlank ? folder : null);
  const candidates = useMemo(() => (files.data ? blankCandidates(files.data.entries, stackPath) : []), [files.data, stackPath]);
  const blank = usesBlank ? resolveBlank(blanks[folder], candidates) : null;
  const blankSettled = !usesBlank || files.isSuccess || files.isError;
  return { folder, blank, blankSettled };
}

import { useMemo } from "react";
import { useFiles } from "@/api/hooks";
import type { AnalysisId } from "@/api/types";
import { dirname } from "@/lib/format";
import { blankCandidates, resolveBlank } from "./blank";
import { usesBlank } from "./requests";

/**
 * The blank (no-dye) stack in effect for the open stack: the user's choice for
 * its folder or the suggested one. `blankSettled` is false while the folder
 * listing, which the suggestion needs, is still loading.
 */
export function useBlankChoice(stackPath: string, id: AnalysisId, blanks: Record<string, string | null>) {
  const folder = dirname(stackPath);
  const files = useFiles(usesBlank(id) ? folder : null);
  const candidates = useMemo(() => (files.data ? blankCandidates(files.data.entries, stackPath) : []), [files.data, stackPath]);
  const blank = usesBlank(id) ? resolveBlank(blanks[folder], candidates) : null;
  const blankSettled = !usesBlank(id) || files.isSuccess || files.isError;
  return { folder, blank, blankSettled };
}

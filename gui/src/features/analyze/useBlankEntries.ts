import { useMemo } from "react";
import { useFiles } from "@/api/hooks";
import { dirname } from "@/lib/format";
import { useDatasetOf, useStacksUnder } from "@/features/jobs/useTreeStacks";

/**
 * The files Explore may offer as the blank of the stack at `stackPath`: its own folder's, and those of the folders of
 * only blanks beside the condition folders, which a fill subtracts from every condition (`blankFolderFiles`), so the
 * preview and the run use the same blanks (r35 synthetic N48). `pending` while the dataset's folders are read.
 */
export function useBlankEntries(stackPath: string, on = true) {
  const files = useFiles(on ? dirname(stackPath) : null);
  const under = useStacksUnder(useDatasetOf(on ? stackPath : null));
  const entries = useMemo(() => {
    if (!files.data) return undefined;
    const own = new Set(files.data.entries.map((e) => e.path));
    return [...files.data.entries, ...under.besideBlanks.filter((e) => !own.has(e.path))];
  }, [files.data, under.besideBlanks]);
  return { files, entries, pending: under.pending };
}

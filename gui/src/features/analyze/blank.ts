// Choosing the blank (no-dye) stack that sits beside the open stack.

import type { Entry } from "@/api/types";
import { isBlankName, naturalCompare } from "@/features/library/libraryModel";

/** Volume files in the folder that could be the blank: every volume but the open stack. */
export function blankCandidates(entries: Entry[], stackPath: string): Entry[] {
  return entries.filter((e) => e.kind === "volume" && e.path !== stackPath).sort((a, b) => naturalCompare(a.name, b.name));
}

/** The candidate whose name says it is a blank, if exactly that is obvious; else null. */
export function defaultBlank(candidates: Entry[]): string | null {
  return candidates.find((e) => isBlankName(e.name))?.path ?? null;
}

/** The blank in effect: the user's choice ("none" = no blank) or the default. */
export function resolveBlank(choice: string | null | undefined, candidates: Entry[]): string | null {
  if (choice === undefined) return defaultBlank(candidates);
  return choice;
}

// Choosing the blank (no-dye) stack that sits beside the open stack.

import type { Entry } from "@/api/types";

const BLANK_NAME = /control|blank|no.?fluo/i;

/** Volume files in the folder that could be the blank: every volume but the open stack. */
export function blankCandidates(entries: Entry[], stackPath: string): Entry[] {
  return entries.filter((e) => e.kind === "volume" && e.path !== stackPath).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The candidate whose name says it is a blank, if exactly that is obvious; else null. */
export function defaultBlank(candidates: Entry[]): string | null {
  return candidates.find((e) => BLANK_NAME.test(e.name))?.path ?? null;
}

/** The blank in effect: the user's choice ("none" = no blank) or the default. */
export function resolveBlank(choice: string | null | undefined, candidates: Entry[]): string | null {
  if (choice === undefined) return defaultBlank(candidates);
  return choice;
}

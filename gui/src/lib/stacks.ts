// Which entries of a folder listing are stacks to measure, and their order: blanks first, then natural order.

import type { Entry } from "@/api/types";
import { fileStem } from "./format";
import { looksLikeBlank, naturalCompare } from "./names";

/** Stacks open in the viewer; everything else does something else. */
export const isStack = (e: Entry) => e.kind === "volume" || e.kind === "image";

/** The one rule every count and stack list follows: a stack or image, never a preview snapshot beside a raw stack nor a label image or mask (as the analyses read a folder, `cli_paths.find_samples`), nor a plane of a stack saved plane by plane beside other images. Such a file still opens. */
export const countsAsStack = (e: Entry) => isStack(e) && !e.derived && !e.labels && !e.plane_of;

/** The stacks of a folder listing: blanks first, then natural order by name. */
export function folderStacks(entries: readonly Entry[]): Entry[] {
  return entries
    .filter(countsAsStack)
    .sort((a, b) => Number(looksLikeBlank(b.path)) - Number(looksLikeBlank(a.path)) || naturalCompare(fileStem(a.name), fileStem(b.name)));
}

// The planes of stacks saved plane by plane beside other images (`Entry.plane_of`), which no run reads as samples, in words.

import type { Listing } from "@/api/types";
import { basename, count, listed } from "@/lib/format";

/** The fill's note on the plane files of each folder read (`plane_of`): the stacks they belong to, and that each stack's
    planes need a folder of their own; none when no folder holds any. Such a file is no stack, so it is never filled. */
export function planeFilesNote(listings: readonly Listing[]): string[] {
  return listings.flatMap((l) => {
    const planes = l.entries.filter((e) => e.plane_of);
    if (!planes.length) return [];
    const stacks = [...new Set(planes.map((e) => e.plane_of!))];
    return [`${basename(l.path)} holds ${count(planes.length, "plane file")} of ${count(stacks.length, "stack")} (${listed(stacks)}) beside other images, so no run reads them: put each stack's planes in a folder of its own.`];
  });
}

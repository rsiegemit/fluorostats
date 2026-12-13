import type { Listing } from "@/api/types";
import { STACK_FORMATS } from "@/features/analyze/requests";
import { basename, listed } from "@/lib/format";
import { count } from "./model";


/** The single pictures (PNG, JPEG…) of the folders read, a picture saved from a raw stack beside it (`derived`) or a label image apart. */
export const picturesIn = (listings: readonly Listing[]) =>
  listings
    .flatMap((l) => l.entries)
    .filter((e) => e.kind === "image" && !e.derived && !e.label_of && !e.labels)
    .map((e) => e.path);

/** The fill's note on the pictures saved from a file beside them (`derived`: a stack's preview, a picture's copy): no
    sample, and said so all the same (r15 walk N1 (copies), paper G8); none when there are none. */
export function savedPicturesNote(listings: readonly Listing[]): string[] {
  const saved = listings.flatMap((l) => l.entries).filter((e) => e.kind === "image" && e.derived).map((e) => e.path);
  if (!saved.length) return [];
  const one = saved.length === 1;
  return [`${one ? basename(saved[0]!) : `${saved.length} pictures (${listed(saved.map(basename))})`} ${one ? "is a preview or copy of a file beside it" : "are previews or copies of files beside them"}: left out of the run.`];
}

/** What a folder of pictures only holds, for an analysis that reads stack files: never "no stacks" (r15 Live/Dead R15-4). */
export const picturesHere = (n: number) => `${count(n, "single picture")} (PNG, JPEG) here, and this analysis reads ${STACK_FORMATS}`;

/** A fill that made no condition, of folders holding single pictures: how many (`Filled.picturesOnly`); else nothing. */
export function picturesOnlyOf(conditions: readonly unknown[], listings: readonly Listing[]): { picturesOnly?: number } {
  const n = conditions.length ? 0 : picturesIn(listings).length;
  return n ? { picturesOnly: n } : {};
}

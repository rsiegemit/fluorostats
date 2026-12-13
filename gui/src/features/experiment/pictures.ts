import type { Listing } from "@/api/types";
import { STACK_FORMATS } from "@/features/analyze/requests";
import { count } from "./model";

/** The single pictures (PNG, JPEG…) of the folders read, a picture saved from a raw stack beside it (`derived`) or a label image apart. */
export const picturesIn = (listings: readonly Listing[]) =>
  listings
    .flatMap((l) => l.entries)
    .filter((e) => e.kind === "image" && !e.derived && !e.label_of && !e.labels)
    .map((e) => e.path);

/** What a folder of pictures only holds, for an analysis that reads stack files: never "no stacks" (r15 Live/Dead R15-4). */
export const picturesHere = (n: number) => `${count(n, "single picture")} (PNG, JPEG) here, and this analysis reads ${STACK_FORMATS}`;

/** A fill that made no condition, of folders holding single pictures: how many (`Filled.picturesOnly`); else nothing. */
export function picturesOnlyOf(conditions: readonly unknown[], listings: readonly Listing[]): { picturesOnly?: number } {
  const n = conditions.length ? 0 : picturesIn(listings).length;
  return n ? { picturesOnly: n } : {};
}

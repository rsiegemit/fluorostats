// Choosing the blank (no-dye) stack that sits beside the open stack.

import type { Entry } from "@/api/types";
import { blanksImagedLike, blanksNamedFor, blanksReaching, type Imaging, nameOf, rankBlanks } from "@/lib/blankMatch";
import { isBlankName, isLabelName, looksLikeBlank, naturalCompare } from "@/lib/names";

/** A file name without its extension: "deep" sorts before "deep2 (1)", as the names read. */
const stem = (name: string) => name.replace(/\.[^.]+$/, "");

/** Volume files in the folder that could be the blank: every volume but the open stack, in the order their names read;
    none no installed reader opens, none that is empty (0 bytes), and no label image or preview copy. */
export function blankCandidates(entries: Entry[], stackPath: string): Entry[] {
  return entries
    .filter((e) => e.kind === "volume" && e.path !== stackPath && !e.reader_missing && e.size !== 0 && !e.labels && !e.derived)
    .sort((a, b) => naturalCompare(stem(a.name), stem(b.name)));
}

/** The candidates whose names say they are blanks. */
export const namedBlanks = (candidates: Entry[]) => candidates.filter((e) => looksLikeBlank(e.name));

/** The blank select's choices: the candidates named as blanks, then every other stack (a dye stack is rarely the blank). */
export function blankGroups(entries: Entry[], stackPath: string): { blanks: Entry[]; others: Entry[] } {
  const all = blankCandidates(entries, stackPath);
  const blanks = namedBlanks(all);
  return { blanks, others: all.filter((e) => !blanks.includes(e)) };
}

/**
 * The blanks a run would subtract from the stack at `stackPath`, as the Experiment gives them to its condition: the files
 * whose names say blank (`isBlankName`), those naming the stack's material when some do, then, once all are read, those
 * that reach the stack or are imaged like it (`keepBlanksImagedLike`). A run averages several slice by slice.
 */
export function sharedBlanks(candidates: Entry[], stackPath: string, imaging: ReadonlyMap<string, Imaging> = new Map()): string[] {
  const named = blanksNamedFor([nameOf(stackPath)], candidates.filter((e) => isBlankName(e.path) && !isLabelName(e.path)).map((e) => e.path));
  const stack = imaging.get(stackPath);
  if (!stack || named.some((p) => !imaging.has(p))) return named;
  const read = named.map((path) => ({ ...imaging.get(path)!, path }));
  return (blanksReaching([stack], read) ?? blanksImagedLike([stack], read) ?? read).map((b) => b.path);
}

/**
 * The candidate whose name says it is a blank; of several, the one that goes with the stack at
 * `stackPath` (`rankBlanks`: its material, then its field and slices, from `imaging` as read so
 * far), so a blank of another size is never the first offered when one of its size is there. Else null.
 */
export function defaultBlank(candidates: Entry[], stackPath = "", imaging: ReadonlyMap<string, Imaging> = new Map()): string | null {
  const named = namedBlanks(candidates).map((e) => ({ path: e.path, imaging: imaging.get(e.path) ?? null }));
  return rankBlanks(stackPath, imaging.get(stackPath) ?? null, named)[0]?.path ?? null;
}

/** The blank in effect: the user's choice ("none" = no blank) or the default for the stack. */
export function resolveBlank(choice: string | null | undefined, candidates: Entry[], stackPath = "", imaging: ReadonlyMap<string, Imaging> = new Map()): string | null {
  if (choice === undefined) return defaultBlank(candidates, stackPath, imaging);
  return choice;
}

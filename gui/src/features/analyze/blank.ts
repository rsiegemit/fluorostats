// Choosing the blank (no-dye) stack that sits beside the open stack.

import type { Entry } from "@/api/types";
import { blanksImagedLike, blanksNamedFor, blanksReaching, type Imaging, nameOf, rankBlanks } from "@/lib/blankMatch";
import { basename, dirname } from "@/lib/format";
import { isBlankName, isLabelName, looksLikeBlank, naturalCompare } from "@/lib/names";
import { splitByName } from "@/lib/sampleNames";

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

/** The condition a fill of the folder would put the stack at `stackPath` in: its name and its stacks (the folder's stacks
    that are no blank or label image, split by name as a fill splits loose files, else all of them, the folder naming them). */
export interface Condition {
  name: string;
  stacks: string[];
}

export function conditionOf(entries: Entry[], stackPath: string): Condition {
  const samples = entries.filter((e) => e.kind === "volume" && !e.reader_missing && e.size !== 0 && !e.labels && !e.derived && !looksLikeBlank(e.name) && !isLabelName(e.path)).map((e) => e.path);
  const group = splitByName(samples)?.find(([, paths]) => paths.includes(stackPath));
  return group ? { name: group[0], stacks: group[1] } : { name: basename(dirname(stackPath)), stacks: samples.includes(stackPath) ? samples : [...samples, stackPath] };
}

/**
 * The blanks a run would subtract from the stack at `stackPath`, as the Experiment gives them to its `condition`
 * (`conditionOf`; the stack alone by default): the files whose names say blank (`isBlankName`), those naming the
 * condition's material when some do, then, once all are read, those that reach its deepest stack or are imaged like
 * most of its stacks (`keepBlanksImagedLike`, the same functions on the same inputs). A run averages several slice by slice.
 */
export function sharedBlanks(
  candidates: Entry[],
  stackPath: string,
  imaging: ReadonlyMap<string, Imaging> = new Map(),
  condition: Condition = { name: nameOf(stackPath), stacks: [stackPath] },
): string[] {
  const named = blanksNamedFor([condition.name, ...condition.stacks.map(nameOf)], candidates.filter((e) => isBlankName(e.path) && !isLabelName(e.path)).map((e) => e.path));
  const stacks = condition.stacks.map((p) => imaging.get(p));
  // a condition with a file not read is left as it is, as a fill leaves it
  if (stacks.some((st) => !st) || named.some((p) => !imaging.has(p))) return named;
  const read = named.map((path) => ({ ...imaging.get(path)!, path }));
  return (blanksReaching(stacks as Imaging[], read) ?? blanksImagedLike(stacks as Imaging[], read) ?? read).map((b) => b.path);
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

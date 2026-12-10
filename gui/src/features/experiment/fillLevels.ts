// Which folder level of a nested dataset names its conditions ("replicate 1 / Drug X / 2024-01-15 / field_01"):
// the one level whose names vary and read like treatments, while every other level reads like a replicate,
// a batch or a date. When more than one level could, nothing is guessed: the deepest folders stay the
// conditions and the user chooses the level.

import { naturalCompare } from "@/features/library/libraryModel";

/** A folder name that says which replicate, batch or day of imaging, not what was done: "replicate 2", "rep_3",
    "n1", "batch 4", "run 2", "plate 1", a bare number, or a date ("2024-01-15", "15.01.2024", "20240115"). */
const REPLICATE_OR_DATE =
  /^(?:(?:rep(?:licate)?|run|batch|exp(?:eriment)?|plate|well|field|fov|pos(?:ition)?|n|r)[\s_-]*\p{Nd}+|\p{Nd}+|\p{Nd}{4}-\p{Nd}{2}-\p{Nd}{2}|\p{Nd}{8}|\p{Nd}{1,2}[./-]\p{Nd}{1,2}[./-]\p{Nd}{2,4})$/iu;

/** The distinct names at each level of the leaves' folder paths, in natural order. */
export function levelNames(rels: readonly (readonly string[])[]): string[][] {
  const depth = Math.max(0, ...rels.map((r) => r.length));
  return Array.from({ length: depth }, (_, i) => [...new Set(rels.flatMap((r) => (r[i] !== undefined ? [r[i]!.trim()] : [])))].sort(naturalCompare));
}

/**
 * The level whose folders name the conditions, when exactly one level of two or more holds two or more names that are
 * not replicates or dates and every other level does (or holds one name). Null otherwise, and for paths of uneven depth.
 */
export function guessConditionLevel(rels: readonly (readonly string[])[]): number | null {
  if (!rels.length || rels.some((r) => r.length !== rels[0]!.length) || rels[0]!.length < 2) return null;
  const levels = levelNames(rels);
  const treatment = levels.map((names) => names.length >= 2 && !names.every((n) => REPLICATE_OR_DATE.test(n)));
  const bookkeeping = levels.map((names) => names.length < 2 || names.every((n) => REPLICATE_OR_DATE.test(n)));
  const found = treatment.flatMap((t, i) => (t ? [i] : []));
  return found.length === 1 && levels.every((_, i) => i === found[0] || bookkeeping[i]) ? found[0]! : null;
}

import { naturalCompare } from "@/lib/names";
import { fromVocabulary } from "@/lib/vocabulary";
// Which folder level of a nested dataset names its conditions ("replicate 1 / Drug X / 2024-01-15 / field_01"):
// the one level whose names vary and read like treatments, while every other level reads like a replicate,
// a batch or a date. When more than one level could, nothing is guessed: the deepest folders stay the
// conditions and the user chooses the level.


/** A folder name that says which replicate, batch or day of imaging, not what was done: "replicate 2", "rep_3",
    "n1", "batch 4", "run 2", "plate 1", a bare number, or a date ("2024-01-15", "15.01.2024", "20240115"). */
const replicateOrDate = fromVocabulary(({ units: { words } }) => new RegExp(`^(?:${words.date.join("|")}|(?:${words.level.join("|")})[\\s_-]*\\p{Nd}+|\\p{Nd}+)$`, "iu"));
/** The package's rule (`sample_names.names_a_level`, held alike by tests/replicate_words_cases.json): the words are units.json's. */
export const namesALevel = (name: string) => replicateOrDate().test(name.trim());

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
  const treatment = levels.map((names) => names.length >= 2 && !names.every(namesALevel));
  const bookkeeping = levels.map((names) => names.length < 2 || names.every(namesALevel));
  const found = treatment.flatMap((t, i) => (t ? [i] : []));
  return found.length === 1 && levels.every((_, i) => i === found[0] || bookkeeping[i]) ? found[0]! : null;
}

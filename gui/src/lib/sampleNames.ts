// Conditions read from a flat folder's file names, by the package's rule (sample_names.py, held alike by
// tests/sample_names_cases.json): which stacks are replicates of one condition ("4h_1",
// "4h_2"), which name another ("12 h (1)"), and which look like a sample's second field ("dextran 1_2").

import { basename, fileStem } from "./format";
import { naturalCompare } from "./names";
import { fromVocabulary, vocabulary } from "./vocabulary";

/** A folder name that says when or which batch, never what was done: a date, a bare number, or a label word's number
    ("batch 2", "Rep_3", "n1"), or a level word's letter ("Plate A") or number and letter ("Plate 1A"). The package's rule (`sample_names.names_a_session`): the words are units.json's, as the
    server serves them (`vocabulary.ts`). */
const sessionName = fromVocabulary(({ units: { words } }) => new RegExp(`^(?:${words.date.join("|")}|(?:${[...words.label, ...words.level].join("|")})[\\s_-]*\\p{Nd}+|(?:${words.level.join("|")})[\\s_-]*\\p{L}|(?:${words.level.filter((w) => w.length > 1).join("|")})[\\s_-]*\\p{Nd}+[\\s_-]*\\p{L}|\\p{Nd}+)$`, "iu"));
export const namesASession = (folder: string) => sessionName().test(folder.trim());

/** Whether sibling folders say when or which batch, never what was done: each by its own name, or every one a
    `words.session_sibling` word with a number of its own ("S1", "S2", "S3"; "S1" alone is a stack's name).
    The package's rule (`sample_names.names_sessions`). */
const numberedSession = (names: readonly string[], words: readonly string[]) => {
  const found = names.map((n) => /^(\p{L}+)[\s_-]*(\p{Nd}+)$/u.exec(n.trim()));
  const word = found[0]?.[1]?.toLowerCase() ?? "";
  return found.every((m) => m?.[1]?.toLowerCase() === word) && words.includes(word) && new Set(found.map((m) => Number(m?.[2]))).size === names.length;
};
export const namesSessions = (folders: readonly string[]) =>
  folders.length > 1 && (folders.every(namesASession) || numberedSession(folders, vocabulary().units.words.session_sibling));

/**
 * Why each stem looks like an extra field rather than a sample, keyed by stem: a short
 * question that follows the stack's name ("dextran 1_2: second field of dextran 1?").
 * - a numbered field ("field 2", "fov 3", "pos 2"; field 1 is the sample);
 * - an underscore repeat ("dextran 1_2") of a sample that is there ("dextran 1"); numbered
 *   replicates with no such sample ("4h_1", "4h_2", …) are samples, never extra fields;
 * - another image of a numbered sample ("dextran 3 dim" beside "dextran 3"); when the other
 *   image's name says it is the one to keep ("dextran 3 better", "best", "final", "redo", "retake"),
 *   the plain sample is the extra field instead.
 * Nothing is suggested when marking it all would leave fewer than three samples.
 */
export function suggestExtras(stems: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const have = new Set(stems.map((s) => s.toLowerCase()));
  for (const stem of stems) {
    const field = /\b(?:field|fov|pos(?:ition)?)[\s_-]*(\d+)\b/i.exec(stem);
    if (field && Number(field[1]) > 1) {
      out.set(stem, `field ${field[1]} of the same sample?`);
      continue;
    }
    const under = /^(.*\S)_(\d+)$/.exec(stem);
    if (under && Number(under[2]) > 1 && have.has(under[1]!.toLowerCase())) {
      out.set(stem, `second field of ${under[1]}?`);
      continue;
    }
    const sample = /^(\D*\d+)\b/.exec(stem)?.[1];
    if (sample && sample.length < stem.length && have.has(sample.toLowerCase())) {
      // a "better", "best", "final", "redo" or "retake" image is the one kept: the plain one is the extra field
      const keeper = KEEPER.test(stem.slice(sample.length));
      out.set(keeper ? (stems.find((st) => st.toLowerCase() === sample.toLowerCase()) ?? sample) : stem, keeper ? `an earlier image of ${stem}?` : `another field of ${sample}?`);
    }
  }
  return stems.length - out.size < MIN_SAMPLES ? new Map() : out;
}

/** Words in a second image's name that mark it as the one kept (a suggestion: the user confirms it). */
const KEEPER = /\b(?:better|best|final|redo|retake)\b/i;

/** The fewest samples a condition keeps when its suggested extra fields are marked. */
const MIN_SAMPLES = 3;

/** A replicate word and its number at the end of a name ("Sample_A_rep1", "WT r2", "KO n3"). */
const replicate = fromVocabulary(({ units: { words } }) => new RegExp(`[\\s_-]+(?:${words.replicate.join("|")})[\\s_-]?\\p{Nd}+$`, "iu"));

/** The words of a name that name its condition: without its replicate number
    ("12 h (2)" → "12 h", "4h_3" → "4h", "Sample_A_rep1" → "Sample_A", "Hydrogel 14D middle new1" → "Hydrogel 14D middle new"). */
export function groupOfStem(stem: string): string {
  // one replicate number: "(2)" at the end, else a trailing number
  const numbered = /\(\p{Nd}+\)\s*$/u.test(stem);
  const rest = stem.replace(/\s*\(\p{Nd}+\)\s*$/u, "").replace(/\s+/g, " ").trim();
  return numbered ? rest : rest.replace(replicate(), "").replace(/[\s_.-]*\p{Nd}+$/u, "").trim();
}

/** A word after a name's replicate number ("1_3 deep2", "dextran 3 retake"): the name before it ("1_3"). */
const AFTER_NUMBER = /^(.*\p{Nd})[\s_-]+\p{L}+\p{Nd}*$/u;

/**
 * Each sample's condition words (`groupOfStem`). A word after the replicate number ("1_3 deep2" beside "1_1",
 * "1_2") notes how that one was imaged, not another condition: such a sample joins the group of the name before
 * the word when other samples make that group. No word list decides it ("short fibre 1" stays "short fibre").
 */
export function sampleGroups(samples: readonly string[]): Map<string, string> {
  const own = new Map(samples.map((p) => [p, groupOfStem(fileStem(basename(p)))]));
  const bags = new Set([...own.values()].map(wordBag));
  return new Map(
    samples.map((p) => {
      const before = AFTER_NUMBER.exec(fileStem(basename(p)))?.[1];
      const joined = before ? groupOfStem(before) : "";
      return [p, joined && bags.has(wordBag(joined)) ? joined : own.get(p)!];
    }),
  );
}

/** Names that hold the same words in any order are one group ("middle new" and "new middle"). */
export const wordBag = (name: string) => name.toLowerCase().split(/\s+/).sort().join(" ");

/** `samples` grouped by `key`, each named by the spelling most of its members use (the first member's when none is commoner), when that makes two or more groups of at least `each` stacks each; else null. With `strays` a smaller group (one stack of its
    name beside groups of two) stays a group of its own, not blocking the split. */
function groupsBy(samples: readonly string[], key: (p: string) => string, name: (p: string) => string, each = 2, strays = false): [string, string[]][] | null {
  const groups = new Map<string, string[]>();
  for (const p of [...samples].sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))))) {
    const k = key(p);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const named = [...groups.values()].map((paths): [string, string[]] => [commonest(paths.map(name)), paths]).filter(([n]) => n);
  const big = named.filter(([, paths]) => paths.length >= each).length;
  if (named.length !== groups.size || big < 2 || (big < named.length && !strays)) return null;
  return named.sort(([a], [b]) => naturalCompare(a, b));
}

/** The spelling most files use; the first file's when none is commoner (a Map keeps first-seen order). */
function commonest(spellings: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const sp of spellings) counts.set(sp, (counts.get(sp) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

/** A name's words, split at spaces and underscores ("2024-03-01_WT_rep1" → "2024-03-01", "WT", "rep1"). */
const wordsOf = (path: string) => fileStem(basename(path)).trim().split(/[\s_]+/);

/** A word that says when, or which replicate or sample, never what was done: a date, a replicate token, a bare number, a
    sample's letter and number ("s1", as "s 1": `words.sample`). */
const notCondition = fromVocabulary(({ units: { words } }) => new RegExp(`^(?:${words.date.join("|")}|(?:${words.replicate.join("|")})?\\p{Nd}+|(?:${words.sample.join("|")})\\p{Nd}+)$`, "iu"));
/** The package's rule (`sample_names._NOT_CONDITION`, held alike by tests/replicate_words_cases.json): the words are units.json's. */
export const isNotCondition = (word: string) => notCondition().test(word);

/**
 * The samples grouped by the first word place whose words name conditions: the first word ("Lab Gel Dextra" with
 * "Lab Gel Dextran deep (1)": its material), unless every name has a date or number there
 * ("2024-03-01_WT_rep1": the second word, WT). Null when no place makes two or more groups of two.
 */
/** Whether `words` are one word, each with a number of its own ("sample1", "sample2"; "a1", "a2"): samples numbered under
    one name, not conditions; a number two names share ("Day1 a", "Day1 b") may be a condition's. The package's
    `sample_names._numbered` (r40 N-1). */
function numbered(words: readonly string[]): boolean {
  const found = words.map((w) => /^(\p{L}+)(\d+)$/u.exec(w));
  const unique = new Set(words.map((w) => w.toLowerCase())).size === words.length;
  // a plate well (A1, H12) is never a sample number (`sample_names._WELL`)
  const wells = words.every((w) => /^[A-P]\d{1,2}$/.test(w));
  return unique && found.every(Boolean) && new Set(found.map((m) => m![1]!.toLowerCase())).size === 1 && !wells;
}

function byWordPlace(samples: readonly string[], each = 2, strays = false): [string, string[]][] | null {
  const longest = Math.max(0, ...samples.map((p) => wordsOf(p).length));
  for (let i = 0; i < longest; i += 1) {
    const word = (p: string) => wordsOf(p)[i] ?? "";
    if (samples.every((p) => isNotCondition(word(p))) || numbered(samples.map(word))) continue;
    const split = groupsBy(samples, (p) => word(p).toLowerCase(), word, each, strays);
    if (split) return split;
  }
  return null;
}

/**
 * A flat folder's samples split into conditions by name ("4h_1…", "12 h (1)…", "1_3 deep"), the
 * words in any order; failing that, by the words at one place of the names (`byWordPlace`). Only when
 * that makes two or more conditions of at least `each` stacks each, else null; when no such split exists, one that leaves a
 * name of fewer stacks (a stray) a condition of its own beside them (r35 real-data N5). Folders of dates or batches
 * read each with `each` 1 (`names_a_session`): a stack of each name in every folder is one condition across them.
 */
export function splitByName(samples: string[], each = 2): [string, string[]][] | null {
  // plate wells (A1, B12) are each a condition of their own, never pooled by their row letter (`sample_names.split_by_name`)
  const stems = samples.map((p) => fileStem(basename(p)));
  const wells = stems.length > 0 && stems.every((s) => /^[A-P]\d{1,2}$/.test(s));
  const groups = wells ? new Map(samples.map((p, i) => [p, stems[i]!])) : sampleGroups(samples);
  const group = (p: string) => groups.get(p)!;
  // a stray never makes a split that none of the names read as
  return [false, true].reduce<[string, string[]][] | null>((found, strays) => found ?? groupsBy(samples, (p) => wordBag(group(p)), group, each, strays) ?? byWordPlace(samples, each, strays), null);
}

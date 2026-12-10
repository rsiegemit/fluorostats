// "Fill from folders": a data folder whose sub-folders are conditions becomes an
// experiment draft. Blanks are recognised by name (never a numbered "Control 2" among
// numbered siblings: Run asks about those), extra fields are suggested
// (never applied without a click) and everything is in natural order.

import { type Entry, type Listing, ROLE } from "@/api/types";
import { basename, fileStem, listed } from "@/lib/format";
import { isBlankName, isLabelName, naturalCompare } from "@/features/library/libraryModel";
import { orderedSeries } from "@/features/commands/commandModel";
import { type Condition, type Draft, count, makeStack, newId } from "./model";
import { CONTROL_SERIES } from "@/lib/color";
import { colorAt } from "./stackEdits";
import { blanksImagedLike, blanksNamedFor, type Imaging, imagingWords, nameOf } from "@/lib/blankMatch";

/** Entries that can be a sample in a batch analysis: z-stacks. One named like a label image or mask is never left out
    without a word: beside the image it labels it joins that image's condition afterwards (so it never splits the folder
    into conditions or becomes a blank), and Run asks whether to measure it (`markLabels`). */
const isVolume = (e: Entry) => e.kind === "volume" && !e.label_of;

/**
 * Why each stem looks like an extra field rather than a sample, keyed by stem: a short
 * question that follows the stack's name ("dextran 1_2: second field of dextran 1?").
 * - a numbered field ("field 2", "fov 3", "pos 2"; field 1 is the sample);
 * - an underscore repeat ("dextran 1_2") of a sample that is there ("dextran 1"); numbered
 *   replicates with no such sample ("4h_1", "4h_2", …) are samples, never extra fields;
 * - another image of a numbered sample ("dextran 3 dim" beside "dextran 3"); when the other
 *   image's name says it is the one to keep ("dextran 3 better", "best", "good", "final"),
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
      // a "better", "best", "good" or "final" image is the one kept: the plain one is the extra field
      const keeper = KEEPER.test(stem.slice(sample.length));
      out.set(keeper ? (stems.find((st) => st.toLowerCase() === sample.toLowerCase()) ?? sample) : stem, keeper ? `an earlier image of ${stem}?` : `another field of ${sample}?`);
    }
  }
  return stems.length - out.size < MIN_SAMPLES ? new Map() : out;
}

/** Words in a second image's name that mark it as the one kept. */
const KEEPER = /\b(?:better|best|good|final)\b/i;

/** The fewest samples a condition keeps when its suggested extra fields are marked. */
export const MIN_SAMPLES = 3;

/** A stack's name without its replicate number: "12 h (2)" → "12 h", "4h_3" → "4h", "Day 1 (1)" → "Day 1". */
const replicateGroup = (path: string) => fileStem(basename(path)).replace(/[\s_-]*(?:\(\d+\)|\d+)$/, "").trim();

/** The words of a sample's name that name its condition: without its replicate number or its imaging-depth word
    ("12 h (2)" → "12 h", "4h_3" → "4h", "1_3 deep2" → "1", "Hybrid 14D middle new1" → "Hybrid 14D middle new"). */
function sampleGroup(path: string): string {
  const stem = fileStem(basename(path));
  // one replicate number: "(2)" at the end, else a trailing number once the depth word is gone
  const numbered = /\(\d+\)\s*$/.test(stem);
  const rest = stem
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/\b(?:deep|short)\d*\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return numbered ? rest : rest.replace(/[\s_-]*\d+$/, "").trim();
}

/** Names that hold the same words in any order are one group ("middle new" and "new middle"). */
const wordBag = (name: string) => name.toLowerCase().split(/\s+/).sort().join(" ");

/** `samples` grouped by `key`, named by their first member's `name`, when that makes two or more groups of at least two stacks each; else null. */
function groupsBy(samples: readonly string[], key: (p: string) => string, name: (p: string) => string): [string, string[]][] | null {
  const groups = new Map<string, { name: string; paths: string[] }>();
  for (const p of [...samples].sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))))) {
    const k = key(p);
    const g = groups.get(k);
    groups.set(k, g ? { ...g, paths: [...g.paths, p] } : { name: name(p), paths: [p] });
  }
  const named = [...groups.values()].filter((g) => g.name);
  if (named.length < 2 || named.length !== groups.size || named.some((g) => g.paths.length < 2)) return null;
  return named.map((g): [string, string[]] => [g.name, g.paths]).sort(([a], [b]) => naturalCompare(a, b));
}

/** A name's first word ("Lab Gel Dextran deep (1)" → "Lab", "1_3 deep" → "1"): most often its material. */
const firstWord = (path: string) => fileStem(basename(path)).trim().split(/[\s_]+/)[0] ?? "";

/**
 * A flat folder's samples split into conditions by name ("4h_1…", "12 h (1)…", "1_3 deep"), the
 * words in any order; failing that, by their first word when it is shared ("Lab Gel Dextra" with
 * "Lab Gel Dextran deep (1)"). Only when that makes two or more conditions of at least two stacks
 * each, else null.
 */
function splitByName(samples: string[]): [string, string[]][] | null {
  return groupsBy(samples, (p) => wordBag(sampleGroup(p)), sampleGroup) ?? groupsBy(samples, (p) => firstWord(p).toLowerCase(), firstWord);
}

/** A stack's name ends in a replicate number ("Control 2", "control (2)", "s3"). */
const isNumbered = (path: string) => replicateGroup(path) !== fileStem(basename(path));

/** A stack's name without the words that call it a label image or mask ("Control 1 mask" → "Control 1"). */
const withoutLabelWords = (path: string) => fileStem(basename(path)).replace(/[\s_-]*\b(?:labels?|masks?|gt|ground ?truth|annotations?)\b/gi, "");

/** Numbered once the words of a label image or mask are dropped ("Control 1 mask" is a numbered sibling). */
const isNumberedSibling = (path: string) => isNumbered(path) || isNumbered(withoutLabelWords(path));

/** "Control 2" among numbered siblings ("Control 1", "s3"): a Control condition's sample, as likely as a blank, so fill
    never takes it for a blank by its name; it stays a sample and Run asks which it is. */
function numberedControl(path: string, siblings: readonly string[]): boolean {
  const stem = fileStem(basename(path));
  return /control/i.test(stem) && !/blank|no.?fluo/i.test(stem) && isNumbered(path) && siblings.some((p) => p !== path && isNumberedSibling(p));
}

/** The stacks of one folder that fill takes for blanks by their names. */
const blanksAmong = (paths: readonly string[]) => paths.filter((p) => isBlankName(p) && !isLabelName(p) && !numberedControl(p, paths));

/** Whether a flat folder's stacks name two or more conditions ("Day 1 (1)", "Day 5 (1)", …). */
export const splitsByName = (paths: readonly string[]) => {
  const blanks = blanksAmong(paths);
  return splitByName(paths.filter((p) => !blanks.includes(p))) !== null;
};

/** How a dataset whose stacks lie deeper than its first folders is read: each deepest folder a
    condition ("Control › day 1"), or each first folder one condition holding all below it. */
export type NestMode = "split" | "group";

/** Folder levels below the dataset that a fill reads (`fillFromFolder.listTree`). */
export const NEST_LEVELS = 3;

/** Between the folders of a nested condition's name: "Control › day 1". */
export const NEST_SEPARATOR = " › ";

export interface Filled {
  draft: Draft;
  /** What the fill could not use, in plain words. */
  notes: string[];
  /** How folders holding their stacks in sub-folders were read; absent when none do. */
  nested?: NestMode;
  /** Folders deeper than `NEST_LEVELS` were not read. */
  truncated?: boolean;
}

function conditionFrom(name: string, color: number, volumes: string[], sharedBlanks: string[]): Condition {
  const blanks = blanksAmong(volumes);
  const samples = volumes.filter((p) => !blanks.includes(p)).sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))));
  const extras = suggestExtras(samples.map((p) => fileStem(basename(p))));
  return {
    id: newId("c"),
    name: name.trim(),
    color: colorAt(color),
    blanks: blanks.length ? blanks : blanksNamedFor([name, ...samples.map(nameOf)], sharedBlanks),
    stacks: samples.map((p) => makeStack(p, extras.get(fileStem(basename(p))) ?? null)),
  };
}

const volumesOf = (listing: Listing | undefined) => (listing?.entries ?? []).filter(isVolume).map((e) => e.path);
// in the order of the names shown, which are trimmed ("   leading spaces" among the l's)
const foldersOf = (listing: Listing | undefined) => (listing?.entries ?? []).filter((e) => e.kind === "folder").sort((a, b) => naturalCompare(a.name.trim(), b.name.trim()));

/** A note per condition name that two folders share once the spaces around their names are trimmed. */
function trimClashes(folders: readonly string[]): string[] {
  const byName = new Map<string, string[]>();
  for (const f of folders) byName.set(f.trim(), [...(byName.get(f.trim()) ?? []), f]);
  return [...byName]
    .filter(([, raw]) => raw.length > 1 && new Set(raw).size > 1)
    .map(([name, raw]) => `The folders ${listed(raw.map((r) => `“${r}”`))} both read “${name}” without the spaces around them: rename one condition.`);
}
const samplesAmong = (volumes: string[]) => {
  const blanks = blanksAmong(volumes);
  return volumes.filter((p) => !blanks.includes(p));
};

/** A folder below a condition's first folder that holds stacks: its folder names from there, and its stacks and blanks. */
interface Leaf {
  rel: string[];
  volumes: string[];
}

/** The folders under `listing` holding stacks, depth first in natural order (a folder with stacks is not read further). */
function leavesUnder(listing: Listing | undefined, byPath: ReadonlyMap<string, Listing>, rel: string[] = []): Leaf[] {
  return foldersOf(listing).flatMap((f) => {
    const sub = byPath.get(f.path);
    const volumes = volumesOf(sub);
    return samplesAmong(volumes).length ? [{ rel: [...rel, f.name], volumes }] : leavesUnder(sub, byPath, [...rel, f.name]);
  });
}

/** One condition holding the stacks of every folder below its first one, each labelled by its sub-folders ("day 1 s1"). */
function groupedCondition(name: string, color: number, leaves: Leaf[], ownBlanks: string[], sharedBlanks: string[]): Condition {
  const blanks = ownBlanks.length ? ownBlanks : [...new Set(leaves.flatMap((l) => blanksAmong(l.volumes)))];
  const stacks = leaves.flatMap((l) =>
    samplesAmong(l.volumes)
      .sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))))
      .map((p) => ({ ...makeStack(p), label: `${l.rel.join(" ")} ${fileStem(basename(p))}` })),
  );
  return { id: newId("c"), name: name.trim(), color: colorAt(color), blanks: blanks.length ? blanks : blanksNamedFor([name, ...stacks.map((st) => nameOf(st.path))], sharedBlanks), stacks };
}

/** The conditions a first folder makes whose stacks lie in its sub-folders: one per deepest folder, or one for it all. */
function nestedConditions(name: string, at: number, leaves: Leaf[], ownBlanks: string[], sharedBlanks: string[], mode: NestMode): Condition[] {
  if (mode === "group") return [groupedCondition(name, at, leaves, ownBlanks, sharedBlanks)];
  return leaves.map((l, i) => conditionFrom([name, ...l.rel].map((n) => n.trim()).join(NEST_SEPARATOR), at + i, l.volumes, ownBlanks.length ? ownBlanks : sharedBlanks));
}

/** The note on folders that hold their stacks in sub-folders, saying how they were read. */
function nestedNote(names: string[], mode: NestMode): string {
  const one = names.length === 1;
  const who = `${listed(names)} ${one ? "holds its" : "hold their"} stacks in sub-folders`;
  return mode === "split" ? `${who}, so each sub-folder is a condition.` : `${who}: ${one ? "it takes" : "each condition takes"} the stacks of all its sub-folders.`;
}

/**
 * Conditions from a folder listing and the listings of the folders under it (`NEST_LEVELS` deep).
 * Each sub-folder with stacks is one condition; stacks beside the sub-folders
 * are ignored except blanks, which are shared by conditions without their own.
 * A sub-folder whose stacks lie in its own sub-folders ("Control/day 1/…") makes a condition of
 * each of those ("Control › day 1"), sharing its blanks, or with `mode` "group" one condition of
 * them all. A folder of stacks with no sub-folders is split by name ("4h_1", "12 h (1)") when the
 * names make two or more groups of replicates, each sharing the folder's blanks; otherwise
 * it becomes a single condition. `truncated`: deeper folders were not listed.
 */
export function conditionsFromFolders(root: Listing, subs: Listing[], mode: NestMode = "split", truncated = false): Filled {
  const notes: string[] = [];
  const byPath = new Map(subs.map((l) => [l.path, l]));
  const sorted = foldersOf(root);
  // a dose or time series (a base gel, ALMA 0.5 %, 1 %, 1.5 %) in its own order, the base first, as its trend and every board read it
  const series = orderedSeries(sorted.map((f) => f.name), null);
  const folders = series ? series.map((name) => sorted.find((f) => f.name === name)!) : sorted;
  const topVolumes = volumesOf(root);
  const sharedBlanks = blanksAmong(topVolumes);

  const conditions: Condition[] = [];
  const empty: string[] = [];
  const nested: string[] = [];
  for (const f of folders) {
    const listing = byPath.get(f.path);
    const volumes = volumesOf(listing);
    const leaves = samplesAmong(volumes).length ? [] : leavesUnder(listing, byPath);
    if (leaves.length) {
      nested.push(f.name);
      conditions.push(...nestedConditions(f.name, conditions.length, leaves, blanksAmong(volumes), sharedBlanks, mode));
    } else if (volumes.length) conditions.push(conditionFrom(f.name, conditions.length, volumes, sharedBlanks));
    else empty.push(f.name);
  }

  if (nested.length) notes.push(nestedNote(nested, mode));
  notes.push(...trimClashes(foldersOf(root).map((f) => f.name)));
  if (empty.length) notes.push(empty.length === 1 ? `${empty[0]} has no stacks, so it was left out.` : `${empty.length} folders have no stacks, so they were left out.`);
  const split = conditions.length ? null : splitByName(topVolumes.filter((p) => !sharedBlanks.includes(p)));
  if (split) {
    for (const [name, paths] of split) conditions.push(conditionFrom(name, conditions.length, paths, sharedBlanks));
    notes.push(`The folder has no sub-folders, so its stacks were split into conditions by name: ${split.map(([n]) => n).join(", ")}.`);
  } else if (!conditions.length && topVolumes.length) {
    conditions.push(conditionFrom(basename(root.path), 0, topVolumes, []));
  } else {
    const ignored = topVolumes.filter((p) => !sharedBlanks.includes(p));
    if (ignored.length && conditions.length)
      notes.push(
        `${ignored.length === 1 ? basename(ignored[0]!) : `${ignored.length} stacks`} beside the condition folders ${ignored.length === 1 ? "was" : "were"} left out.`,
      );
  }
  const marked = markLabels(conditions, [root, ...subs]);
  if (marked.n) notes.push(labelsNote(marked.n));
  if (marked.unplaced.length) notes.push(`${listed(marked.unplaced.map(nameOf))}: label ${marked.unplaced.length === 1 ? "image" : "images"} of a file that is not a stack here, so left out.`);
  return { draft: withControl(marked.conditions, root.path), notes, ...(nested.length ? { nested: mode } : {}), ...(truncated ? { truncated } : {}) };
}

/** The stacks the server names as label images or masks (`Entry.labels`), marked so Run asks about them, and how many. */
function markLabels(conditions: Condition[], listings: readonly Listing[]): { conditions: Condition[]; n: number; unplaced: string[] } {
  const entries = listings.flatMap((l) => l.entries).filter((e) => e.kind === "volume" && e.labels);
  const labelled = new Set(entries.map((e) => e.path));
  const beside = entries.filter((e) => e.label_of);
  const out = conditions.map((c) => {
    const own = c.stacks.map((st) => (labelled.has(st.path) ? { ...st, labels: true } : st));
    const mine = beside.filter((e) => c.stacks.some((st) => st.path === e.label_of)).map((e) => ({ ...makeStack(e.path), labels: true }));
    return { ...c, stacks: [...own, ...mine] };
  });
  const placed = new Set(out.flatMap((c) => c.stacks.map((st) => st.path)));
  return { conditions: out, n: out.reduce((a, c) => a + c.stacks.filter((st) => st.labels).length, 0), unplaced: beside.filter((e) => !placed.has(e.path)).map((e) => e.path) };
}

/** The note on stacks named like label images or masks: kept, and asked about at Run. */
export const labelsNote = (n: number) =>
  `${n === 1 ? "One stack is" : `${n} stacks are`} named like a label image or mask (ground truth for scoring, not a sample); Run asks whether to leave ${n === 1 ? "it" : "them"} out.`;

/**
 * Each condition holding several blanks keeps those imaged like most of its stacks (`blanksImagedLike`: a 30-slice
 * blank for 30-slice stacks, not a 100-slice one of another field), the others set aside with a note. `imaging`
 * holds what was read of each file; a condition with a file not read is left as it is.
 */
export function keepBlanksImagedLike(filled: Filled, imaging: ReadonlyMap<string, Imaging>): Filled {
  const notes: string[] = [];
  const conditions = filled.draft.conditions.map((c) => {
    const stacks = c.stacks.filter((st) => st.role === ROLE.primary).map((st) => imaging.get(st.path));
    const blanks = c.blanks.map((path) => ({ path, im: imaging.get(path) }));
    if (stacks.some((st) => !st) || blanks.some((b) => !b.im)) return c;
    const kept = blanksImagedLike(stacks as Imaging[], blanks.map((b) => ({ ...b.im!, path: b.path })));
    if (!kept) return c;
    const aside = c.blanks.filter((b) => !kept.some((k) => k.path === b)).map(nameOf);
    const was = aside.length === 1 ? "was" : "were";
    notes.push(`${c.name} takes ${listed(kept.map((k) => nameOf(k.path)))}, imaged like most of its stacks (${imagingWords(kept[0]!)}); ${listed(aside)} ${was} set aside.`);
    return { ...c, blanks: kept.map((k) => k.path) };
  });
  return notes.length ? { ...filled, draft: { ...filled.draft, conditions }, notes: [...filled.notes, ...notes] } : filled;
}

/** Why a fill found nothing, never claiming more than was read. */
export const nothingFound = ({ truncated }: Pick<Filled, "truncated">) => (truncated ? `No stacks in its first ${NEST_LEVELS} levels of sub-folders` : "No stacks here or in its sub-folders");

/** What a fill makes, in a few words: "4 conditions, 15 stacks". */
export function fillSummary(filled: Filled): string {
  const n = filled.draft.conditions.length;
  if (n === 0) return nothingFound(filled);
  const stacks = filled.draft.conditions.reduce((a, c) => a + c.stacks.length, 0);
  return `${count(n, "condition")}, ${count(stacks, "stack")}`;
}

/** A folder name that says it is the control ("Control", "ctrl", "untreated", "vehicle", "mock"). */
export const isControlName = (name: string) => /\b(?:control|ctrl|untreated|vehicle|mock)\b/i.test(name);

/** The conditions with the one named as the control (if exactly one is) first and in the control's grey. */
function withControl(conditions: Condition[], folder: string): Draft {
  const named = conditions.filter((c) => isControlName(c.name));
  if (named.length !== 1 || conditions.length < 2) return { conditions, folder, control: null };
  const control = named[0]!;
  const rest = conditions.filter((c) => c !== control).map((c, i) => ({ ...c, color: colorAt(i) }));
  return { conditions: [{ ...control, color: CONTROL_SERIES }, ...rest], folder, control: control.id };
}

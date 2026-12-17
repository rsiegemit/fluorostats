// "Fill from folders": a data folder whose sub-folders are conditions becomes an
// experiment draft. For an analysis that takes blanks, blanks are recognised by names that
// say so ("blank", "no fluo", "unstained"; never "control", a condition: Run asks about
// those), extra fields are suggested (never applied without a click) and everything is in
// natural order.

import { type Entry, type Listing, ROLE } from "@/api/types";
import { basename, dirname, fileStem, listed, namesApart, count } from "@/lib/format";
import { leftOutCopies } from "@/features/library/libraryModel";
import { makeStack, newId, sharedStems, stackLabel } from "./model";
import { CONTROL_SERIES } from "@/lib/color";
import { groupOfStem, namesSessions, sampleGroups, splitByName, suggestExtras, wordBag } from "@/lib/sampleNames";
import { guessConditionLevel, levelNames } from "./fillLevels";
import { colorAt } from "./stackEdits";
import { looseNote, withStraysLeftOut } from "./looseFiles";
import { planeFilesNote } from "./planeFiles";
import { picturesHere, picturesIn, picturesOnlyOf, savedPicturesNote } from "./pictures";
import { blanksNamedFor, chooseBlanks, type Imaging, imagingWords, nameOf, nearSlices } from "@/lib/blankMatch";
import type { Condition, Draft, DraftStack } from "./draft";
import { isBlankName, isLabelName, isLoneControl, mayBeBlankName, naturalCompare } from "@/lib/names";
import { orderedSeries, seriesNumbers } from "@/lib/series";

/** Entries that can be a sample in a batch analysis: z-stacks. One named like a label image or mask is never left out
    without a word: beside the image it labels it joins that image's condition afterwards (so it never splits the folder
    into conditions or becomes a blank), and Run asks whether to measure it (`markLabels`). */
const isVolume = (e: Entry) => e.kind === "volume" && !e.label_of && !e.derived && !e.plane_of;

/**
 * A lone condition's samples that look like different samples, not replicates of one ("a1", "b7", "c3"; never
 * "d1 (1)", "d1 (2)" nor "1", "2", "3"): two or more, each named apart (`sampleGroups`). Each with the condition it
 * would make, named by its file; null when they look like replicates, or the draft has other conditions, extra fields or label images.
 */
export function differentSamples(draft: Draft): [string, string][] | null {
  if (draft.conditions.length !== 1) return null;
  const stacks = draft.conditions[0]!.stacks;
  if (stacks.length < 2 || stacks.some((st) => st.role !== ROLE.primary || st.labels || st.timePoint !== undefined)) return null;
  const groups = sampleGroups(stacks.map((st) => st.path));
  const names = stacks.map((st) => groups.get(st.path)!);
  if (names.some((n) => !n) || new Set(names.map(wordBag)).size !== names.length) return null;
  return stacks.map((st, i) => [st.path, names[i]!]);
}

/** The lone condition's samples each a condition of its own, named by its file and with the condition's blanks (`differentSamples`). */
export function eachSampleACondition(draft: Draft): Draft {
  const samples = differentSamples(draft);
  if (!samples) return draft;
  const [c] = draft.conditions;
  const conditions = samples.map(([path, name], i) => ({ id: newId("c"), name, color: colorAt(i), blanks: [...c!.blanks], stacks: c!.stacks.filter((st) => st.path === path) }));
  return { ...draft, conditions, control: null };
}

/** The stacks of one folder that a fill takes for blanks. */
type BlanksOf = (paths: readonly string[]) => string[];

/** For an analysis that takes blanks: the stacks whose names say they hold no dye, never a label image or mask. */
const namedBlanks: BlanksOf = (paths) => paths.filter((p) => isBlankName(p) && !isLabelName(p));

/** For an analysis that takes none: every stack is a sample (Run asks about those named like blanks). */
const noBlanks: BlanksOf = () => [];

/** How a dataset whose stacks lie deeper than its first folders is read: each deepest folder a
    condition ("Control › day 1"), each first folder one condition holding all below it, the folders at
    one level naming the conditions ("level-1": "replicate 1 / Drug X / …" → Drug X), or a sample sheet
    beside the stacks naming each one's condition (`sampleSheet.ts`). "auto" (a fill's default) is "split" unless one
    level plainly names the conditions (`guessConditionLevel`). */
export type NestMode = "auto" | "split" | "group" | `level-${number}` | "sheet";

/** The folder level a mode names conditions by, or null. */
export const levelOf = (mode: NestMode) => (mode.startsWith("level-") ? Number(mode.slice("level-".length)) : null);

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
  /** For stacks two or more folders down: the folder names at each level, so the user can choose the one that names conditions. */
  levels?: string[][];
  /** A sample sheet beside the stacks that names each one's condition: its file name, offered as another way to fill. */
  sheet?: string;
  /** The data folder holds sub-folders of stacks: only then can folders, first or deeper, name the conditions. */
  folders?: boolean;
  /** Nothing was filled, and the folders read hold this many single pictures (PNG, JPEG), which the analysis does not read. */
  picturesOnly?: number;
  /** No z-stack was found, so its single pictures were filled as images: they are measured by a 2D analysis. */
  pictures?: boolean;
}

function conditionFrom(name: string, color: number, volumes: string[], sharedBlanks: string[], blanksOf: BlanksOf): Condition {
  const blanks = blanksOf(volumes);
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
const samplesAmong = (volumes: string[], blanksOf: BlanksOf) => {
  const blanks = blanksOf(volumes);
  return volumes.filter((p) => !blanks.includes(p));
};

/** A folder below a condition's first folder that holds stacks: its folder names from there, and its stacks and blanks. */
interface Leaf {
  rel: string[];
  volumes: string[];
}

/** The folders under `listing` holding stacks, depth first in natural order (a folder with stacks is not read further). */
function leavesUnder(listing: Listing | undefined, byPath: ReadonlyMap<string, Listing>, blanksOf: BlanksOf, rel: string[] = []): Leaf[] {
  return foldersOf(listing).flatMap((f) => {
    const sub = byPath.get(f.path);
    const volumes = volumesOf(sub);
    return samplesAmong(volumes, blanksOf).length ? [{ rel: [...rel, f.name], volumes }] : leavesUnder(sub, byPath, blanksOf, [...rel, f.name]);
  });
}

/** One condition holding the stacks of every folder below its first one, each labelled by its sub-folders ("day 1 s1"). */
function groupedCondition(name: string, color: number, leaves: Leaf[], ownBlanks: string[], sharedBlanks: string[], blanksOf: BlanksOf): Condition {
  const blanks = ownBlanks.length ? ownBlanks : [...new Set(leaves.flatMap((l) => blanksOf(l.volumes)))];
  const stacks = leaves.flatMap((l) =>
    samplesAmong(l.volumes, blanksOf)
      .sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))))
      .map((p) => ({ ...makeStack(p), label: `${l.rel.join(" ")} ${fileStem(basename(p))}` })),
  );
  return { id: newId("c"), name: name.trim(), color: colorAt(color), blanks: blanks.length ? blanks : blanksNamedFor([name, ...stacks.map((st) => nameOf(st.path))], sharedBlanks), stacks };
}

/** The conditions a first folder makes whose stacks lie in its sub-folders: one per deepest folder, or one for it all. */
function nestedConditions(name: string, at: number, leaves: Leaf[], ownBlanks: string[], sharedBlanks: string[], mode: NestMode, blanksOf: BlanksOf): Condition[] {
  if (mode === "group") return [groupedCondition(name, at, leaves, ownBlanks, sharedBlanks, blanksOf)];
  return leaves.map((l, i) => conditionFrom([name, ...l.rel].map((n) => n.trim()).join(NEST_SEPARATOR), at + i, l.volumes, ownBlanks.length ? ownBlanks : sharedBlanks, blanksOf));
}

/** Every folder holding stacks under the root's folders, with its folder names from the root ("replicate 1", "Drug X", "2024-01-15"). */
const allLeaves = (root: Listing, byPath: ReadonlyMap<string, Listing>, blanksOf: BlanksOf): Leaf[] =>
  foldersOf(root).flatMap((f) => {
    const volumes = volumesOf(byPath.get(f.path));
    return samplesAmong(volumes, blanksOf).length ? [{ rel: [f.name], volumes }] : leavesUnder(byPath.get(f.path), byPath, blanksOf, [f.name]);
  });

/** The conditions the folders at `level` name, each holding the stacks of every folder of that name, labelled by the other levels' names. */
function levelConditions(leaves: readonly Leaf[], level: number, sharedBlanks: string[], blanksOf: BlanksOf): Condition[] {
  const sorted = [...new Set(leaves.map((l) => (l.rel[level] ?? "").trim()))].sort(naturalCompare);
  const names = orderedSeries(sorted, null) ?? sorted;
  return names.map((name, i) => {
    const mine = leaves.filter((l) => (l.rel[level] ?? "").trim() === name);
    const blanks = [...new Set(mine.flatMap((l) => blanksOf(l.volumes)))];
    const stacks = mine.flatMap((l) =>
      samplesAmong(l.volumes, blanksOf)
        .sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))))
        .map((p) => ({ ...makeStack(p), label: [...l.rel.filter((_, j) => j !== level), fileStem(basename(p))].join(" ").trim() })),
    );
    return { id: newId("c"), name, color: colorAt(i), blanks: blanks.length ? blanks : blanksNamedFor([name, ...stacks.map((st) => nameOf(st.path))], sharedBlanks), stacks };
  });
}

/** The note on conditions named by the folders at one level. */
function levelNote(levels: readonly string[][], level: number, guessed: boolean): string {
  const like = (names: readonly string[]) => `“${names[0]}”`;
  const others = levels.flatMap((names, i) => (i === level ? [] : [like(names)]));
  const why = guessed ? ", the other levels reading like replicates or dates" : "";
  return `The folders like ${like(levels[level]!)} name the conditions${why}; the folders like ${listed(others)} label their stacks.`;
}

/** The note on a name held by one stack: a condition of its own beside the names of two or more, never one that makes the folder one condition (r35 real-data N5). */
function strayNote(split: readonly [string, string[]][]): string[] {
  const strays = split.filter(([, paths]) => paths.length < 2).map(([n]) => `“${n}”`);
  const one = strays.length === 1;
  return strays.length ? [`${listed(strays)} ${one ? "holds" : "hold"} one stack, so ${one ? "it is" : "each is"} a condition of its own beside the names of two or more.`] : [];
}

/** A split's groups with the files set aside from it added by their names: to the group of that name, else as a group of their own. */
function withAside(split: [string, string[]][], aside: readonly string[]): [string, string[]][] {
  return aside.reduce<[string, string[]][]>((groups, p) => {
    const name = groupOfStem(nameOf(p));
    const at = groups.findIndex(([n]) => wordBag(n) === wordBag(name));
    return at < 0 ? [...groups, [name, [p]]] : groups.map(([n, ps], i): [string, string[]] => [n, i === at ? [...ps, p] : ps]);
  }, split);
}

/** The note on conditions that are folders named like dates or batches, when the file names split into conditions of two or
    more stacks each across them (the CLI's hint, `cli_quant._hint_name_split`): the run would compare the days, not what was done.
    Empty when they do not, or the folders name what was done. */
function sessionFoldersNote(conditions: readonly Condition[], noun = "stack"): string[] {
  const groups = nameSplitOfSessions(conditions);
  if (!groups) return [];
  const folders = listed(conditions.map((c) => `“${c.name}”`));
  // a stack whose name stands alone ("IMG_0007") is in no group: said, so the groups' counts are the whole of what the names read as
  const placed = new Set(groups.flatMap((g) => g.stacks.map((st) => st.id)));
  const strays = [...new Set(conditions.flatMap((c) => c.stacks.filter((st) => !placed.has(st.id)).map((st) => `“${fileStem(basename(st.path))}”`)))];
  const stray = strays.length ? ` ${listed(strays)} ${strays.length === 1 ? "names" : "name"} no condition.` : "";
  // plate wells are each a condition, never pooled by row: a layout of one condition per row or column is the user's to make
  const wells = conditions.every((c) => c.stacks.every((st) => /^[A-P]\d{1,2}$/.test(fileStem(basename(st.path)))));
  const rows = wells ? " (each plate well a condition of its own; if a row or column of the plate is one condition, put its wells into one condition after the split)" : "";
  return [`${folders} ${SESSION_NOTE_WORDS}, yet the file names read as ${listed(groups.map((g) => `${g.name} (${count(g.stacks.length, noun)})`))}${rows}. If those are the conditions, make a condition of each and move its ${noun}s into it.${stray}`];
}

/** A fill's note as the sheet says it: the session note counts the run's samples ("6 images"), not always stacks (r35 app-real F1). */
export const noteIn = (note: string, draft: Draft, noun: string): string => (note.includes(SESSION_NOTE_WORDS) ? (sessionFoldersNote(draft.conditions, noun)[0] ?? note) : note);

/** How a note on session folders says what they are read as; `noteHolds` finds it by these words. */
const SESSION_NOTE_WORDS = "read as dates or batches, not what was done";

/** The conditions that are folders named like dates or batches, each folder's stacks split by their file names
    (`splitByName`, the rule the CLI's `--condition-from filename` reads), a name's stacks of every folder together, in
    the order the names first appear: two or more of them, each of at least two stacks. Null otherwise. */
function nameSplitOfSessions(conditions: readonly Condition[]): { name: string; stacks: DraftStack[]; from: Condition[] }[] | null {
  if (!conditions.length || !namesSessions(conditions.map((c) => c.name))) return null;
  const read = new Map<string, { name: string; stacks: DraftStack[]; from: Condition[] }>();
  for (const c of conditions) {
    for (const [name, paths] of splitByName(c.stacks.map((st) => st.path), 1) ?? []) {
      const had = read.get(wordBag(name));
      read.set(wordBag(name), { name: had?.name ?? name, stacks: [...(had?.stacks ?? []), ...c.stacks.filter((st) => paths.includes(st.path))], from: [...(had?.from ?? []), c] });
    }
  }
  const groups = [...read.values()].filter((g) => g.stacks.length >= 2);
  return groups.length < 2 ? null : groups;
}

/**
 * The draft with its conditions read from the file names, for folders named like dates or batches (`sessionFoldersNote`):
 * a condition for each name the files read as, with every stack kept as it is, the blanks of the folders it came from, and
 * recorded as named by file name (`--condition-from filename`, `Draft.namedBy`). Null when the names do not split every
 * stack, so none would be lost.
 */
export function splitByFileName(draft: Draft): Draft | null {
  const groups = nameSplitOfSessions(draft.conditions);
  if (!groups || groups.reduce((n, g) => n + g.stacks.length, 0) !== draft.conditions.reduce((n, c) => n + c.stacks.length, 0)) return null;
  const conditions = groups.map((g, i) => ({ id: newId("c"), name: g.name, color: colorAt(i), blanks: [...new Set(g.from.flatMap((c) => c.blanks))], stacks: g.stacks }));
  return { ...draft, ...withControl(labelledApart(conditions, draft), draft.folder ?? ""), namedBy: "filename" };
}

/** The split's conditions with their stacks labelled apart: where two stacks of one would read alike ("Ctrl_1" of two folders,
    which blocked Run, r31 real-data G-1), every stack of it keeps the label it had in its folder, the folder in it. */
function labelledApart(split: Condition[], before: Draft): Condition[] {
  const was = new Map(before.conditions.flatMap((c) => c.stacks.map((st) => [st.id, c] as const)));
  const sharedBefore = sharedStems(before);
  const sharedNow = sharedStems({ ...before, conditions: split });
  return split.map((c) => {
    const labels = c.stacks.map((st) => stackLabel(c, st, sharedNow).toLowerCase());
    if (new Set(labels).size === labels.length) return c;
    return { ...c, stacks: c.stacks.map((st) => ({ ...st, label: stackLabel(was.get(st.id)!, st, sharedBefore) })) };
  });
}

/** The note on folders that hold their stacks in sub-folders, saying how they were read. */
function nestedNote(names: string[], mode: NestMode): string {
  const one = names.length === 1;
  const who = `${listed(names)} ${one ? "holds its" : "hold their"} stacks in sub-folders`;
  return mode === "split" ? `${who}, so each sub-folder is a condition.` : `${who}: ${one ? "it takes" : "each condition takes"} the stacks of all its sub-folders.`;
}

/** A folder of only blank-named files beside folders of stacks is their blanks, shared by every condition as a blank file
    beside the stacks is, never a condition of its own (r33 real-data N2): the folders that make conditions, those that
    hold blanks, and the blanks every condition shares (`shared`, the top folder's own blank files first). */
function withBlankFolders(folders: Entry[], byPath: ReadonlyMap<string, Listing>, shared: string[], blanksOf: BlanksOf) {
  const holdsStacks = (f: Entry) => samplesAmong(volumesOf(byPath.get(f.path)), blanksOf).length > 0 || leavesUnder(byPath.get(f.path), byPath, blanksOf).length > 0;
  const blankFolders = folders.some(holdsStacks) ? folders.filter((f) => !holdsStacks(f) && volumesOf(byPath.get(f.path)).length > 0) : [];
  return { folders: folders.filter((f) => !blankFolders.includes(f)), blankFolders, sharedBlanks: [...shared, ...blankFolders.flatMap((f) => volumesOf(byPath.get(f.path)))] };
}

/** The files of those folders beside a dataset's condition folders (r35 synthetic N48): what a fill subtracts from every
    condition, so Explore offers them, and reads them as blanks beside the stack, as the fill does. */
export function blankFolderFiles(root: Listing, subs: readonly Listing[]): Entry[] {
  const byPath = new Map(subs.map((l) => [l.path, l]));
  return withBlankFolders(foldersOf(root), byPath, [], namedBlanks).blankFolders.flatMap((f) => (byPath.get(f.path)?.entries ?? []).filter(isVolume));
}

const blankFoldersNote = (blankFolders: readonly Entry[]) =>
  blankFolders.length ? [`${listed(blankFolders.map((f) => f.name))} hold${blankFolders.length === 1 ? "s" : ""} only files named like blanks, so they are the blanks of every condition.`] : [];

/**
 * Conditions from a folder listing and the listings of the folders under it (`NEST_LEVELS` deep).
 * Each sub-folder with stacks is one condition; stacks beside the sub-folders
 * are ignored except blanks, which are shared by conditions without their own.
 * A sub-folder whose stacks lie in its own sub-folders ("Control/day 1/…") makes a condition of
 * each of those ("Control › day 1"), sharing its blanks, or with `mode` "group" one condition of
 * them all. A folder of stacks with no sub-folders is split by name ("4h_1", "12 h (1)") when the
 * names make two or more groups of replicates, each sharing the folder's blanks; otherwise
 * it becomes a single condition. `truncated`: deeper folders were not listed.
 * Blanks are taken only for an analysis that `usesBlanks`, and only from names that say so (`isBlankName`):
 * otherwise, and for any "control", the stack is a sample (in a split folder, a lone "control" is its own condition).
 */
export function conditionsFromFolders(root: Listing, subs: Listing[], mode: NestMode = "auto", truncated = false, usesBlanks = true, blankTakers: readonly string[] = []): Filled {
  const blanksOf = usesBlanks ? namedBlanks : noBlanks;
  const notes: string[] = [];
  const byPath = new Map(subs.map((l) => [l.path, l]));
  const sorted = foldersOf(root);
  // a dose or time series (a base gel, Alginate 0.5 %, 1 %, 1.5 %) in its own order, the base first, as its trend and every board read it
  const series = orderedSeries(sorted.map((f) => f.name), null);
  const ordered = series ? series.map((name) => sorted.find((f) => f.name === name)!) : sorted;
  const topVolumes = volumesOf(root);
  const { folders, blankFolders, sharedBlanks } = withBlankFolders(ordered, byPath, blanksOf(topVolumes), blanksOf);
  // stacks the same number of folders down, two or more: the folders at one level name the conditions, when chosen or plain from the names
  const leaves = allLeaves(root, byPath, blanksOf);
  const even = leaves.length > 0 && leaves.every((l) => l.rel.length === leaves[0]!.rel.length && l.rel.length >= 2);
  const levels = even ? levelNames(leaves.map((l) => l.rel)) : null;
  const guessed = levels && mode === "auto" ? guessConditionLevel(leaves.map((l) => l.rel)) : null;
  const level = levels ? (levelOf(mode) ?? guessed) : null;
  if (levels && level !== null && level < levels.length) {
    const marked = markLabels(levelConditions(leaves, level, sharedBlanks, blanksOf), [root, ...subs]);
    const { draft, notes: pictures } = withPicturesLeftOut(withCopiesLeftOut(withControl(marked.conditions, root.path), [root, ...subs]), [root, ...subs]);
    return { draft, notes: [levelNote(levels, level, guessed !== null), ...labelNotes(marked), ...pictures, ...planeFilesNote([root, ...subs])], nested: `level-${level}`, levels, ...(truncated ? { truncated } : {}) };
  }
  const read = mode === "group" ? "group" : "split";

  const conditions: Condition[] = [];
  const empty: string[] = [];
  const nested: string[] = [];
  for (const f of folders) {
    const listing = byPath.get(f.path);
    const volumes = volumesOf(listing);
    const leaves = samplesAmong(volumes, blanksOf).length ? [] : leavesUnder(listing, byPath, blanksOf);
    if (leaves.length) {
      nested.push(f.name);
      conditions.push(...nestedConditions(f.name, conditions.length, leaves, blanksOf(volumes), sharedBlanks, read, blanksOf));
    } else if (volumes.length) conditions.push(conditionFrom(f.name, conditions.length, volumes, sharedBlanks, blanksOf));
    else empty.push(f.name);
  }

  notes.push(...(nested.length ? [nestedNote(nested, read)] : sessionFoldersNote(conditions)));
  notes.push(...trimClashes(foldersOf(root).map((f) => f.name)), ...blankFoldersNote(blankFolders));
  if (empty.length) notes.push(empty.length === 1 ? `${empty[0]} has no stacks, so it was left out.` : `${empty.length} folders have no stacks, so they were left out.`);
  // files that may be blanks yet are samples here ("control", or "blank" for an analysis without blanks) never stop a split: each name is its own condition
  const aside = topVolumes.filter((p) => !sharedBlanks.includes(p) && (isLoneControl(p) || isBlankName(p) || mayBeBlankName(p)));
  const split = conditions.length ? null : splitByName(topVolumes.filter((p) => !sharedBlanks.includes(p) && !aside.includes(p)));
  // a file named as a blank (an analysis without blanks) that names no group ("blank.tif" beside "Control 1", "Treated 1")
  // is no condition of its own: set aside, and asked about; a lone "control", or a word that may mean blank, stays a condition
  // beside condition folders (not a condition of their own beside one folder), such a file is asked about the same way: left out until put back (r16 depth D-4)
  const besideFolders = conditions.length > 0 && !(conditions.length === 1 && !nested.length);
  const unplaced = split ? aside.filter((p) => isBlankName(p) && !split.some(([n]) => wordBag(n) === wordBag(groupOfStem(nameOf(p))))) : besideFolders ? aside : [];
  if (split) {
    const groups = withAside(split, aside.filter((p) => !unplaced.includes(p)));
    for (const [name, paths] of groups) conditions.push(conditionFrom(name, conditions.length, paths, sharedBlanks, blanksOf));
    notes.push(`${SPLIT_NOTE}${groups.map(([n]) => n).join(", ")}.`, ...strayNote(split));
  } else if (!conditions.length && topVolumes.length) {
    conditions.push(conditionFrom(basename(root.path), 0, topVolumes, [], blanksOf));
  } else {
    const loose = topVolumes.filter((p) => !sharedBlanks.includes(p) && !unplaced.includes(p));
    // files beside the one folder that holds others are a condition of their own, as Explore counts them (r14 ood N5)
    const own = loose.length && conditions.length === 1 && !nested.length ? conditionFrom(basename(root.path), 1, loose, sharedBlanks, blanksOf) : null;
    if (own) conditions.push(own);
    if (loose.length && conditions.length) notes.push(looseNote(loose, own ? conditions[0]!.name : null, own?.name ?? ""));
  }
  const marked = markLabels(conditions, [root, ...subs]);
  notes.push(...labelNotes(marked));
  const pictured = withPicturesLeftOut(withCopiesLeftOut(withAsideFiles(withControl(marked.conditions, root.path), unplaced), [root, ...subs]), [root, ...subs]);
  if (unplaced.length) notes.push(asideNote(unplaced, usesBlanks, blankTakers));
  return { draft: withStraysLeftOut(pictured.draft, topVolumes), notes: [...notes, ...pictured.notes, ...planeFilesNote([root, ...subs])], ...(nested.length ? { nested: read } : {}), ...(levels ? { levels } : {}), ...(truncated ? { truncated } : {}), ...picturesOnlyOf(conditions, [root, ...subs]) };
}

/** Why the fill left out a file named like a blank that belongs to no condition, for the run's record. */
const ASIDE_WHY = "named like a blank, and in no condition";

/** `draft` with the files that may be blanks yet belong to no condition listed as left out, from no condition (put in
    the one the user chooses): nothing measures them, or makes them a condition, without the user's say. */
function withAsideFiles(draft: Draft, paths: readonly string[]): Draft {
  if (!paths.length || !draft.conditions.length) return draft;
  return { ...draft, leftOut: [...paths], leftOutStacks: paths.map((p) => ({ stack: makeStack(p), from: null })), leftOutWhy: Object.fromEntries(paths.map((p) => [p, ASIDE_WHY])) };
}

/** `draft` with the stacks the server names as copies of a stack beside them (`leftOutCopies`) listed as left out, each
    with why: the stack it copies is measured instead, never both. A preview picture beside a raw stack is no stack: not listed. */
function withCopiesLeftOut(draft: Draft, listings: readonly Listing[]): Draft {
  const copies = listings.flatMap((l) => leftOutCopies(l.entries).filter((c) => l.entries.some((x) => x.path === c.path && x.kind === "volume")));
  if (!copies.length || !draft.conditions.length) return draft;
  return {
    ...draft,
    leftOut: [...(draft.leftOut ?? []), ...copies.map((c) => c.path)],
    leftOutStacks: [...(draft.leftOutStacks ?? []), ...copies.map((c) => ({ stack: makeStack(c.path), from: null }))],
    leftOutWhy: { ...draft.leftOutWhy, ...Object.fromEntries(copies.map((c) => [c.path, c.why])) },
  };
}

/** Why the fill left out a single picture (PNG, JPEG…) found among the stacks of a z-stack analysis, for the run's record:
    it holds no z-stack (r14 walk-1 N-2). An analysis of single pictures reads them as its samples (`withPictures`). */
export const PICTURE_WHY = "could not be measured: a single picture, not a z-stack";

/** `draft` with the single pictures in the folders read listed as left out, each with why (`PICTURE_WHY`): none is dropped
    without a word. A stack's preview or a picture's copy (`derived`) is only said (`savedPicturesNote`), a label image asked about. */
function withPicturesLeftOut(draft: Draft, listings: readonly Listing[]): { draft: Draft; notes: string[] } {
  const pictures = picturesIn(listings);
  const said = draft.conditions.length ? savedPicturesNote(listings) : [];
  if (!pictures.length || !draft.conditions.length) return { draft, notes: said };
  const one = pictures.length === 1;
  const who = one ? basename(pictures[0]!) : `${pictures.length} pictures (${listed(namesApart(pictures))})`;
  const note = `${who} ${one ? "is a single picture" : "are single pictures"}, not ${one ? "a z-stack" : "z-stacks"}, so this analysis cannot measure ${one ? "it" : "them"}: left out of the run.`;
  // each from the condition its folder made (named after it), when one did; never one that only shares the folder (r15 walk R15-2)
  const home = (p: string) => draft.conditions.find((c) => c.name === basename(dirname(p)) && c.stacks.some((st) => dirname(st.path) === dirname(p)));
  return {
    draft: {
      ...draft,
      leftOut: [...(draft.leftOut ?? []), ...pictures],
      leftOutStacks: [...(draft.leftOutStacks ?? []), ...pictures.map((p) => ({ stack: makeStack(p), from: home(p)?.id ?? null, ...(home(p) ? { fromName: home(p)!.name } : {}) }))],
      leftOutWhy: { ...draft.leftOutWhy, ...Object.fromEntries(pictures.map((p) => [p, PICTURE_WHY])) },
    },
    notes: [note, ...said],
  };
}

/** A fill's note without its offer to choose an analysis that takes blanks (`asideNote`) once the analysis chosen takes
    them (`usesBlanks`): never asking for the analysis already chosen (r41). */
export const withoutBlankOffer = (note: string, usesBlanks: boolean): string =>
  usesBlanks ? note.replace(/, or choose an analysis that takes blanks(?: \([^)]*\))? to use (?:it|them) as one/, "") : note;

/** The question the fill leaves about files named like blanks that belong to no condition; `takers`: the analyses that take blanks, named. */
function asideNote(paths: readonly string[], usesBlanks: boolean, takers: readonly string[]): string {
  const one = paths.length === 1;
  const who = one ? basename(paths[0]!) : `${paths.length} files (${listed(paths.map(basename))})`;
  const use = usesBlanks ? "" : `, or choose an analysis that takes blanks${takers.length ? ` (${listed(takers)})` : ""} to use ${one ? "it" : "them"} as one`;
  return `${who} ${one ? "is" : "are"} named like a blank and ${one ? "belongs" : "belong"} to no condition, so ${one ? "it is" : "they are"} left out of the run: put ${one ? "it" : "them"} back to measure ${one ? "it" : "them"} as a sample${use}.`;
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

/** What a fill says of the label images it marked (`markLabels`): how many, and those of a file not here. */
function labelNotes(marked: { n: number; unplaced: string[] }): string[] {
  const one = marked.unplaced.length === 1;
  return [
    ...(marked.n ? [labelsNote(marked.n)] : []),
    ...(marked.unplaced.length ? [`${listed(marked.unplaced.map(nameOf))}: label ${one ? "image" : "images"} of a file that is not a stack here: nothing to score against ${one ? "it" : "them"}, so ${one ? "it is" : "they are"} left out without asking.`] : []),
  ];
}

/** The note on stacks named like label images or masks: kept, and asked about at Run. */
export const labelsNote = (n: number) =>
  `${n === 1 ? "One file is" : `${n} files are`} named like a label image or mask (ground truth for scoring, not a sample); Run asks whether to leave ${n === 1 ? "it" : "them"} out.`;

/**
 * Each condition holding several blanks keeps those imaged like most of its stacks (`chooseBlanks`: a 30-slice
 * blank for 30-slice stacks, not a 100-slice one of another field), the others set aside with a note. `imaging`
 * holds what was read of each file; a condition with a file not read is left as it is.
 */
export function keepBlanksImagedLike(filled: Filled, imaging: ReadonlyMap<string, Imaging>): Filled {
  const notes: string[] = [];
  const conditions = filled.draft.conditions.map((c) => {
    const stackPaths = c.stacks.filter((st) => st.role === ROLE.primary).map((st) => st.path);
    // the blanks that reach its deepest stack first (blanks of several depths are averaged over the shortest)
    const chosen = chooseBlanks(stackPaths, c.blanks, imaging);
    if (!chosen) return c;
    const { kept, deep } = chosen;
    const aside = c.blanks.filter((b) => !kept.some((k) => k.path === b)).map(nameOf);
    const was = aside.length === 1 ? "was" : "were";
    // when no blank reaches the deepest stack the deepest blank is kept, and is said to be only that (r33 real-data E-3)
    const deepest = Math.max(...stackPaths.map((p) => imaging.get(p)!.slices));
    const reaches = kept.some((k) => k.slices >= deepest || nearSlices(k.slices, deepest));
    const why = deep
      ? reaches
        ? `${kept.length === 1 ? "which reaches" : "which reach"} its deepest stack (${kept[0]!.slices} slices)`
        : `${kept.length === 1 ? "which is the deepest blank" : "which are the deepest blanks"} (${Math.max(...kept.map((k) => k.slices))} slices), shallower than its deepest stack (${deepest} slices)`
      : `imaged like most of its stacks (${imagingWords(kept[0]!)})`;
    notes.push(`“${c.name}” takes ${listed(kept.map((k) => nameOf(k.path)))}, ${why}; ${listed(aside)} ${was} set aside.`);
    // kept with the condition, to offer back should its stacks change (`deeperBlanks`)
    return { ...c, blanks: kept.map((k) => k.path), setAside: c.blanks.filter((b) => !kept.some((k) => k.path === b)) };
  });
  return notes.length ? { ...filled, draft: { ...filled.draft, conditions }, notes: [...filled.notes, ...notes] } : filled;
}

/** Why a fill found nothing, never claiming more than was read. */
export const nothingFound = ({ truncated, picturesOnly }: Pick<Filled, "truncated" | "picturesOnly">) => picturesOnly ? picturesHere(picturesOnly) : truncated ? `No stacks in its first ${NEST_LEVELS} levels of sub-folders` : "No stacks here or in its sub-folders";

/** What a fill makes, in a few words: "4 conditions, 15 stacks". */
export function fillSummary(filled: Filled): string {
  const n = filled.draft.conditions.length;
  if (n === 0) return nothingFound(filled);
  const stacks = filled.draft.conditions.reduce((a, c) => a + c.stacks.length, 0);
  return `${count(n, "condition")}, ${count(stacks, "stack")}`;
}

/** What the picker counts for `root`: as the fill counts, except that a folder of only files named like blanks is counted as the
    fill will make it, for the analysis that uses blanks (0 stacks), never as stacks the page would not have (r35 real-data N3). */
export function summaryFill(root: Listing, subs: Listing[], truncated: boolean, usesBlanks: boolean): Filled {
  const asked = conditionsFromFolders(root, subs, "auto", truncated, usesBlanks);
  const stacks = asked.draft.conditions.flatMap((c) => c.stacks);
  return !usesBlanks && stacks.length > 0 && stacks.every((st) => isBlankName(st.path)) ? conditionsFromFolders(root, subs, "auto", truncated, true) : asked;
}

/** Words that name a control condition, whole words in any script: control, vehicle, sham, the usual solvents,
    the wild type, and "control" in other languages. */
const CONTROL_WORDS =
  /(?<![\p{L}\p{N}])(?:control|ctrl|untreated|vehicle|mock|sham|dmso|pbs|wt|wild[\s_-]?type|kontrolle|kontrol|contr[oô]le|controllo|контроль)(?!\p{L})/iu;

/** The same in scripts written without spaces (对照, 対照, コントロール). */
const CONTROL_WORDS_CJK = /对照|對照|対照|コントロール/u;

/** A folder name that says it is the control ("Control", "ctrl", "WT", "DMSO", "vehicle", "Kontrolle", "对照组"). */
export const isControlName = (name: string) => CONTROL_WORDS.test(name) || CONTROL_WORDS_CJK.test(name);

/** The one condition named as the control; else, in a dose or time series, the one at zero ("0 nM", "t=0"); else none. */
function controlOf(conditions: readonly Condition[]): Condition | null {
  const parts = (c: Condition) => c.name.split(" › ").map((p) => p.trim());
  // the leaf ("batch A › Control"): one name in every batch ("batch A › Control", "batch B › Control") is the first
  // batch's; two names (WT, DMSO) are never guessed
  const named = conditions.filter((c) => isControlName(parts(c).at(-1)!));
  if (named.length) return new Set(named.map((c) => parts(c).at(-1)!.toLowerCase())).size === 1 ? named[0]! : null;
  // else the folder above, when it holds one condition ("Control › only", "Drug › …"); several under it ("Control ›
  // day 1", "Control › day 7") or every condition under it: which one is not guessed
  const under = conditions.filter((c) => parts(c).length > 1 && isControlName(parts(c)[0]!));
  if (under.length === 1 && under.length < conditions.length) return under[0]!;
  const numbers = seriesNumbers(conditions.map((c) => c.name));
  const zero = numbers.flatMap((n, i) => (n === 0 ? [conditions[i]!] : []));
  return zero.length === 1 && numbers.every((n) => n !== null) ? zero[0]! : null;
}

/** How the fill's note on a folder split by name begins; the condition names follow. */
const SPLIT_NOTE = "The folder has no sub-folders, so its stacks were split into conditions by name: ";
/** The note on names held by one stack (`strayNote`), whatever their names. */
const STRAY_NOTE = / holds? one stack, so (?:it is|each is) a condition of its own beside the names of two or more\.$/;
/** The note on folders read through their sub-folders (`nestedNote`): the folders' names, first. */
const NESTED_NOTE = /^(.+) (?:holds its|hold their) stacks in sub-folders/;

/** Whether a fill's note still says what `draft` is: a split note naming the conditions it has now, the control question
    while no condition is the control (a rename, or a control chosen, makes them stale); any other note holds. */
export function noteHolds(note: string, draft: Draft): boolean {
  // the session folders read as dates or batches: while the conditions are still those folders
  if (note.includes(SESSION_NOTE_WORDS)) return sessionFoldersNote(draft.conditions).length > 0;
  if (note.startsWith(SPLIT_NOTE)) {
    const listed = note.slice(SPLIT_NOTE.length, -1);
    const names = draft.conditions.map((c) => c.name);
    return listed.length === names.join(", ").length && names.every((n) => listed.includes(n));
  }
  // names held by one stack: while each is still a condition with its stack (left out, or its lone stack left out, the note goes and returns on Undo);
  // shortcut: a note naming several goes when any one is left out, never saying a condition is there that is not
  if (STRAY_NOTE.test(note)) return [...note.matchAll(/“([^”]+)”/g)].every((m) => draft.conditions.some((c) => c.name === m[1] && c.stacks.length > 0));
  // the folders read through their sub-folders: while a condition of one of them is left
  const nested = NESTED_NOTE.exec(note);
  if (nested) return draft.conditions.some((c) => nested[1]!.includes(c.name.split(" › ")[0]!.trim()) && c.name.trim() !== "");
  // the label images asked about: while any is still among the conditions (left out, the left-out list names them)
  if (LABELS_NOTE.test(note)) return draft.conditions.some((c) => c.stacks.some((st) => st.labels));
  return !note.endsWith(CONTROL_QUESTION.slice(CONTROL_ASK_AT)) || controlQuestion(draft) !== null;
}

/** The note `labelsNote` writes, whatever its count. */
const LABELS_NOTE = /named like a label image or mask \(ground truth for scoring, not a sample\); Run asks whether to leave/;

/** One line (r13 aes X5): the examples of a control's name are the Control condition select's help. */
const CONTROL_QUESTION = "No control condition. Choose one under Control condition, or leave none.";

/** Where the question's request begins ("Choose one …"): a note naming the conditions that look like controls ends with it too. */
const CONTROL_ASK_AT = CONTROL_QUESTION.indexOf("Choose");

/** When no condition says it is the control: a sentence asking for one (Run's settings choose it), naming the conditions that
    each look like one ("Control › day 1 and Control › day 7"), never left unsaid (r14 ood M8); else null. */
export function controlQuestion(draft: Draft): string | null {
  if (draft.conditions.length < 2 || draft.control) return null;
  const parts = (c: Condition) => c.name.split(" › ").map((p) => p.trim());
  const like = draft.conditions.filter((c) => parts(c).some(isControlName)).map((c) => c.name.trim());
  if (like.length < 2) return CONTROL_QUESTION;
  const named = listed(like);
  return `${named} each look like a control. ${CONTROL_QUESTION.slice(CONTROL_ASK_AT)}`;
}

/** The conditions with the control (`controlOf`) first and in the control's grey. */
export function withControl(conditions: Condition[], folder: string): Draft {
  const control = conditions.length >= 2 ? controlOf(conditions) : null;
  if (!control) return { conditions, folder, control: null };
  const rest = conditions.filter((c) => c !== control).map((c, i) => ({ ...c, color: colorAt(i) }));
  return { conditions: [{ ...control, color: CONTROL_SERIES }, ...rest], folder, control: control.id };
}

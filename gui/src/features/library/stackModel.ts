// Pure helpers of Explore's stack rail and Recent screen: which stacks a folder
// holds and in what order, stepping between them, where the open one sits, and
// the folders opened before.

import type { Entry } from "@/api/types";
import { basename, count, dirname, listed } from "@/lib/format";
import { isTableName } from "./libraryModel";
import { looksLikeBlank, naturalCompare } from "@/lib/names";
import { countsAsStack } from "@/lib/stacks";

/** The folders of a listing other than `except`, in natural order (the sibling conditions). */
export function siblingFolders(entries: readonly Entry[], except: string): Entry[] {
  return entries.filter((e) => e.kind === "folder" && e.path !== except).sort((a, b) => naturalCompare(a.name, b.name));
}

/** Names short enough for the rail: the words every name starts with are dropped
    ("dextran 1", "dextran 1_2" → "1", "1_2"), unless that would leave one empty. */
export function shortNames(names: readonly string[]): string[] {
  if (names.length < 2) return [...names];
  const first = names[0]!;
  let cut = 0;
  for (let i = 0; i < first.length && names.every((n) => n[i] === first[i]); i += 1) if (/[\s_-]/.test(first[i]!)) cut = i + 1;
  const short = names.map((n) => n.slice(cut));
  // a bare number ("1", "1_2") reads like a page number, not a stack: keep whole names then
  return short.every((n) => n && !/^[\d\s_.-]+$/.test(n)) ? short : [...names];
}

/** The stack `step` places after `current` in `paths` (−1 is the one before), or null past either end. */
export function stepStack(paths: readonly string[], current: string | null, step: number): string | null {
  if (!paths.length) return null;
  const at = current ? paths.indexOf(current) : -1;
  if (at < 0) return paths[step > 0 ? 0 : paths.length - 1] ?? null;
  return paths[at + step] ?? null;
}

/** Where a stack sits among its folder's, as a viewer's counter: "2 of 5"; "" for the only one. */
export function positionText(index: number, count: number): string {
  return count === 1 ? "" : `${index + 1} of ${count}`;
}

/** How many stacks a folder holds, as a sentence fragment: "6 stacks", "1 stack", in digits as a run's line counts them (design r4 R4-10). */
export const stacksText = (n: number) => count(n, "stack");

/** Whether a folder holds a run's results: tables or a run's record, and no volumes or folders (its pictures are the
    run's figures). */
export const isResultsFolder = (entries: readonly Entry[]) =>
  entries.some((e) => e.kind === "run" || isTableName(e.name)) && !entries.some((e) => e.kind === "volume" || e.kind === "folder");

const counted = (n: number, one: string, many: string) => count(n, one, many);

/**
 * What a folder holds, in words, its blanks counted apart as the rail lists them: "26 stacks and 6 blanks", "3 folders",
 * "1 folder, 1 stack and 1 blank"; "Results" for a folder of a run's tables and records (never "no stacks");
 * else "no stacks".
 */
export function contentsText(entries: readonly Entry[]): string {
  if (isResultsFolder(entries)) return "Results";
  const stacks = entries.filter(countsAsStack);
  const blanks = stacks.filter((e) => looksLikeBlank(e.path)).length;
  const folders = entries.filter((e) => e.kind === "folder").length;
  const parts = [
    ...(folders ? [counted(folders, "folder", "folders")] : []),
    ...(stacks.length - blanks ? [stacksText(stacks.length - blanks)] : []),
    ...(blanks ? [counted(blanks, "blank", "blanks")] : []),
  ];
  if (parts.length) return listed(parts);
  return "no stacks";
}

interface RecentFolder {
  path: string;
  name: string;
  /** Its stacks opened before, newest first. */
  stacks: string[];
}

/** The folders of recently opened stacks, newest first, each with its stacks in that order. */
export function recentFolders(recent: readonly string[]): RecentFolder[] {
  const folders = [...new Set(recent.map(dirname))];
  return folders.map((path) => ({ path, name: basename(path), stacks: recent.filter((p) => dirname(p) === path) }));
}

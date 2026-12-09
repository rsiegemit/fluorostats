// Pure helpers of Explore's stack rail and Recent screen: which stacks a folder
// holds and in what order, stepping between them, where the open one sits, and
// the folders opened before.

import type { Entry } from "@/api/types";
import { basename, dirname, fileStem } from "@/lib/format";
import { isBlankName, isStack, naturalCompare } from "./libraryModel";

/** The stacks of a folder listing: blanks first, then natural order by name. */
export function folderStacks(entries: readonly Entry[]): Entry[] {
  return entries
    .filter(isStack)
    .sort((a, b) => Number(isBlankName(b.path)) - Number(isBlankName(a.path)) || naturalCompare(fileStem(a.name), fileStem(b.name)));
}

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
  return short.every(Boolean) ? short : [...names];
}

/** The stack `step` places after `current` in `paths` (−1 is the one before), or null past either end. */
export function stepStack(paths: readonly string[], current: string | null, step: number): string | null {
  if (!paths.length) return null;
  const at = current ? paths.indexOf(current) : -1;
  if (at < 0) return paths[step > 0 ? 0 : paths.length - 1] ?? null;
  return paths[at + step] ?? null;
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const COUNTS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** Where a stack sits among its folder's: "second of five stacks", "12 of 15 stacks", "the only stack". */
export function positionText(index: number, count: number): string {
  if (count === 1) return "the only stack";
  const nth = count <= 10 ? ORDINALS[index] : String(index + 1);
  return `${nth} of ${count <= 10 ? COUNTS[count] : count} stacks`;
}

/** How many stacks a folder holds, as a sentence fragment: "6 stacks", "one stack". */
export const stacksText = (n: number) => (n === 1 ? "one stack" : `${n} stacks`);

/** What a folder holds, in words: "6 stacks", "3 folders", "2 folders and one stack", "no stacks". */
export function contentsText(entries: readonly Entry[]): string {
  const stacks = entries.filter(isStack).length;
  const folders = entries.filter((e) => e.kind === "folder").length;
  const folderText = folders === 1 ? "one folder" : `${folders} folders`;
  if (folders && stacks) return `${folderText} and ${stacksText(stacks)}`;
  if (folders) return folderText;
  return stacks ? stacksText(stacks) : "no stacks";
}

export interface RecentFolder {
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

// What a folder analysis (3D network, 2D coverage) reads, as its command finds it: every stack under
// the folder, at any depth, each in the condition --condition-from names (`cli_paths.CONDITION_FROM`).

import { basename, dirname, fileStem } from "@/lib/format";
import { naturalCompare } from "@/features/library/libraryModel";

/** A file's condition: its folder's name ("parent"), the folder above ("grandparent"), or its file name. */
export function conditionOf(path: string, conditionFrom: string): string {
  if (conditionFrom === "filename") return fileStem(basename(path));
  return basename(conditionFrom === "grandparent" ? dirname(dirname(path)) : dirname(path));
}

/** The conditions a run of these files makes, in natural order. */
export const folderConditions = (paths: readonly string[], conditionFrom: string): string[] => [...new Set(paths.map((p) => conditionOf(p, conditionFrom)))].sort(naturalCompare);

/** The first folder under `root` a file is in ("" directly in it). */
const firstFolder = (path: string, root: string) => {
  const rest = path.slice(root.length).replace(/^[\\/]+/, "");
  const parts = rest.split(/[\\/]/);
  return parts.length > 1 ? parts[0]! : "";
};

/** The conditions that take stacks from more than one first folder (grouped by "day 1", Control's and Treated's alike), with those folders. */
export function mixedConditions(paths: readonly string[], root: string, conditionFrom: string): { name: string; from: string[] }[] {
  const from = new Map<string, Set<string>>();
  for (const p of paths) {
    const name = conditionOf(p, conditionFrom);
    from.set(name, (from.get(name) ?? new Set()).add(firstFolder(p, root)));
  }
  return [...from]
    .filter(([, firsts]) => firsts.size > 1)
    .map(([name, firsts]) => ({ name, from: [...firsts].sort(naturalCompare) }))
    .sort((a, b) => naturalCompare(a.name, b.name));
}

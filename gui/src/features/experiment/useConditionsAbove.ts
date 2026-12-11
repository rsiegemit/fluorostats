import { useQuery } from "@tanstack/react-query";
import { keys, useRoots } from "@/api/hooks";
import type { Listing } from "@/api/types";
import { basename, dirname } from "@/lib/format";
import { conditionsFromFolders } from "./fill";
import { listTree } from "./fillFromFolder";
import { libraryFolder } from "./openDataset";

/** The most conditions a folder above is offered with: more is a library of datasets, not one experiment. */
const MAX_CONDITIONS = 20;

const within = (path: string, root: string) => path === root || path.startsWith(`${root.replace(/[\\/]+$/, "")}/`);

/**
 * Whether the folder above `folder` holds the experiment `folder` is one condition of: its fill makes two to
 * `MAX_CONDITIONS` conditions, `folder` among them, and it holds no stacks of its own beside its folders.
 */
export function conditionsAbove(folder: string, tree: { root: Listing; subs: Listing[]; truncated: boolean }, usesBlanks: boolean): boolean {
  if (tree.root.entries.some((e) => e.kind === "volume")) return false;
  // a folder of other things (a library of datasets, papers, photos): most of its folders hold no stacks
  const folders = tree.root.entries.filter((e) => e.kind === "folder").map((e) => e.path);
  const holding = tree.subs.filter((l) => folders.includes(l.path) && l.entries.some((e) => e.kind === "volume")).length;
  if (holding * 2 < folders.length) return false;
  const names = conditionsFromFolders(tree.root, tree.subs, "auto", tree.truncated, usesBlanks).draft.conditions.map((c) => c.name);
  return names.length >= 2 && names.length <= MAX_CONDITIONS && names.includes(basename(folder).trim());
}

/** The folder above `folder` to read for conditions: one FluoroStats may read, a root included (a browser launched on the
    dataset itself; a root that is a library of datasets is refused by its own listing, `conditionsAbove`), never a home
    folder or a folder directly in it (Downloads), which hold datasets, not conditions. */
export function aboveToRead(folder: string | null, roots: readonly string[]): string | null {
  const parent = folder ? dirname(folder) : null;
  return parent && parent !== folder && roots.some((r) => within(parent, r)) && !libraryFolder(parent, []) ? parent : null;
}

/**
 * The folder above `folder` when its sub-folders look like the experiment's conditions (`conditionsAbove`), so a
 * stack opened inside one condition still offers to fill the whole experiment; null otherwise or while it is read.
 * Only a folder FluoroStats may read is listed.
 */
export function useConditionsAbove(folder: string | null, usesBlanks: boolean): string | null {
  const parent = aboveToRead(folder, useRoots().data?.roots ?? []);
  const readable = parent !== null;
  const tree = useQuery({ queryKey: keys.fillTree(parent ?? ""), queryFn: () => listTree(parent!), enabled: readable });
  return readable && folder && tree.data && conditionsAbove(folder, tree.data, usesBlanks) ? parent : null;
}

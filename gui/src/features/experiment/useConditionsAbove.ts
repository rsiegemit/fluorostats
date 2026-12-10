import { useQuery } from "@tanstack/react-query";
import { keys, useRoots } from "@/api/hooks";
import type { Listing } from "@/api/types";
import { basename, dirname } from "@/lib/format";
import { conditionsFromFolders } from "./fill";
import { listTree } from "./fillFromFolder";

/** The most conditions a folder above is offered with: more is a library of datasets, not one experiment. */
const MAX_CONDITIONS = 20;

const within = (path: string, root: string) => path === root || path.startsWith(`${root.replace(/[\\/]+$/, "")}/`);

/**
 * Whether the folder above `folder` holds the experiment `folder` is one condition of: its fill makes two to
 * `MAX_CONDITIONS` conditions, `folder` among them, and it holds no stacks of its own beside its folders.
 */
export function conditionsAbove(folder: string, tree: { root: Listing; subs: Listing[]; truncated: boolean }, usesBlanks: boolean): boolean {
  if (tree.root.entries.some((e) => e.kind === "volume")) return false;
  const names = conditionsFromFolders(tree.root, tree.subs, "split", tree.truncated, usesBlanks).draft.conditions.map((c) => c.name);
  return names.length >= 2 && names.length <= MAX_CONDITIONS && names.includes(basename(folder).trim());
}

/**
 * The folder above `folder` when its sub-folders look like the experiment's conditions (`conditionsAbove`), so a
 * stack opened inside one condition still offers to fill the whole experiment; null otherwise or while it is read.
 * Only a folder FluoroStats may read is listed.
 */
export function useConditionsAbove(folder: string | null, usesBlanks: boolean): string | null {
  const roots = useRoots().data?.roots ?? [];
  const parent = folder ? dirname(folder) : null;
  const readable = !!parent && parent !== folder && roots.some((r) => within(parent, r));
  const tree = useQuery({ queryKey: keys.fillTree(parent ?? ""), queryFn: () => listTree(parent!), enabled: readable });
  return readable && folder && tree.data && conditionsAbove(folder, tree.data, usesBlanks) ? parent : null;
}

import { useQuery } from "@tanstack/react-query";
import { useRoots } from "@/api/hooks";
import type { Listing } from "@/api/types";
import { basename, dirname, within } from "@/lib/format";
import { conditionsFromFolders } from "./fill";
import { listTree } from "./fillFromFolder";
import { libraryFolder } from "./openDataset";

/** The most conditions a folder above is offered with: more is a library of datasets, not one experiment. */
const MAX_CONDITIONS = 20;

/**
 * Whether the folder above `folder` holds the experiment `folder` is one condition of: its fill makes two to
 * `MAX_CONDITIONS` conditions, `folder` among them, and it holds no stacks of its own beside its folders.
 */
export function conditionsAbove(folder: string, tree: { root: Listing; subs: Listing[]; truncated: boolean }, usesBlanks: boolean): boolean {
  if (!mayHoldConditions(tree.root, tree.subs)) return false;
  const names = conditionsFromFolders(tree.root, tree.subs, "auto", tree.truncated, usesBlanks).draft.conditions.map((c) => c.name);
  return names.length >= 2 && names.length <= MAX_CONDITIONS && names.includes(basename(folder).trim());
}

/** Whether a folder can hold an experiment's conditions, told from its own listing and its folders' (`subs`, the first level
    is enough): no stacks of its own beside its folders, and most of its folders hold stacks; never a library of datasets,
    papers or photos, whose deeper levels are then never read. */
export function mayHoldConditions(root: Listing, subs: readonly Listing[]): boolean {
  if (root.entries.some((e) => e.kind === "volume")) return false;
  const folders = root.entries.filter((e) => e.kind === "folder").map((e) => e.path);
  const holding = subs.filter((l) => folders.includes(l.path) && l.entries.some((e) => e.kind === "volume")).length;
  return holding * 2 >= folders.length;
}

/** Whether a tree read so far already shows it holds no experiment's conditions (`mayHoldConditions`, once its first level is read). */
export const notConditions = ({ root, subs }: { root: Listing; subs: readonly Listing[] }) => root.entries.some((e) => e.kind === "volume") || (subs.length > 0 && !mayHoldConditions(root, subs));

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
  // read past its first level only when that level leaves it possible (a library root read whole was a burst of hundreds
  // of listings each time a stack of one of its datasets was opened); its own key, as this tree may stop short
  const tree = useQuery({ queryKey: ["conditionsAbove", parent ?? ""], queryFn: () => listTree(parent!, notConditions), enabled: readable });
  return readable && folder && tree.data && conditionsAbove(folder, tree.data, usesBlanks) ? parent : null;
}

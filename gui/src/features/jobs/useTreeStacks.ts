// The stacks of the dataset in hand, for the palette to find by name: the open stack's
// experiment folder (its grandparent) and each condition folder in it, or the folder the
// library shows. Listings are the library's own (cached) queries.

import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useDataset, useFiles, useRoots } from "@/api/hooks";
import { useApp } from "@/app/store";
import { folderStacks } from "@/features/library/stackModel";
import { dirname } from "@/lib/format";
import { datasetOf, openedHolding } from "@/lib/dataset";
import { safeLocalStorage } from "@/lib/storage";
import { readRecent, RECENT_DATASETS_KEY } from "./paletteModel";

const within = (path: string, root: string) => path === root || path.startsWith(`${root.replace(/[\\/]+$/, "")}/`);


/** The dataset folder of a stack: the engine's (`useDataset`: the nearest folder whose sub-folders are alike, never a
    parent of unlike datasets); while it is asked or if it cannot answer, the folder the user opened that holds it
    (`openedHolding`), else `datasetOf`, from the library roots and the stacks beside it. The window's title,
    Experiment's "is open now" and the palette all name this one. */
export function useDatasetOf(stack: string | null): string | null {
  const engine = useDataset(stack).data?.path;
  const roots = useRoots().data;
  const beside = useFiles(stack ? dirname(stack) : null).data;
  if (!stack) return null;
  if (engine) return engine;
  const opened = openedHolding(stack, readRecent(safeLocalStorage(), RECENT_DATASETS_KEY));
  return opened ?? datasetOf(stack, roots?.roots ?? [], beside ? folderStacks(beside.entries).map((e) => e.path) : null, roots?.granted);
}

export function useTreeStacks(): { root: string | null; paths: string[]; readable: string[]; pending: boolean } {
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  // the stack's dataset (`datasetOf`): never a library root's unrelated stacks
  const dataset = useDatasetOf(stack);
  const root = stack ? dataset : folder;
  return useStacksUnder(root);
}

/** The stacks of one dataset folder: its own, and those of each condition folder in it, however many (never a count cut
    at some number of folders); `readable`, those a reader is installed for and that hold bytes (what the palette offers to open); `pending`
    while a listing is read; `deeper` when a condition folder holds folders of its own (stacks may lie further down). */
export function useStacksUnder(asked: string | null): { root: string | null; paths: string[]; readable: string[]; pending: boolean; deeper: boolean } {
  // only a folder FluoroStats may read (a recent stack's dataset may lie above every allowed folder)
  const allowed = useRoots().data?.roots ?? [];
  const root = asked && allowed.some((r) => within(asked, r)) ? asked : null;
  const top = useFiles(root);
  const subs = (top.data?.entries ?? []).filter((e) => e.kind === "folder").map((e) => e.path);
  const lists = useQueries({ queries: subs.map((p) => ({ queryKey: keys.files(p), queryFn: () => api.files(p) })) });
  const stacks = [top.data?.entries ?? [], ...lists.map((q) => q.data?.entries ?? [])].flatMap((entries) => folderStacks(entries));
  const pending = top.isLoading || lists.some((q) => q.isLoading);
  const deeper = lists.some((q) => (q.data?.entries ?? []).some((e) => e.kind === "folder"));
  return { root, paths: stacks.map((e) => e.path), readable: stacks.filter((e) => !e.reader_missing && e.size !== 0).map((e) => e.path), pending, deeper };
}

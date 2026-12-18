// The stacks of the dataset in hand, for the palette to find by name: the open stack's
// dataset (`useDatasetOf`) and each condition folder in it, or the folder the
// library shows. Listings are the library's own (cached) queries.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { keys, useDataset, useRoots } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { useApp } from "@/app/store";
import { blankFolderFiles } from "@/features/experiment/fill";
import { listTree } from "@/features/experiment/fillFromFolder";
import { dirname, within } from "@/lib/format";
import { openedHolding } from "@/lib/dataset";
import { safeLocalStorage } from "@/lib/storage";
import { readRecent, RECENT_DATASETS_KEY } from "@/lib/recent";
import { folderStacks } from "@/lib/stacks";



/** The dataset folder of a stack: the engine's (`useDataset`, the one rule: the nearest folder whose sub-folders are
    alike, never a parent of unlike datasets); while it is asked or if it cannot answer, the folder the user opened
    that holds it (`openedHolding`), else (once the engine has failed to answer) the stack's own folder, else null (cycle
    lib #9). The window's title, Experiment's "is open now" and the palette all name this one. */
export function useDatasetOf(stack: string | null): string | null {
  const engine = useDataset(stack);
  if (!stack) return null;
  // a failed answer left no dataset at all, and Explore waited on one for good (the stack's folder is never wrong);
  // `errorUpdateCount`, not `isError`: an ask again after a failure is pending, and must not take the dataset away meanwhile
  return engine.data?.path ?? openedHolding(stack, readRecent(safeLocalStorage(), RECENT_DATASETS_KEY)) ?? (engine.errorUpdateCount ? dirname(stack) : null);
}

export function useTreeStacks(): { root: string | null; paths: string[]; readable: string[]; pictures: string[]; pending: boolean } {
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  // the stack's dataset (`useDatasetOf`): never a library root's unrelated stacks
  const dataset = useDatasetOf(stack);
  const root = stack ? dataset : folder;
  return useStacksUnder(root);
}

/** The stacks of one dataset folder, counted as a fill counts them (`listTree`: its own, and those of the folders under it
    `NEST_LEVELS` deep, from the fill's own cached listing), so Explore and Experiment give one total for one folder (r29
    app-real N7); `readable`, those a reader is installed for and that hold bytes (what the palette offers to open);
    `pictures`, those of them that are single pictures (PNG, JPEG), which only an analysis of images measures (r31 real-data G-2);
    `pending` while the listing is read; `deeper` when folders lie below the levels read (stacks may lie further down). */
export function useStacksUnder(asked: string | null): { root: string | null; paths: string[]; readable: string[]; pictures: string[]; besideBlanks: Entry[]; pending: boolean; deeper: boolean } {
  // only a folder FluoroStats may read (a recent stack's dataset may lie above every allowed folder)
  const allowed = useRoots().data?.roots ?? [];
  const root = asked && allowed.some((r) => within(asked, r)) ? asked : null;
  const tree = useQuery({ queryKey: keys.fillTree(root ?? ""), queryFn: () => listTree(root as string), enabled: root !== null });
  const stacks = (tree.data ? [tree.data.root, ...tree.data.subs] : []).flatMap((l) => folderStacks(l.entries));
  // `besideBlanks`: the files of the folders of only blanks beside the condition folders, which a fill shares among every condition
  const besideBlanks = useMemo(() => (tree.data ? blankFolderFiles(tree.data.root, tree.data.subs) : []), [tree.data]);
  return { root, paths: stacks.map((e) => e.path), readable: stacks.filter((e) => !e.reader_missing && e.size !== 0).map((e) => e.path), pictures: stacks.filter((e) => e.kind === "image").map((e) => e.path), besideBlanks, pending: root !== null && tree.isLoading, deeper: tree.data?.truncated ?? false };
}
